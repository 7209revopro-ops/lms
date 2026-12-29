'use client'

import { useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { PodBadge } from '@/components/live-classes/PodBadge'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ChevronLeft, ChevronRight, Calendar, Clock, Users,
  Plus, X, Radio, ExternalLink,
  AlertCircle, Monitor, Pencil, Video,
  Building2, MapPin,
} from 'lucide-react'
import { useAllLiveClasses, gridClassWindow, useAcademySchedule, useCreateLiveClass, type LiveClass, type LiveClassType } from '@/lib/api/liveClasses'
import { useCourses } from '@/lib/api/courses'
import { useCourseOutline } from '@/lib/api/outline'
import { useProgramInstructors, useDropInstructorOutside } from '@/lib/api/users'
import { useCurrentUser } from '@/lib/api/user'
import { datetimeLocalToISO, zoneOf, foreignZoneTag } from '@/lib/timezone'
import { EditLiveClassModal } from '@/components/live-classes/EditLiveClassModal'
/* CROSS-ACADEMY: this page offered Edit and Go Live on every row, including a
   class the OTHER academy hosts and merely shares with this one. Both routes
   answer 404 to a guest academy — ownership decides who may move, start or
   cancel a session — so the buttons were two clicks to an error with no clue
   why. The list and card views on the sibling page already gate on isHost and
   show the guest a line naming the owner instead; this is the same rule and
   the same components, so the three screens finally say one thing. */
import { useAcademyView, SharedAcademiesChip, GuestReadOnlyNote } from '@/components/live-classes/CrossAcademy'
import { CreateOfflineClassModal } from '@/components/live-classes/CreateOfflineClassModal'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import { IN_APP_COLOR, MEET_COLOR } from '@/lib/liveClassTheme'
import { categoryScopeOf } from '@/lib/programScope'
import { CLASS_LANGUAGES, withFlagAndNative } from '@/lib/languages'
import { BackLink } from '@/components/courses/LinkButton'
import { KButton, KIconButton, KPageHeader, KSegment, KSelect, KStatus } from '@/components/kit'
import { useBackdropClose } from '@/hooks/useBackdropClose'

/* ── Helpers ─────────────────────────────────────────── */
function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth()    === b.getMonth()    &&
    a.getDate()     === b.getDate()
}

function isoLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function statusColor(s: LiveClass['status']): { bg: string; border: string; text: string; dot: string } {
  switch (s) {
    case 'live':      return { bg: 'var(--k-red-bg)',   border: 'var(--k-red-line)',   text: 'var(--k-red)',               dot: 'var(--k-red)' }
    case 'ended':     return { bg: 'var(--k-green-bg)',   border: 'var(--k-green-line)',   text: 'var(--k-green)',               dot: 'var(--k-green)' }
    case 'cancelled': return { bg: 'var(--k-raise)', border: 'var(--k-line)', text: 'var(--k-mute)', dot: 'var(--k-mute)' }
    default:          return { bg: 'var(--k-tint)',  border: 'var(--k-blue-line)',  text: 'var(--k-link)',               dot: 'var(--k-link)' }
  }
}

/* ── Slot draft ──────────────────────────────────────── */
interface SlotDraft {
  dayIndex: number   // always 0 in monthly view (weekDays is a 1-element array)
  dateISO:  string   // YYYY-MM-DDTHH:MM local
}

/* ── Event detail popover ──────────────────────────── */
function EventPopover({
  live, onClose, onEdit, readOnly = false,
}: {
  live:    LiveClass
  onClose: () => void
  onEdit:  (l: LiveClass) => void
  /* Another mentor's class, from Timetable → All mentors: details only — no
     Go Live, Edit or course link (the server sends no links for it either). */
  readOnly?: boolean
}) {
  const backdrop = useBackdropClose(onClose)
  const router = useRouter()
  const colors = statusColor(live.status)
  const start  = new Date(live.scheduledStart)
  /* Ownership, not visibility: a guest academy SEES this class and cannot move
     it. Resolved here so the buttons below and the chip above agree. */
  const { isHost, hostLabel } = useAcademyView(live)

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="k-sheet fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      style={{ background: 'rgba(0,0,0,0.55)' }}
      {...backdrop}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 4 }}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl p-5 shadow-2xl"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: colors.dot }} />
            <span className="rounded-md px-1.5 py-0.5 text-xs font-bold"
              style={{ background: colors.bg, color: colors.text, border: `1px solid ${colors.border}` }}>
              {live.status}
            </span>
            {(live as any).isOnline === false ? (
              <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold"
                style={{ background: 'var(--k-green-bg)', color: 'var(--k-green)' }}>
                <Building2 size={9} />Offline
              </span>
            ) : (
              <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold"
                style={{ background: 'var(--k-tint)', color: 'var(--k-link)' }}>
                {live.type === 'internal' ? 'In-App' : 'External'}
              </span>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            className="rounded-lg !text-k-mute hover:!bg-k-raise"
          >
            <X size={14} />
          </Button>
        </div>

        <h3 className="text-base font-bold text-k-ink" style={{ }}>
          {live.title}
        </h3>
        {live.course && (
          <p className="mt-0.5 text-xs" style={{ color: 'var(--k-mute)' }}>
            {live.course.title}
          </p>
        )}

        <div className="mt-3 space-y-1.5 text-xs" style={{ color: 'var(--k-mute)' }}>
          <p className="flex items-center gap-2">
            <Calendar size={11} style={{ color: 'var(--k-link)' }} />
            {start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: zoneOf(live.organizationSlug) })}
          </p>
          <p className="flex items-center gap-2">
            <Clock size={11} style={{ color: 'var(--k-link)' }} />
            {start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zoneOf(live.organizationSlug) })}{foreignZoneTag(live.organizationSlug) && ' ' + foreignZoneTag(live.organizationSlug)} · {live.durationMins}m
          </p>
          {live.viewerCount > 0 && (
            <p className="flex items-center gap-2">
              <Users size={11} style={{ color: 'var(--k-link)' }} />{live.viewerCount.toLocaleString()} viewers
            </p>
          )}
          {(live as any).isOnline === false && (live as any).location && (
            <p className="flex items-center gap-2" style={{ color: 'var(--k-green)' }}>
              <MapPin size={11} style={{ color: 'var(--k-green)' }} />
              {(live as any).location}{(live as any).room ? ` · ${(live as any).room}` : ''}
            </p>
          )}
          {/* Its HRMS meeting pod (2026-10-18). */}
          {live.pod && <p className="flex items-center gap-2"><PodBadge pod={live.pod} /></p>}
        </div>

        {readOnly && (
          <div className="mt-1.5 space-y-1.5 text-xs" style={{ color: 'var(--k-mute)' }}>
            {live.instructor?.name && <p className="flex items-center gap-2"><Users size={11} style={{ color: 'var(--k-link)' }} />{live.instructor.name}</p>}
            <p className="flex items-center gap-2"><Users size={11} style={{ color: 'var(--k-link)' }} />{live.bookedCount ?? 0} of {live.sessionCapacity ?? 0} booked</p>
          </div>
        )}

        <SharedAcademiesChip live={live} />

        {readOnly ? (
          <p className="mt-4 rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
            Another mentor's class, view only.
          </p>
        ) : <div className="mt-4 flex flex-wrap gap-2">
          {isHost && live.type === 'internal' && (live.status === 'scheduled' || live.status === 'live') && (
            <Button
              variant={live.status === 'live' ? 'destructive' : 'default'}
              size="sm"
              onClick={() => { router.push(`/live-classes/${live.id}/monitor`); onClose() }}
              className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
            >
              {live.status === 'live' ? <Radio size={11} /> : <Monitor size={11} />}
              {live.status === 'live' ? 'Monitor' : 'Go Live'}
            </Button>
          )}
          {isHost ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => { onEdit(live); onClose() }}
              className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold !border-k-line !bg-transparent !text-k-ink2 hover:!bg-k-raise"
            >
              <Pencil size={11} />Edit
            </Button>
          ) : (
            <GuestReadOnlyNote hostLabel={hostLabel} />
          )}
          {live.course?.id && (
            <Link
              href={`/courses/${live.course.id}/edit`}
              onClick={onClose}
              className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)', border: '1px solid var(--k-line)' }}>
              <ExternalLink size={11} />Course
            </Link>
          )}
        </div>}
      </motion.div>
    </motion.div>
  )
}

/* ── Every class on one day ──────────────────────────
   A cell shows three chips; "+N more" was plain text with no handler, so on a
   busy day (thirty-odd imported classes) everything past the third could not
   be opened from this screen at all. This lists the whole day in time order,
   and a row opens the same detail popover a chip does. It sits UNDER that
   popover (z-40 vs z-50), so closing a class lands back on the list. */
function DayListModal({
  day, sessions, onPick, onClose,
}: {
  day:      Date
  sessions: LiveClass[]
  onPick:   (l: LiveClass) => void
  onClose:  () => void
}) {
  const backdrop = useBackdropClose(onClose)
  const sorted = [...sessions].sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime())

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="k-sheet fixed inset-0 z-40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      style={{ background: 'rgba(0,0,0,0.55)' }}
      {...backdrop}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 4 }}
        onClick={e => e.stopPropagation()}
        className="flex w-full max-w-md flex-col rounded-2xl shadow-2xl"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', maxHeight: '80vh' }}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3"
          style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div>
            <h3 className="text-base font-bold text-k-ink" style={{ }}>
              {day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--k-mute)' }}>
              {sorted.length} {sorted.length === 1 ? 'class' : 'classes'}
            </p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close"
            className="rounded-lg !text-k-mute hover:!bg-k-raise">
            <X size={14} />
          </Button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          {sorted.map(s => {
            const colors    = statusColor(s.status)
            const isOffline = (s as any).isOnline === false
            return (
              <button key={s.id} type="button" onClick={() => onPick(s)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-k-raise">
                <span className="w-16 flex-shrink-0 text-xs font-semibold" style={{ color: colors.text }}>
                  {new Date(s.scheduledStart).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zoneOf(s.organizationSlug) })}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 truncate text-sm font-semibold text-k-ink">
                    {isOffline && <Building2 size={11} className="flex-shrink-0" style={{ color: 'var(--k-green)' }} />}
                    {s.title}
                  </span>
                  <span className="block truncate text-xs" style={{ color: 'var(--k-mute)' }}>
                    {[s.instructor?.name, s.course?.title].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: colors.dot }} title={s.status} />
              </button>
            )
          })}
        </div>
      </motion.div>
    </motion.div>
  )
}

/* ── Quick create modal ────────────────────────────── */
function QuickCreateModal({
  draft, weekDays, onClose, onSuccess, categoryProgram,
}: {
  draft:            SlotDraft
  weekDays:         Date[]
  onClose:          () => void
  onSuccess:        () => void
  categoryProgram?: string
}) {
  const backdrop = useBackdropClose(onClose)
  const { data: coursesData, isLoading: cLoading } = useCourses({ per_page: 200, programs: 'exclude', ...(categoryProgram ? { program: categoryProgram } : {}) })
  const createMutation = useCreateLiveClass()

  const courses     = coursesData?.docs     ?? []

  const [courseId,        setCourseId]        = useState('')
  /* Only the chosen course's programme teaches it. */
  const courseProgram    = courses.find(c => c.id === courseId)?.program
  const instructorsQuery = useProgramInstructors(courseProgram)
  const instructors      = instructorsQuery.data?.docs ?? []
  const [sectionId,       setSectionId]       = useState('')
  const [title,           setTitle]           = useState('')
  const [start,           setStart]           = useState(draft.dateISO)
  const [durationMins,    setDurationMins]    = useState(60)
  const [sessionCapacity, setSessionCapacity] = useState<number | ''>(500)
  /* In-app by default, matching the New Session modal. No provider choice on
     this form, so internal means Mux (the backend's own default) — a
     broadcast that scales, so the 500 above stays right and only the type
     moves. */
  const [type,            setType]            = useState<LiveClassType>('internal')
  const [instructorId,    setInstructorId]    = useState('')
  const [language,        setLanguage]        = useState('English')
  const [error,           setError]           = useState<string | null>(null)
  useDropInstructorOutside(instructorsQuery.isSuccess ? instructors : undefined, instructorId, setInstructorId)

  const { data: outline } = useCourseOutline(courseId)
  const sections = outline?.sections ?? []
  const base     = 'w-full rounded-xl px-3 py-2 text-sm text-k-ink outline-none placeholder:text-k-mute'
  /* colorScheme: 'dark' — without it the native datetime-local's picker
     glyph renders as a near-black icon on a near-black field, and its
     dropdown calendar opens as a white sheet inside the dark modal. */
  const iStyle   = { background: 'var(--k-card)', border: '1px solid var(--k-line)', colorScheme: 'inherit' } as const
  const selStyle = { background: 'var(--k-card)', border: '1px solid var(--k-line)', color: 'var(--k-ink)', colorScheme: 'inherit' } as const

  const handle = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!courseId) { setError('Select a course'); return }
    if (!title.trim()) { setError('Enter a title'); return }
    setError(null)
    try {
      await createMutation.mutateAsync({
        courseId,
        title:           title.trim(),
        scheduledStart:  datetimeLocalToISO(start),
        durationMins,
        sessionCapacity: sessionCapacity !== '' ? sessionCapacity : undefined,
        type,
        sectionId:       sectionId || undefined,
        instructorId:    instructorId || undefined,
        language,
      })
      onSuccess()
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message
        ?? err?.response?.data?.error?.details?.[0]?.message
        ?? 'Failed to schedule session.',
      )
    }
  }

  const day      = weekDays[draft.dayIndex]
  const dayLabel = day
    ? day.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
    : ''

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="k-sheet fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      style={{ background: 'rgba(0,0,0,0.65)' }}
      {...backdrop}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md overflow-y-auto rounded-2xl p-6 shadow-2xl"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', maxHeight: '90vh' }}
      >
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-k-ink" style={{ }}>
              Schedule a session
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--k-mute)' }}>{dayLabel}</p>
          </div>
          <button onClick={onClose}
            className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-xl transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-mute)' }}>
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handle} className="space-y-3">
          {/* Course */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Course</label>
            {cLoading ? (
              <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs"
                style={{ ...iStyle, color: 'var(--k-mute)' }}>
                <Spinner size={11} />Loading courses…
              </div>
            ) : (
              <select value={courseId}
                onChange={e => { setCourseId(e.target.value); setSectionId('') }}
                required className={`${base} cursor-pointer`} style={selStyle}>
                <option value="">Select a course…</option>
                {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            )}
          </div>

          {/* Module */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Module (optional)</label>
            <select value={sectionId} onChange={e => setSectionId(e.target.value)}
              className={`${base} cursor-pointer`} style={selStyle}>
              <option value="">No specific module</option>
              {sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </div>

          {/* Title */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Session title</label>
            <input value={title} onChange={e => setTitle(e.target.value)}
              required minLength={3} maxLength={255} placeholder="e.g. Week 3 Q&A"
              className={base} style={iStyle} />
          </div>

          {/* Start · Duration · Seats */}
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="mb-1 block text-[13px] font-semibold"
                style={{ color: 'var(--k-ink2)' }}>Start time</label>
              <input type="datetime-local" value={start} onChange={e => setStart(e.target.value)}
                required className={base} style={iStyle} />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-semibold"
                style={{ color: 'var(--k-ink2)' }}>Duration (mins)</label>
              <input type="number" min={5} max={600} step={5}
                value={durationMins} onChange={e => setDurationMins(Number(e.target.value))}
                className={base} style={iStyle} />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-semibold"
                style={{ color: 'var(--k-ink2)' }}>Max seats</label>
              <input type="number" min={1} max={10000} step={1}
                value={sessionCapacity}
                onChange={e => setSessionCapacity(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="1000" className={base} style={iStyle} />
            </div>
          </div>

          {/* Type */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Type</label>
            <div className="flex gap-2">
              {/* Same accents as the New Session modal — green is in-app,
                  amber is the external link. This form has no engine picker,
                  so its order and default are deliberately left alone. */}
              <button type="button" onClick={() => setType('external')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-all"
                style={type === 'external'
                  ? { background: `color-mix(in srgb, ${MEET_COLOR} 18%, transparent)`, color: MEET_COLOR, border: `1px solid color-mix(in srgb, ${MEET_COLOR} 35%, transparent)` }
                  : { background: 'var(--k-raise)', color: 'var(--k-mute)', border: '1px solid var(--k-line)' }}>
                <Video size={11} />Google Meet
              </button>
              <button type="button" onClick={() => setType('internal')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-all"
                style={type === 'internal'
                  ? { background: `color-mix(in srgb, ${IN_APP_COLOR} 18%, transparent)`, color: IN_APP_COLOR, border: `1px solid color-mix(in srgb, ${IN_APP_COLOR} 35%, transparent)` }
                  : { background: 'var(--k-raise)', color: 'var(--k-mute)', border: '1px solid var(--k-line)' }}>
                <Radio size={11} />In-App Stream
              </button>
            </div>
            {type === 'external' && (
              <p className="mt-1.5 flex items-center gap-1 text-xs" style={{ color: `color-mix(in srgb, ${MEET_COLOR} 70%, transparent)` }}>
                <span className="h-1.5 w-1.5 rounded-full inline-block" style={{ background: MEET_COLOR }} />
                Google Meet link will be auto-generated
              </p>
            )}
          </div>

          {/* Instructor */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Instructor</label>
            <select value={instructorId} onChange={e => setInstructorId(e.target.value)}
              className={`${base} cursor-pointer`} style={selStyle}>
              <option value="">
                {courseProgram && instructorsQuery.isSuccess && instructors.length === 0
                  ? 'No instructors in this programme, default (you)' : 'Default (you)'}
              </option>
              {instructors.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </div>

          {/* Language */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Language</label>
            <select value={language} onChange={e => setLanguage(e.target.value)}
              className={base} style={selStyle}>
              {CLASS_LANGUAGES.map(l => (
                <option key={l.value} value={l.value}>{withFlagAndNative(l)}</option>
              ))}
            </select>
          </div>

          {error && (
            <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--k-red)' }}>
              <AlertCircle size={11} />{error}
            </p>
          )}

          <button type="submit" disabled={createMutation.isPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold text-white disabled:opacity-60 transition-all hover:brightness-110"
            style={{ background: 'var(--k-blue)' }}>
            {createMutation.isPending
              ? <><Spinner size={14} />Scheduling…</>
              : <><Plus size={14} />Schedule a session</>}
          </button>
        </form>
      </motion.div>
    </motion.div>
  )
}

/* ── Page ─────────────────────────────────────────── */
export default function TimetablePage() {
  const today = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }, [])

  const [monthDate,  setMonthDate]  = useState<Date>(() => {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d
  })
  const [selected,          setSelected]          = useState<LiveClass | null>(null)
  const [dayList,           setDayList]           = useState<Date | null>(null)
  const [draft,             setDraft]             = useState<SlotDraft | null>(null)
  const [draftDay,          setDraftDay]          = useState<Date | null>(null)
  const [editTarget,        setEditTarget]        = useState<LiveClass | null>(null)
  const [offlineCreateOpen, setOfflineCreateOpen] = useState(false)

  const { data: me } = useCurrentUser()
  const categoryProgram = categoryScopeOf(me)

  const year  = monthDate.getFullYear()
  const month = monthDate.getMonth()

  /* Sunday-anchored grid start */
  const gridStart = useMemo(() => {
    const first = new Date(year, month, 1)
    const dow   = first.getDay()                 // 0 = Sun
    const d     = new Date(first)
    d.setDate(first.getDate() - dow)
    return d
  }, [year, month])

  /* 42 cells = 6 weeks, layout never shifts */
  const calDays = useMemo(() =>
    Array.from({ length: 42 }, (_, i) => {
      const d = new Date(gridStart); d.setDate(gridStart.getDate() + i); return d
    })
  , [gridStart])

  const weeks = useMemo(() =>
    Array.from({ length: 6 }, (_, wi) => calDays.slice(wi * 7, wi * 7 + 7))
  , [calDays])

  /* Only the 6 weeks on screen — an unwindowed list stops at the server's
     cap, farthest date first, and dropped this week once November 2026 passed
     1,000 upcoming classes. */
  const classWindow = useMemo(() => gridClassWindow(gridStart), [gridStart])
  const { data: allClasses, isLoading: ownLoading } = useAllLiveClasses('all', classWindow)

  /* A mentor's own list is just their classes; "All mentors" swaps in the
     academy's whole timetable, read-only (GET /admin/live-classes/academy-schedule).
     Their own classes in it open with the full popover, from their own list. */
  const isMentor = me?.role === 'instructor'
  const [view, setView] = useState<'mine' | 'all'>('mine')
  const [mentorFilter, setMentorFilter] = useState('')
  const showAll = isMentor && view === 'all'
  const academy = useAcademySchedule(showAll)
  const isLoading = ownLoading || (showAll && academy.isLoading)
  const academyMentors = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of academy.data ?? []) if (c.instructor?.id) m.set(c.instructor.id, c.instructor.name)
    return [...m].sort((a, b) => a[1].localeCompare(b[1]))
  }, [academy.data])
  const classes = useMemo(() => showAll
    ? (academy.data ?? []).filter(c => !mentorFilter || c.instructor?.id === mentorFilter || c.instructorId === mentorFilter)
    : (allClasses ?? [])
  , [showAll, academy.data, allClasses, mentorFilter])
  /* The full row for one of the caller's own classes; null → another mentor's (view only). */
  const ownRow = (l: LiveClass) => (allClasses ?? []).find(c => c.id === l.id) ?? null

  const getSessionsForDay = (day: Date) =>
    classes.filter(l => sameDay(new Date(l.scheduledStart), day))

  const liveNowCount = classes.filter(l => l.status === 'live').length

  /* Same integers the grid is built from, not a formatted Date — see the note
     in ../page.tsx. Formatting renders in the zone Intl resolves while
     getMonth() uses the runtime's local zone, and when those differ the header
     names a different month than the cells below it. */
  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]
  const monthLabel    = `${MONTH_NAMES[month]} ${year}`
  const isThisMonth   = monthDate.getFullYear() === today.getFullYear() && monthDate.getMonth() === today.getMonth()

  const DAY_ABBRS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const MAX_CHIPS = 3
  const BORDER    = '1px solid var(--k-line)'

  const chipStyle = (status: LiveClass['status']) => {
    const c = statusColor(status)
    return { bg: c.bg, color: c.text, border: c.border }
  }

  const handleDayClick = (day: Date) => {
    const d = new Date(day); d.setHours(9, 0, 0, 0)
    setDraftDay(day)
    setDraft({ dayIndex: 0, dateISO: isoLocal(d) })
    setSelected(null)
    setEditTarget(null)
  }

  const prevMonth = () => setMonthDate(d => { const n = new Date(d); n.setMonth(n.getMonth() - 1); return n })
  const nextMonth = () => setMonthDate(d => { const n = new Date(d); n.setMonth(n.getMonth() + 1); return n })
  const goToToday = () => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); setMonthDate(d) }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid gap-1">
        <BackLink href="/live-classes">Live classes</BackLink>
        <KPageHeader title="Live timetable" note="Click a day to schedule an online session, or a class for its details."><span className="flex flex-wrap items-center gap-2.5 max-sm:w-full">
          {liveNowCount > 0 && <KStatus tone="red">{liveNowCount} live now</KStatus>}
          <KButton icon={<Building2 size={16} />} onClick={() => setOfflineCreateOpen(true)}>Offline class</KButton>
      </span></KPageHeader>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <KIconButton label="Previous month" onClick={prevMonth}><ChevronLeft size={16} /></KIconButton>
        <KButton onClick={goToToday} disabled={isThisMonth}>Today</KButton>
        <KIconButton label="Next month" onClick={nextMonth}><ChevronRight size={16} /></KIconButton>
        <h2 className="text-lg font-bold">{monthLabel}</h2>
        <span className="flex-1 max-sm:hidden" />
        {isMentor && <KSegment label="Whose classes" value={view} onChange={setView} options={[['mine', 'My classes'], ['all', 'All mentors']]} />}
        {showAll && <KSelect aria-label="Mentor" value={mentorFilter} onChange={e => setMentorFilter(e.target.value)} className="w-auto max-w-[220px]">
          <option value="">All mentors</option>{academyMentors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </KSelect>}
      </div>

      {/* ── Monthly Grid ── */}
      <div className="overflow-auto rounded-[14px] border border-k-line bg-k-card lg:max-h-[calc(100dvh-270px-var(--dock,0px))]"><div className="min-w-[760px]">

        {/* Day-of-week header (sticky) */}
        <div className="sticky top-0 z-10 grid grid-cols-7 flex-shrink-0"
          style={{ background: 'var(--k-card)', borderBottom: BORDER }}>
          {DAY_ABBRS.map((d, i) => (
            <div key={d}
              className="py-3 text-center text-xs font-bold"
              style={{
                color:       'var(--k-mute)',
                borderRight: i < 6 ? BORDER : 'none',
              }}>
              {d}
            </div>
          ))}
        </div>

        {/* Week rows */}
        {weeks.map((week, wi) => (
          <div key={wi} className="grid grid-cols-7"
            style={{ borderBottom: wi < 5 ? BORDER : 'none' }}>
            {week.map((day, di) => {
              const inMonth  = day.getMonth() === month
              const isToday  = sameDay(day, today)
              const sessions = getSessionsForDay(day)
              const overflow = sessions.length - MAX_CHIPS

              return (
                <div
                  key={di}
                  onClick={() => handleDayClick(day)}
                  className="cursor-pointer transition-colors hover:bg-k-raise"
                  style={{
                    borderRight: di < 6 ? BORDER : 'none',
                    minHeight:   120,
                    background:  isToday ? 'var(--k-tint)' : 'transparent',
                    opacity:     inMonth ? 1 : 0.55,
                  }}>

                  {/* Day number */}
                  <div className="px-3 pt-2.5 pb-1.5">
                    <span
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold leading-none"
                      style={isToday
                        ? { background: 'var(--k-blue)', color: '#fff' }
                        : { color: inMonth ? 'var(--k-ink2)' : 'var(--k-mute)' }}>
                      {day.getDate()}
                    </span>
                  </div>

                  {/* Session chips */}
                  <div className="space-y-0.5 px-1.5 pb-2" onClick={e => e.stopPropagation()}>
                    {isLoading && inMonth && (
                      <div className="h-5 animate-pulse rounded-md"
                        style={{ background: 'var(--k-raise)' }} />
                    )}
                    {!isLoading && sessions.slice(0, MAX_CHIPS).map(s => {
                      const isOffline = (s as any).isOnline === false
                      const c = isOffline
                        ? { bg: 'var(--k-green-bg)', border: 'var(--k-green-line)', color: 'var(--k-green)' }
                        : chipStyle(s.status)
                      return (
                        <Button
                          key={s.id}
                          variant="ghost"
                          onClick={() => { setSelected(s); setDraft(null); setEditTarget(null) }}
                          className="w-full text-left rounded-md px-2 py-1 h-auto transition-all"
                          style={{ background: c.bg, border: `1px solid ${c.border}` }}
                        >
                          <p className="flex items-center gap-1 truncate text-xs font-semibold leading-tight"
                            style={{ color: c.color }}>
                            {isOffline && <Building2 size={8} className="flex-shrink-0" />}
                            <span className="truncate">{new Date(s.scheduledStart).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zoneOf(s.organizationSlug) })} {s.title}</span>
                          </p>
                        </Button>
                      )
                    })}
                    {overflow > 0 && (
                      <button type="button" onClick={() => setDayList(day)}
                        className="w-full rounded-md px-2 py-0.5 text-left text-xs font-semibold transition-colors hover:bg-k-raise"
                        style={{ color: 'var(--k-mute)' }}>
                        +{overflow} more
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div></div>

      {/* ── Modals ── */}
      <AnimatePresence>
        {dayList && (
          <DayListModal
            key="day"
            day={dayList}
            sessions={getSessionsForDay(dayList)}
            onPick={s => setSelected(s)}
            onClose={() => setDayList(null)}
          />
        )}
        {selected && (
          <EventPopover
            key="popover"
            live={selected.readOnly ? (ownRow(selected) ?? selected) : selected}
            readOnly={!!selected.readOnly && !ownRow(selected)}
            onClose={() => setSelected(null)}
            onEdit={l => { setSelected(null); setEditTarget(l) }}
          />
        )}
        {draft && draftDay && (
          <QuickCreateModal
            key="create"
            draft={draft}
            weekDays={[draftDay]}
            onClose={() => { setDraft(null); setDraftDay(null) }}
            onSuccess={() => { setDraft(null); setDraftDay(null) }}
            categoryProgram={categoryProgram}
          />
        )}
        {editTarget && (
          <EditLiveClassModal
            key="edit"
            live={editTarget}
            onClose={() => setEditTarget(null)}
            onSuccess={() => setEditTarget(null)}
          />
        )}
        {offlineCreateOpen && (
          <CreateOfflineClassModal
            key="offline-create"
            onClose={() => setOfflineCreateOpen(false)}
            onSuccess={() => setOfflineCreateOpen(false)}
            categoryProgram={categoryProgram}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
