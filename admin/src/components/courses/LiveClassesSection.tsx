'use client'

import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Video, Plus, Trash2, Calendar, Clock, Link as LinkIcon,
  X, AlertCircle, CheckCircle2, Radio, Zap,
  ExternalLink, Tv2, Copy, Eye, EyeOff, PlayCircle, Square,
  BookOpen, Monitor, Pencil, Search, ChevronLeft, ChevronRight,
} from 'lucide-react'
import {
  useLiveClassesForCourse, useCreateLiveClass, useDeleteLiveClass,
  useUpdateLiveClass, useStartLiveStream, useEndLiveStream, useStreamCredentials,
  isInteractiveRoom, CANCEL_CAUSES,
  type LiveClass, type LiveClassType, type CancelCause,
} from '@/lib/api/liveClasses'
import { useCourseOutline } from '@/lib/api/outline'
import { datetimeLocalToISO } from '@/lib/timezone'
import { useProgramInstructors } from '@/lib/api/users'
import { useCourse } from '@/lib/api/courses'
import { EditLiveClassModal } from '@/components/live-classes/EditLiveClassModal'
import {
  useAcademyView, SharedAcademiesChip, GuestReadOnlyNote,
} from '@/components/live-classes/CrossAcademy'
import Spinner from '@/components/ui/Spinner'

/* ── Helpers ──────────────────────────────────────────── */
function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

function fmtDuration(mins: number): string {
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text).catch(() => {})
}

/* ── Stream credentials panel ─────────────────────────── */
function CredentialsPanel({ liveId }: { liveId: string }) {
  const [revealed, setRevealed] = useState(false)
  const [copiedKey, setCopiedKey] = useState(false)
  const { data, isFetching, refetch } = useStreamCredentials(liveId)

  const handleReveal = async () => {
    if (!data) await refetch()
    setRevealed(v => !v)
  }

  const handleCopyKey = () => {
    if (data?.streamKey) {
      copyToClipboard(data.streamKey)
      setCopiedKey(true)
      setTimeout(() => setCopiedKey(false), 2000)
    }
  }

  const inputStyle = { background: 'var(--k-card)', border: '1px solid var(--k-line)' }

  return (
    <div className="mt-2.5 rounded-xl p-3 space-y-2.5" style={inputStyle}>
      <p className="text-[13px] font-semibold" style={{ color: 'var(--k-ink2)' }}>
        OBS / Streaming software
      </p>

      {/* RTMP URL — always shown */}
      <div className="space-y-1">
        <span className="text-xs" style={{ color: 'var(--k-mute)' }}>RTMP URL</span>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-lg px-2.5 py-1.5 text-xs font-mono text-k-ink"
            style={{ background: 'var(--k-raise)' }}>
            rtmps://global-live.mux.com:443/app
          </code>
          <button
            onClick={() => copyToClipboard('rtmps://global-live.mux.com:443/app')}
            className="flex-shrink-0 rounded-lg p-1.5 transition-colors hover:bg-k-raise"
            title="Copy RTMP URL">
            <Copy size={11} style={{ color: 'var(--k-mute)' }} />
          </button>
        </div>
      </div>

      {/* Stream key */}
      <div className="space-y-1">
        <span className="text-xs" style={{ color: 'var(--k-mute)' }}>Stream key</span>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-lg px-2.5 py-1.5 text-xs font-mono text-k-ink"
            style={{ background: 'var(--k-raise)' }}>
            {isFetching
              ? 'Loading…'
              : !data
              ? '••••••••••••••••••••••••'
              : revealed
              ? data.streamKey
              : '•'.repeat(Math.min(data.streamKey.length, 32))}
          </code>
          <button onClick={handleReveal} className="flex-shrink-0 rounded-lg p-1.5 transition-colors hover:bg-k-raise"
            title={revealed ? 'Hide key' : 'Show key'}>
            {isFetching
              ? <Spinner size={11} variant="muted" />
              : revealed
              ? <EyeOff size={11} style={{ color: 'var(--k-mute)' }} />
              : <Eye size={11} style={{ color: 'var(--k-mute)' }} />}
          </button>
          <button onClick={handleCopyKey} disabled={!data}
            className="flex-shrink-0 rounded-lg p-1.5 transition-colors hover:bg-k-raise disabled:opacity-30"
            title="Copy stream key">
            {copiedKey
              ? <CheckCircle2 size={11} style={{ color: 'var(--k-green)' }} />
              : <Copy size={11} style={{ color: 'var(--k-mute)' }} />}
          </button>
        </div>
      </div>

      <p className="text-xs" style={{ color: 'var(--k-mute)' }}>
        Paste these into OBS → Settings → Stream. Keep the stream key private.
      </p>
    </div>
  )
}

/* ── Single live class row ────────────────────────────── */
function LiveRow({
  live, courseId,
}: {
  live:     LiveClass
  courseId: string
}) {
  const router          = useRouter()
  const [confirming,    setConfirming]    = useState<'cancel' | 'delete' | null>(null)
  const [cancelReason,  setCancelReason]  = useState('')
  /* Who caused it (2026-11-09): only the mentor's own count against them in Root's mentor KPIs. */
  const [cancelCause,   setCancelCause]   = useState<CancelCause | ''>('')
  const [showCreds,     setShowCreds]     = useState(false)
  const [startError,    setStartError]    = useState<string | null>(null)
  const [editOpen,      setEditOpen]      = useState(false)
  const updateMutation  = useUpdateLiveClass(courseId)
  const startMutation   = useStartLiveStream(courseId)
  const endMutation     = useEndLiveStream(courseId)
  const deleteMutation  = useDeleteLiveClass(courseId)

  /* A GUEST ACADEMY ADMINISTERS ITS SEATS, NOT THE CLASS.

     This row is reached through the guest's OWN course — a shared class is
     listed under every door it serves — and it used to draw the owner's full
     control set: Edit, Delete, Cancel, Go Live, End, OBS and the stream key.
     Every one of those routes funnels through #canManage, which compares the
     caller's academy against the HOST's, so all of them answered
     404 "Live class not found". The controls were not merely useless, they
     told a Bangalore admin that a Dubai session was theirs to cancel.

     Deliberate, and staying that way: only SEATS are shared. So the row goes
     read-only and says whose class it is instead. */
  const { isHost, hostLabel } = useAcademyView(live)

  const isInternal  = live.type === 'internal'
  /* A CLT room has no stream key and no OBS endpoint, so the Mux-only controls
     below must not be offered for one. Same two-signal test the studio, monitor
     and watch pages use, so every surface agrees about what a class is. */
  const isRoom      = isInteractiveRoom(live)
  const isMuxStream = isInternal && !isRoom
  const isLiveNow   = live.status === 'live'
  const isScheduled = live.status === 'scheduled'
  const isEnded     = live.status === 'ended'
  const isCancelled = live.status === 'cancelled'
  const borderColor = isLiveNow ? 'var(--k-red-line)' : 'var(--k-line)'

  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
      className="rounded-xl px-3 py-2.5"
      style={{ background: 'var(--k-card)', border: `1px solid ${borderColor}` }}>

      <div className="flex flex-wrap items-center gap-3">
        {/* Icon */}
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg"
          style={{ background: isLiveNow ? 'var(--k-red-bg)' : isInternal ? 'var(--k-tint)' : 'var(--k-tint)' }}>
          {isLiveNow
            ? <motion.div animate={{ opacity: [1, 0.4, 1] }} transition={{ duration: 1.4, repeat: Infinity }}>
                <Radio size={14} style={{ color: 'var(--k-red)' }} />
              </motion.div>
            : isInternal
            ? <Tv2 size={14} style={{ color: isCancelled ? 'var(--k-mute)' : 'var(--k-link)' }} />
            : <Calendar size={14} style={{ color: isCancelled ? 'var(--k-mute)' : 'var(--k-link)' }} />}
        </div>

        {/* Info */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Status badge */}
            {isLiveNow && (
              <motion.span animate={{ opacity: [1, 0.5, 1] }} transition={{ duration: 1.4, repeat: Infinity }}
                className="rounded-md px-1.5 py-0.5 text-xs font-bold text-white"
                style={{ background: 'var(--k-red-fill)' }}>Live</motion.span>
            )}
            {isCancelled && (
              <span className="rounded-md px-1.5 py-0.5 text-xs font-bold"
                style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>Cancelled</span>
            )}
            {isEnded && (
              <span className="rounded-md px-1.5 py-0.5 text-xs font-bold"
                style={{ background: 'var(--k-green-bg)', color: 'var(--k-green)' }}>Ended</span>
            )}
            {/* Type badge */}
            <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold"
              style={{
                background: isInternal ? 'var(--k-tint)' : 'var(--k-tint)',
                color:      isInternal ? 'var(--k-link)' : 'var(--k-link)',
              }}>
              {isInternal ? 'In-app' : 'External'}
            </span>
            <SharedAcademiesChip live={live} />
            <p className={`truncate text-sm font-semibold ${isCancelled ? 'line-through opacity-50' : ''}`}
              style={{ color: 'var(--k-ink)' }}>
              {live.title}
            </p>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
            style={{ color: 'var(--k-mute)' }}>
            <span className="flex items-center gap-1">
              <Calendar size={13} />{fmtDateTime(live.scheduledStart)}
            </span>
            <span className="flex items-center gap-1">
              <Clock size={13} />{fmtDuration(live.durationMins)}
            </span>
            {isLiveNow && live.viewerCount > 0 && (
              <span className="font-semibold" style={{ color: 'var(--k-red)' }}>
                {live.viewerCount.toLocaleString()} watching
              </span>
            )}
            {isEnded && live.recordingUrl && (
              <span className="font-semibold" style={{ color: 'var(--k-green)' }}>Recording ready</span>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-1.5 max-md:w-full [&_a]:max-md:min-h-11 [&_button]:max-md:min-h-11 [&_button]:max-md:min-w-11">
          {/* Internal Mux only: Start stream → monitor page (OBS).
              A CLT room is started by walking into it, not by an encoder. */}
          {isHost && isMuxStream && isScheduled && (
            <button
              onClick={async () => {
                setStartError(null)
                try {
                  await startMutation.mutateAsync(live.id)
                  router.push(`/live-classes/${live.id}/monitor`)
                } catch (err: any) {
                  setStartError(err?.response?.data?.error?.message ?? 'Failed to start stream')
                }
              }}
              disabled={startMutation.isPending}
              title="Start with OBS"
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50 hover:brightness-110 transition-all"
              style={{ background: 'var(--k-blue)' }}>
              {startMutation.isPending ? <Spinner size={13} /> : <PlayCircle size={13} />}
              OBS
            </button>
          )}

          {/* Internal: Stream from Browser → studio page */}
          {isHost && isInternal && isScheduled && (
            <button
              onClick={() => router.push(`/live-classes/${live.id}/studio`)}
              title="Stream from browser"
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition-all hover:brightness-110"
              style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)', color: 'var(--k-link)' }}>
              <Monitor size={13} />Browser
            </button>
          )}

          {/* Internal: Monitor button when already live */}
          {isHost && isInternal && isLiveNow && (
            <button
              onClick={() => router.push(`/live-classes/${live.id}/monitor`)}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white hover:brightness-110 transition-all"
              style={{ background: 'var(--k-red-fill)' }}>
              <Radio size={13} />Monitor
            </button>
          )}

          {/* Internal: End stream button */}
          {isHost && isInternal && isLiveNow && (
            confirming === 'cancel' ? (
              <button
                onClick={() => { endMutation.mutate(live.id); setConfirming(null) }}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white"
                style={{ background: 'var(--k-red-fill)' }}>
                <CheckCircle2 size={13} />Confirm end
              </button>
            ) : (
              <button
                onClick={() => setConfirming('cancel')}
                disabled={endMutation.isPending}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50 hover:brightness-110 transition-all"
                style={{ background: 'var(--k-red-fill)' }}>
                {endMutation.isPending ? <Spinner size={13} /> : <Square size={13} />}
                End stream
              </button>
            )
          )}

          {/* Internal Mux only: OBS credentials — a CLT room has none */}
          {isHost && isMuxStream && (isScheduled || isLiveNow) && (
            <button
              onClick={() => setShowCreds(v => !v)}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-ink2)' }}>
              <Zap size={13} />Credentials
            </button>
          )}

          {/* Watch recording — the in-app stream's, or the Google Meet recording in Drive (2026-11-16) */}
          {isEnded && live.recordingUrl && (
            <a href={live.recordingUrl} target="_blank" rel="noreferrer"
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-green)' }}>
              <BookOpen size={13} />Recording
            </a>
          )}

          {/* External: Go Live Now — sets status to live */}
          {isHost && !isInternal && isScheduled && (
            <button
              onClick={() => updateMutation.mutate({ id: live.id, data: { status: 'live', scheduledStart: new Date().toISOString() } })}
              disabled={updateMutation.isPending}
              title="Mark as live now"
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50 hover:brightness-110 transition-all"
              style={{ background: 'var(--k-blue)' }}>
              {updateMutation.isPending ? <Spinner size={13} /> : <Zap size={13} />}
              Go Live
            </button>
          )}

          {/* External: Join button when live */}
          {!isInternal && isLiveNow && live.meetingUrl && (
            <a href={live.meetingUrl} target="_blank" rel="noreferrer"
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white hover:brightness-110 transition-all"
              style={{ background: 'var(--k-red-fill)' }}>
              <ExternalLink size={13} />Join
            </a>
          )}

          {/* External: End session button when live */}
          {isHost && !isInternal && isLiveNow && (
            confirming === 'cancel' ? (
              <button
                onClick={() => { updateMutation.mutate({ id: live.id, data: { status: 'ended' } }); setConfirming(null) }}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white"
                style={{ background: 'var(--k-red-fill)' }}>
                <CheckCircle2 size={13} />Confirm end
              </button>
            ) : (
              <button
                onClick={() => setConfirming('cancel')}
                disabled={updateMutation.isPending}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50 hover:brightness-110 transition-all"
                style={{ background: 'var(--k-red-fill)' }}>
                {updateMutation.isPending ? <Spinner size={13} /> : <Square size={13} />}
                End session
              </button>
            )
          )}

          {/* Cancel session (scheduled only) — sets status to cancelled */}
          {isHost && isScheduled && (
            confirming === 'cancel' ? (
              /* Why — required, and students are told it (2026-10-27). */
              <span className="flex flex-wrap items-center gap-1">
                <input autoFocus value={cancelReason} onChange={e => setCancelReason(e.target.value)} maxLength={500}
                  placeholder="Why? Students will see this"
                  className="w-44 rounded-lg px-2 py-1 text-xs outline-none"
                  style={{ background: 'var(--k-card)', border: '1px solid var(--k-amber-line)', color: 'var(--k-ink)' }} />
                <select value={cancelCause} onChange={e => setCancelCause(e.target.value as CancelCause | '')} aria-label="Who caused the cancellation"
                  className="rounded-lg px-1.5 py-1 text-xs outline-none"
                  style={{ background: 'var(--k-card)', border: '1px solid var(--k-amber-line)', color: 'var(--k-ink)' }}>
                  <option value="">Who caused it?</option>
                  {CANCEL_CAUSES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                <button
                  disabled={cancelReason.trim().length < 3 || !cancelCause}
                  onClick={() => { if (!cancelCause) return; updateMutation.mutate({ id: live.id, data: { status: 'cancelled', cancelReason: cancelReason.trim(), cancelCause } }); setConfirming(null); setCancelReason(''); setCancelCause('') }}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-white disabled:opacity-40"
                  style={{ background: 'var(--k-amber-fill)' }}>Confirm cancel</button>
              </span>
            ) : (
              <button onClick={() => setConfirming('cancel')}
                className="rounded-lg px-2 py-1 text-xs font-semibold transition-colors hover:bg-k-raise"
                style={{ color: 'var(--k-mute)' }}>Cancel</button>
            )
          )}

          {/* Edit */}
          {isHost && (
            <button
              onClick={() => setEditOpen(true)}
              className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-lg transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)' }}
              title="Edit session">
              <Pencil size={11} />
            </button>
          )}

          {/* Delete */}
          {isHost && (confirming === 'delete' ? (
            <button
              onClick={() => { deleteMutation.mutate(live.id); setConfirming(null) }}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-white"
              style={{ background: 'var(--k-red-fill)' }}>
              <CheckCircle2 size={13} />Confirm
            </button>
          ) : (
            <button onClick={() => setConfirming('delete')}
              className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-lg transition-colors hover:bg-k-red-bg"
              style={{ color: 'var(--k-red)' }} aria-label="Delete session" title="Delete session">
              <Trash2 size={12} />
            </button>
          ))}

          {/* Nothing above renders for a guest academy, so say why. */}
          {!isHost && <GuestReadOnlyNote hostLabel={hostLabel} />}
        </div>
      </div>

      {/* Start error */}
      {startError && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs" style={{ color: 'var(--k-red)' }}>
          <AlertCircle size={10} />{startError}
        </p>
      )}

      {/* RTMP credentials panel (inline expand) */}
      <AnimatePresence>
        {showCreds && isInternal && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden">
            <CredentialsPanel liveId={live.id} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit modal */}
      <AnimatePresence>
        {editOpen && (
          <EditLiveClassModal
            live={live}
            onClose={() => setEditOpen(false)}
            onSuccess={() => setEditOpen(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}

/* ── Create form ──────────────────────────────────────── */
function CreateForm({
  courseId, pending, onSubmit, error,
}: {
  courseId: string
  pending:  boolean
  onSubmit: (data: {
    courseId:         string
    title:            string
    description?:     string
    scheduledStart:   string
    durationMins:     number
    sessionCapacity?: number
    type:             LiveClassType
    sectionId?:       string
    instructorId?:    string
  }) => Promise<void>
  error: string | null
}) {
  /* In-app by default, matching the New Session modal. No provider choice on
     this form, so internal means Mux (the backend's own default) — a
     broadcast that scales, so the 500 above stays right and only the type
     moves. */
  const [type,            setType]            = useState<LiveClassType>('internal')
  const [title,           setTitle]           = useState('')
  const [description,     setDescription]     = useState('')
  const [start,           setStart]           = useState('')
  const [durationMins,    setDurationMins]    = useState(60)
  const [sessionCapacity, setSessionCapacity] = useState<number | ''>(500)
  const [sectionId,       setSectionId]       = useState('')
  const [instructorId,    setInstructorId]    = useState('')

  const { data: outline } = useCourseOutline(courseId)
  const sections = outline?.sections ?? []

  /* Only this course's programme teaches it. */
  const { data: course } = useCourse(courseId)
  const { data: instructorsData } = useProgramInstructors(course?.program)
  const instructors = instructorsData?.docs ?? []

  const handle = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title || !start) return
    const iso = datetimeLocalToISO(start)
    await onSubmit({
      courseId,
      title,
      description:     description || undefined,
      scheduledStart:  iso,
      durationMins,
      sessionCapacity: sessionCapacity !== '' ? sessionCapacity : undefined,
      type,
      sectionId:       sectionId || undefined,
      instructorId:    instructorId || undefined,
    })
    setTitle(''); setDescription(''); setStart('')
    setDurationMins(60); setSessionCapacity(500); setSectionId(''); setInstructorId('')
  }

  /* colorScheme: 'dark' — see the note in EditLiveClassModal. The
     datetime-local below is unusable without it: its picker button is drawn
     dark-on-dark. */
  const inputStyle = { background: 'var(--k-card)', border: '1px solid var(--k-line)', colorScheme: 'inherit' } as const
  const selStyle   = { background: 'var(--k-card)', border: '1px solid var(--k-line)', color: 'var(--k-ink)', colorScheme: 'inherit' } as const
  const base = 'w-full rounded-xl px-3 py-2 text-sm text-k-ink outline-none placeholder:text-k-mute'

  return (
    <motion.form onSubmit={handle}
      initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden">
      <div className="rounded-2xl p-4 space-y-3"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>

        {/* Type selector */}
        <div className="flex gap-2">
          {(['external', 'internal'] as const).map(t => (
            <button key={t} type="button" onClick={() => setType(t)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-all"
              style={type === t
                ? { background: t === 'internal' ? 'var(--k-tint)' : 'var(--k-tint)',
                    color:      t === 'internal' ? 'var(--k-link)' : 'var(--k-link)',
                    border:     `1px solid ${t === 'internal' ? 'var(--k-blue-line)' : 'var(--k-blue-line)'}` }
                : { background: 'var(--k-raise)', color: 'var(--k-mute)',
                    border: '1px solid var(--k-line)' }}>
              {t === 'internal' ? <Tv2 size={11} /> : <ExternalLink size={11} />}
              {t === 'internal' ? 'In-App Stream' : 'External Link'}
            </button>
          ))}
        </div>

        {/* Internal type hint */}
        {type === 'internal' && (
          <p className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
            style={{ background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }}>
            <Tv2 size={11} />
            RTMP credentials (for OBS) are generated after saving.
          </p>
        )}

        <input value={title} onChange={e => setTitle(e.target.value)} required minLength={3} maxLength={255}
          placeholder="Session title (e.g. Week 2 Q&A)"
          className={base} style={inputStyle} />

        <input value={description} onChange={e => setDescription(e.target.value)} maxLength={2000}
          placeholder="Short description (optional)"
          className={base} style={inputStyle} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <input value={start} onChange={e => setStart(e.target.value)} type="datetime-local" required
            className={base} style={inputStyle} />
          <input value={durationMins} onChange={e => setDurationMins(Number(e.target.value))}
            type="number" min={5} max={600} step={5}
            placeholder="Duration (mins)"
            className={base} style={inputStyle} />
          <input
            value={sessionCapacity}
            onChange={e => setSessionCapacity(e.target.value === '' ? '' : Number(e.target.value))}
            type="number" min={1} max={10000} step={1}
            placeholder="Max seats"
            className={base} style={inputStyle} />
        </div>

        {/* Module (Section) */}
        {sections.length > 0 && (
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Module (optional)</label>
            <select value={sectionId} onChange={e => setSectionId(e.target.value)}
              className={base} style={{ ...selStyle }}>
              <option value="">No specific module</option>
              {sections.map(s => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
          </div>
        )}

        {/* THE LINK IS THE SERVER'S TO MINT.
            This was a REQUIRED url field, and liveCreateSchema does not name
            meetingUrl — validate() strips what a schema does not name — so
            whatever was typed here was dropped on the way in and the session
            came back with a Google Meet link the admin had never seen. The
            field could not be left blank and could not be honoured: the one
            combination that is purely an obstacle.
            Changing it on an existing session still works; that is the Edit
            modal, where the update schema does name it. */}
        {type === 'external' && (
          <p className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
            style={{ background: 'var(--k-raise)', border: '1px solid var(--k-line)',
                     color: 'var(--k-mute)' }}>
            <LinkIcon size={11} />
            A Google Meet link is created for this session automatically.
          </p>
        )}

        {/* Instructor */}
        <div>
          <label className="mb-1 block text-[13px] font-semibold"
            style={{ color: 'var(--k-ink2)' }}>Instructor</label>
          <select value={instructorId} onChange={e => setInstructorId(e.target.value)}
            className={base} style={{ ...selStyle }}>
            <option value="">Default (you)</option>
            {instructors.map(i => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
        </div>

        {error && (
          <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--k-red)' }}>
            <AlertCircle size={11} />{error}
          </p>
        )}

        <div className="flex justify-end">
          <button type="submit" disabled={pending}
            className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
            style={{ background: 'var(--k-blue)' }}>
            {pending
              ? <><Spinner size={11} />Scheduling…</>
              : <>Schedule session</>}
          </button>
        </div>
      </div>
    </motion.form>
  )
}

/* ── Section ──────────────────────────────────────────── */
interface Props { courseId: string }

const STATUS_FILTERS = [
  { key: 'all',       label: 'All' },
  { key: 'live',      label: 'Live' },
  { key: 'scheduled', label: 'Upcoming' },
  { key: 'ended',     label: 'Ended' },
  { key: 'cancelled', label: 'Cancelled' },
] as const

const PAGE_SIZE = 8

export function LiveClassesSection({ courseId }: Props) {
  const { data: items, isLoading }   = useLiveClassesForCourse(courseId)
  const createMutation               = useCreateLiveClass()
  const [showForm, setShowForm]      = useState(false)
  const [error,    setError]         = useState<string | null>(null)
  /* In the address bar (lib/useQueryState.ts), prefixed so they never clash with the page's own keys. */
  const [search]                     = useQueryState('lq', '', { history: 'replace' })
  const [statusFilter]               = useQueryState<typeof STATUS_FILTERS[number]['key']>('lstatus', 'all')
  const [page,     setPage]          = useQueryState('lpage', 1)

  const filtered = useMemo(() => {
    let list = items ?? []
    if (statusFilter !== 'all') list = list.filter(l => l.status === statusFilter)
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter(l => l.title.toLowerCase().includes(q))
    }
    return list
  }, [items, statusFilter, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage   = Math.min(page, totalPages)
  const paged      = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const upcoming = paged.filter(l => l.status === 'scheduled' || l.status === 'live')
  const past     = paged.filter(l => l.status === 'ended' || l.status === 'cancelled')

  const handleSearchChange = (v: string) => setQueryParams({ lq: v, lpage: null }, 'replace')
  const handleStatusChange = (v: typeof STATUS_FILTERS[number]['key']) => setQueryParams({ lstatus: v === 'all' ? null : v, lpage: null })

  return (
    <section className="mt-6 rounded-2xl p-5 space-y-4"
      style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>

      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Video size={14} style={{ color: 'var(--k-link)' }} />
          <h3 className="text-base font-bold text-k-ink" style={{ }}>
            Live classes
          </h3>
          {items && (
            <span className="rounded-md px-1.5 py-0.5 text-xs font-bold"
              style={{ background: 'var(--k-tint)', color: 'var(--k-link)' }}>
              {items.length}
            </span>
          )}
        </div>
        <button onClick={() => { setShowForm(v => !v); setError(null) }}
          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-k-ink"
          style={{ background: showForm ? 'var(--k-raise)' : 'var(--k-blue)' , color: showForm ? undefined : '#fff' }}>
          {showForm ? <><X size={12} />Cancel</> : <><Plus size={12} />New session</>}
        </button>
      </div>

      {/* Search + status filter */}
      {(items?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[160px]">
            <Search size={11} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--k-mute)' }} />
            <input
              value={search}
              onChange={e => handleSearchChange(e.target.value)}
              placeholder="Search sessions…"
              className="w-full rounded-xl py-1.5 pl-7 pr-7 text-xs text-k-ink outline-none placeholder:text-k-mute"
              style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
            />
            {search && (
              <button onClick={() => handleSearchChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 transition-opacity hover:opacity-70"
                style={{ color: 'var(--k-mute)' }}>
                <X size={11} />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {STATUS_FILTERS.map(f => (
              <button key={f.key} onClick={() => handleStatusChange(f.key)}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold transition-all"
                style={statusFilter === f.key
                  ? { background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }
                  : { background: 'var(--k-raise)', color: 'var(--k-mute)', border: '1px solid var(--k-line)' }}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <AnimatePresence>
        {showForm && (
          <CreateForm
            courseId={courseId}
            pending={createMutation.isPending}
            error={error}
            onSubmit={async (data) => {
              setError(null)
              try {
                await createMutation.mutateAsync(data)
                setShowForm(false)
              } catch (err: any) {
                setError(
                  err?.response?.data?.error?.message
                  ?? err?.response?.data?.error?.details?.[0]?.message
                  ?? 'Could not schedule the session.'
                )
              }
            }} />
        )}
      </AnimatePresence>

      {isLoading && (
        <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--k-mute)' }}>
          <Spinner size={12} />Loading…
        </div>
      )}

      {!isLoading && filtered.length === 0 && !showForm && (
        <p className="text-xs" style={{ color: 'var(--k-mute)' }}>
          {search || statusFilter !== 'all'
            ? 'No sessions match your filters.'
            : <>No live classes scheduled yet. Click <span className="text-k-ink font-semibold">New session</span> to add one.</>}
        </p>
      )}

      {upcoming.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] font-semibold"
            style={{ color: 'var(--k-ink2)' }}>Upcoming & Live</p>
          <div className="space-y-2">
            {upcoming.map(l => <LiveRow key={l.id} live={l} courseId={courseId} />)}
          </div>
        </div>
      )}

      {past.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] font-semibold"
            style={{ color: 'var(--k-ink2)' }}>Past & Cancelled</p>
          <div className="space-y-2">
            {past.map(l => <LiveRow key={l.id} live={l} courseId={courseId} />)}
          </div>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1">
          <span className="text-xs" style={{ color: 'var(--k-mute)' }}>
            {filtered.length} session{filtered.length !== 1 ? 's' : ''} · page {safePage} of {totalPages}
          </span>
          <div className="flex gap-1">
            <button
              disabled={safePage <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-lg transition-colors disabled:opacity-30 hover:bg-k-raise"
              style={{ color: 'var(--k-ink2)' }}>
              <ChevronLeft size={13} />
            </button>
            <button
              disabled={safePage >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-lg transition-colors disabled:opacity-30 hover:bg-k-raise"
              style={{ color: 'var(--k-ink2)' }}>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
