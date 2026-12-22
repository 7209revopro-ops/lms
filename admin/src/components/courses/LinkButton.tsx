import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Looks like KButton, but goes to a page: it can be opened in a new tab. */
export function LinkButton({ main, icon, small, className, children, ...p }: ComponentProps<typeof Link> & { main?: boolean; small?: boolean; icon?: ReactNode }) {
  return (
    <Link {...p} className={cn('inline-flex flex-none items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border font-semibold transition-colors', small ? 'min-h-8 px-2.5 text-[13px]' : 'min-h-10 px-3.5 text-sm',
      main ? 'border-k-blue bg-k-blue text-white hover:brightness-110' : 'border-k-line bg-k-card text-k-ink hover:bg-k-raise', className)}>{icon}{children}</Link>
  )
}

/** The way back, over a page's heading. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="inline-flex min-h-8 w-fit items-center gap-1.5 font-semibold text-k-mute hover:text-k-link max-md:min-h-11"><span aria-hidden>←</span>{children}</Link>
}
