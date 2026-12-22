'use client'

import { useQueryState } from '@/lib/useQueryState'
import { useExpressMembersStats, type ExpressMemberStatus } from '@/lib/api/expressMembers'
import { KPageHeader, KSearch, KSegment } from '@/components/kit'
import { ExpressTable } from '@/components/viewers/ExpressTable'
import { Tiles } from '@/components/viewers/parts'

export default function ExpressMembersPage() {
  /* Every filter in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [status, setStatus] = useQueryState<ExpressMemberStatus>('status', 'all')
  const [search, setSearch] = useQueryState('q', '', { history: 'replace' })
  const { data: stats } = useExpressMembersStats()

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Express members" note="Quick sign-ups: only an email, a name and a country." />
      <Tiles items={[['Total', stats?.total], ['Active', stats?.active], ['Blocked', stats?.blocked]]} />
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search name or email" value={search} onChange={setSearch} className="w-full sm:w-72" />
        <KSegment label="Status" value={status} onChange={setStatus} options={[['all', 'All'], ['active', 'Active'], ['blocked', 'Blocked']]} />
      </div>
      <ExpressTable status={status} search={search} />
    </div>
  )
}
