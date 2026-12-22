import FlickerSpinner from './FlickerSpinner'

const VARIANTS = {
  blue:  { on: 'var(--k-link)', off: 'var(--k-tint)' },
  white: { on: 'var(--k-ink)', off: 'var(--k-mute)' },
  muted: { on: 'var(--k-mute)', off: 'var(--k-raise)' },
  gray:  { on: 'var(--k-mute)', off: 'var(--k-line)' },
} as const

export default function Spinner({
  size = 14,
  variant = 'blue',
  className,
}: {
  size?: number
  variant?: keyof typeof VARIANTS
  className?: string
}) {
  const { on, off } = VARIANTS[variant]
  const spinner = <FlickerSpinner size={size} on={on} off={off} />
  if (!className) return spinner
  return (
    <span className={`inline-flex items-center justify-center ${className}`}>
      {spinner}
    </span>
  )
}
