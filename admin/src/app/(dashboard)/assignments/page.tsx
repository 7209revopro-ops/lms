'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, CheckCircle2, ClipboardList, FileText, Image as ImageIcon, X, XCircle } from 'lucide-react'
import {
  classAssignmentKeys, reviewQueue, useReviewAssignment, useReviewStats,
  type ReviewAssignment, type ClassAssignmentStatus,
  type InstructorPerformance, type ReviewStats,
} from '@/lib/api/classAssignments'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState } from '@/lib/useQueryState'
import { useSettled } from '@/hooks/useSettled'
import { useToast } from '@/store/ui.store'
import { CsTag } from '@/components/ui/CsTag'
import { AREA, Loading, StatTile } from '@/components/ui/pageParts'
import { DataGrid, KButton, KEmpty, KNotice, KPager, KPageHeader, KSearch, KSegment, KSelect, KStatus, useServerRows, type GridColumn, type KTone } from '@/components/kit'
import { cn } from '@/lib/utils'

function fmtSize(b: number) {
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}
function fmtDateTime(iso?: string) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/* Hours are the API's unit because a submission judged in 20 minutes and one
   left for three weeks have to share a scale. Reading them back out in the
   unit a person would actually say. */
function fmtHours(h: number | null | undefined): string {
  if (h === null || h === undefined) return '—'
  if (h < 1)  return `${Math.max(1, Math.round(h * 60))}m`
  if (h < 48) return `${h < 10 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(h)}h`
  return `${Math.round(h / 24)}d`
}

const STATUS: Record<ClassAssignmentStatus, { label: string; tone: KTone }> = {
  pending: { label: 'Awaiting review', tone: 'amber' }, approved: { label: 'Approved', tone: 'green' }, rejected: { label: 'Sent back', tone: 'red' },
}
const TABS = [['pending', 'Awaiting review'], ['rejected', 'Sent back'], ['approved', 'Approved'], ['all', 'All']] as const
/* The route's own limit (classAssignment.service listForReview). */

/* ── The dashboard ───────────────────────────────────
   Four counts and two timings. The counts answer "how much is outstanding";
   the timings answer "how long has a student been waiting for it", which is
   the thing a queue length alone never tells you — ten submissions reviewed
   within the hour is a healthy screen, three left for a week is not, and the
   number 3 looks better than the number 10. */
function StatCards({ stats, loading }: { stats?: ReviewStats; loading: boolean }) {
  const t = stats?.totals, r = stats?.responsiveness, n = (v?: number) => (loading ? '—' : stats ? v ?? 0 : '—')
  /* Two working days with no answer is the one thing worth colouring. */
  const late = (r?.pendingOver48h ?? 0) > 0
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <StatTile label="Total submissions" value={n(t?.total)} />
      <StatTile label="Awaiting review" value={n(t?.pending)} note={r?.oldestPendingHours ? `Oldest waiting ${fmtHours(r.oldestPendingHours)}` : undefined} />
      <StatTile label="Approved" value={n(t?.approved)} />
      <StatTile label="Sent back" value={n(t?.rejected)} />
      {/* Said out loud, because a reader will otherwise assume an average and
          wonder why one forgotten submission did not move it. */}
      <StatTile label="Typical response" value={loading ? '—' : fmtHours(r?.medianResponseHours)} note="The median, not the average" />
      <StatTile label="Waiting over 48 hours" value={n(r?.pendingOver48h)} alarm={late} />
    </div>
  )
}

const PERFORMANCE: GridColumn<InstructorPerformance>[] = [
  { id: 'name', header: 'Instructor', main: true, width: 200, value: r => r.name },
  { id: 'email', header: 'Email', width: 230, value: r => r.email },
  { id: 'total', header: 'Total', type: 'number', width: 90, value: r => r.total },
  { id: 'pending', header: 'Awaiting', type: 'number', width: 115, value: r => r.pending, cell: r => <span className={r.pending ? 'font-bold text-k-amber' : 'text-k-mute'}>{r.pending}</span> },
  { id: 'approved', header: 'Approved', type: 'number', width: 115, value: r => r.approved },
  { id: 'rejected', header: 'Sent back', type: 'number', width: 115, value: r => r.rejected },
  /* A dash, not 0% — this instructor has judged nothing yet, which is not the same as approving nothing. */
  { id: 'rate', header: 'Approval', type: 'number', width: 115, value: r => r.approvalRate, text: r => (r.approvalRate === null ? '' : `${r.approvalRate}%`) },
  { id: 'median', header: 'Typical response', type: 'number', width: 165, value: r => r.medianResponseHours, text: r => (r.medianResponseHours === null ? '' : fmtHours(r.medianResponseHours)) },
  { id: 'oldest', header: 'Oldest waiting', type: 'number', width: 155, value: r => r.oldestPendingHours, text: r => (r.oldestPendingHours === null ? '' : fmtHours(r.oldestPendingHours)), cell: r => <span className={(r.oldestPendingHours ?? 0) > 48 ? 'font-bold text-k-red' : 'text-k-mute'}>{fmtHours(r.oldestPendingHours)}</span> },
]

/* ── Per instructor ──────────────────────────────────
   Clicking a row filters the whole screen to that instructor — the cards and
   the queue both, because a dashboard that disagrees with the list under it
   is worse than no dashboard. The API applies the same filter to each. */
function InstructorPanel({ rows, selected, onSelect, loading }: {
  rows:     InstructorPerformance[]
  selected: string
  onSelect: (id: string) => void
  loading:  boolean
}) {
  const [open, setOpen] = useState(false)
  if (loading || rows.length === 0) return null

  const chosen = rows.find(r => r.id === selected)

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <KButton aria-expanded={open} onClick={() => setOpen(o => !o)}>By instructor<ChevronDown size={16} aria-hidden className={cn('transition-transform', open && 'rotate-180')} /></KButton>
        <span className="text-k-mute">{chosen ? `Only ${chosen.name}` : `${rows.length} with submissions`}</span>
        {chosen && <KButton small tone="quiet" icon={<X size={14} />} onClick={() => onSelect('')} className="max-md:min-h-11">Clear</KButton>}
      </div>
      {open && <DataGrid id="assignment-instructors" label="By instructor" rows={rows} columns={PERFORMANCE} rowId={r => r.id} onOpen={r => onSelect(r.id === selected ? '' : r.id)} height="360px" exportName="assignments-by-instructor" />}
    </section>
  )
}

/* ── One submission ──────────────────────────────────── */
function ReviewCard({ a }: { a: ReviewAssignment }) {
  const review = useReviewAssignment()
  const toast  = useToast()
  const [rejecting, setRejecting] = useState(false)
  const [reason,    setReason]    = useState('')

  const { label, tone } = STATUS[a.status]
  const open = a.status === 'pending'

  const decide = async (decision: 'approved' | 'rejected') => {
    /* The API refuses a reasonless rejection with 400; catching it here just
       saves the round trip and keeps the cursor in the box. */
    if (decision === 'rejected' && !reason.trim()) {
      toast.error('Give a reason', 'The student needs to know what to change.')
      return
    }
    try {
      await review.mutateAsync({ id: a.id, decision, reason: decision === 'rejected' ? reason.trim() : undefined })
      toast.success(decision === 'approved' ? 'Approved' : 'Sent back to the student')
      setRejecting(false); setReason('')
    } catch (e: any) {
      const c = e?.response?.data?.error?.code
      if (c === 'ALREADY_REVIEWED') toast.error('Already reviewed', 'Someone else got here first. Refresh the page.')
      else toast.error('Could not save', e?.response?.data?.error?.message ?? 'Please try again.')
    }
  }

  const facts = ([
    ['Class', a.liveClassId?.title ?? 'Class'], ['Mentor', a.instructorId?.name], ['Course', a.courseId?.title], ['Section', a.sectionId?.title], ['Sent', fmtDateTime(a.submittedAt)],
  ] as const).filter(([, v]) => v)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-[14px] border border-k-line bg-k-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0">
          <h3 className="break-words text-base font-bold">{a.title}</h3>
          <p className="flex flex-wrap items-center gap-x-2.5"><span className="font-semibold text-k-ink2">{a.studentId?.name ?? 'Student'}</span><CsTag cs={a.studentId?.tetraCs} /></p>
        </div>
        <span className="flex flex-wrap items-center gap-1.5">{a.attempt > 1 && <KStatus tone="blue">Attempt {a.attempt}</KStatus>}<KStatus tone={tone}>{label}</KStatus></span>
      </div>

      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">{facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="mr-1.5 inline text-k-mute">{k}</dt><dd className="inline break-words">{v}</dd></div>)}</dl>

      {a.note && <p className="whitespace-pre-wrap break-words rounded-[10px] bg-k-raise px-3 py-2">{a.note}</p>}

      {a.files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {a.files.map((f, i) => (
            <a key={i} href={f.url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-[10px] border border-k-line px-3 font-medium hover:bg-k-raise max-md:min-h-11">
              {f.mimeType === 'application/pdf' ? <FileText size={15} aria-hidden className="flex-none text-k-mute" /> : <ImageIcon size={15} aria-hidden className="flex-none text-k-mute" />}
              <span className="min-w-0 max-w-[220px] truncate">{f.name}</span>
              <span className="flex-none text-[13px] text-k-mute">{fmtSize(f.sizeBytes)}</span>
            </a>
          ))}
        </div>
      )}

      {/* What was said last time, while judging a revision. */}
      {a.reviews.length > 0 && (
        <details>
          <summary className="flex min-h-8 w-fit cursor-pointer items-center font-semibold text-k-link max-md:min-h-11">Earlier decisions ({a.reviews.length})</summary>
          <ul className="mt-1 grid gap-1.5 border-l-2 border-k-line pl-3">{a.reviews.map((r, i) => <li key={i} className="break-words"><b>Attempt {r.attempt}: {STATUS[r.status]?.label ?? r.status}</b>{r.reason && <span className="block text-k-ink2">{r.reason}</span>}</li>)}</ul>
        </details>
      )}

      {open ? (
        <>
          {rejecting && (
            <textarea aria-label="What the student should change" value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={2000} autoFocus
              placeholder="What should the student change? They receive this word for word." className={AREA} />
          )}
          <div className="flex flex-wrap gap-2.5 max-md:[&>button]:min-h-11">
            {!rejecting ? (
              <>
                <KButton icon={<CheckCircle2 size={16} className="text-k-green" />} busy={review.isPending} onClick={() => void decide('approved')}>Approve</KButton>
                <KButton tone="danger" icon={<XCircle size={16} />} disabled={review.isPending} onClick={() => setRejecting(true)}>Send back</KButton>
              </>
            ) : (
              <>
                <KButton tone="danger" icon={<XCircle size={16} />} busy={review.isPending} onClick={() => void decide('rejected')}>Send back with this reason</KButton>
                <KButton tone="quiet" onClick={() => { setRejecting(false); setReason('') }}>Cancel</KButton>
              </>
            )}
          </div>
        </>
      ) : a.status === 'rejected' && a.lastReason ? (
        <KNotice tone="red"><b>Sent back, waiting for the student</b><p className="whitespace-pre-wrap break-words">{a.lastReason}</p></KNotice>
      ) : <p className="text-[13px] text-k-mute">Reviewed {fmtDateTime(a.reviewedAt)}</p>}
    </li>
  )
}

/* ── Page ────────────────────────────────────────────── */
export default function AdminAssignmentsPage() {
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [tab,          setTab]          = useQueryState<'all' | ClassAssignmentStatus>('tab', 'pending')
  const [search,       setSearch]       = useQueryState('q', '', { history: 'replace' })
  const [instructorId, setInstructorId] = useQueryState<string>('mentor', '')

  /* The dashboard is its own request, not a count of `data`. The queue is
     one page, filtered by the tab above, so counting it would report
     "3 awaiting review" while meaning "3 on this page of this tab" — a figure
     that changes when you click a tab and is wrong the moment the backlog is
     real. The API counts every row in this caller's reach. */
  const stats = useReviewStats(instructorId || undefined)
  const asked = useSettled(search.trim())
  const server = useServerRows<ReviewAssignment>({
    id: 'assignments', queryKey: classAssignmentKeys.queues, params: { ...(tab === 'all' ? {} : { status: tab }), ...(instructorId ? { instructorId } : {}), ...(asked ? { search: asked } : {}) }, read: (page, perPage) => reviewQueue(page, perPage, { ...(tab === 'all' ? {} : { status: tab }), ...(instructorId ? { instructorId } : {}), ...(asked ? { search: asked } : {}) }),
  }), list = server.rows

  /* The mentor dropdown lists EVERY mentor, so it reads the unfiltered figures:
     the filtered stats above shrink to the one mentor picked, which would leave
     no way to switch to another without clearing first. With no mentor picked
     this is the same query as `stats` — one request, from the cache. */
  const allStats = useReviewStats()
  const mentors = useMemo(
    () => [...(allStats.data?.instructors ?? [])].sort((x, y) => x.name.localeCompare(y.name)),
    [allStats.data],
  )
  /* An instructor only ever sees their own submissions — nothing to choose. */
  const { data: me } = useCurrentUser()
  const showMentorFilter = me?.role !== 'instructor' && mentors.length > 0

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Assignments" note="Work students sent after a live class. Approve it, or send it back with a reason." />
      <StatCards stats={stats.data} loading={stats.isLoading} />
      <InstructorPanel rows={stats.data?.instructors ?? []} selected={instructorId} onSelect={setInstructorId} loading={stats.isLoading} />

      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Student, mentor, class or title" value={search} onChange={setSearch} className="w-full sm:w-72" />
        <div className="scrollbar-none max-w-full overflow-x-auto"><KSegment label="Status" value={tab} onChange={setTab} options={TABS} /></div>
        {/* Mentor filter — the same filter as the "By instructor" panel above,
            so picking here or clicking a row there keeps both in step. */}
        {showMentorFilter && (
          <KSelect aria-label="Mentor" value={instructorId} onChange={e => setInstructorId(e.target.value)} className="w-auto max-w-full">
            <option value="">All mentors</option>
            {mentors.map(m => <option key={m.id} value={m.id}>{m.name}{m.pending > 0 ? ` (${m.pending} waiting)` : ''}</option>)}
          </KSelect>
        )}
      </div>

      {server.loading ? <Loading /> : server.error ? (
        <KNotice tone="red" action={<KButton small onClick={() => server.refetch()}>Try again</KButton>}>The queue could not be loaded. {(server.error as any)?.response?.data?.error?.message ?? 'Please try again.'}</KNotice>
      ) : list.length === 0 ? (
        <div className="rounded-[14px] border border-k-line bg-k-card">
          <KEmpty icon={<ClipboardList size={26} />} title={search ? 'Nothing matches that search' : tab === 'pending' ? 'Nothing waiting for you' : 'Nothing here'} body={search ? 'Try other words.' : 'Submissions appear here as students send them.'} />
        </div>
      ) : <ul className="grid max-w-4xl grid-cols-[minmax(0,1fr)] gap-3">{list.map(a => <ReviewCard key={a.id} a={a} />)}</ul>}
      <KPager id="assignments" label="assignments" server={server} />
    </div>
  )
}
