'use client'
/* ─────────────────────────────────────────────────────────────
   Meeting requests in the LMS admin (the user, 2026-11-10: "do same as the
   commission portal also in the lms admin") — the CS Portal's, for the
   mentor signed in here: a Senior, Junior or Sub-junior Mentor asks for a
   meeting with a student (any team's) — what it's for, how long, online or
   in person or left to the CS, and why; never the time. The student's CS
   picks the date and time and approves it in the CS Portal (it's booked then,
   with its emails), or rejects it. Another mentor's meeting with the student
   in the last 7 days blocks a new request. Here: the request form, the
   student's earlier meetings, a request opened with the 7-day check, and the
   inbox with a tab for where each stands (Converted among them).
───────────────────────────────────────────────────────────── */
import { useState } from 'react'
import { CalendarClock, X } from 'lucide-react'
import { useToast } from '@/store/ui.store'
import { useSettled } from '@/hooks/useSettled'
import { useQueryState } from '@/lib/useQueryState'
import { isoToDatetimeLocal } from '@/lib/timezone'
import {
  csError, useAskForMeeting, useMeetingRequestReview, useMeetingStudents, useMyMeetingRequests, useStudentMeetingHistory, useTakeBackRequest,
  type Eligibility, type MeetingRequest, type MeetingStudent,
} from '@/lib/api/csMeetings'
import { AREA } from '@/components/ui/pageParts'
import { DataGrid, KButton, KDialog, KEmpty, KField, KIconButton, KInput, KNotice, KSearch, KSelect, KStatus, KTabs, ask, type GridColumn, type KTone } from '@/components/kit'

export const MEETING_CATEGORIES: Array<[string, string]> = [['course_pitch', 'Course Pitch'], ['overview', 'Overview'], ['course_upgrade', 'Course Upgradation'], ['overall_assessment', 'Overall Assessment'], ['other', 'Other']]
const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(MEETING_CATEGORIES)
/** The courses a Course Upgradation meeting is about (the CS Portal's course products). */
export const UPGRADE_COURSES = ['DWT', 'MSNR', 'DSLP', 'DSLP PRO', 'DQMP', 'DGMP']
export const categoryText = (category: string, course: string) => (category === 'course_upgrade' && course ? `Course Upgradation, ${course}` : CATEGORY_LABEL[category] || '')
export const STAGE_LABEL: Record<string, string> = { interested: 'Interested', follow_up: 'Follow-up', meeting_with: 'Meeting with mentor', revision: 'Revision', not_interested: 'Not interested' }
const STAGE_TONE: Record<string, KTone> = { interested: 'green', follow_up: 'amber', meeting_with: 'blue', revision: 'blue', not_interested: 'grey' }
export function StageBadge({ stage, title }: { stage: string; title?: string }) {
  if (!stage) return null
  return <span title={title || undefined}><KStatus tone={STAGE_TONE[stage] ?? 'grey'}>{STAGE_LABEL[stage] ?? stage}</KStatus></span>
}

/** Where a request stands (the CS Portal's viewsOf) — its tab and badge. */
export const VIEWS: Array<[string, string, KTone]> = [
  ['needs_review', 'Needs review', 'amber'], ['escalated', 'Escalated', 'amber'], ['scheduled', 'Scheduled', 'blue'], ['held', 'Held', 'grey'], ['follow_up', 'Follow-up', 'amber'],
  ['converted', 'Converted', 'green'], ['blocked', 'Blocked', 'red'], ['rejected', 'Rejected', 'red'], ['cancelled', 'Taken back', 'grey'], ['meeting_cancelled', 'Meeting cancelled', 'red'],
]
const VIEW = Object.fromEntries(VIEWS.map(([k, l, t]) => [k, { l, t }]))
const viewLabel = (view: string) => VIEW[view]?.l ?? view
export function ViewBadge({ view }: { view: string }) {
  return <KStatus tone={VIEW[view]?.t ?? 'grey'}>{viewLabel(view)}</KStatus>
}
const STATUS_TEXT: Record<string, string> = { pending: 'Waiting for the CS', booking: 'Booking', approved: 'Approved', rejected: 'Rejected', cancelled: 'Taken back', blocked: 'Blocked by the 7-day rule' }

/** Online, in person (where), or left to the CS to confirm with the student. */
export const modeText = (r: Pick<MeetingRequest, 'mode' | 'in_person' | 'location'>, withPlace = true) =>
  r.mode === 'cs' ? 'CS to confirm online or in person' : r.in_person ? (withPlace && r.location ? `in person at ${r.location}` : 'in person') : 'online'
/** The CS Portal works in Dubai time. */
export const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dubai' }) : '—')

/** The same moment as the table sorts and filters it. */
export const dubaiAt = (iso?: string | null) => (iso ? isoToDatetimeLocal(iso, 'Asia/Dubai') : '')
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-4 py-1"><dt className="flex-none text-k-mute">{label}</dt><dd className="min-w-0 break-words text-right font-medium">{children}</dd></div>
)

/** A student's earlier meetings — held (with how it went) and asked for. */
export function StudentMeetingHistory({ studentId }: { studentId: string | null }) {
  const q = useStudentMeetingHistory(studentId)
  if (!studentId) return null
  const list = q.data?.meetings ?? []
  return (
    <section>
      <h3 className="mb-1.5 font-bold">Previous meetings</h3>
      {q.isLoading ? <p className="text-k-mute">Loading</p>
        : q.isError ? <p className="text-k-red">{csError(q.error, 'Could not load them')}</p>
        : !list.length ? <p className="text-k-mute">No meetings with this student yet.</p>
        : (
          <ul className="max-h-52 divide-y divide-k-line overflow-auto rounded-[10px] border border-k-line px-3">
            {list.map((m, i) => (
              <li key={i} className="py-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <b>{when(m.at)}</b><span className="text-k-ink2">{m.mentor || 'A mentor'}</span>
                  {m.kind === 'held' ? (m.outcome ? <StageBadge stage={m.outcome} /> : <KStatus tone="green">Held</KStatus>) : <KStatus tone="grey">{STATUS_TEXT[m.status ?? ''] ?? m.status}</KStatus>}
                </div>
                {categoryText(m.category, m.course) && <p className="text-[13px] text-k-mute">{categoryText(m.category, m.course)}</p>}
                {(m.remark || m.reason) && <p className="break-words text-[13px] text-k-mute">{m.remark || m.reason}</p>}
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

const studentNote = (s: MeetingStudent) => [s.code, s.cs_name && `CS ${s.cs_name}`].filter(Boolean).join(', ')
/** Any team's student — name, code, email or phone (the CS Portal's students). */
function StudentPicker({ value, onPick }: { value: MeetingStudent | null; onPick: (s: MeetingStudent | null) => void }) {
  const [q, setQ] = useState('')
  const asked = useSettled(q.trim(), 250)
  const res = useMeetingStudents(value ? '' : asked)
  if (value) {
    return (
      <div className="flex min-h-11 items-center justify-between gap-2 rounded-[10px] border border-k-line pl-3 pr-1">
        <p className="min-w-0 break-words"><b>{value.name}</b> <span className="text-[13px] text-k-mute">{studentNote(value)}</span></p>
        <KIconButton label="Pick another student" onClick={() => { onPick(null); setQ('') }} className="max-md:h-11 max-md:w-11"><X size={15} /></KIconButton>
      </div>
    )
  }
  const list = res.data?.students ?? []
  return (
    <div className="grid gap-1.5">
      <KSearch label="Name, code, email or phone" value={q} onChange={setQ} />
      {asked.length >= 2 && (
        <div className="max-h-52 overflow-auto rounded-[10px] border border-k-line">
          {res.isLoading ? <p className="px-3 py-2.5 text-k-mute">Searching</p>
            : res.isError ? <p className="px-3 py-2.5 text-k-red">{csError(res.error, 'Could not search')}</p>
            : !list.length ? <p className="px-3 py-2.5 text-k-mute">No student found.</p>
            : list.map(s => <button key={s.id} type="button" className="block min-h-11 w-full px-3 py-1.5 text-left hover:bg-k-raise" onClick={() => onPick(s)}><b>{s.name}</b> <span className="text-[13px] text-k-mute">{studentNote(s)}</span></button>)}
        </div>
      )}
    </div>
  )
}

/** The mentor asks for a meeting with a student — the CS picks the time. */
export function RequestMeetingDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const send = useAskForMeeting()
  const [student, setStudent] = useState<MeetingStudent | null>(null)
  const [f, setF] = useState({ category: '', course: '', durationMins: '30', mode: 'online', location: '', notes: '' })
  const [err, setErr] = useState('')
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }))
  const ready = !!student && !!f.category && (f.category !== 'course_upgrade' || !!f.course) && Number(f.durationMins) >= 15 && Number(f.durationMins) <= 180
    && (f.mode !== 'offline' || f.location.trim().length >= 2) && f.notes.trim().length >= 3
  const submit = async () => {
    if (!student) return
    setErr('')
    try {
      const d = await send.mutateAsync({
        studentId: student.id, category: f.category, course: f.category === 'course_upgrade' ? f.course : '', durationMins: Number(f.durationMins),
        mode: f.mode, location: f.mode === 'offline' ? f.location.trim() : '', notes: f.notes.trim(),
      })
      if (d?.blocked) toast.error('Blocked by the 7-day rule', d.message)
      else toast.success('Request sent', `${student.cs_name ? `${student.cs_name} (the CS)` : 'The CS'} picks the time. It shows here once it is booked.`)
      onClose()
    } catch (e) { setErr(csError(e, 'The request could not be sent')) }
  }
  /* A press outside the box must not lose what was typed. */
  const leave = async () => { if ((!student && !f.category && !f.notes.trim()) || await ask('Leave without sending? What you typed will be lost.', 'Leave', 'Keep editing')) onClose() }
  return (
    <KDialog open={open} onClose={() => void leave()} title="Request a meeting"
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={send.isPending} disabled={!ready} onClick={() => void submit()}>Send request</KButton></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <p className="text-k-mute">The student&apos;s CS picks the date and time and approves it in the CS Portal. It is booked then, and shows here.</p>
        <div className="grid gap-1.5"><p className="text-[13px] font-semibold">Student</p><StudentPicker value={student} onPick={setStudent} /></div>
        {student && <StudentMeetingHistory studentId={student.id} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <KField label="What is it for">
            <KSelect value={f.category} onChange={e => set('category', e.target.value)}><option value="">Pick one</option>{MEETING_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</KSelect>
          </KField>
          {f.category === 'course_upgrade' && (
            <KField label="Which course">
              <KSelect value={f.course} onChange={e => set('course', e.target.value)}><option value="">Pick one</option>{UPGRADE_COURSES.map(c => <option key={c} value={c}>{c}</option>)}</KSelect>
            </KField>
          )}
          <KField label="Minutes" hint="From 15 to 180"><KInput type="number" min={15} max={180} step={15} value={f.durationMins} onChange={e => set('durationMins', e.target.value)} /></KField>
          <KField label="Online or in person">
            <KSelect value={f.mode} onChange={e => set('mode', e.target.value)}>
              <option value="online">Online, on Google Meet</option>
              <option value="offline">In person</option>
              <option value="cs">Let the CS confirm with the student</option>
            </KSelect>
          </KField>
        </div>
        {f.mode === 'offline' && <KField label="Where"><KInput value={f.location} onChange={e => set('location', e.target.value)} placeholder="Dubai office, room 2" /></KField>}
        <KField label="Reason for the request" hint="The CS sees it."><textarea rows={3} className={AREA} value={f.notes} onChange={e => set('notes', e.target.value)} placeholder="Why you want to meet the student" /></KField>
        {err && <KNotice tone="red">{err}</KNotice>}
      </div>
    </KDialog>
  )
}

/** The automatic 7-day check, worked out now. */
function EligibilityBox({ e }: { e?: Eligibility }) {
  if (!e) return null
  return (
    <section className="rounded-[10px] border border-k-line p-3">
      <div className="mb-1 flex items-center justify-between gap-2"><h3 className="font-bold">7-day rule</h3><KStatus tone={e.blocked ? 'red' : 'green'}>{e.blocked ? 'Blocked' : 'OK'}</KStatus></div>
      <dl>
        <Row label="Last meeting">{e.last ? `${e.last.days_ago === 0 ? 'today' : `${e.last.days_ago} day${e.last.days_ago === 1 ? '' : 's'} ago`}, ${e.last.mentor}` : 'None'}</Row>
        <Row label="Booked ahead">{e.upcoming?.length ? e.upcoming.map(u => `${when(u.at)}, ${u.mentor}`).join('; ') : 'None'}</Row>
      </dl>
      <p className="mt-1 text-[13px] text-k-mute">{e.message}{e.lms_checked === false ? ' The LMS could not be asked, so meetings booked there may be missing.' : ''}</p>
    </section>
  )
}

/** A request of theirs opened: who, what, their reason, the 7-day check, where it stands; take back one still waiting. */
export function RequestReviewDialog({ request: initial, open, onClose, readOnly = false }: { request: MeetingRequest; open: boolean; onClose: () => void; readOnly?: boolean }) {
  const toast = useToast()
  const rev = useMeetingRequestReview(initial.id)
  const takeBack = useTakeBackRequest()
  const [err, setErr] = useState('')
  const r = rev.data?.request ?? initial
  const back = async () => {
    setErr('')
    try { await takeBack.mutateAsync(r.id); toast.success('Taken back'); onClose() } catch (e) { setErr(csError(e, 'Could not take it back')) }
  }
  return (
    <KDialog side open={open} onClose={onClose} title={`Meeting with ${r.student.name}`}
      footer={<>{!readOnly && r.status === 'pending' && <KButton tone="danger" busy={takeBack.isPending} onClick={() => void back()}>Take back</KButton>}<KButton onClick={onClose}>Close</KButton></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <p className="flex flex-wrap items-center gap-2"><ViewBadge view={r.view || (r.status === 'pending' ? 'needs_review' : r.status)} /><span className="text-k-mute">{r.number}, asked {when(r.requested_at)}</span></p>
        {err && <KNotice tone="red">{err}</KNotice>}
        {r.escalated && ['pending', 'blocked'].includes(r.status) && <KNotice tone="amber">With the CS Managers. Escalated by {r.escalated.by_name}, {when(r.escalated.at)}.{r.escalated.note ? ` ${r.escalated.note}` : ''}</KNotice>}
        {r.status === 'blocked' && r.blocked?.reason && <KNotice tone="red">Blocked when asked: {r.blocked.reason}</KNotice>}
        {r.status === 'approved' && <KNotice tone="green">Booked for {when(r.scheduled_start)} (Dubai){r.decided_by_name ? ` by ${r.decided_by_name}` : ''}.{r.override_reason ? ` Approved anyway by ${r.override_by_name}: ${r.override_reason}` : ''}</KNotice>}
        {r.status === 'rejected' && <KNotice tone="red">Rejected{r.decided_by_name ? ` by ${r.decided_by_name}` : ''}: {r.reason}</KNotice>}
        {readOnly && ['pending', 'blocked'].includes(r.status) && <KNotice>Approve or reject it in the CS Portal.</KNotice>}
        <dl>
          <Row label="Student">{[r.student.name, r.student.code].filter(Boolean).join(', ')}</Row>
          {readOnly && <Row label="Requesting mentor">{r.mentor.name}</Row>}
          <Row label="Their CS">{r.student.cs_name || '—'}</Row>
          <Row label="For">{categoryText(r.category, r.course) || '—'}</Row>
          <Row label="Length">{r.duration_mins} min</Row>
          <Row label="Where">{sentence(modeText(r))}</Row>
        </dl>
        {r.notes && <section><h3 className="mb-1 font-bold">{readOnly ? 'The mentor’s reason' : 'Your reason'}</h3><p className="whitespace-pre-wrap break-words">{r.notes}</p></section>}
        {rev.isLoading ? <p className="text-k-mute">Checking the 7-day rule</p> : rev.isError ? <p className="text-k-red">{csError(rev.error)}</p> : <EligibilityBox e={rev.data?.eligibility} />}
        <StudentMeetingHistory studentId={r.student.id} />
      </div>
    </KDialog>
  )
}

const NONE: MeetingRequest[] = []
const columnsFor = (readOnly: boolean): GridColumn<MeetingRequest>[] => [
  { id: 'student', header: 'Student', main: true, width: 190, value: r => r.student.name },
  { id: 'view', header: 'Status', width: 160, value: r => viewLabel(r.view), cell: r => <ViewBadge view={r.view} /> },
  ...(readOnly ? [{ id: 'mentor', header: 'Mentor', width: 170, value: (r: MeetingRequest) => r.mentor.name }] : []),
  { id: 'for', header: 'For', width: 190, value: r => categoryText(r.category, r.course) },
  { id: 'booked', header: 'Booked for', type: 'date', width: 185, value: r => dubaiAt(r.scheduled_start), text: r => (r.scheduled_start ? when(r.scheduled_start) : '') },
  { id: 'asked', header: 'Asked', type: 'date', width: 185, value: r => dubaiAt(r.requested_at), text: r => when(r.requested_at) },
  { id: 'cs', header: 'CS', width: 160, value: r => r.student.cs_name },
  { id: 'code', header: 'Student code', width: 140, value: r => r.student.code },
  { id: 'number', header: 'Request', width: 130, value: r => r.number },
  { id: 'minutes', header: 'Minutes', type: 'number', width: 105, value: r => r.duration_mins },
  { id: 'where', header: 'Where', width: 230, value: r => sentence(modeText(r, false)) },
]
const MINE = columnsFor(false), TO_DECIDE = columnsFor(true)

/** Their requests (read only: the ones their CS Portal account decides): search, a tab per where each stands with its
    count, and the table; a row opens the request. */
export function MeetingRequestInbox({ readOnly = false }: { readOnly?: boolean }) {
  const res = useMyMeetingRequests()
  const [q, setQ] = useQueryState('q', '', { history: 'replace' })
  const [tab, setTab] = useQueryState('tab', 'all')
  const [opened, setOpened] = useState<MeetingRequest | null>(null), [open, setOpen] = useState(false)
  const all = res.data?.requests ?? NONE, counts = res.data?.counts ?? {}
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <KTabs label="Where requests stand" value={tab} onChange={setTab} tabs={[['all', 'All'], ...VIEWS.map(([k, l]) => [k, l] as const)].map(([k, l]) => [k!, counts[k!] ? `${l} (${counts[k!]})` : l!] as const)} />
      <KSearch label={readOnly ? 'Student, request, mentor or CS' : 'Student, request or CS'} value={q} onChange={setQ} className="w-full sm:w-80" />
      <DataGrid id={readOnly ? 'meeting-requests-to-decide' : 'meeting-requests'} label="Meeting requests" rows={tab === 'all' ? all : all.filter(r => r.view === tab)} columns={readOnly ? TO_DECIDE : MINE} rowId={r => r.id} search={q} onOpen={r => { setOpened(r); setOpen(true) }}
        loading={res.isLoading} error={res.isError && !res.data ? csError(res.error, 'The requests could not be loaded.') : undefined} onRetry={() => void res.refetch()} exportName="meeting-requests"
        empty={<KEmpty icon={<CalendarClock size={26} />} title={all.length ? 'Nothing here' : 'No meeting requests yet'} body={all.length ? 'No request stands here now.' : undefined} />} />
      {opened && <RequestReviewDialog key={opened.id} request={opened} open={open} onClose={() => setOpen(false)} readOnly={readOnly} />}
    </div>
  )
}
