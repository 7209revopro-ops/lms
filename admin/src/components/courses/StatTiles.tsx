'use client'
import { cn } from '@/lib/utils'

export interface StatTile { label: string; value: string | number | null | undefined; hint?: string; /** Makes it a button that filters the list under it. */ onClick?: () => void; active?: boolean }
/** The calm row of numbers over a list. */
export function StatTiles({ items }: { items: StatTile[] }) {
  return (
    <div className={cn('grid gap-3 max-sm:grid-flow-col max-sm:auto-cols-[minmax(76px,1fr)] max-sm:gap-2 max-sm:overflow-x-auto', items.length === 5 ? 'sm:grid-cols-3 lg:grid-cols-5' : 'sm:grid-cols-4')}>
      {items.map(s => {
        const box = cn('min-w-0 rounded-[14px] border bg-k-card px-4 py-3 text-left max-sm:rounded-[12px] max-sm:px-2.5 max-sm:py-2', s.active ? 'border-k-link bg-k-tint' : 'border-k-line', s.onClick && 'hover:border-k-link')
        const body = <><span className="block text-2xl font-bold tabular-nums max-sm:text-lg max-sm:leading-tight">{typeof s.value === 'number' ? s.value.toLocaleString('en-US') : s.value ?? '—'}</span><span className={cn('block text-[13px] max-sm:text-xs max-sm:leading-tight', s.active ? 'font-semibold text-k-link' : 'text-k-mute')}>{s.label}</span></>
        return s.onClick
          ? <button key={s.label} type="button" onClick={s.onClick} aria-pressed={!!s.active} title={s.hint} className={box}>{body}</button>
          : <div key={s.label} title={s.hint} className={box}>{body}</div>
      })}
    </div>
  )
}
