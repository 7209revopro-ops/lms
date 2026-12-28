import FlickerSpinner from './FlickerSpinner'

export default function PageLoader({ text = 'Loading…' }: { text?: string }) {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3"
      style={{ background: 'var(--k-card)' }}
    >
      <p className="text-xs font-bold tracking-[0.15em] uppercase text-k-link">
        Delta Admin
      </p>
      <FlickerSpinner size={36} on="var(--k-link)" off="var(--k-tint)" />
      <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{text}</p>
    </div>
  )
}
