'use client'
/* ─────────────────────────────────────────────────────────────
   The Bookings page's "Meetings" tab (2026-10-24): every 1:1 / group meeting
   booked with a mentor — from the CS Portal or LMS admin's Mentor
   Calendar — with its participants and who booked it. Stat cards on top;
   clicking one shows just those meetings. A row opens the meeting in full.
   Shares the page's date range; an admin can pick one mentor.
───────────────────────────────────────────────────────────── */
import { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { readMeetings, useMentorMeetings, type MeetingBucket, type MentorMeetingRow } from '@/lib/api/meetings'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useSettled } from '@/hooks/useSettled'
import { getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'
import { StatTiles } from '@/components/courses/StatTiles'
import { DataGrid, KDialog, KEmpty, KSearch, KSelect, KStatus, useServerRows, type GridColumn, type KTone } from '@/components/kit'

const CARDS: [Exclude<MeetingBucket, 'all'>, string][] = [['upcoming', 'Upcoming'], ['today', 'Today'], ['portal', 'Booked from portal'], ['completed', 'Completed'], ['cancelled', 'Cancelled']]
const KIND: Record<string, string> = { student: 'Student', client: 'Client', staff: 'Staff' }
const STATUS: Record<string, { label: string; tone: KTone }> = {
  upcoming:  { label: 'Upcoming',  tone: 'blue' },
  live:      { label: 'Now',       tone: 'green' },
  completed: { label: 'Done',      tone: 'grey' },
  cancelled: { label: 'Cancelled', tone: 'red' },
}
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const via = (m: MentorMeetingRow) => (m.bookedVia === 'portal' ? 'CS Portal' : 'LMS')

export function MeetingsView({ dateFrom, dateTo, isInstructor, mentors }: {
  dateFrom: string; dateTo: string; isInstructor: boolean
  mentors: Array<{ id: string; name: string }>
}) {
  /* Filters in the address bar (lib/useQueryState.ts), m-prefixed so they never
     clash with the class-bookings keys the page writes (?status, ?q…). */
  const [bucket] = useQueryState<MeetingBucket>('mbucket', 'all')
  const [mentorId, setMentorId] = useQueryState('mentor', '')
  const [search, setSearch] = useQueryState('mq', '', { history: 'replace' })
  const q = useSettled(search.trim())
  const [open, setOpen] = useState<MentorMeetingRow | null>(null)
  const asked = { dateFrom, dateTo, bucket, search: q || undefined, instructorId: isInstructor ? undefined : mentorId || undefined }
  const server = useServerRows<MentorMeetingRow>({ id: 'meetings', queryKey: ['admin', 'meetings'], params: asked, read: readMeetings(asked), max: 200, pageKey: 'mpage' })
  /* The cards count the whole filter, so they come apart from the page of rows. */
  const { data } = useMentorMeetings({ ...asked, per_page: 1 })
  const stats = data?.stats, showing = CARDS.find(([k]) => k === bucket)?.[1]

  const columns = useMemo<GridColumn<MentorMeetingRow>[]>(() => [
    { id: 'title', header: 'Meeting', main: true, width: 240, value: m => m.title },
    { id: 'when', header: 'When', type: 'date', width: 200, value: m => isoToDatetimeLocal(m.scheduledStart, getActiveTimeZone()), text: m => when(m.scheduledStart) },
    { id: 'status', header: 'Status', width: 125, value: m => STATUS[m.status]?.label, cell: m => <KStatus tone={STATUS[m.status]?.tone ?? 'grey'}>{STATUS[m.status]?.label ?? m.status}</KStatus> },
    { id: 'people', header: 'Participants', width: 230, value: m => m.attendees.map(a => a.name).join(', ') },
    ...(isInstructor ? [] : [{ id: 'mentor', header: 'Mentor', width: 170, value: m => m.mentor?.name } satisfies GridColumn<MentorMeetingRow>]),
    { id: 'kind', header: 'Kind', width: 110, value: m => KIND[m.kind] ?? m.kind },
    { id: 'length', header: 'Length', type: 'number', width: 105, value: m => m.durationMins, text: m => `${m.durationMins} min` },
    { id: 'via', header: 'Booked in', width: 130, value: via },
    { id: 'by', header: 'Booked by', width: 230, value: m => m.bookedByEmail },
  ], [isInstructor])

  return (
    <>
      {/* Click one to see just those. */}
      <StatTiles items={CARDS.map(([key, label]) => ({ label, value: stats?.[key], active: bucket === key, onClick: () => setQueryParams({ mbucket: bucket === key ? null : key }) }))} />
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search title, person, booker" value={search} onChange={setSearch} className="w-full sm:w-80" />
        {!isInstructor && <KSelect aria-label="Mentor" value={mentorId} onChange={e => setMentorId(e.target.value)} className="w-auto max-w-[220px]"><option value="">All mentors</option>{mentors.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</KSelect>}
      </div>
      <DataGrid id="meetings" label="Meetings" server={server} columns={columns} rowId={m => m.id} onOpen={setOpen} exportName="meetings"
        empty={<KEmpty title={showing ? `No meetings in "${showing}" for these dates` : 'No meetings for these dates'} />} />

      <KDialog open={!!open} onClose={() => setOpen(null)} title={open?.title ?? 'Meeting'} side>
        {open && (
          <div className="grid gap-5">
            <dl className="divide-y divide-k-line">{([
              ['Status', <KStatus key="s" tone={STATUS[open.status]?.tone ?? 'grey'}>{STATUS[open.status]?.label ?? open.status}</KStatus>],
              ['Kind', `${KIND[open.kind] ?? open.kind} meeting`],
              ['When', `${when(open.scheduledStart)}, ${open.durationMins} min`],
              ['Mentor', open.mentor?.name],
              [open.isOnline ? 'Online' : 'Place', !open.isOnline ? open.location || 'In person' : open.meetingUrl ? <Out key="m" href={open.meetingUrl}>Join the meeting</Out> : 'No link yet'],
              ['Recording', open.recordingUrl && <Out key="r" href={open.recordingUrl}>Watch the recording</Out>],
              ['Booked by', `${open.bookedByEmail}, in the ${via(open)}`],
            ] as [string, React.ReactNode][]).filter(f => f[1]).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="flex-none text-k-mute">{k}</dt><dd className="min-w-0 break-words text-right font-semibold">{v}</dd></div>)}</dl>
            <section><h3 className="mb-2 font-bold">Participants ({open.attendees.length})</h3>
              <ul className="grid gap-1.5">{open.attendees.map((a, k) => (
                <li key={k} className="flex flex-wrap items-center justify-between gap-x-3 rounded-[10px] bg-k-raise px-3 py-2"><b>{a.name}</b>{a.email && <a href={`mailto:${a.email}`} className="break-all text-k-link hover:underline">{a.email}</a>}</li>
              ))}</ul>
            </section>
            {open.notes && <section><h3 className="mb-2 font-bold">Notes</h3><p className="whitespace-pre-wrap rounded-[10px] bg-k-raise p-3">{open.notes}</p></section>}
          </div>
        )}
      </KDialog>
    </>
  )
}

const Out = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-k-link hover:underline">{children}<ExternalLink size={13} aria-hidden /></a>
