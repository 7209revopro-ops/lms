'use client'
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { AlertCircle, Info } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

/* The app's building blocks (mobile/src/components/ui.tsx) for the sign-in and sign-up pages. */

/** A box that stands on a thicker bottom edge, blue while it is being filled in. */
export const fieldBox = 'w-full rounded-[16px] border-2 border-b-4 border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-3 text-[15px] font-medium text-[var(--color-text-primary)] outline-none transition-colors placeholder:text-[var(--color-text-muted)] focus:!border-[var(--color-primary)]'
export const fieldBoxBad = 'w-full rounded-[16px] border-2 border-b-4 !border-[var(--color-danger)] bg-[var(--color-bg-surface)] px-4 py-3 text-[15px] font-medium text-[var(--color-text-primary)] outline-none transition-colors placeholder:text-[var(--color-text-muted)]'
export const labelText = 'ml-0.5 text-[13px] font-bold text-[var(--color-text-secondary)]'

export function BigButton({ children, loading, tone = 'primary', className, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; tone?: 'primary' | 'secondary' }) {
  return (
    <button type="button" {...props} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cn(
        'lip mb-1 flex min-h-[52px] w-full select-none items-center justify-center gap-2 rounded-[20px] px-6 text-base font-bold tracking-[0.02em] transition-[transform,box-shadow,filter] duration-150 active:translate-y-1 disabled:cursor-not-allowed disabled:opacity-55',
        tone === 'primary'
          ? 'bg-[#0057b8] text-white shadow-[0_4px_0_#003d80] hover:brightness-105 active:shadow-[0_0_0_#003d80]'
          : 'border-2 border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-primary)] shadow-[0_4px_0_var(--color-border-strong)] active:shadow-[0_0_0_var(--color-border-strong)]',
        className,
      )}>
      {loading && <Spinner size={20} />}{children}
    </button>
  )
}

export function Notice({ children, tone = 'danger', action }: { children: ReactNode; tone?: 'danger' | 'info'; action?: ReactNode }) {
  const Icon = tone === 'danger' ? AlertCircle : Info
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('auth-in flex items-start gap-2.5 rounded-[16px] border-2 border-b-4 p-3.5 text-sm font-semibold leading-5',
        tone === 'danger' ? 'border-[#EF444433] bg-[#FEF2F2] text-[#DC2626]' : 'border-[#0057b833] bg-[var(--color-primary-light)] text-[var(--color-primary)]')}>
      <Icon size={20} className="shrink-0" />
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {action}
    </div>
  )
}

/** The code as six chunky boxes. The real input lies invisible over them, so
    typing, paste and the phone's one-time-code autofill all go to it. */
export function CodeBoxes({ value, invalid, label, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string; invalid?: boolean; label: string }) {
  const [focused, setFocused] = useState(false)
  return (
    <label className="block space-y-1.5">
      <span className={labelText}>{label}</span>
      <span className="relative block">
        <span aria-hidden className="flex gap-2">
          {Array.from({ length: 6 }, (_, i) => {
            const ch = value[i] ?? '', active = focused && i === value.length
            const edge = invalid ? 'var(--color-danger)' : active || (focused && ch) ? 'var(--color-primary)' : ch ? 'var(--color-border-strong)' : 'var(--color-border)'
            return (
              <span key={i} className="flex h-[62px] min-w-0 flex-1 items-center justify-center rounded-[16px] border-2 border-b-4"
                style={{ borderColor: edge, background: ch ? 'var(--color-primary-light)' : 'var(--color-bg-surface)' }}>
                {ch ? <span key={ch} className="code-digit text-[28px] font-bold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-heading)' }}>{ch}</span>
                  : active && <span className="code-caret h-[26px] w-0.5 rounded bg-[var(--color-primary)]" />}
              </span>
            )
          })}
        </span>
        <input {...props} value={value} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          className="absolute inset-0 h-full w-full cursor-text opacity-0" />
      </span>
    </label>
  )
}
