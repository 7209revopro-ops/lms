'use client'

/* ─────────────────────────────────────────────────────────────
   Class Verification — after every class its mentor checks the attendance
   and reviews the class (reminders.job.ts asks once attendance is decided,
   reminds at +2 h, and the next morning the class turns Overdue).

   A mentor sees their own classes; admins see every mentor's, filterable by
   mentor and date. One row per class → its page (/class-verification/<id>).
───────────────────────────────────────────────────────────── */
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ClipboardCheck, Star } from 'lucide-react'
import { apiGet } from '@/lib/axios'
import { useQueryState } from '@/lib/useQueryState'
import { useCurrentUser } from '@/lib/api/user'
import { useProgramInstructors } from '@/lib/api/users'
import { verifyKeys, type VerifyList, type VerifyRow, type VerifyStatus } from '@/lib/api/classVerification'
import { getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'
import { DataGrid, KEmpty, KFilters, KInput, KPageHeader, KSelect, KStatus, KTabs, useServerRows, type GridColumn, type KTone } from '@/components/kit'
import { LinkButton } from '@/components/courses/LinkButton'

const STATUS: Record<VerifyStatus, { tab: string; word: string; tone: KTone; empty: string }> = {
  pending:  { tab: 'Pending',  word: 'Waiting for the mentor', tone: 'amber', empty: 'Nothing waiting, all caught up.' },
  overdue:  { tab: 'Overdue',  word: 'Overdue',                tone: 'red',   empty: 'Nothing overdue.' },
  verified: { tab: 'Verified', word: 'Verified',               tone: 'green', empty: 'No verified classes yet.' },
}
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/* Only for admins — a mentor's list is already just theirs, and the users
   list behind this picker is not theirs to read. */
function MentorFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useProgramInstructors()
  return (
    <KSelect aria-label="Mentor" value={value} onChange={e => onChange(e.target.value)} className="w-auto max-w-[220px]">
      <option value="">All mentors</option>
      {(data?.docs ?? []).map((u: { id: string; name: string }) => <option key={u.id} value={u.id}>{u.name}</option>)}
    </KSelect>
  )
}

export default function ClassVerificationPage() {
  const router = useRouter()
  const { data: me } = useCurrentUser()
  const isMentor = me?.role === 'instructor'
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [status, setStatus] = useQueryState<VerifyStatus>('status', 'pending')
  const [mentorId, setMentorId] = useQueryState('mentor', '')
  const [from, setFrom] = useQueryState('from', '')   // YYYY-MM-DD
  const [to, setTo] = useQueryState('to', '')
  const params = Object.fromEntries(Object.entries({ status, mentorId: isMentor ? '' : mentorId, from, to }).filter(([, v]) => v))
  /* The counts on the tabs come with the list, for every status. */
  const [counts, setCounts] = useState<VerifyList['counts']>()
  const server = useServerRows<VerifyRow>({
    id: `class-verification-${status === 'verified' ? 'done' : 'open'}`, queryKey: verifyKeys.all, params,
    read: async (page, per_page) => { const d = await apiGet<VerifyList>('/admin/class-verification', { ...params, page, per_page }); setCounts(d.counts); return { rows: d.rows, total: d.counts[status] } },
  })

  const columns = useMemo<GridColumn<VerifyRow>[]>(() => [
    { id: 'title', header: 'Class', main: true, width: 270, value: r => r.title },
    { id: 'when', header: 'When', type: 'date', width: 205, value: r => isoToDatetimeLocal(r.scheduledStart, getActiveTimeZone()), text: r => when(r.scheduledStart) },
    ...(isMentor ? [] : [{ id: 'mentor', header: 'Mentor', width: 170, value: r => r.mentor?.name } satisfies GridColumn<VerifyRow>]),
    { id: 'students', header: 'Students', type: 'number', width: 115, value: r => r.students },
    { id: 'present', header: 'Present', type: 'number', width: 110, value: r => r.attended, cell: r => <span className="text-k-green">{r.attended}</span> },
    { id: 'absent', header: 'Absent', type: 'number', width: 105, value: r => r.missed, cell: r => <span className={r.missed ? 'text-k-red' : undefined}>{r.missed}</span> },
    { id: 'status', header: 'Status', width: 195, value: r => STATUS[r.status].word, cell: r => <KStatus tone={STATUS[r.status].tone}>{STATUS[r.status].word}</KStatus> },
    ...(status === 'verified' ? [
      { id: 'by', header: 'Verified by', width: 170, value: r => r.verifiedBy ?? 'No students' },
      { id: 'at', header: 'Verified on', type: 'date', width: 205, value: r => r.verifiedAt && isoToDatetimeLocal(r.verifiedAt, getActiveTimeZone()), text: r => (r.verifiedAt ? when(r.verifiedAt) : '') },
      { id: 'rating', header: 'Rating', type: 'number', width: 105, value: r => r.rating, cell: r => r.rating ? <span className="inline-flex items-center gap-1"><Star size={13} aria-hidden fill="currentColor" className="text-k-amber" />{r.rating}</span> : <span className="text-k-mute">—</span> },
    ] satisfies GridColumn<VerifyRow>[] : []),
    { id: 'course', header: 'Course', width: 210, value: r => r.course?.title },
    { id: 'delivery', header: 'Delivery', width: 120, value: r => (r.isOnline ? 'Online' : 'In person') },
    { id: 'language', header: 'Language', width: 120, value: r => r.language },
    { id: 'actions', header: 'Actions', noFilter: true, width: 105, value: () => '', cell: r => <span onClick={e => e.stopPropagation()}><LinkButton small href={`/class-verification/${r.id}`} className="max-md:min-h-11">{r.status === 'verified' ? 'View' : 'Verify'}</LinkButton></span> },
  ], [isMentor, status])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Class verification" note={isMentor
        ? 'After each class, check who attended and add a short review. Reminders go out 2 hours after the class, and it turns overdue the next morning.'
        : 'Each mentor checks the attendance and reviews their class after it ends. Overdue classes were not verified by the next morning.'} />

      <KTabs label="Verification" value={status} onChange={setStatus} tabs={(Object.keys(STATUS) as VerifyStatus[]).map(k => [k, counts ? `${STATUS[k].tab} (${counts[k] ?? 0})` : STATUS[k].tab] as [VerifyStatus, string])} />
      <div className="flex flex-wrap items-center gap-2.5">
        <KFilters on={[!isMentor && mentorId, from || to].filter(Boolean).length} onClear={() => { setMentorId(''); setFrom(''); setTo('') }}>
        {!isMentor && me && <MentorFilter value={mentorId} onChange={setMentorId} />}
        <span className="flex items-center gap-2 max-sm:w-full">
          <KInput type="date" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" className="sm:w-[145px]" />
          <span className="text-k-mute">to</span>
          <KInput type="date" value={to} onChange={e => setTo(e.target.value)} aria-label="To" className="sm:w-[145px]" />
        </span>
        </KFilters>
      </div>

      <DataGrid key={status} id={`class-verification-${status === 'verified' ? 'done' : 'open'}`} label="Classes to verify" server={server} columns={columns} rowId={r => r.id}
        onOpen={r => router.push(`/class-verification/${r.id}`)}
        exportName="class-verification" empty={<KEmpty icon={<ClipboardCheck size={26} />} title={STATUS[status].empty} />} />
    </div>
  )
}
