'use client'
/* ─────────────────────────────────────────────────────────────
   Commission (the user, 2026-11-10: "the commission also they can see from
   the lms also same as the commission portal have") — the CS Portal's
   Commission report, for the instructor signed in here: every commission
   credit in the period, by the person it is paid to — their own level vs
   their pool shares, from bonuses vs deposits — by person, team or month.
   Every number opens the credits behind it. Whose: as on the CS Portal page —
   a Senior / Junior / Sub-junior Mentor their team's, a Chief their people's,
   an admin's account everyone's. Read only; USD there, AED here at 3.67.
───────────────────────────────────────────────────────────── */
import { useMemo, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { useQueryState } from '@/lib/useQueryState'
import {
  AED_PER_USD, csError, useCommissionCredits, useCommissionReport, useReportFilterOptions,
  type CommissionAsk, type CommissionCredit, type CommissionPick, type CommissionReportRow,
} from '@/lib/api/csMeetings'
import { StatTile } from '@/components/ui/pageParts'
import { DataGrid, KEmpty, KIconButton, KInput, KLayer, KNotice, KSearch, KSegment, KSelect, KStatus, type Filters, type GridColumn } from '@/components/kit'
import { filterRows } from '@/components/kit/grid-logic'
import { dubaiAt } from './MeetingRequestsUi'

const aed = (usd?: number) => `AED ${(Number(usd || 0) * AED_PER_USD).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const aedNumber = (usd?: number) => Math.round(Number(usd || 0) * AED_PER_USD * 100) / 100
const plain = (usd?: number) => aedNumber(usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const num = (n?: number) => Number(n || 0).toLocaleString('en-US')
const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }) : '')
const monthName = (m?: string) => { const [y, mm] = String(m ?? '').split('-').map(Number); return y && mm ? new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—' }
const PERIODS: Array<[string, string]> = [['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Pick days']]
const VIEWS: Array<['people' | 'teams' | 'months', string]> = [['people', 'By person'], ['teams', 'By team'], ['months', 'By month']]
const SCOPE_TEXT: Record<string, string> = { all: 'Everyone’s', location: 'Your location’s', team: 'Your team’s', own: 'Your own' }

const NO_ROWS: CommissionReportRow[] = [], NO_CREDITS: CommissionCredit[] = []

type Opened = CommissionPick & { title: string }

export function CommissionReportView() {
  const [period, setPeriod] = useQueryState('period', 'month')
  const [from, setFrom] = useQueryState('from', '', { history: 'replace' })
  const [to, setTo] = useQueryState('to', '', { history: 'replace' })
  const [location, setLocation] = useQueryState('location', 'all')
  const [team, setTeam] = useQueryState('team', 'all')
  const [cs, setCs] = useQueryState('person', 'all')
  const [view, setView] = useQueryState<'people' | 'teams' | 'months'>('view', 'people')
  const [opened, setOpened] = useState<Opened | null>(null), [open, setOpen] = useState(false)

  const custom = period === 'custom'
  const ready = !custom || (!!from && !!to)
  const params: CommissionAsk = {
    period, ...(custom ? { from, to } : {}),
    ...(location !== 'all' ? { location } : {}), ...(team !== 'all' ? { team } : {}), ...(cs !== 'all' ? { cs } : {}),
  }
  const filters = useReportFilterOptions(true)
  const report = useCommissionReport(params, ready)
  const d = report.data
  const scope = d?.scope ?? filters.data?.scope
  const people = useMemo(() => (filters.data?.people ?? []).filter(p => team === 'all' || p.team_id === team), [filters.data, team])
  const rows: CommissionReportRow[] = d?.[view] ?? NO_ROWS

  const firstOf = (r: CommissionReportRow) => (view === 'months' ? monthName(r.month) : view === 'teams' ? r.team : r.name) || '—'
  /** Which row a number is on, for the CS Portal: the total, a person, a team ("-" for none) or a month. */
  const pickOf = (r: CommissionReportRow | 'total'): Omit<CommissionPick, 'bucket'> => (r === 'total' ? { view: 'total', key: '' }
    : view === 'teams' ? { view: 'team', key: r.id || '-' } : view === 'months' ? { view: 'month', key: r.month ?? '' } : { view: 'person', key: r.id ?? '' })
  /** A number that opens the credits behind it — plain when there is nothing behind it. */
  const opener = (bucket: string, r: CommissionReportRow | 'total', label: string, children: React.ReactNode) => {
    const src = r === 'total' ? d?.total : r
    const n = Number((src as Record<string, unknown> | undefined)?.[bucket])
    if (!(n > 0)) return children
    const name = r === 'total' ? 'everyone' : firstOf(r)
    return (
      <button type="button" title="See the credits behind this number" onClick={() => { setOpened({ bucket, ...pickOf(r), title: `${label}, ${name}` }); setOpen(true) }}
        className="rounded-[6px] text-left font-[inherit] tabular-nums underline decoration-k-strong decoration-dotted underline-offset-4 hover:bg-k-raise hover:text-k-link hover:decoration-solid max-md:min-h-11">{children}</button>
    )
  }
  const place = (l?: string) => (l === 'bangalore' ? 'Bangalore' : l === 'dubai' ? 'Dubai' : '')
  /** An amount or a count that opens its credits. */
  const money = (bucket: 'count' | 'own' | 'pool' | 'bonus' | 'deposit', header: string, sum: 'usd' | 'own_usd' | 'pool_usd' | 'bonus_usd' | 'deposit_usd'): GridColumn<CommissionReportRow> => (
    { id: sum, header: `${header} (AED)`, type: 'number', width: bucket === 'count' ? 210 : 165, value: r => aedNumber(r[sum]), text: r => plain(r[sum]), cell: r => (r[bucket] ? opener(bucket, r, header, bucket === 'count' ? <b>{plain(r[sum])}</b> : plain(r[sum])) : <span className="text-k-mute">—</span>) })
  const count = (bucket: 'count' | 'own' | 'pool' | 'bonus' | 'deposit', header: string): GridColumn<CommissionReportRow> => (
    { id: bucket, header, type: 'number', width: 145, value: r => r[bucket] ?? 0, cell: r => opener(bucket, r, header, num(r[bucket])) })
  const columns: GridColumn<CommissionReportRow>[] = [
    view === 'months' ? { id: 'name', header: 'Month', main: true, width: 150, type: 'date', value: r => r.month, text: firstOf } : { id: 'name', header: view === 'teams' ? 'Team' : 'Person', main: true, width: 200, value: firstOf },
    ...(view === 'people' ? [{ id: 'team', header: 'Team', width: 150, value: (r: CommissionReportRow) => r.team }] : []),
    ...(view !== 'months' ? [{ id: 'location', header: 'Location', width: 125, value: (r: CommissionReportRow) => (view === 'teams' ? place(r.location) || 'Dubai' : place(r.location)) }] : []),
    money('count', 'Total commission', 'usd'), money('own', 'Own', 'own_usd'), money('pool', 'Pool share', 'pool_usd'), money('bonus', 'Bonus', 'bonus_usd'), money('deposit', 'Deposit', 'deposit_usd'),
    count('count', 'Credits'), count('own', 'Own credits'), count('pool', 'Pool credits'), count('bonus', 'Bonus credits'), count('deposit', 'Deposit credits'),
    { id: 'students', header: 'Students', type: 'number', width: 115, value: r => r.students ?? 0 },
  ]
  const cards = d ? [
    { label: 'Total commission', bucket: 'count', usd: d.total.usd, sub: `${num(d.total.count)} credits, ${num(d.people?.length)} ${d.people?.length === 1 ? 'person' : 'people'}` },
    { label: 'Own commission', bucket: 'own', usd: d.total.own_usd, sub: `${num(d.total.own)} credits at their position's level` },
    { label: 'Pool shares', bucket: 'pool', usd: d.total.pool_usd, sub: `${num(d.total.pool)} credits from Senior / Junior pools` },
    { label: 'From bonuses', bucket: 'bonus', usd: d.total.bonus_usd, sub: `${num(d.total.bonus)} credits` },
    { label: 'From deposits', bucket: 'deposit', usd: d.total.deposit_usd, sub: `${num(d.total.deposit)} credits` },
  ] : []

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="scrollbar-none max-w-full overflow-x-auto"><KSegment label="Period" value={period} onChange={setPeriod} options={PERIODS} /></div>
        {custom && (
          <div className="flex items-center gap-2 max-sm:w-full">
            <KInput type="date" aria-label="From" value={from} onChange={e => setFrom(e.target.value)} className="sm:w-[150px]" /><span className="text-k-mute">to</span>
            <KInput type="date" aria-label="To" value={to} onChange={e => setTo(e.target.value)} className="sm:w-[150px]" />
          </div>
        )}
        {scope === 'all' && (
          <KSelect aria-label="Location" value={location} onChange={e => setLocation(e.target.value)} className="w-auto">
            <option value="all">Both locations</option><option value="dubai">Dubai</option><option value="bangalore">Bangalore</option>
          </KSelect>
        )}
        {(filters.data?.teams?.length ?? 0) > 1 && (
          <KSelect aria-label="Team" value={team} onChange={e => { setTeam(e.target.value); setCs('all') }} className="w-auto max-w-full">
            <option value="all">Every team</option>
            {filters.data!.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </KSelect>
        )}
        {people.length > 1 && (
          <KSelect aria-label="Person" value={cs} onChange={e => setCs(e.target.value)} className="w-auto max-w-full">
            <option value="all">Everyone</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </KSelect>
        )}
        {report.isFetching && !report.isLoading && <Loader2 size={16} aria-label="Loading" className="animate-spin text-k-mute" />}
      </div>

      {scope && <p className="text-k-mute">{SCOPE_TEXT[scope] ? `${SCOPE_TEXT[scope]} commission. ` : ''}A credit counts in the month its payment was raised, as on the CS Portal. Press any underlined number for the credits behind it.</p>}

      {!ready ? <KNotice>Pick a from and a to date.</KNotice> : (
        <>
          {d && !report.error && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {cards.map(c => <StatTile key={c.label} label={c.label} value={opener(c.bucket, 'total', c.label, aed(c.usd))} note={c.sub} />)}
            </div>
          )}
          <section className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-2.5"><KSegment label="Show" value={view} onChange={setView} options={VIEWS} /><span className="text-k-mute">Highest commission first</span></div>
            <DataGrid key={view} id={`commission-${view}`} label={`Commission ${VIEWS.find(([v]) => v === view)?.[1].toLowerCase() ?? ''}`} rows={rows} columns={columns} rowId={r => r.id || r.month || r.name || r.team || '-'}
              loading={report.isLoading} error={report.error ? csError(report.error, 'The commission could not be loaded.') : undefined} onRetry={() => void report.refetch()}
              exportName={`commission-${view}`} empty={<KEmpty title="No commission in this period" />} />
          </section>
        </>
      )}

      {opened && <CreditsDialog key={`${opened.view}|${opened.key}|${opened.bucket}`} params={params} opened={opened} open={open} onClose={() => setOpen(false)} />}
    </div>
  )
}

const CREDITS: GridColumn<CommissionCredit>[] = [
  { id: 'to', header: 'Paid to', main: true, width: 180, value: r => r.raised_by },
  { id: 'at', header: 'Raised', type: 'date', width: 130, value: r => dubaiAt(r.at), text: r => day(r.at) },
  { id: 'usd', header: 'Commission (AED)', type: 'number', width: 170, value: r => aedNumber(r.usd), text: r => plain(r.usd), cell: r => <b>{plain(r.usd)}</b> },
  { id: 'student', header: 'Student', width: 180, value: r => r.student_name },
  { id: 'type', header: 'Type', width: 110, value: r => (r.type === 'DEPOSIT' ? 'Deposit' : 'Bonus') },
  { id: 'course', header: 'Course', width: 130, value: r => r.course },
  { id: 'position', header: 'Position', width: 170, value: r => r.position, cell: r => (r.position ? <KStatus tone={r.pool ? 'blue' : 'green'}>{r.position}{r.pool ? ', pool' : ''}</KStatus> : <span className="text-k-mute">—</span>) },
  { id: 'pool', header: 'Pool', width: 150, value: r => r.pool },
  { id: 'pct', header: 'Percent', type: 'number', width: 105, value: r => r.pct, text: r => `${r.pct}%` },
  { id: 'base', header: 'Base (AED)', type: 'number', width: 140, value: r => aedNumber(r.base_usd), text: r => plain(r.base_usd) },
  { id: 'by', header: 'Raised by', width: 160, value: r => r.initiator },
  { id: 'team', header: 'Team', width: 140, value: r => r.team },
  { id: 'code', header: 'Student code', width: 140, value: r => r.student_code },
  { id: 'ref', header: 'Ref', width: 140, value: r => r.ref },
  { id: 'status', header: 'Status', width: 120, value: r => r.status },
]

/** The commission credits behind one number. */
function CreditsDialog({ params, opened, open, onClose }: { params: CommissionAsk; opened: Opened; open: boolean; onClose: () => void }) {
  const { title, ...pick } = opened
  const res = useCommissionCredits(params, pick)
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState<Filters>({})
  const all = res.data?.details
  const rows = useMemo(() => filterRows(all ?? NO_CREDITS, CREDITS, filters, q), [all, filters, q])
  const sum = rows.reduce((t, r) => t + (Number(r.usd) || 0), 0)

  return (
    <KLayer open={open} onClose={onClose} label={title} className="w-[min(1100px,calc(100vw-48px))]">
      <div className="flex flex-none items-start gap-3 px-5 pb-3 pt-[18px] max-md:pt-1">
        <div className="min-w-0 flex-1">
          <h2 className="text-[19px] font-bold leading-snug">{title}</h2>
          <p className="text-k-mute">{all ? `${num(rows.length)}${rows.length < all.length ? ` of ${num(all.length)}` : ''} credits, ${aed(sum)} commission` : 'The credits behind this number'}</p>
        </div>
        <KIconButton label="Close" onClick={onClose} className="-mr-2 -mt-1 max-md:h-11 max-md:w-11"><X size={18} /></KIconButton>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto overscroll-contain px-5 pb-5">
        <KSearch label="Student, person, course or pool" value={q} onChange={setQ} className="w-full sm:w-72" />
        <DataGrid id="commission-credits" label="Commission credits" rows={all ?? NO_CREDITS} columns={CREDITS} rowId={r => r.id} search={q} filters={filters} onFilters={setFilters} height="52vh"
          loading={res.isLoading} error={res.error ? csError(res.error, 'The credits could not be loaded.') : undefined} onRetry={() => void res.refetch()} exportName="commission-credits" empty={<KEmpty title="No credits" />} />
      </div>
    </KLayer>
  )
}
