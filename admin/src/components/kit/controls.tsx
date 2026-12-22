'use client'
import { cloneElement, forwardRef, useId, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { Loader2, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SPRING } from './motion'

const TONE = {
  plain:   'border border-k-line bg-k-card text-k-ink hover:bg-k-raise',
  main:    'border border-k-blue bg-k-blue text-white hover:brightness-110',
  quiet:   'text-k-ink2 hover:bg-k-raise',
  danger:  'border border-k-line bg-k-card text-k-red hover:bg-k-red-bg',
  destroy: 'border border-k-red-fill bg-k-red-fill text-white hover:brightness-110',
} as const

type ButtonProps = Omit<HTMLMotionProps<'button'>, 'children'> & { children?: ReactNode }
export interface KButtonProps extends ButtonProps { tone?: keyof typeof TONE; busy?: boolean; icon?: ReactNode; small?: boolean }
/** One `main` button per screen. `destroy` only inside a confirmation. */
export const KButton = forwardRef<HTMLButtonElement, KButtonProps>(function KButton({ tone = 'plain', busy, icon, small, className, children, disabled, ...p }, ref) {
  return (
    <motion.button ref={ref} type="button" whileTap={disabled || busy ? undefined : { scale: 0.96 }} transition={SPRING} {...p} disabled={disabled || busy} aria-busy={busy || undefined}
      className={cn('inline-flex flex-none items-center justify-center gap-2 whitespace-nowrap rounded-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        small ? 'min-h-8 px-2.5 text-[13px] max-md:min-h-11' : 'min-h-10 px-3.5 text-sm', TONE[tone], className)}>
      {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : icon}{children}
    </motion.button>
  )
})

/** An icon-only button always says what it does. */
export const KIconButton = forwardRef<HTMLButtonElement, ButtonProps & { label: string }>(function KIconButton({ label, className, ...p }, ref) {
  return <motion.button ref={ref} type="button" aria-label={label} title={label} whileTap={{ scale: 0.88 }} transition={SPRING} {...p} className={cn('grid h-9 w-9 flex-none place-items-center rounded-[10px] text-k-ink2 max-md:h-11 max-md:w-11 hover:bg-k-raise disabled:opacity-40', className)} />
})

const FIELD = 'h-10 w-full min-w-0 rounded-[10px] border border-k-line bg-k-card px-3 text-sm text-k-ink placeholder:text-k-mute aria-[invalid=true]:border-k-red disabled:opacity-60'
export const KInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function KInput({ className, ...p }, ref) {
  return <input ref={ref} {...p} className={cn(FIELD, className)} />
})
export const KSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function KSelect({ className, ...p }, ref) {
  return <select ref={ref} {...p} className={cn(FIELD, 'text-ellipsis pr-3', className)} />
})

export function KSearch({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-k-mute" />
      <KInput value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} className="px-9" />
      {value && <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-[8px] text-k-mute hover:bg-k-raise"><X size={14} /></button>}
    </div>
  )
}

/** A label, its control, and a hint or an error tied to it for screen readers. */
export function KField({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }> }) {
  const id = useId(), note = `${id}-note`
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={children.props.id ?? id} className="text-[13px] font-semibold">{label}</label>
      {cloneElement(children, { id: children.props.id ?? id, 'aria-describedby': error || hint ? note : undefined, 'aria-invalid': error ? true : undefined })}
      {(error || hint) && <p id={note} className={cn('text-[13px]', error ? 'text-k-red' : 'text-k-mute')}>{error || hint}</p>}
    </div>
  )
}

export function KSwitch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn('relative h-6 w-[42px] flex-none rounded-full transition-colors disabled:opacity-50', checked ? 'bg-k-blue' : 'bg-k-strong')}>
      <motion.span layout transition={SPRING} className={cn('absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white', checked ? 'left-[21px]' : 'left-[3px]')} />
    </button>
  )
}

/** A few choices, one on: Today / Tomorrow / 7 days. */
export function KSegment<V extends string>({ label, value, onChange, options }: { label: string; value: V; onChange: (v: V) => void; options: ReadonlyArray<readonly [V, string]> }) {
  const id = useId()
  return (
    <div role="group" aria-label={label} className="inline-flex flex-none rounded-[10px] border border-k-line bg-k-card p-[3px]">
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cn('relative min-h-8 whitespace-nowrap rounded-[7px] px-3 font-semibold transition-colors', v === value ? 'text-k-link' : 'text-k-ink2')}>{v === value && <motion.span layoutId={id} transition={SPRING} className="absolute inset-0 rounded-[7px] bg-k-tint" />}<span className="relative">{l}</span></button>)}
    </div>
  )
}

export function KTabs<V extends string>({ label, value, onChange, tabs, className }: { label: string; value: V; onChange: (v: V) => void; tabs: ReadonlyArray<readonly [V, string]>; className?: string }) {
  const id = useId()
  const move = (e: React.KeyboardEvent, i: number) => {
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (to === null) return
    e.preventDefault()
    const n = (to + tabs.length) % tabs.length
    onChange(tabs[n]![0]); (e.currentTarget.parentElement?.children[n] as HTMLElement | undefined)?.focus()
  }
  return (
    <div role="tablist" aria-label={label} className={cn('scrollbar-none flex gap-5 overflow-x-auto border-b border-k-line', className)}>
      {tabs.map(([v, l], i) => <button key={v} type="button" role="tab" aria-selected={v === value} tabIndex={v === value ? 0 : -1} onClick={() => onChange(v)} onKeyDown={e => move(e, i)}
        className={cn('relative min-h-[42px] flex-none whitespace-nowrap px-0.5 font-semibold transition-colors', v === value ? 'text-k-link' : 'text-k-mute hover:text-k-ink')}>{l}{v === value && <motion.span layoutId={id} transition={SPRING} className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-k-link" />}</button>)}
    </div>
  )
}

const STATUS = { grey: 'bg-k-raise text-k-ink2', blue: 'bg-k-tint text-k-link', green: 'bg-k-green-bg text-k-green', amber: 'bg-k-amber-bg text-k-amber', red: 'bg-k-red-bg text-k-red' } as const
export type KTone = keyof typeof STATUS
/** Green done, amber needs attention, red a problem, blue coming up, grey inactive — always with its word. */
export function KStatus({ tone, children }: { tone: KTone; children: ReactNode }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold', STATUS[tone])}>{children}</span>
}

export function KNotice({ tone = 'blue', children, action }: { tone?: KTone; children: ReactNode; action?: ReactNode }) {
  return <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={SPRING} role={tone === 'red' ? 'alert' : 'status'} className={cn('flex flex-wrap items-center gap-3 rounded-[10px] px-3.5 py-2.5', STATUS[tone])}><div className="min-w-0 flex-1">{children}</div>{action}</motion.div>
}

export function KEmpty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING} className="flex flex-col items-center gap-1 px-5 py-12 text-center">{icon && <span className="mb-1 text-k-mute">{icon}</span>}<h2 className="text-base font-bold">{title}</h2>{body && <p className="max-w-md text-k-mute">{body}</p>}{action && <div className="mt-3">{action}</div>}</motion.div>
}

export function KPageHeader({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return <header className="flex flex-wrap items-center gap-2.5"><div className="min-w-0 flex-1 max-sm:flex-[1_0_100%]"><h1 className="text-2xl font-bold leading-tight">{title}</h1>{note && <p className="text-k-mute">{note}</p>}</div>{children}</header>
}
