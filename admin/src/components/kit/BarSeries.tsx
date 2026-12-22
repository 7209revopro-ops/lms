'use client'
/* One measure over time as columns. One colour, one axis; the value of the
   column under the pointer (or reached with the arrow keys) is read out above,
   and the same numbers are there as a table. */
import { useId, useState, type KeyboardEvent } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { KButton } from './controls'

export interface BarPoint { label: string; value: number }

export function BarSeries({ title, points, format = v => v.toLocaleString('en-US'), busy, unit }: { title: string; points: BarPoint[]; format?: (v: number) => string; busy?: boolean; /** What one column is: "Day", "Week". */ unit: string }) {
  const [at, setAt] = useState<number | null>(null), [table, setTable] = useState(false), id = useId()
  const max = Math.max(1, ...points.map(p => p.value)), here = at !== null ? points[at] : undefined
  const best = points.reduce<BarPoint | undefined>((m, p) => (!m || p.value > m.value ? p : m), undefined)
  const key = (e: KeyboardEvent) => {
    const to = e.key === 'ArrowRight' ? (at ?? -1) + 1 : e.key === 'ArrowLeft' ? (at ?? points.length) - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? points.length - 1 : null
    if (to !== null) { e.preventDefault(); setAt(Math.max(0, Math.min(points.length - 1, to))) }
  }
  return (
    <div className={cn('transition-opacity', busy && 'opacity-60')}>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <p id={id} aria-live="polite" className="text-k-mute">{here ? <><b className="text-k-ink">{format(here.value)}</b>, {here.label}</> : best && <>Highest: <b className="text-k-ink">{format(best.value)}</b>, {best.label}</>}</p>
        <KButton small tone="quiet" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</KButton>
      </div>
      {table ? (
        <div className="max-h-[190px] overflow-y-auto"><table className="w-full"><caption className="sr-only">{title}</caption>
          <thead><tr className="text-left text-[13px] text-k-mute"><th className="py-1 font-semibold">{unit}</th><th className="py-1 text-right font-semibold">Value</th></tr></thead>
          <tbody>{points.map((p, i) => <tr key={i} className="border-t border-k-line"><td className="py-1.5">{p.label}</td><td className="py-1.5 pr-2 text-right tabular-nums">{format(p.value)}</td></tr>)}</tbody></table></div>
      ) : <>
        <div role="group" aria-label={`${title}. Use the left and right arrow keys to read each ${unit.toLowerCase()}.`} aria-describedby={id} tabIndex={0} onKeyDown={key} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)} className="flex h-[150px] items-end border-b border-k-line">
          {points.map((p, i) => (
            <div key={i} aria-hidden onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} className="flex h-full min-w-0 flex-1 items-end justify-center px-px">
              <motion.div key={points.length} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1], delay: (i / points.length) * 0.3 }} className={cn('w-full max-w-[24px] rounded-t-[4px] bg-k-chart transition-opacity', at !== null && at !== i && 'opacity-45')} style={{ originY: 1, height: p.value ? `max(3px, ${(p.value / max) * 100}%)` : 0 }} />
            </div>))}
        </div>
        <div aria-hidden className="mt-1.5 flex justify-between text-[13px] text-k-mute"><span>{points[0]?.label}</span><span>{points.at(-1)?.label}</span></div>
      </>}
    </div>
  )
}
