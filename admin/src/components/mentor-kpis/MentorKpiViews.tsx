'use client'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowUp, Lock, Wrench } from 'lucide-react'
import { kpiError, useAskKpiCorrection, useMyKpis, type KpiResult, type MentorMonth, type TeamMonth } from '@/lib/api/mentorKpis'
import { AREA, Panel } from '@/components/ui/pageParts'
import { DataGrid, KButton, KDialog, KEmpty, KField, KInput, KNotice, KSelect, KStatus, ask as askFirst, type GridColumn } from '@/components/kit'
import { cn } from '@/lib/utils'

/* Mentor KPIs in the LMS admin (2026-11-09): the views the page and the dashboard card share. View only — the plan
   and every figure come from Root; a correction to a frozen month is asked for here and decided in Root. */

export const dubaiMonth = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 7)
const addMonths = (m: string, n: number) => { const [y, mm] = m.split('-').map(Number); return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7) }
export const kpiMonths = () => { const out: string[] = []; for (let m = dubaiMonth(); m >= '2026-01' && out.length < 12; m = addMonths(m, -1)) out.push(m); return out }
export const monthLabel = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
export const when = (iso?: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso)) : '—')
export const fmt = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(1))
/** The colour of a score, for its number and for its bar. */
export const tone = (v: number | null | undefined) => (v == null ? 'text-k-mute' : v >= 85 ? 'text-k-green' : v >= 60 ? 'text-k-amber' : 'text-k-red')
const Bars = ({ trend }: { trend: MentorMonth['trend'] }) => <>{(trend ?? []).map(t => (
  <div key={t.month} title={`${monthLabel(t.month)}: ${fmt(t.score)}`} className="grid w-9 justify-items-center gap-1">
    <div className="flex h-12 w-full items-end overflow-hidden rounded-[6px] bg-k-raise"><div className={cn('w-full rounded-[6px] bg-current', tone(t.score))} style={{ height: `${t.score ?? 0}%` }} /></div>
    <span className="text-xs text-k-mute">{monthLabel(t.month).slice(0, 3)}</span>
  </div>
))}</>
const value = (v: number | null, unit: string) => {
  if (v == null) return '—'
  const n = unit === 'AED' || unit === 'USD' ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(Math.round(v * 10) / 10)
  return unit === '%' ? `${n}%` : unit === 'AED' || unit === 'USD' ? `${unit} ${n}` : `${n} ${unit}`
}

export function KpiNotice({ data }: { data?: { closed?: true; missing?: true } }) {
  if (data?.closed) return <KNotice tone="grey">Mentor KPIs aren&apos;t open yet. They appear here once they are opened from Root.</KNotice>
  if (data?.missing) return <KNotice tone="grey">No figures for this month. Either it is not in the month&apos;s Mentor Report, or no plan covered it.</KNotice>
  return null
}

type Mentor = NonNullable<TeamMonth['mentors']>[number]
const NONE: Mentor[] = []
const score = (id: string, header: string, of: (m: Mentor) => number | null, bold = false): GridColumn<Mentor> => (
  { id, header, type: 'number', width: Math.max(115, header.length * 8 + 60), value: of, text: m => { const v = of(m); return v == null ? '' : v.toFixed(1) }, cell: m => <span className={cn(tone(of(m)), bold && 'font-bold')}>{fmt(of(m))}</span> })

export function TeamTable({ data, onOpen }: { data: TeamMonth; onOpen: (email: string) => void }) {
  const columns = useMemo<GridColumn<Mentor>[]>(() => [
    { id: 'name', header: 'Mentor', main: true, width: 200, value: m => m.name },
    { id: 'role', header: 'Role', width: 170, value: m => m.roleLabel },
    score('points', 'Points', m => m.score, true),
    { id: 'coverage', header: 'Scored', type: 'number', width: 110, value: m => m.coverage, text: m => `${m.coverage}%` },
    ...(data.categories ?? []).map(c => score(`cat-${c.key}`, `${c.name} ${c.share}%`, m => m.categories.find(x => x.key === c.key)?.score ?? null)),
  ], [data.categories])
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <p className="text-k-mute">{data.snapshot ? `This month is frozen, version ${data.snapshot.version}.` : 'Live figures, still moving.'} Scored is how much of the plan had data.</p>
      <DataGrid id="mentor-kpis" label="Mentor KPIs" rows={data.mentors ?? NONE} columns={columns} rowId={m => m.email} onOpen={m => onOpen(m.email)}
        exportName={`mentor-kpis-${data.month ?? ''}`} empty={<KEmpty title="No mentors" body="Nobody is in this month's figures." />} />
    </div>
  )
}

const CORRECTION = { approved: ['Approved', 'green'], rejected: ['Rejected', 'red'], waiting: ['Waiting for Root', 'amber'] } as const

export function MentorMonthView({ data, month }: { data: MentorMonth; month: string }) {
  /* `n` makes each opening a fresh form; the old one keeps its words while it leaves the screen. */
  const [fixing, setFixing] = useState<{ n: number; open: boolean; k?: KpiResult }>({ n: 0, open: false })
  const m = data.mentor
  if (!m) return null
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <section className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-[14px] border border-k-line bg-k-card p-4 sm:p-5">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="text-lg font-bold">{m.name}</h2>
          <p className="text-k-ink2">{m.roleLabel}</p>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-k-mute">
            {data.snapshot ? <><Lock size={13} aria-hidden />{monthLabel(month)} is frozen (version {data.snapshot.version})</> : `${monthLabel(month)} so far, ${data.elapsed ?? 0}% of the month gone`}
          </p>
        </div>
        <div>
          <p className={cn('text-4xl font-bold tabular-nums', tone(m.score))}>{fmt(m.score)}</p>
          <p className="text-[13px] text-k-mute">{m.coverage}% of the plan had data to score</p>
        </div>
        <div className="flex gap-2"><Bars trend={data.trend} /></div>
      </section>

      {m.categories.map(c => (
        <Panel key={c.key} title={c.name} note={`${c.weight}% of the points`} action={<span className={cn('text-lg font-bold tabular-nums', tone(c.score))}>{fmt(c.score)}</span>}>
          {c.subs.map(s => (
            <div key={s.key} className="min-w-0">
              <h3 className="flex justify-between gap-3 border-b border-k-line pb-1.5 font-semibold text-k-ink2">{s.name}<span className={cn('tabular-nums', tone(s.score))}>{fmt(s.score)}</span></h3>
              <ul className="divide-y divide-k-line">
                {s.kpis.map(k => (
                  <li key={k.metric} className="grid grid-cols-3 gap-x-3 gap-y-1 py-2 md:grid-cols-[minmax(0,2fr)_110px_150px_60px_minmax(0,1.6fr)]">
                    <div className="col-span-3 min-w-0 md:col-span-1">
                      <p className="font-medium">{k.name}</p>
                      <p className="flex items-center gap-1 text-[13px] text-k-mute">
                        {k.direction === 'up' ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />}{k.direction === 'up' ? 'More is better' : 'Fewer is better'}
                      </p>
                    </div>
                    <p className="tabular-nums">{value(k.value, k.unit)}</p>
                    <p className="tabular-nums text-k-mute">
                      {k.target == null ? '—' : `of ${value(k.target, k.unit)}`}{k.targetFrom === 'mentor' ? ' (own)' : ''}
                      {k.effectiveTarget != null && k.target != null && k.effectiveTarget !== k.target && <span className="block text-[13px]">{value(k.effectiveTarget, k.unit)} so far</span>}
                    </p>
                    <p className={cn('font-semibold tabular-nums max-md:text-right', tone(k.score))}>{k.mode === 'scored' ? fmt(k.score) : ''}</p>
                    <div className="col-span-3 min-w-0 text-[13px] text-k-mute empty:hidden md:col-span-1">
                      {k.status !== 'scored' && <p>{data.statusLabels?.[k.status] ?? k.status}</p>}
                      {k.corrected && <p className="text-k-link">Corrected: {k.corrected.reason}</p>}
                      {data.snapshot && k.status !== 'not_available' && (
                        <KButton small tone="quiet" icon={<Wrench size={13} />} onClick={() => setFixing(f => ({ n: f.n + 1, open: true, k }))} className="-ml-2.5 max-md:min-h-11">Ask for a correction</KButton>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Panel>
      ))}

      {(data.corrections ?? []).length > 0 && (
        <Panel title={`Corrections for ${monthLabel(month)}`}>
          <ul className="divide-y divide-k-line">
            {data.corrections!.map(c => {
              const [word, colour] = CORRECTION[c.status === 'approved' || c.status === 'rejected' ? c.status : 'waiting']
              return (
                <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
                  <div className="min-w-0"><p className="font-medium">{c.metricName}: {c.action === 'leave_out' ? 'leave it out' : `set to ${c.value}`}</p><p className="break-words text-[13px] text-k-mute">{c.reason}</p>{c.decisionNote && <p className="break-words text-[13px] text-k-mute">Root: {c.decisionNote}</p>}</div>
                  <KStatus tone={colour}>{word}</KStatus>
                </li>
              )
            })}
          </ul>
        </Panel>
      )}
      {fixing.k && <CorrectDialog key={fixing.n} k={fixing.k} open={fixing.open} month={month} email={m.email} onClose={() => setFixing(f => ({ ...f, open: false }))} />}
    </div>
  )
}

function CorrectDialog({ k, open, month, email, onClose }: { k: KpiResult; open: boolean; month: string; email: string; onClose: () => void }) {
  const ask = useAskKpiCorrection()
  const [action, setAction] = useState<'set_value' | 'leave_out'>('set_value')
  const was = k.value == null ? '' : String(k.value)
  const [val, setVal] = useState(was)
  const [reason, setReason] = useState('')
  const [evidence, setEvidence] = useState('')
  const [err, setErr] = useState('')
  const submit = () => {
    if (action === 'set_value' && (val.trim() === '' || !Number.isFinite(Number(val)) || Number(val) < 0)) { setErr('Enter the right value (0 or more).'); return }
    if (!reason.trim()) { setErr("Say why it's wrong."); return }
    ask.mutate({ month, email, metric: k.metric, action, value: action === 'set_value' ? Number(val) : null, reason, evidence }, {
      onSuccess: r => { if (r?.closed) { setErr("Mentor KPIs aren't open right now."); return } onClose() },
      onError: e => setErr(kpiError(e, 'Not sent')),
    })
  }
  /* A press outside the box must not lose what was typed. */
  const leave = async () => { if ((action === 'set_value' && val === was && !reason && !evidence) || await askFirst('Leave without sending? What you typed will be lost.', 'Leave', 'Keep editing')) onClose() }
  return (
    <KDialog small open={open} onClose={() => void leave()} title="Ask for a correction"
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={ask.isPending} onClick={submit}>Send to Root</KButton></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <p className="text-k-ink2"><b>{k.name}</b>: {monthLabel(month)} shows {value(k.value, k.unit)}. A root admin approves or rejects it in Root.</p>
        <KField label="Correction">
          <KSelect value={action} onChange={e => { setAction(e.target.value as 'set_value' | 'leave_out'); setErr('') }}>
            <option value="set_value">Give the right value</option>
            <option value="leave_out">Leave this KPI out of the month</option>
          </KSelect>
        </KField>
        {action === 'set_value' && <KField label="The right value"><KInput type="number" min={0} value={val} onChange={e => { setVal(e.target.value); setErr('') }} /></KField>}
        <KField label="Why it is wrong"><KInput value={reason} maxLength={500} onChange={e => { setReason(e.target.value); setErr('') }} /></KField>
        <KField label="Evidence" hint="Optional. What to check, and links."><textarea value={evidence} maxLength={2000} rows={3} onChange={e => setEvidence(e.target.value)} className={AREA} /></KField>
        {err && <KNotice tone="red">{err}</KNotice>}
      </div>
    </KDialog>
  )
}

/** On an instructor's dashboard: this month's points, the weakest KPIs, the trend — and the way to all of it. No ranking. */
export function MyKpisCard() {
  const month = dubaiMonth()
  const q = useMyKpis(month, true)
  const d = q.data
  if (q.isLoading || q.isError || !d || d.closed || d.missing || !d.mentor) return null
  const weakest = d.mentor.categories.flatMap(c => c.subs.flatMap(s => s.kpis)).filter(k => k.mode === 'scored' && k.score != null)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0)).slice(0, 3)
  return (
    <Link href="/mentor-kpis" className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-[14px] border border-k-line bg-k-card p-4 hover:bg-k-raise sm:p-5">
      <div className="min-w-0">
        <p className="font-bold">My KPIs, {monthLabel(month)}</p>
        <p className="text-[13px] text-k-mute">Observation only{d.observationUntil ? ` until ${when(d.observationUntil)}` : ''}, not used for pay</p>
      </div>
      <p className={cn('text-3xl font-bold tabular-nums', tone(d.mentor.score))}>{fmt(d.mentor.score)}</p>
      <p className="min-w-0 flex-1 basis-52 text-[13px] text-k-mute">{weakest.length ? `To work on: ${weakest.map(k => `${k.name} (${fmt(k.score)})`).join(', ')}` : 'Nothing scored yet this month.'}</p>
      <div className="flex gap-1.5"><Bars trend={d.trend} /></div>
    </Link>
  )
}
