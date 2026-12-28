'use client'
/* The redesigned top bar (phase 2, 2026-12-22): menu button on a phone, search
   that works, the academy, who is being viewed as, Create, the bell, and
   everything personal under the person's own picture. */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { Bell, BookOpen, Building2, Check, ChevronDown, ExternalLink, Gem, GraduationCap, History, LogOut, Moon, Plus, Search, Sun, UserCog, Users, WalletCards, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { KButton, KEmpty, KIconButton, KLogo, KPopover, KStatus, KitRoot, SPRING, setKitTheme, useKitTheme } from '@/components/kit'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { useUIStore } from '@/store/ui.store'
import { useOrgStore } from '@/store/org.store'
import { useImpersonationStore } from '@/store/impersonation.store'
import { useCurrentUser, logout } from '@/lib/api/user'
import { useOrganizations } from '@/lib/api/organizations'
import { useAdminNotifications, useMarkAllNotificationsRead, useMarkNotificationRead } from '@/lib/api/notifications'
import { useDesktopAlerts } from '@/lib/desktopAlerts'
import { PROGRAM_LABEL } from '@/lib/programScope'
import { HRMS_DGO_POINTS_URL } from './navAccess'
import { useMenu } from './AppMenu'
import { GlobalSearch } from './GlobalSearch'

const ROLE: Record<string, string> = { super_admin: 'Super admin', admin: 'Admin', sub_admin: 'Manager', support: 'Support', instructor: 'Instructor' }

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000))
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`
}

const ROW = 'flex min-h-10 w-full items-center gap-3 rounded-[8px] px-2.5 text-left transition-colors hover:bg-k-raise max-md:min-h-12'

/** A button and the menu it opens. */
function Drop({ label, button, children, width, onOpen, headed }: { headed?: boolean; label: string; width: string; button: (p: { ref: RefObject<HTMLButtonElement | null>; onClick: () => void; 'aria-expanded': boolean }) => ReactNode; children: (close: () => void) => ReactNode; onOpen?: () => void }) {
  const ref = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false), close = () => setOpen(false)
  return <>
    {button({ ref, 'aria-expanded': open, onClick: () => { if (!open) onOpen?.(); setOpen(!open) } })}
    <KPopover anchor={ref} open={open} onClose={close} label={label} headed={headed} className={cn('p-1.5', width)}>{children(close)}</KPopover>
  </>
}

export function AppTopbar() {
  const router = useRouter(), theme = useKitTheme(), { allowed } = useMenu()
  const { data: user } = useCurrentUser()
  const { setOldFrame } = useUIStore()
  const { impersonatedUser, endImpersonation } = useImpersonationStore()
  const { activeOrgId, activeOrgName, setOrg, clearOrg } = useOrgStore()
  const isSuper = user?.role === 'super_admin'
  const { data: orgs = [] } = useOrganizations(isSuper)
  const feed = useAdminNotifications(), markRead = useMarkNotificationRead(), markAll = useMarkAllNotificationsRead(), alerts = useDesktopAlerts()
  const notes = feed.data?.items ?? [], unread = feed.data?.unreadCount ?? 0
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching(s => !s) } }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  /* Only what the page it leads to would let this person do (the same roles as those pages' own buttons). */
  const role = user?.role ?? ''
  const create = [
    { label: 'New course', href: '/courses/new', icon: BookOpen, on: allowed.has('/courses') && role !== 'support' },
    { label: 'Add student', href: '/students?add=1', icon: Users, on: allowed.has('/students') && ['super_admin', 'admin', 'sub_admin'].includes(role) },
    { label: 'Add instructor', href: '/instructors?add=1', icon: GraduationCap, on: allowed.has('/instructors') && ['super_admin', 'admin', 'sub_admin', 'support'].includes(role) },
  ].filter(c => c.on)
  const scope = role === 'sub_admin' ? (user?.program ? PROGRAM_LABEL[user.program] ?? user.program : 'No department') : null

  return (
    <KitRoot className="fixed inset-x-0 top-0 z-30 flex h-[60px] items-center gap-1.5 border-b border-k-line bg-k-card px-2.5 transition-[left] duration-300 ease-out sm:gap-2.5 sm:px-5 lg:left-[var(--admin-sb)]">
      <Link href="/" aria-label="Home" className="flex-none lg:hidden"><KLogo className="h-8" /></Link>
      <button type="button" onClick={() => setSearching(true)} aria-label="Search" className="flex h-10 flex-none items-center gap-2.5 rounded-[10px] px-2.5 text-k-mute hover:bg-k-raise md:w-full md:max-w-[420px] md:flex-1 md:border md:border-k-line md:px-3">
        <Search size={17} aria-hidden /><span className="hidden flex-1 text-left md:block">Search anything</span><kbd className="hidden rounded-[6px] border border-k-line px-1.5 font-sans text-[12px] md:block">Ctrl K</kbd>
      </button>

      {isSuper && <Drop label="Academy" width="w-60" button={p => (
        <button type="button" {...p} title="Academy shown" className={cn('flex h-10 min-w-0 items-center gap-2 rounded-[10px] border px-2.5 font-semibold', activeOrgId ? 'border-k-link bg-k-tint text-k-link' : 'border-k-line hover:bg-k-raise')}>
          <Building2 size={16} aria-hidden className="hidden flex-none sm:block" /><span className="truncate">{activeOrgName ?? 'All academies'}</span><ChevronDown size={14} aria-hidden className="flex-none" />
        </button>)}>
        {close => [{ id: null as string | null, name: 'All academies', slug: '' }, ...orgs].map(o => (
          <button key={o.id ?? 'all'} type="button" aria-pressed={activeOrgId === o.id} onClick={() => { if (o.id) setOrg(o.id, o.name, o.slug); else clearOrg(); close() }} className={cn(ROW, activeOrgId === o.id && 'font-semibold text-k-link')}>
            <span className="w-4 flex-none">{activeOrgId === o.id && <Check size={16} aria-hidden />}</span><span className="truncate">{o.name}</span>
          </button>))}
      </Drop>}
      {scope && <span className="hidden min-w-0 truncate md:block"><KStatus tone={user?.program ? 'blue' : 'red'}>{scope}</KStatus></span>}

      <AnimatePresence>{impersonatedUser && (
        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={SPRING} className="flex h-10 min-w-0 items-center gap-2 rounded-[10px] bg-k-amber-bg pl-3 pr-1 font-semibold text-k-amber">
          <UserCog size={16} aria-hidden className="flex-none" /><span className="truncate" title={`Viewing as ${impersonatedUser.name}`}><span className="sr-only sm:not-sr-only">Viewing as </span>{impersonatedUser.name}</span>
          <button type="button" aria-label="Stop viewing as this person" title="Stop viewing as this person" onClick={endImpersonation} className="grid h-8 w-8 flex-none place-items-center rounded-[8px] hover:bg-k-card"><X size={16} /></button>
        </motion.div>
      )}</AnimatePresence>

      <div className="ml-auto flex flex-none items-center gap-1 sm:gap-2">
        {create.length > 0 && <Drop label="Create" width="w-52" button={p => <KButton {...p} tone="main" aria-label="Create" icon={<Plus size={17} />} className={cn('px-2.5 sm:px-3.5', impersonatedUser && 'hidden sm:inline-flex')}><span className="hidden sm:inline">Create</span></KButton>}>
          {close => create.map(c => <Link key={c.href} href={c.href} onClick={close} className={ROW}><c.icon size={17} aria-hidden className="text-k-mute" />{c.label}</Link>)}
        </Drop>}

        <Drop headed label="Notifications" width="w-[min(380px,calc(100vw-16px))]" onOpen={() => void feed.refetch()} button={p => (
          <KIconButton {...p} label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative h-10 w-10"><Bell size={18} />
            {unread > 0 && <motion.span key={unread} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={SPRING} aria-hidden className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-k-red-fill px-1 text-[11px] font-bold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</motion.span>}
          </KIconButton>)}>
          {close => <>
            <div className="flex min-h-10 items-center justify-between px-2.5"><h2 className="font-bold">Notifications</h2>{unread > 0 && <button type="button" disabled={markAll.isPending} onClick={() => markAll.mutate()} className="min-h-8 text-[13px] font-semibold text-k-link hover:underline disabled:opacity-50">Mark all read</button>}</div>
            {alerts.canAsk && <button type="button" onClick={() => void alerts.ask()} className={cn(ROW, 'text-k-link')}><Bell size={15} aria-hidden />Turn on desktop alerts for new messages</button>}
            {feed.isLoading ? <p className="px-2.5 py-6 text-center text-k-mute">Loading</p> : feed.isError && !feed.data ? <p className="px-2.5 py-6 text-center text-k-mute">Could not load notifications.</p> : !notes.length ? <KEmpty title="You are all caught up" /> : (
              <ul>{notes.map(n => <li key={n._id}><button type="button" onClick={() => { if (!n.readAt) markRead.mutate(n._id); close(); if (n.link) router.push(n.link) }} className="flex w-full items-start gap-2.5 rounded-[8px] px-2.5 py-2.5 text-left hover:bg-k-raise">
                <span className={cn('mt-[7px] h-2 w-2 flex-none rounded-full', !n.readAt && 'bg-k-blue')} /><span className="min-w-0 flex-1"><span className={cn('block', n.readAt ? 'text-k-ink2' : 'font-semibold')}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>{n.body && <span className="block truncate text-k-mute">{n.body}</span>}<span className="text-[13px] text-k-mute">{ago(n.createdAt)}</span></span>
              </button></li>)}</ul>)}
          </>}
        </Drop>

        <Drop headed label="Your account" width="w-[min(290px,calc(100vw-16px))]" button={p => (
          <button type="button" {...p} aria-label="Your account" title={user?.name} className="grid h-10 w-10 flex-none place-items-center overflow-hidden rounded-full bg-k-tint font-bold text-k-link"><AvatarImg src={user?.avatarUrl} className="h-full w-full object-cover" fallback={(user?.name?.trim()?.[0] ?? '?').toUpperCase()} /></button>)}>
          {close => <>
            <div className="px-2.5 pb-2.5 pt-1.5"><p className="truncate font-bold">{user?.name}</p><p className="truncate text-k-mute">{user?.email}</p><p className="mt-1.5"><KStatus tone="blue">{ROLE[role] ?? role}{scope ? `, ${scope}` : ''}</KStatus></p></div>
            <div className="border-t border-k-line py-1">
              {allowed.has('/wallet') && <Link href="/wallet" onClick={close} className={ROW}><WalletCards size={17} aria-hidden className="text-k-mute" />My Wallet</Link>}
              <a href={HRMS_DGO_POINTS_URL} target="_blank" rel="noopener noreferrer" onClick={close} className={ROW}><Gem size={17} aria-hidden className="text-k-mute" /><span className="flex-1">DGO Points</span><ExternalLink size={14} aria-hidden className="text-k-mute" /><span className="sr-only">(opens HRMS in a new tab)</span></a>
            </div>
            <div className="border-t border-k-line py-1">
              <button type="button" onClick={() => setKitTheme(theme === 'dark' ? 'light' : 'dark')} className={ROW}>{theme === 'dark' ? <Sun size={17} aria-hidden className="text-k-mute" /> : <Moon size={17} aria-hidden className="text-k-mute" />}Switch to {theme === 'dark' ? 'light' : 'dark'}</button>
              <button type="button" onClick={() => { close(); setOldFrame(true) }} className={ROW}><History size={17} aria-hidden className="text-k-mute" />Use the old menu</button>
            </div>
            <div className="border-t border-k-line pt-1"><button type="button" onClick={() => void logout().then(() => router.replace('/login'))} className={cn(ROW, 'text-k-red')}><LogOut size={17} aria-hidden />Sign out</button></div>
          </>}
        </Drop>
      </div>
      <GlobalSearch open={searching} onClose={() => setSearching(false)} />
    </KitRoot>
  )
}
