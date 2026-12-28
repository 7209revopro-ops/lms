'use client'

import { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronLeft, ChevronRight, LogOut, X, Gem, ExternalLink } from 'lucide-react'
import { useStaffUnread } from '@/lib/api/chat'
import { useUIStore } from '@/store/ui.store'
import { useAllLiveClasses } from '@/lib/api/liveClasses'
import { KLogo } from '@/components/kit'
import { useCurrentUser, logout } from '@/lib/api/user'
import { useEnrollmentRequests } from '@/lib/api/enrollmentRequests'
import { useUnreadSupportCount } from '@/lib/api/support'
import { useRouter } from 'next/navigation'
import { teaches } from '@/lib/teaching'
import { HRMS_DGO_POINTS_URL, pagesFor } from './navAccess'

interface SidebarContentProps {
  collapsed: boolean
  onClose?:  () => void
}

function SidebarContent({ collapsed, onClose }: SidebarContentProps) {
  const pathname      = usePathname()
  const router        = useRouter()
  const { data: user } = useCurrentUser()
  const { data: allLive } = useAllLiveClasses('live')
  const liveNowCount = allLive?.length ?? 0

  const isInstructor  = user?.role === 'instructor'
  const isManager     = user?.role === 'sub_admin'
  const canSeeRequests = !isInstructor

  const { data: pendingData } = useEnrollmentRequests('pending', undefined)
  const pendingCount = canSeeRequests ? (pendingData?.meta?.total_count ?? 0) : 0
  const { data: unreadSupport = 0 } = useUnreadSupportCount()
  /* A sub admin who also teaches (lib/teaching.ts) keeps the Manager pages and
     gets their own mentor ones too. */
  const teachingManager = isManager && teaches(user)
  const { data: unreadChat = 0 } = useStaffUnread(isInstructor || teachingManager)
  const { main: navItems, bottom: bottomItems } = pagesFor(user)
  const roleLabel = isInstructor ? 'Instructor' : isManager ? 'Manager' : 'Admin'

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname.startsWith(href)

  const handleLogout = async () => {
    await logout()
    router.replace('/login')
  }

  /* First letter of display name for avatar */
  const initial = (user?.name ?? 'A').charAt(0).toUpperCase()

  return (
    <>
      {/* ── Logo ─────────────────────────────────── */}
      <div
        className="flex h-[60px] flex-shrink-0 items-center px-4"
        style={{ borderBottom: '1px solid var(--k-line)' }}>
        <AnimatePresence>
          {!collapsed && (
            <motion.div
              initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.15 }}
              className="flex items-center gap-2 overflow-hidden min-w-0">
              <KLogo full className="h-8" />
              <span className="rounded px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider whitespace-nowrap"
                style={{ background: 'var(--k-tint)', color: 'var(--k-link)' }}>{roleLabel}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mobile close — only in drawer */}
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="ml-auto flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-mute)' }}>
            <X size={15} />
          </button>
        )}
      </div>

      {/* ── Nav items ───────────────────────────── */}
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden px-2 py-4">
        {!collapsed && (
          <p className="mb-1 px-2 text-xs font-semibold uppercase tracking-[0.15em]"
            style={{ color: 'var(--k-mute)' }}>Menu</p>
        )}

        {navItems.map(item => {
          const active = isActive(item.href)
          const Icon   = item.icon
          return (
            <Link key={item.href} href={item.href} onClick={onClose}>
              <motion.div
                whileHover={{ x: collapsed ? 0 : 3 }}
                whileTap={{ scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                className="relative flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors"
                style={{
                  background: active ? 'var(--k-tint)' : 'transparent',
                  color: active ? 'var(--k-link)' : 'var(--k-mute)',
                }}
                title={collapsed ? item.label : undefined}
              >
                {active && (
                  <motion.div
                    layoutId="sidebar-active"
                    className="absolute inset-0 rounded-xl"
                    style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                  />
                )}
                <Icon size={17} className="relative z-10 flex-shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                <AnimatePresence>
                  {!collapsed && (
                    <motion.span
                      initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -6 }} transition={{ duration: 0.13 }}
                      className="relative z-10 flex flex-1 items-center justify-between whitespace-nowrap text-sm font-medium">
                      {item.label}
                      {/* Pending requests badge */}
                      {item.href === '/enrollment-requests' && pendingCount > 0 && (
                        <span className="ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-bold text-white"
                          style={{ background: 'var(--k-amber-fill)' }}>
                          {pendingCount}
                        </span>
                      )}
                      {item.href === '/messages' && unreadChat > 0 && (
                        <span className="ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-bold text-white"
                          style={{ background: 'var(--k-green-fill)' }}>
                          {unreadChat > 99 ? '99+' : unreadChat}
                        </span>
                      )}
                      {/* Unread support messages badge */}
                      {item.href === '/support' && unreadSupport > 0 && (
                        <span className="ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-bold text-white"
                          style={{ background: 'var(--k-red-fill)' }}>
                          {unreadSupport > 99 ? '99+' : unreadSupport}
                        </span>
                      )}
                      {/* Pulsing live badge — only on Live Classes item when streams are active */}
                      {item.href === '/live-classes' && liveNowCount > 0 && (
                        <motion.span
                          animate={{ opacity: [1, 0.4, 1] }}
                          transition={{ duration: 1.4, repeat: Infinity }}
                          className="ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-bold text-white"
                          style={{ background: 'var(--k-red-fill)' }}>
                          {liveNowCount}
                        </motion.span>
                      )}
                    </motion.span>
                  )}
                </AnimatePresence>
                {/* Collapsed state: small dot indicators */}
                {collapsed && item.href === '/live-classes' && liveNowCount > 0 && (
                  <motion.span
                    animate={{ opacity: [1, 0.3, 1] }}
                    transition={{ duration: 1.4, repeat: Infinity }}
                    className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
                    style={{ background: 'var(--k-red-fill)' }}
                  />
                )}
                {collapsed && item.href === '/messages' && unreadChat > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full" style={{ background: 'var(--k-green-fill)' }} />
                )}
                {collapsed && item.href === '/support' && unreadSupport > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
                    style={{ background: 'var(--k-red-fill)' }} />
                )}
              </motion.div>
            </Link>
          )
        })}

        <a href={HRMS_DGO_POINTS_URL} target="_blank" rel="noopener noreferrer" onClick={onClose}>
          <motion.div
            whileHover={{ x: collapsed ? 0 : 3 }}
            whileTap={{ scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="relative flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors"
            style={{ color: 'var(--k-mute)' }}
            title={collapsed ? 'DGO Points (opens HRMS)' : undefined}
          >
            <Gem size={17} className="relative z-10 flex-shrink-0" strokeWidth={1.8} />
            <AnimatePresence>
              {!collapsed && (
                <motion.span
                  initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -6 }} transition={{ duration: 0.13 }}
                  className="relative z-10 flex flex-1 items-center justify-between whitespace-nowrap text-sm font-medium">
                  DGO Points
                  <ExternalLink size={13} className="ml-1.5 opacity-60" aria-hidden="true" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.div>
        </a>
      </nav>

      {/* ── Bottom ──────────────────────────────── */}
      <div className="flex-shrink-0 px-2 pb-4" style={{ borderTop: '1px solid var(--k-line)', paddingTop: 12 }}>
        {bottomItems.map(item => {
          const Icon = item.icon
          return (
            <Link key={item.href} href={item.href} onClick={onClose}>
              <div className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-k-raise"
                style={{ color: 'var(--k-mute)' }} title={collapsed ? item.label : undefined}>
                <Icon size={17} strokeWidth={1.8} className="flex-shrink-0" />
                <AnimatePresence>
                  {!collapsed && (
                    <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      className="whitespace-nowrap text-sm font-medium">{item.label}</motion.span>
                  )}
                </AnimatePresence>
              </div>
            </Link>
          )
        })}

        {/* User row */}
        <div className="mt-2 flex items-center gap-3 rounded-xl px-3 py-2.5"
          style={{ background: 'var(--k-raise)' }}>
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
            style={{ background: 'var(--k-blue)' }}>{initial}</div>
          <AnimatePresence>
            {!collapsed && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-k-ink">{user?.name ?? '—'}</p>
                <p className="truncate text-xs" style={{ color: 'var(--k-mute)' }}>
                  {user?.email ?? ''}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
          <button
            onClick={handleLogout}
            className="flex-shrink-0 transition-opacity hover:opacity-70 hover:text-k-red"
            style={{ color: 'var(--k-mute)' }}
            title="Sign out">
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </>
  )
}

export function AdminSidebar() {
  const { sidebarCollapsed, mobileNavOpen, setMobileNav, toggleSidebar } = useUIStore()
  const w = sidebarCollapsed ? 68 : 240
  const pathname = usePathname()

  /* A new page always shuts the phone drawer — whatever opened it, and
     whichever link (or router.push) took you away. */
  useEffect(() => { setMobileNav(false) }, [pathname, setMobileNav])

  /* While the drawer is open it is the only thing you can interact with, so
     the page behind it should not scroll under your thumb, and Escape should
     close it the way it closes every other overlay in here. */
  useEffect(() => {
    if (!mobileNavOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileNav(false) }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [mobileNavOpen, setMobileNav])

  return (
    <>
      {/* ── Desktop sidebar: hidden below lg ──────────── */}
      <motion.aside
        animate={{ width: w }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="fixed left-0 top-0 z-40 hidden h-dvh flex-col overflow-hidden lg:flex"
        style={{ background: 'var(--k-card)', borderRight: '1px solid var(--k-line)' }}
      >
        <SidebarContent collapsed={sidebarCollapsed} />
      </motion.aside>

      {/* ── Floating collapse/expand toggle ───────────── */}
      <motion.button
        initial={{ left: w - 14 }}
        animate={{ left: w - 14 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onClick={toggleSidebar}
        className="fixed top-[22px] z-50 hidden h-8 w-8 items-center justify-center rounded-full border lg:flex"
        style={{
          background: 'var(--k-card)',
          borderColor: 'var(--k-line)',
          color: 'var(--k-ink)',
          boxShadow: '0 2px 10px rgba(15,20,32,0.12)',
        }}
        title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        whileHover={{ scale: 1.1, borderColor: 'var(--k-blue-line)', color: 'var(--k-link)' }}
        whileTap={{ scale: 0.92 }}
      >
        {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
      </motion.button>

      {/* ── Mobile drawer + backdrop: only shown below lg ─
          Each in its own AnimatePresence (no Fragment child), and both stop
          catching taps the moment closing starts: the exit animation can stall
          while the next page renders (React 19 + framer), and a backdrop left
          at opacity 0 would sit over the whole screen eating every tap. */}
      <AnimatePresence>
        {mobileNavOpen && (
          <motion.div
            key="admin-mobile-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-black/70 lg:hidden"
            onClick={() => setMobileNav(false)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {mobileNavOpen && (
          <motion.aside
            key="admin-mobile-drawer"
            initial={{ x: -280 }}
            animate={{ x: 0 }}
            exit={{ x: -280, pointerEvents: 'none' }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            /* h-dvh, not h-screen. 100vh on iOS Safari and Chrome Android
               is the toolbar-retracted height, ~90-115px taller than what
               you can actually see on load. This panel is
               `flex + overflow-hidden` with only the <nav> scrolling, so
               that surplus pushed the whole ~128px footer -- Settings, the
               user row, and its Sign out button -- below the fold with
               nothing to scroll it back. Sign out had no other route on a
               phone either: the topbar avatar was off-screen too. */
            className="fixed left-0 top-0 z-50 flex h-dvh w-[280px] flex-col overflow-hidden lg:hidden"
            style={{ background: 'var(--k-card)' }}
            role="dialog"
            aria-modal="true"
            aria-label="Main navigation"
          >
            <SidebarContent collapsed={false} onClose={() => setMobileNav(false)} />
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  )
}
