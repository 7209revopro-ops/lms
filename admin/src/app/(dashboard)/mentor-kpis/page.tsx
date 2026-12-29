'use client'
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState } from '@/lib/useQueryState'
import { kpiError, useMentorKpis, useMyKpis, useTeamKpis } from '@/lib/api/mentorKpis'
import { KpiNotice, MentorMonthView, TeamTable, dubaiMonth, kpiMonths, monthLabel, when } from '@/components/mentor-kpis/MentorKpiViews'
import { Loading } from '@/components/ui/pageParts'
import { KButton, KNotice, KPageHeader, KSelect } from '@/components/kit'

/* Mentor KPIs (the user, 2026-11-09: "show the KPI points in the LMS admin too"). Worked out in Root, shown here view
   only: an instructor their own month (My KPIs, no ranking); an admin or sub-admin their academy's mentors, a super
   admin every mentor (Mentor KPIs) — each opens to every KPI. A frozen month's figure can be sent for a correction; a
   root admin decides in Root. Observation only — not used for salary, commission, bonuses or penalties. */

const TEAM_ROLES = ['super_admin', 'admin', 'sub_admin']
const Failed = ({ error, retry }: { error: unknown; retry: () => void }) => <KNotice tone="red" action={<KButton small onClick={retry}>Try again</KButton>}>{kpiError(error)}</KNotice>

export default function MentorKpisPage() {
  const { data: user } = useCurrentUser()
  const role = user?.role ?? ''
  const isMentor = role === 'instructor'
  const isTeam = TEAM_ROLES.includes(role)
  const [month, setMonth] = useQueryState('month', dubaiMonth())
  const [view, setView] = useState<string | null>(null)
  const own = useMyKpis(month, isMentor && !view)
  const team = useTeamKpis(month, isTeam && !view)
  const one = useMentorKpis(view, month)
  const observation = (view ? one.data : own.data ?? team.data)?.observationUntil

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title={isMentor ? 'My KPIs' : 'Mentor KPIs'} note="Planned, approved and worked out in Root. Shown here to read.">
        <KSelect aria-label="Month" value={month} onChange={e => setMonth(e.target.value)} className="w-auto">{kpiMonths().map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}</KSelect>
      </KPageHeader>
      <KNotice>Observation only{observation ? ` until ${when(observation)}` : ''}: not used for salary, commission, bonuses or penalties. Anything wrong in a finished month can be sent for a correction.</KNotice>

      {view ? (
        <>
          <KButton tone="quiet" icon={<ArrowLeft size={16} />} onClick={() => setView(null)} className="w-fit max-md:min-h-11">All mentors</KButton>
          {one.isLoading ? <Loading /> : one.isError ? <Failed error={one.error} retry={() => void one.refetch()} /> : one.data?.closed || one.data?.missing ? <KpiNotice data={one.data} /> : one.data ? <MentorMonthView data={one.data} month={month} /> : null}
        </>
      ) : isMentor ? (
        own.isLoading ? <Loading /> : own.isError ? <Failed error={own.error} retry={() => void own.refetch()} /> : own.data?.closed || own.data?.missing ? <KpiNotice data={own.data} /> : own.data ? <MentorMonthView data={own.data} month={month} /> : null
      ) : isTeam ? (
        team.isLoading ? <Loading /> : team.isError ? <Failed error={team.error} retry={() => void team.refetch()} /> : team.data?.closed || team.data?.missing ? <KpiNotice data={team.data} /> : team.data ? <TeamTable data={team.data} onOpen={setView} /> : null
      ) : user ? <KNotice tone="grey">Mentor KPIs are for instructors and admins.</KNotice> : null}
    </div>
  )
}
