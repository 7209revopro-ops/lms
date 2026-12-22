'use client'

import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/axios'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { csName, csTeam } from '@/components/ui/CsTag'
import { DayField } from '@/components/ui/pageParts'
import { DataGrid, KButton, KEmpty, KPageHeader, useServerRows, type GridColumn } from '@/components/kit'
import type { TetraCs } from '@/lib/api/tetraCs'

/* ── Types ─────────────────────────────────────────────── */
interface AttendanceRow {
  user:     { id: string; name: string; email: string , _id?:string; tetraCs?: TetraCs | null }
  total:    number
  attended: number
  missed:   number
  booked:   number
}

interface MentorScheduleRow {
  mentor:         { id: string; name: string; email: string , _id?:string}
  assigned:       number
  conducted:      number
  cancelled:      number
  completionPct:  number
}

/* ── Hooks ─────────────────────────────────────────────── */
function useMentorScheduleReport(mentorId: string, from: string, to: string) {
  return useQuery({
    queryKey: ['admin', 'reports', 'mentor-schedule', { mentorId, from, to }],
    queryFn:  () => {
      const params: Record<string, string> = {}
      if (mentorId) params.mentorId = mentorId
      if (from) params.from = from
      if (to)   params.to   = to
      return apiGet<MentorScheduleRow[]>('/admin/reports/mentor-schedule', params as any)
    },
    staleTime: 60_000,
  })
}

/* ── Columns ───────────────────────────────────────────── */
const rateOf = (r: AttendanceRow) => (r.total > 0 ? Math.round((r.attended / r.total) * 100) : 0)
function Rate({ pct }: { pct: number }) {
  return (
    <span className="flex items-center justify-end gap-2.5 max-sm:justify-start">
      <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-k-raise"><span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 80 ? 'var(--k-green-fill)' : pct >= 50 ? 'var(--k-amber-fill)' : 'var(--k-red-fill)' }} /></span>
      <span className="w-10 text-right font-semibold">{pct}%</span>
    </span>
  )
}
const MENTOR_COLUMNS: GridColumn<MentorScheduleRow>[] = [
  { id: 'mentor', header: 'Mentor', main: true, width: 210, value: r => r.mentor.name },
  { id: 'email', header: 'Email', width: 250, value: r => r.mentor.email },
  { id: 'assigned', header: 'Assigned', type: 'number', width: 115, value: r => r.assigned },
  { id: 'conducted', header: 'Conducted', type: 'number', width: 125, value: r => r.conducted },
  { id: 'cancelled', header: 'Cancelled', type: 'number', width: 120, value: r => r.cancelled },
  { id: 'completion', header: 'Completion', type: 'number', width: 170, value: r => r.completionPct, text: r => `${r.completionPct}%`, cell: r => <Rate pct={r.completionPct} /> },
]
const STUDENT_COLUMNS: GridColumn<AttendanceRow>[] = [
  { id: 'student', header: 'Student', main: true, width: 200, value: r => r.user.name },
  { id: 'email', header: 'Email', width: 240, value: r => r.user.email },
  { id: 'cs', header: 'CS', width: 160, value: r => csName(r.user.tetraCs) },
  { id: 'team', header: 'CS team', width: 140, value: r => csTeam(r.user.tetraCs) },
  { id: 'total', header: 'Total', type: 'number', width: 90, value: r => r.total },
  { id: 'attended', header: 'Attended', type: 'number', width: 115, value: r => r.attended },
  { id: 'missed', header: 'Missed', type: 'number', width: 105, value: r => r.missed },
  { id: 'pending', header: 'Pending', type: 'number', width: 105, value: r => r.booked },
  { id: 'rate', header: 'Attendance', type: 'number', width: 170, value: rateOf, text: r => `${rateOf(r)}%`, cell: r => <Rate pct={rateOf(r)} /> },
]
const NO_MENTORS: MentorScheduleRow[] = []

/* ── Page ──────────────────────────────────────────────── */
export default function ReportsPage() {
  /* Filters in the address bar (lib/useQueryState.ts). Dates fire on every keyed digit → replace. */
  const [mentorId]              = useQueryState('mentor', '')
  const [from,     setFrom]     = useQueryState('from', '', { history: 'replace' })
  const [to,       setTo]       = useQueryState('to', '', { history: 'replace' })

  const attendance     = useServerRows<AttendanceRow>({ id: 'report-attendance', queryKey: ['admin', 'reports', 'attendance'], url: '/admin/reports/attendance', params: { ...(from ? { from } : {}), ...(to ? { to } : {}) } })
  const mentorSchedule = useMentorScheduleReport(mentorId, from, to)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Reports" note="How many classes each mentor held, and how each student attended." />

      <div className="flex flex-wrap items-center gap-2.5">
        <DayField label="From" value={from} onChange={e => setFrom(e.target.value)} />
        <DayField label="To" value={to} onChange={e => setTo(e.target.value)} />
        {(from || to || mentorId) && <KButton tone="quiet" onClick={() => setQueryParams({ from: null, to: null, mentor: null })}>Clear filters</KButton>}
      </div>

      <section className="min-w-0">
        <h2 className="text-lg font-bold">Mentor schedule</h2>
        <DataGrid id="report-mentors" label="Mentor schedule" rows={Array.isArray(mentorSchedule.data) ? mentorSchedule.data : NO_MENTORS} columns={MENTOR_COLUMNS} rowId={r => r.mentor.id ?? r.mentor._id ?? r.mentor.email} height="420px"
          loading={mentorSchedule.isLoading} error={mentorSchedule.isError ? 'The mentor schedule could not be loaded.' : undefined} onRetry={() => void mentorSchedule.refetch()}
          exportName="mentor-schedule-report" empty={<KEmpty title="No mentor schedule yet" body="Mentors show here once they have classes in these days." />} />
      </section>

      <section className="min-w-0">
        <h2 className="text-lg font-bold">Attendance</h2>
        <DataGrid id="report-attendance" label="Attendance" server={attendance} columns={STUDENT_COLUMNS} rowId={r => r.user.id ?? r.user._id ?? r.user.email}
          exportName="attendance-report" empty={<KEmpty title="No attendance" body="Nobody booked a class in these days." />} />
      </section>
    </div>
  )
}
