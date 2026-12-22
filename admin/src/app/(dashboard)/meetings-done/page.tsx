'use client'
import { useCurrentUser } from '@/lib/api/user'
import { csError, useCsMentor } from '@/lib/api/csMeetings'
import { useQueryState } from '@/lib/useQueryState'
import { DayField, Loading } from '@/components/ui/pageParts'
import { KButton, KNotice, KPageHeader, KTabs } from '@/components/kit'
import { MeetingCommissionTab, TeamMeetingsTab } from '@/components/cs-meetings/MeetingsDoneUi'

/* Meetings done (the user, 2026-11-10: "do same as the commission portal also in the lms admin") — the CS Portal's
   page for its mentors: a Senior, Junior or Sub-junior Mentor sees the Meeting commission tab only (the meetings that
   earned them commission); a Chief also their team's meetings, how each went, and Converted. Payment verification
   stays in the CS Portal. The days are Dubai days, this month unless changed. An admin (2026-11-10): what their own CS
   Portal account sees — a Super Admin or Admin every meeting and everyone's commission, a CS Manager the commission. */
const READERS = ['instructor', 'super_admin', 'admin', 'sub_admin']

const dubaiToday = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10)
const DAY = /^\d{4}-\d{2}-\d{2}$/

export default function MeetingsDonePage() {
  const { data: user } = useCurrentUser()
  const reads = READERS.includes(String(user?.role))
  const me = useCsMentor(reads)
  const today = dubaiToday()
  const [fromQ, setFrom] = useQueryState('from', '', { history: 'replace' })
  const [toQ, setTo] = useQueryState('to', '', { history: 'replace' })
  const [tabQ, setTab] = useQueryState('tab', '')
  const from = DAY.test(fromQ) ? fromQ : `${today.slice(0, 7)}-01`
  const to = DAY.test(toQ) ? toQ : today
  const tabs = (me.data?.meetings_done ?? ['commission']).map(k => [k, k === 'meetings' ? 'Meetings' : 'Meeting commission'] as const)
  const tab = tabs.some(([k]) => k === tabQ) ? tabQ : tabs[0]?.[0] ?? 'commission'
  const wrongWay = from > to

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Meetings done" note={`From the CS Portal: the meetings that earned commission${me.data?.meetings_done?.includes('meetings') ? `, and ${me.data?.viewer ? 'every' : 'your team’s'} meeting with how each went` : ''}.`} />
      {!user ? null
        : !reads ? <KNotice tone="grey">Meetings done is for mentors and admins.</KNotice>
        : me.isLoading ? <Loading />
        : me.isError ? <KNotice tone="amber" action={<KButton small onClick={() => void me.refetch()}>Try again</KButton>}>{csError(me.error, 'The CS Portal could not be asked')}</KNotice>
        : !me.data?.mentor && !me.data?.viewer ? <KNotice tone="grey">{(me.data?.message || 'Your CS Portal account isn’t a mentor’s').replace(/\.$/, '')}. This page is for the CS Portal’s mentors and admins, by the same email.</KNotice>
        : (
          <>
            {tabs.length > 1 && <KTabs label="Meetings done" value={tab} onChange={setTab} tabs={tabs} />}
            <div className="flex flex-wrap items-center gap-2.5">
              <DayField label="From" value={from} max={today} onChange={e => setFrom(e.target.value)} />
              <DayField label="To" value={to} max={today} onChange={e => setTo(e.target.value)} />
            </div>
            {wrongWay ? <KNotice tone="red">The From day is after the To day.</KNotice>
              : tab === 'meetings' ? <TeamMeetingsTab days={{ from, to }} />
              : <MeetingCommissionTab days={{ from, to }} />}
          </>
        )}
    </div>
  )
}
