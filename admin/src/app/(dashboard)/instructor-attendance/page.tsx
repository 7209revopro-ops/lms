'use client'

import { CheckCircle2 } from 'lucide-react'
import type { NoShowAlert } from '@/lib/api/instructorAttendance'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { DataGrid, KEmpty, KPageHeader, KStatus, useServerRows, type GridColumn } from '@/components/kit'

/* The academy's own clock (lib/timezone installs it on toLocale*). */
const fmtDate = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
/** Null for a mentor who never came. */
const minutesLate = (a: NoShowAlert) => (a.instructorJoinedAt ? Math.max(0, Math.round((new Date(a.instructorJoinedAt).getTime() - new Date(a.scheduledStart).getTime()) / 60_000)) : null)

const COLUMNS: GridColumn<NoShowAlert>[] = [
  { id: 'class', header: 'Class', main: true, width: 260, value: a => a.title, cell: a => <span title={a.title}>{a.title}</span> },
  { id: 'scheduled', header: 'Scheduled', type: 'date', width: 200, value: a => isoToDatetimeLocal(a.scheduledStart), text: a => fmtDate(a.scheduledStart) },
  { id: 'outcome', header: 'Outcome', width: 140, value: a => (a.instructorJoinedAt ? 'Joined late' : 'Never joined'), cell: a => <KStatus tone={a.instructorJoinedAt ? 'amber' : 'red'}>{a.instructorJoinedAt ? 'Joined late' : 'Never joined'}</KStatus> },
  { id: 'late', header: 'Minutes late', type: 'number', width: 135, value: minutesLate },
  { id: 'instructor', header: 'Instructor', width: 180, value: a => a.instructor?.name },
  { id: 'email', header: 'Email', width: 230, value: a => a.instructor?.email },
  { id: 'course', header: 'Course', width: 240, value: a => a.course?.title },
  { id: 'type', header: 'Type', width: 110, value: a => a.type.charAt(0).toUpperCase() + a.type.slice(1) },
]

export default function InstructorAttendancePage() {
  const server = useServerRows<NoShowAlert>({ id: 'instructor-attendance', queryKey: ['admin', 'instructor-attendance'], url: '/admin/live-classes/no-shows' })
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Instructor attendance" note="Classes whose mentor had not joined 5 minutes after the start. The mentor, your academy's admins and the programme's sub admins were alerted at the time." />
      <DataGrid id="instructor-attendance" label="Classes the mentor missed or joined late" server={server} sort={{ id: 'scheduled', dir: 'desc' }} columns={COLUMNS} rowId={a => a.id}
        exportName="instructor-attendance" empty={<KEmpty icon={<CheckCircle2 size={26} />} title="No alerts" body="Every mentor has been on time." />} />
    </div>
  )
}
