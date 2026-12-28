'use client'
/* The bar along the bottom of a phone or tablet: the pages this person opens
   most (navGroups.dockFor) and the whole menu, which comes up as a drawer. */
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion } from 'framer-motion'
import { LayoutGrid } from 'lucide-react'
import { cn } from '@/lib/utils'
import { KitRoot, SPRING } from '@/components/kit'
import { useUIStore } from '@/store/ui.store'
import { useCurrentUser } from '@/lib/api/user'
import { Count, useCounts, useMenu } from './AppMenu'
import { dockFor, within } from './navGroups'

const CELL = 'relative flex h-[60px] w-full flex-col items-center justify-center gap-0.5 rounded-[12px] text-[12px] font-semibold outline-offset-[-3px]'

export function AppDock() {
  const pathname = usePathname(), { groups } = useMenu(), counts = useCounts(), { data: user } = useCurrentUser()
  const { mobileNavOpen, setMobileNav } = useUIStore()
  const items = dockFor(groups, user?.role), here = items.find(i => i.tabs.some(t => within(pathname, t.href)))
  /* Something waits on a page that is not in the bar: say so on Menu. */
  const elsewhere = Object.entries(counts).some(([href, c]) => c.n > 0 && !items.some(i => i.tabs.some(t => t.href === href)))
  const Mark = () => <motion.span layoutId="dock" transition={SPRING} className="absolute top-1.5 h-7 w-14 rounded-full bg-k-tint" />
  return (
    <KitRoot className="fixed inset-x-0 bottom-0 z-30 border-t border-k-line bg-k-card pb-[env(safe-area-inset-bottom)] lg:hidden">
      <motion.nav layoutRoot aria-label="Quick pages">
        <ul className="mx-auto grid max-w-[560px] px-1" style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0, 1fr))` }}>
          {items.map(i => {
            const on = i === here, Icon = i.icon, count = i.tabs.map(t => counts[t.href]).find(c => c && c.n > 0)
            return (
              <li key={i.tabs[0]!.href}>
                <Link href={i.tabs[0]!.href} aria-current={on ? 'page' : undefined} className={cn(CELL, on ? 'text-k-link' : 'text-k-mute')}>
                  {on && <Mark />}
                  <motion.span whileTap={{ scale: 0.82 }} transition={SPRING} className="relative grid h-7 w-14 place-items-center"><Icon size={20} aria-hidden />{count && <Count {...count} className="absolute -top-1 left-[35px]" />}</motion.span>
                  <span className="max-w-full truncate px-0.5">{i.short}</span>
                </Link>
              </li>
            )
          })}
          <li>
            <button type="button" aria-expanded={mobileNavOpen} onClick={() => setMobileNav(true)} className={cn(CELL, here ? 'text-k-mute' : 'text-k-link')}>
              {!here && <Mark />}
              <motion.span whileTap={{ scale: 0.82 }} transition={SPRING} className="relative grid h-7 w-14 place-items-center"><LayoutGrid size={20} aria-hidden />{elsewhere && <span className="absolute left-[34px] top-0.5 h-2 w-2 rounded-full bg-k-red-fill"><span className="sr-only">Something is waiting there</span></span>}</motion.span>
              <span>Menu</span>
            </button>
          </li>
        </ul>
      </motion.nav>
    </KitRoot>
  )
}
