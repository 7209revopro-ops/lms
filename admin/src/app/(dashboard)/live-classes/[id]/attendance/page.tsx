'use client'

import { use, useMemo } from 'react'
import { UserCheck, UserX, Users } from 'lucide-react'
import { useEveryBooking, useLiveClassById, useUpdateAttendance, type ClassBooking } from '@/lib/api/liveClasses'
import { foreignZoneTag, isoToDatetimeLocal, zoneOf } from '@/lib/timezone'
import { hasJoined, joinedLabel } from '@/lib/attendance'
import { CsTag, csName, csTeam } from '@/components/ui/CsTag'
import { useToast } from '@/store/ui.store'
import { DataGrid, KButton, KEmpty, KPageHeader, KStatus, type GridColumn, type KTone } from '@/components/kit'
import { StatTiles } from '@/components/courses/StatTiles'
import { BackLink } from '@/components/courses/LinkButton'

const STATUS: Record<string, { word: string; tone: KTone }> = {
  attended:  { word: 'Present',   tone: 'green' },
  missed:    { word: 'Absent',    tone: 'red' },
  cancelled: { word: 'Cancelled', tone: 'grey' },
  booked:    { word: 'Booked',    tone: 'blue' },
}
const statusOf = (b: ClassBooking) => (hasJoined(b) ? { word: 'Joined', tone: 'green' as KTone } : STATUS[b.status] ?? STATUS.booked)
const NONE: ClassBooking[] = []

export default function AttendancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { data: session } = useLiveClassById(id)
  /* Every seat of the class, however many there are: a register that is quietly missing students is worse than
     none. Past the 5000 the grid can load, it says so. */
  const { data, isLoading, isError, refetch } = useEveryBooking({ liveClassId: id })
  const { mutate: mark, isPending, variables } = useUpdateAttendance()
  const toast = useToast()
  const rows = data?.rows ?? NONE
  const zone = zoneOf((session as any)?.organizationSlug)
  const count = (f: (b: ClassBooking) => boolean) => rows.filter(f).length
  const attended = count(b => b.status === 'attended'), joined = count(hasJoined)
  const marking = isPending ? variables?.id : null

  const columns = useMemo<GridColumn<ClassBooking>[]>(() => {
    const time = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone })
    return [
      { id: 'student', header: 'Student', main: true, width: 220, value: b => b.userId?.name ?? 'Unknown' },
      { id: 'status', header: 'Status', width: 120, value: b => statusOf(b).word, cell: b => <KStatus tone={statusOf(b).tone}>{statusOf(b).word}</KStatus> },
      { id: 'mark', header: 'Mark', noFilter: true, width: 215, value: () => '', cell: b => b.status === 'cancelled' ? null : (
        <span className="flex gap-1.5" onClick={e => e.stopPropagation()}>
          {(['attended', 'missed'] as const).map(v => (
            <KButton key={v} small aria-pressed={b.status === v} disabled={marking === b.id || b.status === v} icon={v === 'attended' ? <UserCheck size={14} /> : <UserX size={14} />}
              className={`max-md:min-h-11 ${b.status === v ? (v === 'attended' ? 'border-k-green-line bg-k-green-bg text-k-green disabled:opacity-100' : 'border-k-red-line bg-k-red-bg text-k-red disabled:opacity-100') : ''}`}
              /* Marking was fire-and-forget: a 403, a 401 or a
                 dropped connection looked exactly like a save,
                 so an instructor walked away believing the
                 register was taken. */
              onClick={() => mark({ id: b.id, status: v }, { onError: () => toast.error('Could not mark attendance', 'Nothing was saved. Try again.') })}>{v === 'attended' ? 'Present' : 'Absent'}</KButton>
          ))}
        </span>
      ) },
      { id: 'joined', header: 'Joined', type: 'date', width: 230, value: b => b.attendedAt && isoToDatetimeLocal(b.attendedAt, zone), text: b => joinedLabel(b, zone)?.replace(' · ', ', ') ?? '' },
      { id: 'email', header: 'Email', width: 240, value: b => b.userId?.email },
      { id: 'cs', header: 'CS', width: 190, value: b => csName(b.userId?.tetraCs), cell: b => <CsTag cs={b.userId?.tetraCs} variant="cell" /> },
      { id: 'team', header: 'CS team', width: 150, value: b => csTeam(b.userId?.tetraCs) },
      { id: 'booked', header: 'Booked on', type: 'date', width: 170, value: b => b.bookedAt && isoToDatetimeLocal(b.bookedAt, zone), text: b => (b.bookedAt ? time(b.bookedAt) : '') },
    ]
  }, [zone, marking, mark]) // eslint-disable-line react-hooks/exhaustive-deps

  const section = (session as any)?.sectionId
  const facts = session ? [
    /* This class's own academy clock — a lent instructor reads
       the borrowing academy's schedule here, not their own. */
    `${new Date(session.scheduledStart).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone })}${foreignZoneTag(session.organizationSlug) ? ` ${foreignZoneTag(session.organizationSlug)}` : ''}`,
    `${session.durationMins} min`, (session as any).course?.title, typeof section === 'object' && section?.title, (session as any).instructor?.name,
  ].filter(Boolean).join(', ') : undefined

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid gap-1"><BackLink href="/live-classes">Back to live classes</BackLink><KPageHeader title={session ? `Attendance: ${session.title}` : 'Attendance'} note={facts} /></div>
      {rows.length > 0 && <StatTiles items={[
        { label: 'Students', value: rows.length },
        { label: `Attended, ${Math.round((attended / rows.length) * 100)}% of the list`, value: attended },
        ...(joined > 0 ? [{ label: 'Joined', value: joined, hint: 'Pressed Join. Marked attended automatically once the join window closes.' }] : []),
        { label: 'Missed', value: count(b => b.status === 'missed') }, { label: 'Cancelled', value: count(b => b.status === 'cancelled') },
      ]} />}
      {/* "No bookings yet" on a FAILED fetch told an instructor the room was
          empty. On a register that is not a blank state, it is a wrong
          answer - and the register is the one thing this page is for. */}
      <DataGrid id="attendance" label="Attendance" rows={rows} total={data?.total} columns={columns} rowId={b => b.id} loading={isLoading}
        error={isError && !data ? 'Could not load the register. Nobody has been marked absent, the list just did not arrive.' : undefined} onRetry={() => void refetch()}
        exportName="attendance" empty={<KEmpty icon={<Users size={26} />} title="No bookings yet" body="Students haven't booked this session." />} />
    </div>
  )
}
