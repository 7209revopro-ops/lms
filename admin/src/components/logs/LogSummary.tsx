'use client'
/* What the Email Logs and WhatsApp Logs pages share: sent / failed / pending for today and the last 7 days, the day
   pickers, and a search applied on Enter. */
import { useEffect, useState, type ReactNode } from 'react'
import { KInput, KSearch, type KTone } from '@/components/kit'

export interface StatusCounts { sent: number; failed: number; pending: number; total: number }
export interface LogSummaryData { today: StatusCounts; last7Days: StatusCounts }
export type LogStatus = 'sent' | 'failed' | 'pending'

export const LOG_STATUS: Record<LogStatus, { label: string; tone: KTone }> = {
  sent: { label: 'Sent', tone: 'green' }, failed: { label: 'Failed', tone: 'red' }, pending: { label: 'Pending', tone: 'amber' },
}
export const logTime = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Clicking a number filters the list by it. */
export function LogSummary({ data, onPick }: { data?: LogSummaryData; onPick: (s: LogStatus) => void }) {
  const block = (title: string, c?: StatusCounts) => (
    <section aria-label={title} className="min-w-0 rounded-[14px] border border-k-line bg-k-card p-2">
      <p className="flex items-baseline justify-between px-3 pt-1.5"><b>{title}</b><span className="text-[13px] tabular-nums text-k-mute">{c ? c.total.toLocaleString('en-US') : '—'} in all</span></p>
      <div className="mt-1 grid grid-cols-3">
        {(Object.keys(LOG_STATUS) as LogStatus[]).map(key => (
          <button key={key} type="button" onClick={() => onPick(key)} className="min-h-11 rounded-[10px] px-3 py-1.5 text-left hover:bg-k-raise">
            <span className="block text-2xl font-bold leading-tight tabular-nums">{c ? c[key].toLocaleString('en-US') : '—'}</span>
            <span className="text-[13px] text-k-mute">{LOG_STATUS[key].label}</span>
          </button>
        ))}
      </div>
    </section>
  )
  return <div className="grid gap-3 md:grid-cols-2">{block('Today', data?.today)}{block('Last 7 days', data?.last7Days)}</div>
}

/* From / until day pickers (YYYY-MM-DD, Dubai days on the server). */
export function DateRange({ from, until, onChange }: { from: string; until: string; onChange: (from: string, until: string) => void }) {
  return (
    <div className="flex items-center gap-2 text-k-mute max-sm:w-full">
      <KInput type="date" aria-label="From" value={from} max={until || undefined} onChange={e => onChange(e.target.value, until)} className="flex-1 sm:w-[150px]" />
      <span>to</span>
      <KInput type="date" aria-label="Until" value={until} min={from || undefined} onChange={e => onChange(from, e.target.value)} className="flex-1 sm:w-[150px]" />
    </div>
  )
}

/** Applied on Enter, not per key. What is typed stays here until then, and
    follows the address bar on a reload or Back. */
export function EnterSearch({ label, value, onApply }: { label: string; value: string; onApply: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => { setText(value) }, [value])
  return (
    <form role="search" className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-80" onSubmit={e => { e.preventDefault(); onApply(text.trim()) }}>
      <KSearch label={label} value={text} onChange={v => { setText(v); if (!v && value) onApply('') }} />
    </form>
  )
}

/** The facts of one entry, name and value, in a log's panel. */
export function Facts({ rows }: { rows: Array<[string, ReactNode] | false | null | undefined | ''> }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
      {rows.filter(r => !!r).map(([k, v], i) => <div key={i} className="contents"><dt className="max-w-[140px] break-words text-k-mute">{k}</dt><dd className="min-w-0 break-words">{v || '—'}</dd></div>)}
    </dl>
  )
}
