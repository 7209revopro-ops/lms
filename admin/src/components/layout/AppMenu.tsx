'use client'
/* The redesigned side menu (phase 2, 2026-12-22): groups that fold, the same
   pages as before (navAccess.ts) sorted by navGroups.ts. A column on a laptop,
   narrow if the person wants; a drawer below `lg`. */
import { useEffect, useMemo } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { KIconButton, KLayer, KLogo, KitRoot, SPRING } from '@/components/kit'
import { useUIStore } from '@/store/ui.store'
import { useCurrentUser } from '@/lib/api/user'
import { useAllLiveClasses } from '@/lib/api/liveClasses'
import { useEnrollmentRequests } from '@/lib/api/enrollmentRequests'
import { useUnreadSupportCount } from '@/lib/api/support'
import { useStaffUnread } from '@/lib/api/chat'
import { teaches } from '@/lib/teaching'
import { menuFor, within, type MenuItem } from './navGroups'

export function useMenu() {
  const { data: user } = useCurrentUser()
  return useMemo(() => menuFor(user), [user])
}

interface Waiting { n: number; words: string; tone: string }
/** How many wait on a page. Pops when the number changes. */
export function Count({ n, words, tone, className }: Waiting & { className?: string }) {
  return <motion.span key={n} initial={{ scale: 0.5 }} animate={{ scale: 1 }} transition={SPRING} className={cn('rounded-full px-1.5 text-center text-[12px] font-bold leading-5', tone, className)}>{n > 99 ? '99+' : n}<span className="sr-only"> {words}</span></motion.span>
}

export function useCounts(): Record<string, Waiting> {
  const { data: user } = useCurrentUser(), { allowed } = useMenu()
  const { data: live } = useAllLiveClasses('live')
  const { data: requests } = useEnrollmentRequests('pending', undefined, undefined, allowed.has('/enrollment-requests'))
  const { data: support = 0 } = useUnreadSupportCount(allowed.has('/support'))
  const { data: chat = 0 } = useStaffUnread(teaches(user))
  return {
    '/live-classes': { n: live?.length ?? 0, words: 'live now', tone: 'bg-k-red-bg text-k-red' },
    '/enrollment-requests': { n: requests?.meta?.total_count ?? 0, words: 'waiting', tone: 'bg-k-amber-bg text-k-amber' },
    '/support': { n: support, words: 'unread', tone: 'bg-k-red-bg text-k-red' },
    '/messages': { n: chat, words: 'unread', tone: 'bg-k-green-bg text-k-green' },
  }
}

function MenuBody({ narrow, onClose }: { narrow: boolean; onClose?: () => void }) {
  const pathname = usePathname(), { groups } = useMenu(), counts = useCounts()
  const { foldedGroups, toggleGroup, toggleSidebar } = useUIStore()
  const isHere = (i: MenuItem) => i.tabs.some(t => within(pathname, t.href))
  const countOf = (i: MenuItem) => i.tabs.map(t => counts[t.href]).find(c => c && c.n > 0)
  return (
    <>
      <div className={cn('flex h-[60px] flex-none items-center gap-2 border-b border-k-line', narrow ? 'justify-center' : 'pl-4 pr-2')}>
        {!narrow && <Link href="/" onClick={onClose} className="flex min-w-0 flex-1 items-center gap-2.5 text-base font-bold"><KLogo className="h-7" />Delta admin</Link>}
        {onClose ? <KIconButton label="Close menu" onClick={onClose}><X size={18} /></KIconButton>
          : <KIconButton label={narrow ? 'Widen the menu' : 'Narrow the menu'} onClick={toggleSidebar}>{narrow ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</KIconButton>}
      </div>
      <motion.nav layoutScroll aria-label="Main" className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain py-3', narrow ? 'px-3' : 'px-2.5')}>
        {groups.map(g => {
          const folded = !narrow && !!g.name && foldedGroups.includes(g.name)
          /* The page you are on stays in sight even when its group is folded. */
          const items = folded ? g.items.filter(isHere) : g.items
          const waiting = folded && g.items.some(i => !isHere(i) && countOf(i))
          return (
            <div key={g.name || 'home'} className={cn(narrow && g.name && 'mt-2 border-t border-k-line pt-2')}>
              {g.name && !narrow && (
                <button type="button" aria-expanded={!folded} onClick={() => toggleGroup(g.name)} className="mt-2 flex min-h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-[13px] font-semibold text-k-mute hover:text-k-ink">
                  {g.name}{waiting && <span className="h-2 w-2 rounded-full bg-k-red-fill"><span className="sr-only">Something is waiting here</span></span>}
                  <ChevronDown size={14} aria-hidden className={cn('ml-auto transition-transform', folded && '-rotate-90')} />
                </button>
              )}
              <ul className="grid"><AnimatePresence initial={false}>
                {items.map(i => {
                  const here = isHere(i), Icon = i.icon, count = countOf(i)
                  return (
                    <motion.li key={i.tabs[0]!.href} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }} className="overflow-hidden">
                      <Link href={i.tabs[0]!.href} onClick={onClose} aria-current={here ? 'page' : undefined} title={narrow ? i.label : undefined}
                        className={cn('group relative mb-0.5 flex min-h-10 items-center rounded-[10px] font-medium !-outline-offset-2 transition-colors max-lg:min-h-12', narrow ? 'justify-center' : 'gap-3 px-2.5', here ? 'font-semibold text-k-link' : 'text-k-ink2 hover:bg-k-raise hover:text-k-ink')}>
                        {here && <motion.span layoutId={onClose ? 'menu-drawer' : 'menu'} transition={SPRING} className="absolute inset-0 rounded-[10px] bg-k-tint" />}
                        <Icon size={18} aria-hidden className="relative flex-none transition-transform duration-200 group-hover:scale-110" />
                        {narrow ? <span className="sr-only">{i.label}</span> : <span className="relative min-w-0 flex-1 truncate">{i.label}</span>}
                        {count && (narrow ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-k-red-fill"><span className="sr-only">{count.n} {count.words}</span></span>
                          : <Count {...count} className="relative px-2" />)}
                      </Link>
                    </motion.li>
                  )
                })}
              </AnimatePresence></ul>
            </div>
          )
        })}
      </motion.nav>
    </>
  )
}

export function AppMenu() {
  const { sidebarCollapsed, mobileNavOpen, setMobileNav } = useUIStore()
  const pathname = usePathname()
  /* A new page always shuts the drawer, whatever opened it. */
  useEffect(() => { setMobileNav(false) }, [pathname, setMobileNav])
  useEffect(() => {
    if (!mobileNavOpen) return
    /* Widened past `lg` (a tablet turned round): the column is there again. */
    const wide = window.matchMedia('(min-width: 1024px)'), shut = () => { if (wide.matches) setMobileNav(false) }
    wide.addEventListener('change', shut)
    return () => wide.removeEventListener('change', shut)
  }, [mobileNavOpen, setMobileNav])
  return (
    <>
      <KitRoot className="fixed left-0 top-0 z-40 hidden h-dvh w-[var(--admin-sb)] flex-col border-r border-k-line bg-k-card transition-[width] duration-300 ease-out lg:flex">
        <motion.div layoutRoot className="flex min-h-0 flex-1 flex-col"><MenuBody narrow={sidebarCollapsed} /></motion.div>
      </KitRoot>
      <KitRoot className="contents">
        <KLayer open={mobileNavOpen} onClose={() => setMobileNav(false)} from="drawer" label="Main menu"><MenuBody narrow={false} onClose={() => setMobileNav(false)} /></KLayer>
      </KitRoot>
    </>
  )
}

/** The tabs of a menu item that holds several pages. Links, so every old address still works. */
export function AppTabs() {
  const pathname = usePathname(), { groups } = useMenu()
  const item = groups.flatMap(g => g.items).find(i => i.tabs.length > 1 && i.tabs.some(t => t.href === pathname))
  if (!item) return null
  return (
    <KitRoot className="border-b border-k-line bg-k-card">
      <nav aria-label={item.label} className="scrollbar-none flex gap-5 overflow-x-auto px-4 sm:px-6">
        {item.tabs.map(t => <Link key={t.href} href={t.href} aria-current={t.href === pathname ? 'page' : undefined}
          className={cn('relative flex min-h-11 flex-none items-center px-0.5 font-semibold transition-colors', t.href === pathname ? 'text-k-link' : 'text-k-mute hover:text-k-ink')}>{t.label}{t.href === pathname && <motion.span layoutId={`tabs-${item.label}`} transition={SPRING} className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-k-link" />}</Link>)}
      </nav>
    </KitRoot>
  )
}
