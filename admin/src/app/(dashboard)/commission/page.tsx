'use client'
import { useCurrentUser } from '@/lib/api/user'
import { csError, useCsMentor } from '@/lib/api/csMeetings'
import { Loading } from '@/components/ui/pageParts'
import { KButton, KNotice, KPageHeader } from '@/components/kit'
import { CommissionReportView } from '@/components/cs-meetings/CommissionReportUi'

/* Commission (the user, 2026-11-10: "the commission also they can see from the lms also same as the commission portal
   have") — the CS Portal's Commission report for the instructor signed in, by the same email: a Senior / Junior /
   Sub-junior Mentor their team's, a Chief their people's. An admin (not support): what their own CS Portal account
   may read there — everyone's, or a CS Manager their location's. Read only. */
const READERS = ['instructor', 'super_admin', 'admin', 'sub_admin']

export default function CommissionPage() {
  const { data: user } = useCurrentUser()
  const reads = READERS.includes(String(user?.role))
  const me = useCsMentor(reads)
  const allowed = !!(me.data?.mentor || me.data?.viewer)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Commission" note="The CS Portal’s commission report: every credit in the period, by the person it is paid to. Read only." />
      {!user ? null
        : !reads ? <KNotice tone="grey">Commission is for mentors and admins.</KNotice>
        : me.isLoading ? <Loading />
        : me.isError ? <KNotice tone="amber" action={<KButton small onClick={() => void me.refetch()}>Try again</KButton>}>{csError(me.error, 'The CS Portal could not be asked')}</KNotice>
        : !allowed ? <KNotice tone="grey">{(me.data?.message || 'Your CS Portal account isn’t a mentor’s').replace(/\.$/, '')}. The commission is for the CS Portal’s mentors and admins, by the same email.</KNotice>
        : !me.data?.commission_report ? <KNotice tone="amber">This needs the CS Portal update (its API deploy).</KNotice>
        : <CommissionReportView />}
    </div>
  )
}
