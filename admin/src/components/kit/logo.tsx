import { cn } from '@/lib/utils'

/** Delta's mark or full logo, see-through, in the letters that suit the theme.
    Both are in the page and CSS shows one, so neither flashes as it loads. */
export function KLogo({ full, className }: { full?: boolean; className?: string }) {
  const name = full ? 'logo' : 'mark'
  return <>{(['light', 'dark'] as const).map(t => <img key={t} src={`/${name}-${t}.png`} alt={full ? 'Delta International' : ''} className={cn('k-only-' + t, 'w-auto flex-none object-contain', className)} />)}</>
}
