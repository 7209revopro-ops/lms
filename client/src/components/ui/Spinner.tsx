import type { CSSProperties } from 'react'

const VARIANTS = {
  /* No colour of its own: brand blue on a page, the words' colour in a button (.spin). */
  blue:  undefined,
  white: '#ffffff',
  muted: 'rgba(255,255,255,0.55)',
  gray:  'var(--color-text-muted)',
} as const

/** Something is loading: the mobile app's spinner — eight spokes, lit in turn. */
export default function Spinner({ size = 14, variant = 'blue', className = '' }: {
  size?: number
  variant?: keyof typeof VARIANTS
  className?: string
}) {
  const color = VARIANTS[variant]
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Loading"
      className={`spin inline-block ${className}`} style={color ? { '--spin': color } as CSSProperties : undefined}>
      {Array.from({ length: 8 }, (_, i) => (
        <line key={i} x1="12" y1="2.5" x2="12" y2="7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"
          transform={`rotate(${i * 45} 12 12)`} style={{ animationDelay: `${(i / 8 - 1) * 0.8}s` }} />
      ))}
    </svg>
  )
}
