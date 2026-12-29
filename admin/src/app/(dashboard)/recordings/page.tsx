'use client'

import { isProgramCourse } from '@/lib/api/courses'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useQueryState } from '@/lib/useQueryState'
import { useToast } from '@/store/ui.store'
import { ExternalLink, Film, Play, RefreshCw } from 'lucide-react'
import { useRecordingPlayback, useRecordingFilterChoices, useRefreshRecordings, recordingKeys, type RecordingRow } from '@/lib/api/recordings'
import { useCurrentUser } from '@/lib/api/user'
import { useSettled } from '@/hooks/useSettled'
import { getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'
import { KFilters, DataGrid, KButton, KDialog, KEmpty, KInput, KNotice, KPageHeader, KSearch, KSelect, useServerRows, type GridColumn } from '@/components/kit'

/* ── Class recordings ────────────────────────────────────
   Every interactive class is recorded from the moment the first person walks
   in — the meeting platform starts a room-composite egress on the first real
   participant and there is no control, anywhere, to turn it off.

   What this screen shows is a LIST OF IDS, never URLs. A playback link is
   minted on demand, expires, and is audited, so a link that escapes into an
   inbox or a screenshot stops working, and "who watched this class" stays an
   answerable question. That is why Watch is a button and not an anchor. */

function fmtDuration(secs: number | null, fallbackMins: number): string {
  if (secs == null) return `~${fallbackMins}m scheduled`
  const h = Math.floor(secs / 3600)
  const m = Math.round((secs % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

function fmtWhen(iso: string | null, fallback: string): string {
  const d = new Date(iso ?? fallback)
  return d.toLocaleString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

/* ── Player ─────────────────────────────────────────── */
function Player({ row, url, onClose }: { row: RecordingRow; url: string; onClose: () => void }) {
  return (
    <KDialog open onClose={onClose} title={row.title}
      footer={<a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-k-link hover:underline"><ExternalLink size={15} aria-hidden />Open in a new tab</a>}>
      <p className="mb-3 text-k-mute">{row.course?.title ?? 'No course'}, {fmtWhen(row.endedAt, row.scheduledStart)}</p>
      <video src={url} controls autoPlay className="max-h-[60dvh] w-full rounded-[10px] bg-black" />
      <p className="mt-3 text-[13px] text-k-mute">This link is temporary and expires. Reopen it from here rather than sharing it.</p>
    </KDialog>
  )
}


export default function RecordingsPage() {
  const { data: me } = useCurrentUser()
  /* Search in the address bar (lib/useQueryState.ts). */
  const [search, setSearch]   = useQueryState('q', '', { history: 'replace' })
  /* The filters (2026-11-27: "module based, course based, language based, instructor based and date range"), in the
     address bar too, so a filtered view can be shared. A module belongs to a course: changing the course clears it. */
  const [courseId,     setCourseId]     = useQueryState('course', '', { history: 'replace' })
  const [sectionId,    setSectionId]    = useQueryState('module', '', { history: 'replace' })
  const [language,     setLanguage]     = useQueryState('lang', '', { history: 'replace' })
  const [instructorId, setInstructorId] = useQueryState('mentor', '', { history: 'replace' })
  const [from,         setFrom]         = useQueryState('from', '', { history: 'replace' })
  const [to,           setTo]           = useQueryState('to', '', { history: 'replace' })
  const { data: choices } = useRecordingFilterChoices(courseId)
  const filtered = !!(search || courseId || sectionId || language || instructorId || from || to)
  const clearAll = () => { setSearch(''); setCourseId(''); setSectionId(''); setLanguage(''); setInstructorId(''); setFrom(''); setTo('') }
  const [playing, setPlaying] = useState<{ row: RecordingRow; url: string } | null>(null)
  const [failed,  setFailed]  = useState<string | null>(null)

  const asked = useSettled(search)
  const server = useServerRows<RecordingRow>({ id: 'recordings', queryKey: recordingKeys.all, url: '/admin/recordings', params: Object.fromEntries(Object.entries({ search: asked, courseId, sectionId, language, instructorId, from, to }).filter(([, v]) => v !== '')) })
  const playback = useRecordingPlayback()

  /* "Check for new recordings": the server looks in the background, so the list is refreshed a minute later and
     again a minute after that. The button rests for 2 minutes so repeated clicks don't hammer Google. */
  const toast = useToast()
  const qc = useQueryClient()
  const refresh = useRefreshRecordings()
  const [resting, setResting] = useState(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const checkNew = () => {
    refresh.mutate(undefined, {
      onSuccess: r => {
        if (r.running) toast.info('Already checking. New recordings will appear shortly.')
        else if (!r.started) toast.info('No classes from the last 48 hours are waiting for a recording.')
        else toast.success(`Looking for ${r.classes} recording${r.classes === 1 ? '' : 's'}. The list refreshes in a minute.`)
        if (r.started || r.running) {
          setResting(true)
          const again = () => { void qc.invalidateQueries({ queryKey: recordingKeys.all }) }
          timers.current.push(setTimeout(again, 60_000), setTimeout(again, 120_000), setTimeout(() => setResting(false), 120_000))
        }
      },
      onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? 'Could not check for new recordings.'),
    })
  }

  const watch = (row: RecordingRow) => {
    setFailed(null)
    playback.mutate(row.id, {
      onSuccess: d => setPlaying({ row, url: d.url }),
      onError: (e: any) => setFailed(
        e?.response?.data?.error?.message ?? 'Could not get a playback link.',
      ),
    })
  }

  const busyWith = playback.isPending ? playback.variables : null
  const columns = useMemo<GridColumn<RecordingRow>[]>(() => [
    { id: 'title', header: 'Class', main: true, width: 290, value: r => r.title },
    { id: 'when', header: 'Recorded', type: 'date', width: 200, value: r => isoToDatetimeLocal(r.endedAt ?? r.scheduledStart, getActiveTimeZone()), text: r => fmtWhen(r.endedAt, r.scheduledStart) },
    { id: 'length', header: 'Length', type: 'number', width: 150, value: r => Math.round((r.recordingSecs ?? r.durationMins * 60) / 60), text: r => fmtDuration(r.recordingSecs, r.durationMins) },
    { id: 'course', header: 'Course', width: 210, value: r => r.course?.title },
    { id: 'module', header: 'Module', width: 180, value: r => r.section?.title },
    { id: 'mentor', header: 'Instructor', width: 170, value: r => r.instructor?.name },
    { id: 'language', header: 'Language', width: 120, value: r => r.language },
    { id: 'actions', header: 'Actions', noFilter: true, width: 165, value: () => '', cell: r => (
      <span onClick={e => e.stopPropagation()}>
        {/* A Google Meet recording (in Drive) or the in-app stream's: its own link, opened as it is. */}
        {r.recordingUrl
          ? <a href={r.recordingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1.5 rounded-[10px] border border-k-line bg-k-card px-2.5 text-[13px] font-semibold hover:bg-k-raise max-md:min-h-11"><ExternalLink size={14} aria-hidden />{/drive\.google\.com/.test(r.recordingUrl) ? 'Open in Drive' : 'Open'}</a>
          : <KButton small icon={<Play size={14} />} busy={busyWith === r.id} disabled={!!busyWith} onClick={() => watch(r)} className="max-md:min-h-11">{busyWith === r.id ? 'Preparing' : 'Watch'}</KButton>}
      </span>
    ) },
  ], [busyWith]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (label: string, all: string, value: string, set: (v: string) => void, options: { value: string; label: string }[], disabled = false) => (
    <KSelect aria-label={label} value={value} disabled={disabled} onChange={e => set(e.target.value)} className="w-auto max-w-[210px]">
      <option value="">{all}</option>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </KSelect>
  )

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Class recordings" note={me?.role === 'super_admin' ? 'Every recorded class, across all academies.' : 'Recorded classes in your academy.'}><span className="flex flex-wrap items-center gap-2.5 max-sm:w-full">
        {me?.role !== 'instructor' && <KButton busy={refresh.isPending || resting} icon={<RefreshCw size={16} />} onClick={checkNew} title="Ask Google now for recordings of Meet classes that ended in the last 48 hours">{resting ? 'Checking' : 'Check for new recordings'}</KButton>}
      </span></KPageHeader>

      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search by class title" value={search} onChange={setSearch} className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-64" />
        <KFilters on={[courseId, sectionId, language, instructorId, from || to].filter(Boolean).length} onClear={clearAll}>
        {pick('Course', 'All courses', courseId, v => { setCourseId(v); setSectionId('') }, (choices?.courses ?? []).filter(c => !isProgramCourse(c.title)).map(c => ({ value: c.id, label: c.title })))}
        {pick('Module', courseId ? 'All modules' : 'Module, pick a course first', sectionId, setSectionId, (choices?.sections ?? []).map(x => ({ value: x.id, label: x.title })), !courseId)}
        {pick('Language', 'All languages', language, setLanguage, (choices?.languages ?? []).map(l => ({ value: l, label: l })))}
        {pick('Instructor', 'All instructors', instructorId, setInstructorId, (choices?.instructors ?? []).map(u => ({ value: u.id, label: u.name })))}
        <span className="flex items-center gap-2 max-sm:w-full">
          <KInput type="date" aria-label="From" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className="sm:w-[145px]" />
          <span className="text-k-mute">to</span>
          <KInput type="date" aria-label="To" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className="sm:w-[145px]" />
        </span>
        {filtered && <KButton tone="quiet" onClick={clearAll} className="max-sm:hidden">Clear filters</KButton>}
        </KFilters>
      </div>

      {failed && <KNotice tone="red">{failed}</KNotice>}

      <DataGrid id="recordings" label="Recordings" server={server} columns={columns} rowId={r => r.id}
        exportName="recordings"
        empty={<KEmpty icon={<Film size={26} />} title={filtered ? 'No recordings match these filters' : 'No recordings yet'} body="Classes appear here once their recording is ready: in-app classes a few minutes after they end, Google Meet classes once the recording reaches Google Drive (usually 15 to 40 minutes)." />} />

      {playing && <Player row={playing.row} url={playing.url} onClose={() => setPlaying(null)} />}
    </div>
  )
}
