'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, Bell, Plus, ChevronDown, X, BookOpen, Users, GraduationCap, Menu, UserCog, LogOut, Building2, Check, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useUIStore } from '@/store/ui.store'
import { useCurrentUser, logout } from '@/lib/api/user'
import { useRouter } from 'next/navigation'
import { useImpersonationStore } from '@/store/impersonation.store'
import { PROGRAM_LABEL } from '@/lib/programScope'
import { useOrgStore } from '@/store/org.store'
import { useOrganizations } from '@/lib/api/organizations'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { useAdminNotifications, useMarkNotificationRead, useMarkAllNotificationsRead } from '@/lib/api/notifications'
import { useDesktopAlerts } from '@/lib/desktopAlerts'

/* "2m ago" for the bell. */
function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

/* Same hues the enrolment screens use for these programmes, so one person
   reads as the same colour wherever they appear. */
const SCOPE_COLOR: Record<string, string> = {
  forex:             'var(--k-green)',
  digital_marketing: 'var(--k-link)',
  ai:                'var(--k-violet)',
  jura:              'var(--k-violet)',
  cma:               'var(--k-teal)',
}

export function AdminTopbar() {
  const { setMobileNav, setOldFrame } = useUIStore()
  const [searchOpen,  setSearchOpen]  = useState(false)
  const [notifOpen,   setNotifOpen]   = useState(false)
  const [quickOpen,   setQuickOpen]   = useState(false)
  const [avatarOpen,  setAvatarOpen]  = useState(false)
  const [orgOpen,     setOrgOpen]     = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const feed = useAdminNotifications()
  const notifications = feed.data?.items ?? []
  const unreadCount = feed.data?.unreadCount ?? 0
  const markRead = useMarkNotificationRead()
  const markAll  = useMarkAllNotificationsRead()
  const alerts   = useDesktopAlerts()

  const { data: user } = useCurrentUser()
  const router = useRouter()
  const avatarInitial = (user?.name?.trim()?.[0] ?? '?').toUpperCase()
  const { impersonatedUser, endImpersonation } = useImpersonationStore()

  const isSuperAdmin = user?.role === 'super_admin'
  const { activeOrgId, activeOrgName, setOrg, clearOrg } = useOrgStore()
  const { data: orgs = [] } = useOrganizations(isSuperAdmin)

  const handleLogout = async () => {
    await logout()
    router.replace('/login')
  }

  return (
    /* -- The 375px budget -------------------------------------------------
       Measured as coded: the row needed 429px for an admin, 572px with the
       super-admin org switcher and 678px with a sub-admin's scope badge. The
       header is `fixed`, so that overflow produced NO document scrollWidth --
       the avatar (the only way to sign out from up here) simply sat past the
       right edge, at 377->409px on a 375px screen, with no way to reach it.
       Nothing shrank on its own: `flex-1` keeps min-width:auto, so the search
       trigger held its 144px min-content, and both badges were flex-shrink-0.

       So below `sm` the search trigger is dropped (it is a dead control --
       `searchQuery` is never read), Create goes icon-only, and the scope
       badge waits for `md`; the org switcher and the impersonation banner
       keep their controls and truncate their labels instead of disappearing.
       Worst case on a phone is now 344px: super admin, impersonating.

       `left` follows --admin-sb from the dashboard layout through a `lg:`
       class, for the same first-paint reason documented over there. */
    <header
      className="fixed top-0 right-0 left-0 z-30 flex h-[60px] items-center gap-2 px-3 transition-[left] duration-300 ease-out sm:gap-3 sm:px-5 lg:left-[var(--admin-sb)]"
      style={{ background: 'var(--k-page)', borderBottom: '1px solid var(--k-line)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}
    >
      {/* ── Hamburger (mobile only) ─────────────────── */}
      <button
        onClick={() => setMobileNav(true)}
        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-k-raise lg:hidden"
        style={{ color: 'var(--k-ink2)' }}
        aria-label="Open menu">
        <Menu size={18} />
      </button>

      {/* ── Search ──────────────────────────────────── */}
      <div className="relative hidden max-w-[480px] flex-1 sm:block">
        <AnimatePresence mode="wait">
          {searchOpen ? (
            <motion.div key="open" initial={{ opacity: 0, scaleX: 0.9 }} animate={{ opacity: 1, scaleX: 1 }}
              exit={{ opacity: 0, scaleX: 0.9 }} transition={{ type: 'spring', stiffness: 400, damping: 28 }}
              className="flex items-center gap-2 rounded-xl px-3 py-1.5"
              style={{ background: 'var(--k-raise)', border: '1.5px solid var(--k-blue-line)', boxShadow: '0 0 0 3px var(--k-blue-line)' }}>
              <Search size={14} style={{ color: 'var(--k-link)' }} />
              <input autoFocus value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search courses, students, instructors…"
                className="flex-1 bg-transparent text-sm text-k-ink outline-none placeholder:text-k-mute"
                style={{ minWidth: 0 }}
              />
              <button onClick={() => { setSearchOpen(false); setSearchQuery('') }}
                className="transition-opacity hover:opacity-70" style={{ color: 'var(--k-mute)' }}>
                <X size={13} />
              </button>
            </motion.div>
          ) : (
            <motion.button key="closed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 rounded-xl px-3 py-1.5 transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)' }}>
              <Search size={14} />
              <span className="text-sm">Search…</span>
              <span className="ml-1 rounded px-1.5 py-0.5 text-xs font-mono"
                style={{ background: 'var(--k-raise)', color: 'var(--k-mute)', border: '1px solid var(--k-line)' }}>⌘K</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* ── Org switcher (super_admin only) ──────────── */}
      {isSuperAdmin && (
        <div className="relative min-w-[76px] shrink">
          <motion.button
            type="button"
            onClick={() => { setOrgOpen(v => !v); setNotifOpen(false); setQuickOpen(false); setAvatarOpen(false) }}
            whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }}
            className="flex w-full min-w-0 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
            style={activeOrgId
              ? { background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)', color: 'var(--k-link)' }
              : { background: 'var(--k-raise)', border: '1px solid var(--k-line)', color: 'var(--k-ink2)' }}>
            <Building2 size={12} className="flex-shrink-0" />
            <span className="truncate">{activeOrgName ?? 'All Orgs'}</span>
            <ChevronDown size={11} style={{ transform: orgOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />
          </motion.button>

          <AnimatePresence>
            {orgOpen && (
              <>
                {/* h-screen, not inset-0. The header is a containing block for
                    its descendants because of backdropFilter, so `inset-0`
                    resolved to the HEADER's 60px band - the catcher covered
                    only the bar itself and a click anywhere in the page below
                    never closed the menu. */}
                <div className="fixed inset-x-0 top-0 z-[60] h-screen" onClick={() => setOrgOpen(false)} />
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }} transition={{ duration: 0.12 }}
                  className="k-menu absolute left-0 top-full mt-2 w-48 z-[61] overflow-hidden rounded-xl py-1"
                  style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)' }}>
                  <button
                    type="button"
                    onClick={() => { clearOrg(); setOrgOpen(false) }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-k-raise"
                    style={{ color: activeOrgId === null ? 'var(--k-link)' : 'var(--k-ink2)' }}>
                    <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center">
                      {activeOrgId === null && <Check size={12} />}
                    </span>
                    <span className="truncate">All Organizations</span>
                  </button>
                  <div className="my-1 h-px" style={{ background: 'var(--k-raise)' }} />
                  {orgs.map(org => (
                    <button
                      key={org.id}
                      type="button"
                      onClick={() => { setOrg(org.id, org.name, org.slug); setOrgOpen(false) }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-k-raise"
                      style={{ color: activeOrgId === org.id ? 'var(--k-link)' : 'var(--k-ink2)' }}>
                      <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center">
                        {activeOrgId === org.id && <Check size={12} />}
                      </span>
                      <span className="truncate">{org.name}</span>
                      <span className="ml-auto text-xs font-mono opacity-40">{org.currency}</span>
                    </button>
                  ))}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* ── Programme scope badge ─────────────────────── */}
      {/* Reads the PROGRAMME, not the role name. This used to be a ladder of
          role comparisons because three roles each encoded their own
          programme; with those folded into sub_admin there is one rule and
          one colour table. A sub_admin with no programme reaches nothing —
          the backend refuses them (NO_DEPARTMENT, plan.md §10) — and the
          badge says so rather than defaulting to a programme. */}
      {user && (user.role === 'sub_admin' || user.role === 'support') && (() => {
        const scope = user.role === 'support'
          ? { label: 'Support', color: 'var(--k-amber)' }
          : user.program
            ? { label: `${PROGRAM_LABEL[user.program] ?? user.program} Sub-Admin`,
                color: SCOPE_COLOR[user.program] ?? 'var(--k-mute)' }
            : { label: 'Sub-Admin · no department', color: 'var(--k-red)' }
        const rgb = scope.color
        return (
          <div className="hidden min-w-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold md:flex"
            style={{ background: `color-mix(in srgb, ${rgb} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${rgb} 30%, transparent)`, color: rgb }}>
            <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ background: rgb }} />
            <span className="truncate">{scope.label} scope</span>
          </div>
        )
      })()}

      {/* ── Impersonation banner ────────────────────── */}
      {impersonatedUser && (
        <div className="flex min-w-0 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold"
          style={{ background: 'var(--k-amber-bg)', border: '1px solid var(--k-amber-line)', color: 'var(--k-amber)' }}>
          <UserCog size={13} className="flex-shrink-0" />
          <span className="truncate">Viewing as <strong>{impersonatedUser.name}</strong></span>
          <button onClick={endImpersonation}
            aria-label="Stop viewing as this user"
            className="ml-1 flex-shrink-0 transition-opacity hover:opacity-70"
            style={{ color: 'var(--k-amber)' }}>
            <X size={12} />
          </button>
        </div>
      )}

      <div className="ml-auto flex flex-shrink-0 items-center gap-2">
        {/* ── Quick create ─────────────────────────── */}
        <div className="relative">
          <motion.button
            onClick={() => { setQuickOpen(v => !v); setNotifOpen(false) }}
            whileHover={{ y: -1 }} whileTap={{ scale: 0.96 }}
            aria-label="Create"
            title="Create"
            className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-white transition-all sm:px-3"
            style={{ background: 'var(--k-blue)', boxShadow: 'none' }}>
            <Plus size={14} />
            <span className="hidden sm:inline">Create</span>
            <ChevronDown size={12} style={{ transform: quickOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} />
          </motion.button>

          <AnimatePresence>
            {quickOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }} transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                className="k-menu absolute right-0 top-full mt-2 w-48 rounded-2xl p-1.5 z-50"
                style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)' }}>
                <Link href="/courses/new" onClick={() => setQuickOpen(false)}>
                  <div className="flex items-center gap-2.5 rounded-xl px-3 py-2 transition-colors hover:bg-k-raise cursor-pointer">
                    <BookOpen size={14} style={{ color: 'var(--k-link)' }} />
                    <span className="text-sm font-medium text-k-ink">New Course</span>
                  </div>
                </Link>
                <button type="button" className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 transition-colors hover:bg-k-raise"
                  onClick={() => { setQuickOpen(false); router.push('/students?add=1') }}>
                  <Users size={14} style={{ color: 'var(--k-link)' }} />
                  <span className="text-sm font-medium text-k-ink">Add Student</span>
                </button>
                <button type="button" className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 transition-colors hover:bg-k-raise"
                  onClick={() => { setQuickOpen(false); router.push('/instructors?add=1') }}>
                  <GraduationCap size={14} style={{ color: 'var(--k-link)' }} />
                  <span className="text-sm font-medium text-k-ink">Add Instructor</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* ── Notifications ────────────────────────── */}
        <div className="relative">
          <motion.button
            onClick={() => { setNotifOpen(v => { if (!v) void feed.refetch(); return !v }); setQuickOpen(false) }}
            whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
            aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            className="relative flex h-8 w-8 items-center justify-center rounded-xl transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-ink2)' }}>
            <Bell size={16} />
            {unreadCount > 0 && (
              <motion.span
                initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 400 }}
                className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-bold text-white"
                style={{ background: 'var(--k-blue)' }}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </motion.span>
            )}
          </motion.button>

          <AnimatePresence>
            {notifOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }} transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                className="k-menu absolute right-0 top-full mt-2 w-[calc(100vw-2rem)] sm:w-80 rounded-2xl z-50 overflow-hidden"
                style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)' }}>
                <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--k-line)' }}>
                  <span className="text-sm font-semibold text-k-ink">Notifications</span>
                  {unreadCount > 0 && (
                    <button onClick={() => markAll.mutate()} disabled={markAll.isPending}
                      className="text-xs font-medium disabled:opacity-50" style={{ color: 'var(--k-link)' }}>Mark all read</button>
                  )}
                </div>
                {alerts.canAsk && (
                  <button onClick={() => void alerts.ask()}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-medium hover:bg-k-raise"
                    style={{ color: 'var(--k-link)', borderBottom: '1px solid var(--k-line)' }}>
                    <Bell size={12} />Turn on desktop alerts for new messages
                  </button>
                )}
                <div className="max-h-[60vh] overflow-y-auto overscroll-contain">
                  {feed.isLoading && <p className="px-4 py-6 text-center text-xs" style={{ color: 'var(--k-mute)' }}>Loading…</p>}
                  {!feed.isLoading && notifications.length === 0 && (
                    <p className="px-4 py-8 text-center text-xs" style={{ color: 'var(--k-mute)' }}>You&apos;re all caught up.</p>
                  )}
                  {notifications.map((n, i) => {
                    const unread = !n.readAt
                    return (
                      <button key={n._id} type="button"
                        onClick={() => {
                          if (unread) markRead.mutate(n._id)
                          setNotifOpen(false)
                          if (n.link) router.push(n.link)
                        }}
                        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-k-raise"
                        style={{ borderBottom: i < notifications.length - 1 ? '1px solid var(--k-line)' : 'none' }}>
                        <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg"
                          style={{ background: unread ? 'var(--k-tint)' : 'var(--k-raise)' }}>
                          <Bell size={12} style={{ color: unread ? 'var(--k-link)' : 'var(--k-mute)' }} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold leading-relaxed" style={{ color: unread ? 'var(--k-ink)' : 'var(--k-mute)' }}>{n.title}</p>
                          {n.body && <p className="truncate text-xs" style={{ color: 'var(--k-mute)' }}>{n.body}</p>}
                          <p className="mt-0.5 text-xs" style={{ color: 'var(--k-mute)' }}>{ago(n.createdAt)}</p>
                        </div>
                        {unread && <div className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ background: 'var(--k-blue)' }} />}
                      </button>
                    )
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* ── Avatar + dropdown ────────────────────── */}
        <div className="relative">
          <motion.button
            onClick={() => { setAvatarOpen(v => !v); setNotifOpen(false); setQuickOpen(false) }}
            whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
            className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white ring-2 ring-transparent hover:ring-k-blue-line transition-all"
            style={{ background: 'var(--k-blue)' }}
            title={user?.email}>
            <AvatarImg src={user?.avatarUrl}
              className="h-full w-full object-cover"
              fallback={avatarInitial} />
          </motion.button>

          <AnimatePresence>
            {avatarOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }} transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                className="k-menu absolute right-0 top-full mt-2 w-[calc(100vw-2rem)] sm:w-60 rounded-2xl z-50 overflow-hidden"
                style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)' }}>
                <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--k-line)' }}>
                  <p className="truncate text-sm font-semibold text-k-ink">{user?.name ?? 'Loading…'}</p>
                  <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--k-mute)' }}>{user?.email ?? ''}</p>
                  {user?.role && (
                    <span className="mt-2 inline-flex rounded-md px-1.5 py-0.5 text-xs font-bold uppercase tracking-widest"
                      style={{ background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }}>
                      {user.role}
                    </span>
                  )}
                </div>
                <button onClick={() => { setAvatarOpen(false); setOldFrame(false) }}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-k-ink transition-colors hover:bg-k-raise">
                  <Sparkles size={13} />Use the new menu
                </button>
                <button onClick={handleLogout}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-sm transition-colors hover:bg-k-raise"
                  style={{ color: 'var(--k-red)' }}>
                  <LogOut size={13} />Sign out
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Backdrop for dropdowns */}
      {(notifOpen || quickOpen || avatarOpen) && (
        <div className="fixed inset-x-0 top-0 z-40 h-screen" onClick={() => { setNotifOpen(false); setQuickOpen(false); setAvatarOpen(false); setOrgOpen(false) }} />
      )}

    </header>
  )
}
