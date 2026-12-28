'use client'
/* ─────────────────────────────────────────────────────────────
   Meetings done in the LMS admin (the user, 2026-11-10) — the CS Portal's,
   for the mentor signed in here:
     Meeting commission — each Meeting mentor commission (the Junior / Senior /
       Sub-junior Mentor who held the meeting gets the Junior + Senior % of the
       course payment) with the payment and the meeting it came from — linked
       on the request, else their last Mentor Calendar meeting with the student
       before it, else "Not booked on the Mentor Calendar". A mentor their own,
       a Chief their team's.
     Meetings (a Chief) — the team's student meetings in these days, how each
       went, and Converted: an approved course payment linked to it, or naming
       its mentor as who held it, after it.
───────────────────────────────────────────────────────────── */
import { Loader2 } from 'lucide-react'
import { csError, useMeetingCommissions, useMeetingsDone, type CommissionRow, type MeetingDoneRow } from '@/lib/api/csMeetings'
import { useQueryState } from '@/lib/useQueryState'
import { StatTile } from '@/components/ui/pageParts'
import { DataGrid, KEmpty, KSearch, KSelect, KStatus, type GridColumn, type KTone } from '@/components/kit'
import { STAGE_LABEL, StageBadge, dubaiAt, when } from './MeetingRequestsUi'

export type Days = { from: string; to: string }
const amount = (n?: number) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const aed = (n: number) => `AED ${amount(n)}`
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }) : '')
const STATUS: Record<string, [string, KTone]> = { accrued: ['Earned', 'amber'], pooled: ['Earned', 'amber'], released: ['Released', 'blue'], paid: ['Paid', 'green'], cancelled: ['Reversed', 'grey'] }
const statusLabel = (s: string) => STATUS[s]?.[0] ?? s
const stageLabel = (s?: string) => (s ? STAGE_LABEL[s] ?? s : '')
const dash = <span className="text-k-mute">—</span>
const Busy = () => <Loader2 size={16} aria-label="Loading" className="animate-spin text-k-mute" />

const COMMISSION: GridColumn<CommissionRow>[] = [
  { id: 'student', header: 'Student', main: true, width: 190, value: r => r.student.name || 'Student' },
  { id: 'raised', header: 'Payment raised', type: 'date', width: 150, value: r => dubaiAt(r.requested_at), text: r => day(r.requested_at) },
  { id: 'course', header: 'Course', width: 150, value: r => r.course },
  { id: 'paid', header: 'Paid (AED)', type: 'number', width: 135, value: r => r.paid_aed, text: r => amount(r.paid_aed) },
  { id: 'mentor', header: 'Mentor', width: 170, value: r => r.mentor.name },
  { id: 'commission', header: 'Commission (AED)', type: 'number', width: 170, value: r => r.commission_aed, text: r => amount(r.commission_aed), cell: r => <b>{amount(r.commission_aed)}</b> },
  { id: 'pct', header: 'Percent', type: 'number', width: 105, value: r => r.pct, text: r => `${r.pct}%` },
  { id: 'status', header: 'Status', width: 120, value: r => statusLabel(r.status), cell: r => <KStatus tone={STATUS[r.status]?.[1] ?? 'grey'}>{statusLabel(r.status)}</KStatus> },
  { id: 'meeting', header: 'The meeting', type: 'date', width: 185, value: r => dubaiAt(r.meeting?.starts_at), text: r => (r.meeting ? when(r.meeting.starts_at) : '') },
  { id: 'how', header: 'Meeting found', width: 230, value: r => (!r.meeting ? 'Not booked on the Mentor Calendar' : r.meeting.how === 'calendar' ? 'From the Mentor Calendar' : 'Named on the payment'),
    cell: r => (r.meeting?.how === 'calendar' ? <span title="The request names no meeting: this is the mentor's last Mentor Calendar meeting with the student before the payment">From the Mentor Calendar</span> : r.meeting ? 'Named on the payment' : <span className="text-k-mute">Not booked on the Mentor Calendar</span>) },
  { id: 'stage', header: 'How it went', width: 170, value: r => stageLabel(r.meeting?.stage), cell: r => (r.meeting?.stage ? <StageBadge stage={r.meeting.stage} /> : dash) },
  { id: 'payment', header: 'Payment status', width: 150, value: r => (r.payment_status ? r.payment_status.charAt(0) + r.payment_status.slice(1).toLowerCase() : ''),
    cell: r => (r.payment_status ? <span className={r.payment_status === 'APPROVED' ? undefined : 'font-semibold text-k-red'}>{r.payment_status.charAt(0) + r.payment_status.slice(1).toLowerCase()}</span> : dash) },
  { id: 'code', header: 'Student code', width: 140, value: r => r.student.code },
  { id: 'ref', header: 'Payment ref', width: 150, value: r => r.txn_id },
]
const NO_COMMISSION: CommissionRow[] = [], NO_MEETINGS: MeetingDoneRow[] = []

export function MeetingCommissionTab({ days }: { days: Days }) {
  /* Not the Meetings tab's `mentor` and `q`: that one is an email, this an id. */
  const [mentor, setMentor] = useQueryState('cmentor', 'all')
  const [search, setSearch] = useQueryState('cq', '', { history: 'replace' })
  const { data, isLoading, isFetching, error, refetch } = useMeetingCommissions(days, mentor)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {data?.totals && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Meetings that earned commission" value={data.totals.count} />
          <StatTile label="Commission" value={aed(data.totals.aed)} />
          {Object.entries(data.totals.by_status ?? {}).map(([s, v]) => <StatTile key={s} label={statusLabel(s)} value={aed(v)} />)}
        </div>
      )}
      <p className="text-k-mute">What the mentor who held the meeting earns from each course payment raised in these days{data?.sees === 'own' ? ': yours' : data?.sees === 'team' ? ': your team’s' : ''}. Reversed ones are listed but not counted.</p>
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Student, code, course or mentor" value={search} onChange={setSearch} className="w-full sm:w-72" />
        {data?.sees !== 'own' && (data?.mentors?.length ?? 0) > 0 && (
          <KSelect aria-label="Mentor" value={mentor} onChange={e => setMentor(e.target.value)} className="w-auto max-w-full">
            <option value="all">Every mentor</option>
            {data!.mentors.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </KSelect>
        )}
        {isFetching && !isLoading && <Busy />}
      </div>
      <DataGrid id="meeting-commission" label="Meeting commission" rows={data?.rows ?? NO_COMMISSION} columns={COMMISSION} rowId={r => r.id} search={search}
        loading={isLoading} error={error ? csError(error, 'The commission could not be loaded.') : undefined} onRetry={() => void refetch()}
        exportName={`meeting-commission-${days.from}-to-${days.to}`} empty={<KEmpty title="No meeting commission" body="Nothing was earned from meetings in these days." />} />
    </div>
  )
}

const MEETING_STATUSES: Array<[string, string]> = [['held', 'Held (done and waiting)'], ['done', 'Done'], ['waiting', 'Waiting for the mentor'], ['converted', 'Converted'], ['upcoming', 'Upcoming'], ['cancelled', 'Cancelled'], ['all', 'All']]
const MEETING_STATUS: Record<string, [string, KTone]> = { done: ['Done', 'green'], waiting: ['Waiting for the mentor', 'amber'], upcoming: ['Upcoming', 'blue'], cancelled: ['Cancelled', 'red'] }
const cancelReason = (r: MeetingDoneRow) => (r.status === 'cancelled' ? r.cs_status?.reason || r.cancel_reason : '')

const MEETINGS: GridColumn<MeetingDoneRow>[] = [
  { id: 'student', header: 'Student', main: true, width: 190, value: r => r.student?.name || r.attendee },
  { id: 'when', header: 'When', type: 'date', width: 185, value: r => dubaiAt(r.starts_at), text: r => when(r.starts_at) },
  { id: 'mentor', header: 'Mentor', width: 170, value: r => r.mentor.name },
  { id: 'status', header: 'Status', width: 205, value: r => MEETING_STATUS[r.status]?.[0] ?? r.status, cell: r => <KStatus tone={MEETING_STATUS[r.status]?.[1] ?? 'grey'}>{MEETING_STATUS[r.status]?.[0] ?? r.status}</KStatus> },
  { id: 'stage', header: 'How it went', width: 180, value: r => stageLabel(r.stage), cell: r => (r.stage ? <StageBadge stage={r.stage} title={r.summary} /> : dash) },
  { id: 'converted', header: 'Converted', width: 130, value: r => (r.converted ? 'Converted' : ''), cell: r => (r.converted ? <KStatus tone="green">Converted</KStatus> : dash) },
  { id: 'payment', header: 'Payment (AED)', type: 'number', width: 150, value: r => r.payment?.aed, text: r => (r.payment ? amount(r.payment.aed) : '') },
  { id: 'product', header: 'Paid for', width: 150, value: r => r.payment?.product },
  { id: 'approved', header: 'Payment status', width: 150, value: r => (r.payment ? r.payment.status.charAt(0).toUpperCase() + r.payment.status.slice(1) : '') },
  { id: 'recording', header: 'Recording', width: 125, value: r => (r.recording_url ? 'Recorded' : ''), cell: r => (r.recording_url ? <a href={r.recording_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-k-link hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">Watch</a> : dash) },
  { id: 'cs', header: 'CS', width: 160, value: r => r.student?.cs },
  { id: 'code', header: 'Student code', width: 140, value: r => r.student?.code },
  { id: 'title', header: 'Meeting', width: 220, value: r => r.title },
  { id: 'reason', header: 'Why cancelled', width: 220, value: cancelReason, cell: r => (cancelReason(r) ? <span title={cancelReason(r)}>{cancelReason(r)}</span> : dash) },
]

/** A Chief: the team's student meetings, how each went, and Converted. */
export function TeamMeetingsTab({ days }: { days: Days }) {
  const [status, setStatus] = useQueryState('status', 'held')
  const [mentor, setMentor] = useQueryState('mentor', 'all')
  const [search, setSearch] = useQueryState('q', '', { history: 'replace' })
  const { data, isLoading, isFetching, error, refetch } = useMeetingsDone({ ...days, status, mentor }, true)
  const rows = data?.rows ?? NO_MEETINGS, converted = rows.filter(r => r.converted).length
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Student, code, mentor or CS" value={search} onChange={setSearch} className="w-full sm:w-72" />
        <KSelect aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className="w-auto max-w-full">
          {MEETING_STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </KSelect>
        {(data?.mentors?.length ?? 0) > 1 && (
          <KSelect aria-label="Mentor" value={mentor} onChange={e => setMentor(e.target.value)} className="w-auto max-w-full">
            <option value="all">Every mentor</option>
            {data!.mentors.map(m => <option key={m.email} value={m.email}>{m.name}</option>)}
          </KSelect>
        )}
        {isFetching && !isLoading && <Busy />}
        {!error && rows.length > 0 && <span className="text-k-mute">{converted} of {rows.length} converted</span>}
      </div>
      <DataGrid id="meetings-done" label="Meetings" rows={rows} columns={MEETINGS} rowId={r => r.id} search={search}
        loading={isLoading} error={error ? csError(error, 'The meetings could not be loaded.') : undefined} onRetry={() => void refetch()}
        exportName={`meetings-${days.from}-to-${days.to}`} empty={<KEmpty title="No meetings" body="Nothing in these days with this status." />} />
    </div>
  )
}
