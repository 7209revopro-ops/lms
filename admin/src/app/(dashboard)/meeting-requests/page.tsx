'use client'
import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import Link from 'next/link'
import { useCurrentUser } from '@/lib/api/user'
import { csError, useCsMentor } from '@/lib/api/csMeetings'
import { useQueryState } from '@/lib/useQueryState'
import { Loading } from '@/components/ui/pageParts'
import { KButton, KNotice, KPageHeader } from '@/components/kit'
import { MeetingRequestInbox, RequestMeetingDialog } from '@/components/cs-meetings/MeetingRequestsUi'

/* Meeting Requests (the user, 2026-11-10: "do same as the commission portal also in the lms admin") — the CS Portal's
   page for a Senior, Junior or Sub-junior Mentor: every meeting they asked for and where it stands (Needs review,
   Scheduled, Held, Follow-up, Converted, Blocked, Rejected, Taken back…), and asking for a new one. The student's CS
   picks the time and approves it in the CS Portal. A Chief books student meetings on the Mentor Calendar instead.
   An admin (2026-11-10, "show in the sidebar the meeting done and meeting request"): the requests their own CS Portal
   account decides, read only — approved or rejected in the CS Portal. */
const READERS = ['instructor', 'super_admin', 'admin', 'sub_admin']

export default function MeetingRequestsPage() {
  const { data: user } = useCurrentUser()
  const reads = READERS.includes(String(user?.role))
  const me = useCsMentor(reads)
  const viewer = !!me.data?.viewer
  /* ?new=1 opens the form — the Mentor Calendar sends a mentor here to ask for a student meeting. */
  const [asking, setAsking] = useQueryState('new', false, { history: 'replace' })
  const mayAsk = !viewer && !!me.data?.mentor && !!me.data.asks
  /* Each opening is a fresh form; the old one keeps its words while it leaves the screen. */
  const [n, setN] = useState(0)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Meeting requests" note={viewer
        ? 'Requests for student meetings that your CS Portal account decides. Read only here: approve or reject them in the CS Portal.'
        : 'Every student meeting you asked for. The student’s CS picks the time and approves it in the CS Portal. A meeting with another mentor in the last 7 days blocks a new request.'}>
        {mayAsk && <KButton tone="main" icon={<CalendarPlus size={16} />} onClick={() => { setN(x => x + 1); setAsking(true) }}>Request a meeting</KButton>}
      </KPageHeader>
      {!user ? null
        : !reads ? <KNotice tone="grey">Meeting requests are for mentors and admins.</KNotice>
        : me.isLoading ? <Loading />
        : me.isError ? <KNotice tone="amber" action={<KButton small onClick={() => void me.refetch()}>Try again</KButton>}>{csError(me.error, 'The CS Portal could not be asked')}</KNotice>
        : viewer ? <MeetingRequestInbox readOnly />
        : !me.data?.mentor ? <KNotice tone="grey">{(me.data?.message || 'Your CS Portal account isn’t a mentor’s').replace(/\.$/, '')}. Meeting requests are for the CS Portal’s mentors and admins, by the same email.</KNotice>
        : !me.data.asks ? <KNotice>As a Chief Mentor you book student meetings straight away on the <Link href="/mentor-calendar" className="font-semibold underline">Mentor Calendar</Link>. No request is needed.</KNotice>
        : <MeetingRequestInbox />}
      {mayAsk && <RequestMeetingDialog key={n} open={asking} onClose={() => setAsking(false)} />}
    </div>
  )
}
