'use client'
/* The Dashboard (phase 2, 2026-12-22): what needs doing first, then today's
   classes, then the figures. A mentor gets "My day": the same first two, their
   own only, and their points. Each box asks only for what the person may see. */
import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowRight, CalendarCheck, CalendarX2, CheckCircle2, Inbox, LifeBuoy, ListChecks, MessageCircle, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BarSeries, KButton, KEmpty, KPageHeader, KRise, KSegment, KStatus, SPRING, type BarPoint, type KTone } from '@/components/kit'
import { useMenu } from '@/components/layout/AppMenu'
import { useCurrentUser } from '@/lib/api/user'
import { useAdminBookingStats, useAllLiveClasses, type LiveClass } from '@/lib/api/liveClasses'
import { useEnrollmentRequests } from '@/lib/api/enrollmentRequests'
import { useUnreadSupportCount } from '@/lib/api/support'
import { useVerifyList } from '@/lib/api/classVerification'
import { useStaffUnread } from '@/lib/api/chat'
import { useAdminStats, useCompletionStats, useEnrollmentsTimeseries, useRevenueTimeseries, useTopCourses } from '@/lib/api/stats'
import { useMyKpis } from '@/lib/api/mentorKpis'
import { useWallet, walletThisMonth } from '@/lib/api/wallet'
import { useOrgCurrency } from '@/lib/currency'
import { teaches } from '@/lib/teaching'
import { datetimeLocalToISO, foreignZoneTag, isoToDatetimeLocal, zoneOf } from '@/lib/timezone'

const num = (n: number) => n.toLocaleString('en-US')

export function Dashboard() {
  const { data: user } = useCurrentUser(), { allowed } = useMenu()
  if (!user) return null
  const mentor = user.role === 'instructor', first = user.name?.split(' ')[0] ?? '', hour = Number(isoToDatetimeLocal(new Date().toISOString()).slice(11, 13))
  return (
    <div className="mx-auto grid max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-6">
      <KRise><KPageHeader title={`Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${first ? `, ${first}` : ''}`} note={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} /></KRise>
      <section aria-labelledby="attention">
        <h2 id="attention" className="mb-2.5 text-lg font-bold">Needs attention</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {allowed.has('/enrollment-requests') && <Requests />}
          {allowed.has('/class-verification') && <Verify />}
          {allowed.has('/bookings') && <Marking />}
          {allowed.has('/support') && <Support />}
          {teaches(user) && allowed.has('/messages') && <Messages />}
        </div>
      </section>
      {allowed.has('/live-classes') && <KRise i={3}><Today mentor={mentor} /></KRise>}
      <Personal kpis={mentor && allowed.has('/mentor-kpis')} />
      {!mentor && <Figures revenue={['super_admin', 'admin'].includes(user.role)} />}
    </div>
  )
}

/* ── Needs attention ── */
const MLink = motion.create(Link)
const LIFT = { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, whileHover: { y: -3 }, whileTap: { scale: 0.98 }, transition: SPRING }
interface Asked { data?: number; isLoading: boolean; isError: boolean }
function Waiting({ q, label, none, href, icon: Icon, note }: { q: Asked; label: string; none: string; href: string; icon: LucideIcon; note?: string }) {
  const clear = q.data === 0
  return (
    <MLink {...LIFT} href={href} className="group flex min-h-[92px] items-center gap-3.5 rounded-[14px] border border-k-line bg-k-card p-4 hover:border-k-strong">
      <span className={cn('grid h-11 w-11 flex-none place-items-center rounded-[12px]', clear ? 'bg-k-green-bg text-k-green' : q.data ? 'bg-k-amber-bg text-k-amber' : 'bg-k-raise text-k-mute')}>{clear ? <CheckCircle2 size={20} aria-hidden /> : <Icon size={20} aria-hidden />}</span>
      <span className="min-w-0 flex-1">
        {q.data === undefined && q.isLoading ? <span aria-label="Loading" className="block h-6 w-12 animate-pulse rounded bg-k-raise" /> : clear ? null : <span className="block text-2xl font-bold leading-tight tabular-nums">{q.data === undefined ? '—' : num(q.data)}</span>}
        <span className={cn('block', clear ? 'font-semibold' : 'text-k-ink2')}>{clear ? none : q.data === undefined && q.isError ? `${label}: could not load` : label}</span>
        {!!q.data && note && <span className="block text-[13px] font-semibold text-k-red">{note}</span>}
      </span>
      <ArrowRight size={17} aria-hidden className="flex-none text-k-mute transition-transform group-hover:translate-x-1 group-hover:text-k-link" />
    </MLink>
  )
}
function Requests() {
  const q = useEnrollmentRequests('pending', undefined)
  return <Waiting q={{ ...q, data: q.data ? q.data.meta?.total_count ?? 0 : undefined }} label="Requests waiting" none="No requests waiting" href="/enrollment-requests" icon={Inbox} />
}
function Verify() {
  const q = useVerifyList({ status: 'pending' }), c = q.data?.counts
  return <Waiting q={{ ...q, data: c ? c.pending + c.overdue : undefined }} label="Classes to verify" none="Every class is verified" href="/class-verification" icon={ListChecks} note={c?.overdue ? `${num(c.overdue)} overdue` : undefined} />
}
function Marking() {
  const q = useAdminBookingStats()
  return <Waiting q={{ ...q, data: q.data?.unmarked }} label="Seats without attendance" none="All attendance is marked" href="/bookings?unmarked=1" icon={CalendarCheck} />
}
function Support() {
  const q = useUnreadSupportCount()
  return <Waiting q={q} label="Unread support messages" none="No unread support messages" href="/support" icon={LifeBuoy} />
}
function Messages() {
  const q = useStaffUnread(true)
  return <Waiting q={q} label="Unread student messages" none="No unread messages" href="/messages" icon={MessageCircle} />
}

/* ── Today's classes ── */
const STATUS: Record<LiveClass['status'], [string, KTone]> = { live: ['Live now', 'red'], scheduled: ['Coming up', 'blue'], ended: ['Ended', 'grey'], cancelled: ['Cancelled', 'grey'] }
function Today({ mentor }: { mentor: boolean }) {
  const day = isoToDatetimeLocal(new Date().toISOString()).slice(0, 10), from = datetimeLocalToISO(`${day}T00:00`)
  const q = useAllLiveClasses('all', { from, to: new Date(new Date(from).getTime() + 864e5).toISOString() }), [all, setAll] = useState(false)
  const every = q.data ?? [], cancelled = every.filter(c => c.status === 'cancelled').length
  /* Live, then what is still to come, then what has ended: at 5 pm the morning is not what you look for. */
  const rank = { live: 0, scheduled: 1, ended: 2, cancelled: 3 }
  const rows = every.filter(c => c.status !== 'cancelled').sort((a, b) => rank[a.status] - rank[b.status] || a.scheduledStart.localeCompare(b.scheduledStart)), shown = all ? rows : rows.slice(0, 6)
  return (
    <Card title={mentor ? 'My classes today' : 'Classes today'} aside={<Link href="/live-classes" className="font-semibold text-k-link hover:underline">All classes</Link>}
      note={q.data ? `${rows.length} ${rows.length === 1 ? 'class' : 'classes'}${cancelled ? `, ${cancelled} cancelled` : ''}` : undefined}>
      {q.isLoading ? <Bones /> : q.isError && !q.data ? <Failed again={() => void q.refetch()} /> : !rows.length ? <KEmpty icon={<CalendarX2 size={26} />} title="No classes today" /> : <>
        <ul className="divide-y divide-k-line">{shown.map((c, i) => { const [word, tone] = STATUS[c.status]; return (
          <motion.li key={c.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ ...SPRING, delay: Math.min(i, 8) * 0.03 }}><Link href={`/live-classes/${c.id}/attendance`} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 hover:bg-k-raise sm:grid-cols-[84px_minmax(0,1.6fr)_minmax(0,1fr)_110px_110px] sm:px-5">
            <span className="font-bold tabular-nums">{new Date(c.scheduledStart).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zoneOf(c.organizationSlug) })}{foreignZoneTag(c.organizationSlug) && <span className="block text-[12px] font-semibold text-k-mute">{foreignZoneTag(c.organizationSlug)}</span>}</span>
            <span className="min-w-0"><span className="block truncate font-semibold">{c.title}</span><span className="block truncate text-k-mute">{c.course?.title}<span className="sm:hidden">{!mentor && c.instructor?.name ? `, ${c.instructor.name}` : ''}</span></span></span>
            <span className="hidden truncate sm:block">{c.instructor?.name ?? 'No mentor'}</span>
            <span className="hidden tabular-nums text-k-ink2 sm:block">{c.sessionCapacity > 0 ? `${c.bookedCount} of ${c.sessionCapacity}` : `${c.bookedCount} booked`}</span>
            <span className="justify-self-end"><KStatus tone={tone}>{word}</KStatus></span>
          </Link></motion.li>) })}</ul>
        {rows.length > 6 && <div className="border-t border-k-line p-2 text-center"><KButton small tone="quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</KButton></div>}
      </>}
    </Card>
  )
}

/* ── The person's own month: wallet and points. Nothing at all when there is nothing of theirs to show. ── */
function Personal({ kpis }: { kpis: boolean }) {
  const { data: w } = useWallet(walletThisMonth()), { data: k } = useMyKpis(walletThisMonth(), kpis)
  const money = (n: number) => `${w?.currency} ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const points = k && !k.closed && !k.missing && k.mentor ? k.mentor : null
  if (!w && !points) return null
  const [label, figure] = !w ? ['', 0] : w.status === 'paid' ? ['Paid in full', w.totals.paid] : w.status === 'payslip' || w.status === 'part_paid' ? ['Still to be paid', w.totals.balance] : ['Earned so far this month', w.totals.net]
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {w && <MLink {...LIFT} href="/wallet" className="rounded-[14px] border border-k-line bg-k-card p-5 hover:border-k-strong"><p className="text-k-mute">My wallet: {label.toLowerCase()}</p><p className="text-2xl font-bold tabular-nums">{w.status === 'paused' ? '—' : money(figure)}</p><p className="mt-1 text-k-ink2">Added {money(w.totals.credited)}, deducted {money(w.totals.deducted)}, paid {money(w.totals.paid)}</p></MLink>}
      {points && <MLink {...LIFT} href="/mentor-kpis" className="rounded-[14px] border border-k-line bg-k-card p-5 hover:border-k-strong"><p className="text-k-mute">My KPIs this month</p><p className="text-2xl font-bold tabular-nums">{points.score == null ? 'Not scored yet' : Math.round(points.score * 10) / 10}</p><p className="mt-1 text-k-ink2">For observation only, not used for pay</p></MLink>}
    </div>
  )
}

/* ── Figures ── */
function Figures({ revenue }: { revenue: boolean }) {
  const s = useAdminStats(), done = useCompletionStats(), top = useTopCourses(5), d = s.data, c = done.data
  const cards: [string, number | undefined, string][] = [
    ['Students', d?.totalStudents, d ? `${num(d.totalEnrollments)} enrolments` : ''], ['Courses', d?.totalCourses, d ? `${num(d.publishedCourses)} published, ${num(d.draftCourses)} drafts` : ''],
    ['Instructors', d?.totalInstructors, 'Course authors'], ['Course reviews', d?.totalReviews, 'From students'],
  ]
  return <>
    <KRise i={4}><section aria-labelledby="figures">
      <h2 id="figures" className="mb-2.5 text-lg font-bold">Figures</h2>
      {s.isError && !d ? <div className="rounded-[14px] border border-k-line bg-k-card"><Failed again={() => void s.refetch()} /></div> : <dl className="grid grid-cols-2 overflow-hidden rounded-[14px] border border-k-line bg-k-line gap-px lg:grid-cols-4">
        {cards.map(([l, v, n]) => <div key={l} className="bg-k-card p-4 sm:px-5"><dt className="text-k-mute">{l}</dt><dd><span className="block text-2xl font-bold tabular-nums">{v === undefined ? '—' : num(v)}</span><span className="text-[13px] text-k-mute">{n}</span></dd></div>)}
      </dl>}
    </section></KRise>
    <KRise i={5} className={cn('grid grid-cols-[minmax(0,1fr)] gap-6', revenue && 'lg:grid-cols-2')}><Enrolments />{revenue && <Revenue />}</KRise>
    <KRise i={6} className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
      <Card title="Most enrolled courses" aside={<Link href="/courses" className="font-semibold text-k-link hover:underline">All courses</Link>}>
        {top.isLoading ? <Bones /> : top.isError && !top.data ? <Failed again={() => void top.refetch()} /> : !top.data?.length ? <KEmpty title="No courses yet" /> :
          <ol className="divide-y divide-k-line">{top.data.map(x => <li key={x.id}><Link href={`/courses/${x.id}`} className="flex min-h-12 items-center gap-3 px-5 py-2 hover:bg-k-raise"><span className="min-w-0 flex-1 truncate font-semibold">{x.title}</span><span className="flex-none tabular-nums text-k-ink2">{num(x.enrolledCount)} enrolled</span></Link></li>)}</ol>}
      </Card>
      <Card title="Course completion">
        {done.isLoading ? <Bones /> : !c ? <Failed again={() => void done.refetch()} /> : <div className="px-5 pb-5">
          <p><b className="text-2xl tabular-nums">{Math.round(c.completionRate * 10) / 10}%</b> <span className="text-k-mute">of enrolments finished, not counting those who left</span></p>
          <div aria-hidden className="mt-2 h-2.5 overflow-hidden rounded-full bg-k-raise"><motion.div className="h-full rounded-full bg-k-chart" initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, c.completionRate))}%` }} transition={{ duration: 0.7, ease: 'easeOut' }} /></div>
          <dl className="mt-4 grid gap-1.5">{([['Finished', c.completed], ['Still learning', c.active], ['Left', c.dropped]] as const).map(([l, v]) => <div key={l} className="flex justify-between"><dt className="text-k-mute">{l}</dt><dd className="font-semibold tabular-nums">{num(v)}</dd></div>)}</dl>
        </div>}
      </Card>
    </KRise>
  </>
}

/* The points come as 'YYYY-MM-DD' days: read and written in UTC, so no zone can move one. */
const dayWord = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
/** More than 60 columns cannot be told apart: weeks of seven days instead, the last one ending today. */
function weekly(p: { date: string; value: number }[]): BarPoint[] {
  const out: BarPoint[] = []
  for (let end = p.length; end > 0; end -= 7) { const part = p.slice(Math.max(0, end - 7), end); out.unshift({ label: part.length > 1 ? `${dayWord(part[0]!.date)} to ${dayWord(part.at(-1)!.date)}` : dayWord(part[0]!.date), value: part.reduce((n, x) => n + x.value, 0) }) }
  return out
}
function Enrolments() {
  const q = useEnrollmentsTimeseries(30), total = q.data?.reduce((n, p) => n + p.count, 0) ?? 0
  return <Card title="New enrolments" note="Last 30 days">{q.isLoading ? <Bones /> : !q.data ? <Failed again={() => void q.refetch()} /> : <div className="px-5 pb-5"><p className="text-2xl font-bold tabular-nums">{num(total)}</p>{total ? <BarSeries title="New enrolments, last 30 days" unit="Day" points={q.data.map(p => ({ label: dayWord(p.date), value: p.count }))} /> : <p className="py-10 text-center text-k-mute">No enrolments in the last 30 days.</p>}</div>}</Card>
}
function Revenue() {
  const [days, setDays] = useState<'30' | '90' | '365'>('30'), q = useRevenueTimeseries(Number(days)), cur = useOrgCurrency()
  /* An order is kept in its academy's money (AED or INR). Added across academies the sum is in no currency at all, so it is not shown. */
  const mixed = cur.code === 'USD', total = q.data?.reduce((n, p) => n + p.amount, 0) ?? 0
  const money = (minor: number) => `${cur.symbol}${(minor / 100).toLocaleString(cur.code === 'INR' ? 'en-IN' : 'en-US', { maximumFractionDigits: 0 })}`
  return (
    <Card title="Revenue" note="Paid orders" aside={!mixed && <KSegment label="Period" value={days} onChange={setDays} options={[['30', '30 days'], ['90', '90 days'], ['365', '1 year']]} />}>
      {mixed ? <KEmpty title="Choose one academy" body="Dubai is paid in AED and Bangalore in INR, so the two cannot be added together. Pick an academy at the top of the page." />
        : q.isLoading ? <Bones /> : !q.data ? <Failed again={() => void q.refetch()} /> : <div className="px-5 pb-5"><p className="text-2xl font-bold tabular-nums">{money(total)}</p>
          {total ? <BarSeries title={`Revenue, last ${days} days`} unit={days === '30' ? 'Day' : 'Week'} format={money} busy={q.isFetching} points={days === '30' ? q.data.map(p => ({ label: dayWord(p.date), value: p.amount })) : weekly(q.data.map(p => ({ date: p.date, value: p.amount })))} /> : <p className="py-10 text-center text-k-mute">No paid orders in this period.</p>}</div>}
    </Card>
  )
}

/* ── Pieces ── */
function Card({ title, note, aside, children }: { title: string; note?: string; aside?: ReactNode; children: ReactNode }) {
  return <section aria-label={title} className="overflow-hidden rounded-[14px] border border-k-line bg-k-card"><div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 pt-4 sm:px-5"><div className="min-w-0 flex-1"><h2 className="text-lg font-bold">{title}</h2>{note && <p className="text-k-mute">{note}</p>}</div>{aside}</div>{children}</section>
}
const Bones = () => <div role="status" aria-label="Loading" className="grid gap-4 px-5 pb-6 pt-2">{[70, 55, 62].map(w => <span key={w} className="h-4 animate-pulse rounded bg-k-raise" style={{ width: `${w}%` }} />)}</div>
const Failed = ({ again }: { again: () => void }) => <KEmpty title="Could not load this" body="The server did not answer." action={<KButton onClick={again}>Try again</KButton>} />
