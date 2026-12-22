import type { InputHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { KInput } from '@/components/kit'
import { cn } from '@/lib/utils'

/** One figure and what it is. `alarm` colours the number only, for the one that needs a person. */
export function StatTile({ label, value, note, alarm }: { label: string; value: ReactNode; note?: ReactNode; alarm?: boolean }) {
  return (
    <div className="min-w-0 rounded-[14px] border border-k-line bg-k-card px-4 py-3 max-sm:px-3 max-sm:py-2">
      <p className="text-[13px] text-k-mute">{label}</p>
      <p className={cn('break-words text-xl font-bold leading-snug tabular-nums', alarm && 'text-k-red')}>{value}</p>
      {note && <p className="text-xs text-k-mute">{note}</p>}
    </div>
  )
}

/** A From or To day in a row of filters. */
export function DayField({ label, className, ...p }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="flex min-w-0 items-center gap-2 text-[13px] text-k-mute max-sm:flex-1 max-sm:basis-[44%]">{label}<KInput type="date" {...p} className={cn('sm:w-[150px]', className)} /></label>
}

export const Loading = ({ text = 'Loading' }: { text?: string }) => <p role="status" className="flex items-center gap-2 py-6 text-k-mute"><Loader2 size={16} aria-hidden className="animate-spin" />{text}</p>

/** A block of a page with its own heading. */
export function Panel({ title, note, action, children, className }: { title: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-[14px] border border-k-line bg-k-card p-4 sm:p-5', className)}>
      <div className="flex flex-wrap items-center gap-2.5"><div className="min-w-0 flex-1"><h2 className="text-base font-bold">{title}</h2>{note && <p className="text-[13px] text-k-mute">{note}</p>}</div>{action}</div>
      {children}
    </section>
  )
}

/** The kit's field, for a text of several lines. */
export const AREA = 'w-full min-w-0 rounded-[10px] border border-k-line bg-k-card px-3 py-2 text-sm text-k-ink placeholder:text-k-mute'
