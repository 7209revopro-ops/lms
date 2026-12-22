/* The new menu: the same pages as pagesFor() (navAccess.ts), sorted into groups
   and tabs. It decides only WHERE a page sits, never who may see it — and a page
   nobody has placed shows under "More" rather than disappearing.
   Checked for every role by navGroups.test.mjs (bun test src/components/layout). */
import {
  Award, BarChart3, BookOpen, CalendarCheck, CalendarClock, CalendarDays, ClipboardCheck, ClipboardList, Coins, DoorOpen, FileCheck2, FileText, Film, Gauge,
  GraduationCap, House, Inbox, LifeBuoy, ListChecks, Mails, Megaphone, MessageCircle, MessagesSquare, Repeat, Settings, ShieldCheck, ShoppingBag, Ticket, UserCog, Users, Video, type LucideIcon,
} from 'lucide-react'
import { pagesFor, type NavUser } from './navAccess'

export interface MenuTab { label: string; href: string }
export interface MenuItem { label: string; icon: LucideIcon; tabs: MenuTab[] }
export interface MenuGroup { name: string; items: MenuItem[] }

const one = (label: string, href: string, icon: LucideIcon): MenuItem => ({ label, icon, tabs: [{ label, href }] })
const many = (label: string, icon: LucideIcon, ...tabs: [string, string][]): MenuItem => ({ label, icon, tabs: tabs.map(([l, href]) => ({ label: l, href })) })

const STAFF: MenuGroup[] = [
  { name: '', items: [one('Dashboard', '/', House)] },
  { name: 'Schedule', items: [
    one('Live Classes', '/live-classes', Video), one('Bookings', '/bookings', CalendarCheck),
    many('Mentor Calendar', CalendarDays, ['Mentor Calendar', '/mentor-calendar'], ['Availability', '/availability']),
    one('Class Verification', '/class-verification', ListChecks), one('Recordings', '/recordings', Film), one('Pods', '/pods', DoorOpen)] },
  { name: 'Learning', items: [
    many('Courses', BookOpen, ['Courses', '/courses'], ['Learning Paths', '/learning-paths'], ['Categories', '/categories'], ['Reviews', '/reviews']),
    one('Programs', '/programs', Repeat), one('Assignments', '/assignments', ClipboardCheck), one('Exams', '/exams', FileCheck2)] },
  { name: 'People', items: [
    many('Students', Users, ['Students', '/students'], ['Devices', '/devices'], ['Duplicates', '/duplicates']),
    one('Requests', '/enrollment-requests', Inbox), one('Instructors', '/instructors', GraduationCap), one('Staff accounts', '/users', UserCog)] },
  { name: 'Mentors', items: [
    many('Performance', Gauge, ['Attendance', '/instructor-attendance'], ['Reviews', '/instructor-reviews'], ['KPIs', '/mentor-kpis']),
    many('Meetings', CalendarClock, ['Requests', '/meeting-requests'], ['Done', '/meetings-done']), one('Commission', '/commission', Coins)] },
  { name: 'Sales', items: [one('Orders', '/orders', ShoppingBag), one('Coupons', '/coupons', Ticket)] },
  { name: 'Messages', items: [
    one('Support', '/support', LifeBuoy), one('My messages', '/messages', MessageCircle),
    many('Announcements', Megaphone, ['Announcements', '/announcements'], ['Send Message', '/send-message']),
    one('Chats', '/chats', MessagesSquare), many('Message logs', Mails, ['Email', '/email-logs'], ['WhatsApp', '/whatsapp-logs'])] },
  { name: 'System', items: [one('Reports', '/reports', BarChart3), one('Roles', '/roles', ShieldCheck), one('Audit Logs', '/audit-logs', ClipboardList), one('Settings', '/settings', Settings)] },
]

/* A mentor's day first. */
const MENTOR: MenuGroup[] = [
  { name: '', items: [
    one('My day', '/', House), one('Live Classes', '/live-classes', Video), one('Bookings', '/bookings', CalendarCheck),
    many('My calendar', CalendarDays, ['Calendar', '/mentor-calendar'], ['Availability', '/availability']),
    one('Students', '/students', Users), one('Messages', '/messages', MessageCircle)] },
  { name: 'Teaching', items: [
    many('My Courses', BookOpen, ['My Courses', '/courses'], ['Reviews', '/reviews']), one('Class Verification', '/class-verification', ListChecks),
    one('Assignments', '/assignments', ClipboardCheck), one('Exams', '/exams', FileCheck2), one('Programs', '/programs', Repeat), one('Recordings', '/recordings', Film), one('Pods', '/pods', DoorOpen)] },
  { name: 'My work', items: [
    one('My KPIs', '/mentor-kpis', Gauge), one('Instructor Reviews', '/instructor-reviews', Award),
    many('Meetings', CalendarClock, ['Requests', '/meeting-requests'], ['Done', '/meetings-done']), one('Commission', '/commission', Coins), one('Instructors', '/instructors', GraduationCap)] },
]

/* The bottom bar of a phone: the first four of these a person may open. Few enough to hit without looking. */
const DOCK = { staff: ['/', '/live-classes', '/students', '/enrollment-requests', '/bookings', '/support', '/courses', '/messages'], mentor: ['/', '/live-classes', '/mentor-calendar', '/messages', '/bookings', '/students'] }
const SHORT: Record<string, string> = { '/': 'Home', '/live-classes': 'Classes', '/mentor-calendar': 'Calendar' }
export function dockFor(groups: MenuGroup[], role: string | undefined): (MenuItem & { short: string })[] {
  const items = groups.flatMap(g => g.items)
  return DOCK[role === 'instructor' ? 'mentor' : 'staff'].flatMap(href => {
    const i = items.find(x => x.tabs[0]!.href === href)
    return i ? [{ ...i, short: SHORT[href] ?? i.label }] : []
  }).slice(0, 4)
}

/** Personal pages, under the person's name in the top bar. */
export const PERSONAL = new Set(['/wallet'])

/* Words people may type that are not in a page's name: old names, and what a page is for. */
const WORDS: Record<string, string> = {
  '/': 'home start my day', '/live-classes': 'schedule sessions timetable zoom meet', '/bookings': 'attendance seats', '/class-verification': 'verify attendance', '/recordings': 'videos',
  '/pods': 'rooms meeting rooms', '/enrollment-requests': 'enrollment requests pending approve applications', '/users': 'users team admins', '/instructors': 'mentors teachers trainers',
  '/instructor-attendance': 'instructor attendance no show late', '/instructor-reviews': 'instructor reviews ratings feedback', '/mentor-kpis': 'mentor kpis points performance score',
  '/meeting-requests': 'meeting requests cs portal', '/meetings-done': 'meetings done cs portal', '/commission': 'pay earnings', '/orders': 'payments revenue refunds invoices', '/coupons': 'discount codes',
  '/support': 'tickets help', '/send-message': 'broadcast email whatsapp', '/chats': 'conversations', '/email-logs': 'email logs sent', '/whatsapp-logs': 'whatsapp logs sent', '/roles': 'permissions access',
  '/audit-logs': 'history changes who', '/settings': 'device limit preferences', '/devices': 'device approval phones', '/duplicates': 'merge accounts', '/reviews': 'course reviews ratings',
  '/availability': 'time off holiday hours', '/wallet': 'salary pay payslip', '/reports': 'analytics export',
}

export interface PageHit { label: string; where: string; href: string; icon: LucideIcon; words: string }

export function menuFor(user: NavUser | null | undefined): { groups: MenuGroup[]; pages: PageHit[]; allowed: Set<string> } {
  const { main, bottom } = pagesFor(user)
  const all = [...main, ...bottom], allowed = new Set(all.map(p => p.href))
  /* A mentor's old menu had no Dashboard; "My day" is new and shows only their own. */
  if (user?.role === 'instructor') allowed.add('/')
  const placed = new Set<string>()
  const groups = (user?.role === 'instructor' ? MENTOR : STAFF).map(g => ({
    name: g.name,
    items: g.items.flatMap(i => {
      const tabs = i.tabs.filter(t => allowed.has(t.href))
      tabs.forEach(t => placed.add(t.href))
      if (!tabs.length) return []
      /* One tab left of several: say what it is in full, not the family's name. */
      const alone = i.tabs.length > 1 && tabs.length === 1 ? all.find(p => p.href === tabs[0]!.href)?.label : undefined
      return [{ ...i, label: alone ?? i.label, tabs }]
    }),
  })).filter(g => g.items.length)
  const left = all.filter(p => !placed.has(p.href) && !PERSONAL.has(p.href))
  if (left.length) groups.push({ name: 'More', items: left.map(p => one(p.label, p.href, p.icon)) })

  const pages = groups.flatMap(g => g.items.flatMap(i => i.tabs.map(t => ({
    label: i.tabs.length > 1 && t.label !== i.label ? `${i.label}: ${t.label}` : t.label, where: g.name, href: t.href, icon: i.icon, words: `${all.find(p => p.href === t.href)?.label ?? ''} ${WORDS[t.href] ?? ''}`,
  }))))
  for (const p of all) if (PERSONAL.has(p.href)) pages.push({ label: p.label, where: '', href: p.href, icon: p.icon ?? FileText, words: WORDS[p.href] ?? '' })
  return { groups, pages, allowed }
}

/** Is this the page, or one inside it? '/courses' holds '/courses/12' but not '/courses-old'. */
export const within = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`))

/** The pages whose words hold every word typed; names first. */
export function findPages(pages: PageHit[], q: string): PageHit[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const rank = (p: PageHit) => (p.label.toLowerCase().startsWith(words[0]!) ? 0 : words.every(w => p.label.toLowerCase().includes(w)) ? 1 : 2)
  return pages.filter(p => { const hay = `${p.label} ${p.words} ${p.where}`.toLowerCase(); return words.every(w => hay.includes(w)) }).sort((a, b) => rank(a) - rank(b))
}
