/* Which pages each person's menu offers — the one list both menus read (the
   old AdminSidebar and the new kit AppMenu), moved here word for word from
   AdminSidebar on 2026-12-22 so the two can never disagree. What the server
   allows is the server's to decide; this only avoids offering a refused door. */
import {
  LayoutDashboard, BookOpen, Users, GraduationCap,
  Tag, Star, Settings,
  ShoppingBag, Ticket, Map, ClipboardList, Video, CalendarDays, Repeat, BarChart3, ShieldCheck, UserCog, LifeBuoy,
  ClipboardCheck, Film, MonitorSmartphone, FileCheck2, Megaphone, Mail, UserX, Award, MessageCircle, MessagesSquare, Send, ListChecks, DoorOpen, GitMerge,
  WalletCards, Gauge, CalendarClock, CalendarCheck, Coins,
  type LucideIcon,
} from 'lucide-react'
import { mayReachClassroom } from '@/lib/classroomAccess'
import { teaches } from '@/lib/teaching'
import type { CurrentAdmin } from '@/lib/api/user'

export interface NavItem { label: string; href: string; icon: LucideIcon }
export type NavUser = Pick<CurrentAdmin, 'role' | 'alsoTeaches' | 'permissions'>

/* ── All nav items (admin sees all) ──────────────────── */
const adminNavItems = [
  { label: 'Dashboard',      href: '/',                       icon: LayoutDashboard },
  /* My Wallet, from the HRMS (2026-11-04): every staff member's own pay — not on the Roles screen, never someone else's. */
  { label: 'My Wallet',      href: '/wallet',                 icon: WalletCards },
  { label: 'Users',      href: '/users',                  icon: UserCog },
  { label: 'Requests',   href: '/enrollment-requests',    icon: ClipboardCheck },
  { label: 'Courses',        href: '/courses',                icon: BookOpen },
  { label: 'Learning Paths', href: '/learning-paths',   icon: Map },
  { label: 'Live Classes',   href: '/live-classes',     icon: Video },
  { label: 'Mentor Calendar', href: '/mentor-calendar', icon: CalendarDays },
  { label: 'Pods', href: '/pods', icon: DoorOpen },
  { label: 'Programs', href: '/programs', icon: Repeat },
  { label: 'Class Verification', href: '/class-verification', icon: ListChecks },
  { label: 'Instructor Attendance', href: '/instructor-attendance', icon: UserX },
  { label: 'Instructor Reviews', href: '/instructor-reviews', icon: Award },
  /* Mentor KPIs, from Root (2026-11-09): the academy's mentors, view only. */
  { label: 'Mentor KPIs', href: '/mentor-kpis', icon: Gauge },
  /* The CS Portal's Meeting requests and Meetings done (2026-11-10), read through their own CS Portal account. */
  { label: 'Meeting Requests', href: '/meeting-requests', icon: CalendarClock },
  { label: 'Meetings Done',   href: '/meetings-done',     icon: CalendarCheck },
  /* The CS Portal's Commission report (2026-11-10: "the commission also they can see from the lms") — by the same email. */
  { label: 'Commission',      href: '/commission',        icon: Coins },
  { label: 'Recordings',     href: '/recordings',        icon: Film },
  { label: 'Bookings',       href: '/bookings',          icon: CalendarDays },
  { label: 'Assignments',    href: '/assignments',       icon: ClipboardCheck },
  { label: 'Support',        href: '/support',           icon: LifeBuoy },
  { label: 'Exams',          href: '/exams',             icon: FileCheck2 },
  { label: 'Students',       href: '/students',          icon: Users },
  { label: 'Devices',        href: '/devices',           icon: MonitorSmartphone },
  { label: 'Instructors',    href: '/instructors',       icon: GraduationCap },
  { label: 'Categories',     href: '/categories',        icon: Tag },
  { label: 'Reviews',        href: '/reviews',           icon: Star },
  { label: 'Orders',         href: '/orders',            icon: ShoppingBag },
  /* super_admin + admin only, enforced server-side (requireAdmin) — not
     offered to sub_admin/support/instructor in their own nav arrays below. */
  { label: 'Announcements',  href: '/announcements',     icon: Megaphone },
  { label: 'Coupons',        href: '/coupons',           icon: Ticket },
  { label: 'Reports',        href: '/reports',           icon: BarChart3 },
  { label: 'Audit Logs',     href: '/audit-logs',        icon: ClipboardList },
]

/* ── Scoped-admin nav (sub_admin, scoped by `program`) ─ */
const scopedAdminNavItems = [
  { label: 'Dashboard',        href: '/',                       icon: LayoutDashboard },
  /* My Wallet, from the HRMS (2026-11-04): every staff member's own pay — not on the Roles screen, never someone else's. */
  { label: 'My Wallet',      href: '/wallet',                 icon: WalletCards },
  { label: 'Requests',   href: '/enrollment-requests',    icon: ClipboardCheck },
  { label: 'Users',      href: '/users',                  icon: UserCog },
  /* Instructors are created from the Instructors page, and a sub-admin's
     only creatable role IS instructor — so the page has to be reachable
     from here, not only from the link the Users page offers. */
  { label: 'Instructors', href: '/instructors',          icon: GraduationCap },
  /* Their department's students — list, add, edit, block, enrol (2026-11-24; the server keeps it to them). */
  { label: 'Students',   href: '/students',               icon: Users },
  { label: 'Devices',    href: '/devices',                icon: MonitorSmartphone },
  { label: 'Courses',          href: '/courses',                icon: BookOpen },
  { label: 'Live Classes',     href: '/live-classes',           icon: Video },
  { label: 'Class Verification', href: '/class-verification', icon: ListChecks },
  { label: 'Instructor Attendance', href: '/instructor-attendance', icon: UserX },
  { label: 'Instructor Reviews', href: '/instructor-reviews', icon: Award },
  /* Mentor KPIs, from Root (2026-11-09): the academy's mentors, view only. */
  { label: 'Mentor KPIs', href: '/mentor-kpis', icon: Gauge },
  /* The CS Portal's Meeting requests and Meetings done (2026-11-10), read through their own CS Portal account. */
  { label: 'Meeting Requests', href: '/meeting-requests', icon: CalendarClock },
  { label: 'Meetings Done',   href: '/meetings-done',     icon: CalendarCheck },
  /* The CS Portal's Commission report (2026-11-10: "the commission also they can see from the lms") — by the same email. */
  { label: 'Commission',      href: '/commission',        icon: Coins },
  { label: 'Recordings',       href: '/recordings',             icon: Film },
  { label: 'Bookings',         href: '/bookings',               icon: CalendarDays },
  { label: 'Assignments',      href: '/assignments',            icon: ClipboardCheck },
  { label: 'Support',          href: '/support',                icon: LifeBuoy },
  { label: 'Exams',            href: '/exams',                  icon: FileCheck2 },
]

/* ── Instructor-restricted nav (view users + own content) ─ */
const instructorNavItems = [
  { label: 'My Courses',    href: '/courses',            icon: BookOpen },
  /* My Wallet, from the HRMS (2026-11-04): every staff member's own pay — not on the Roles screen, never someone else's. */
  { label: 'My Wallet',      href: '/wallet',                 icon: WalletCards },
  { label: 'Live Classes',  href: '/live-classes',       icon: Video },
  { label: 'Class Verification', href: '/class-verification', icon: ListChecks },
  { label: 'Bookings',      href: '/bookings',           icon: CalendarDays },
  { label: 'Availability',  href: '/availability',       icon: CalendarDays },
  /* My KPIs, from Root (2026-11-09): their own points, view only — no ranking. */
  { label: 'My KPIs',       href: '/mentor-kpis',        icon: Gauge },
  { label: 'Mentor Calendar', href: '/mentor-calendar',   icon: CalendarDays },
  /* The CS Portal's Meeting requests and Meetings done (2026-11-10), always shown (the user: "show in the sidebar the
     meeting done and meeting request"); each page says what the CS Portal lets them see. */
  { label: 'Meeting Requests', href: '/meeting-requests', icon: CalendarClock },
  { label: 'Meetings Done',   href: '/meetings-done',     icon: CalendarCheck },
  /* The CS Portal's Commission report (2026-11-10: "the commission also they can see from the lms") — by the same email. */
  { label: 'Commission',      href: '/commission',        icon: Coins },
  /* Recordings (2026-12-04): every recorded class of their academy, watch only. */
  { label: 'Recordings',    href: '/recordings',         icon: Film },
  /* Instructor Reviews (2026-11-10): their own reviews and the other mentors' of their academy, with filters. */
  { label: 'Instructor Reviews', href: '/instructor-reviews', icon: Award },
  /* The HRMS meeting pods online classes are given, and who has each (2026-10-18). */
  { label: 'Pods',            href: '/pods',              icon: DoorOpen },
  { label: 'Programs',        href: '/programs',          icon: Repeat },
  { label: 'Assignments',   href: '/assignments',        icon: ClipboardCheck },
  { label: 'Exams',         href: '/exams',              icon: FileCheck2 },
  { label: 'Students',      href: '/students',            icon: Users },
  { label: 'Instructors',   href: '/instructors',        icon: GraduationCap },
  { label: 'Reviews',       href: '/reviews',             icon: Star },
  { label: 'Messages',      href: '/messages',            icon: MessageCircle },
]

/* Settings is platform configuration, and the page's own device-limit query
   goes to GET /admin/settings/device-limit behind `requireAnyAdmin`
   (backend/src/middleware/auth.middleware.ts:411) -- a list that does NOT
   include `instructor`. The link was in the footer for every role, so an
   instructor who tapped it got a page of bcrypt/JWT/rate-limit rows with a
   403 in the middle of it. */
const settingsItem = { label: 'Settings', href: '/settings', icon: Settings }

/* DGO Points (2026-11-21): staff rewards live in HRMS, so the menu links out to it in a new tab (HRMS asks for its
   own sign-in if needed). Not a page here, so it isn't one of the nav lists above and is never the active item. */
export const HRMS_DGO_POINTS_URL = `${(process.env.NEXT_PUBLIC_HRMS_URL || 'https://hrms.deltainstitutions.com').replace(/\/+$/, '')}/dgo-points`

/* Which Roles & Permissions resource each page is (2026-10-17). With a custom role, a page whose resource it may
   neither Read nor List is hidden — the backend refuses its data anyway. Pages not listed always show. */
const PAGE_RESOURCE: Record<string, string> = {
  '/users': 'users', '/students': 'users', '/instructors': 'users', '/viewers': 'users', '/express-members': 'users',
  '/courses': 'courses', '/live-classes': 'live-classes', '/bookings': 'bookings', '/orders': 'orders',
  '/categories': 'categories', '/coupons': 'coupons', '/reviews': 'reviews', '/reports': 'reports', '/roles': 'roles',
  '/support': 'support', '/announcements': 'announcements',
  '/enrollment-requests': 'enrollment-requests', '/devices': 'devices', '/programs': 'programs',
  '/mentor-calendar': 'mentor-calendar', '/class-verification': 'class-verification',
  '/instructor-attendance': 'instructor-attendance', '/instructor-reviews': 'instructor-reviews',
  '/recordings': 'recordings', '/assignments': 'assignments', '/exams': 'exams', '/send-message': 'send-message',
  '/audit-logs': 'audit-logs', '/settings': 'settings',
}

/** `main`: the list itself, in the old menu's order. `bottom`: its footer (Settings). */
export function pagesFor(user: NavUser | null | undefined): { main: NavItem[]; bottom: NavItem[] } {
  const isInstructor = user?.role === 'instructor'
  const isManager = user?.role === 'sub_admin'
  /* A sub admin who also teaches (lib/teaching.ts) keeps the Manager pages and
     gets their own mentor ones too. */
  const teachingManager = isManager && teaches(user)
  const baseNavItems = isInstructor ? instructorNavItems : isManager ? scopedAdminNavItems : adminNavItems
  /* Support sits in the admin nav but may not reach a classroom, live or
     recorded. Offering the link anyway would just hand them a 403. */
  const forRole = user?.role === 'support'
    /* The CS Portal's meeting pages are for mentors and admins (the server refuses support). */
    ? baseNavItems.filter(i => !['/meeting-requests', '/meetings-done', '/commission'].includes(i.href))
    : baseNavItems
  const withClassroom = mayReachClassroom(user?.role) || isInstructor
    ? forRole
    : forRole.filter(i => i.href !== '/recordings')
  // Role/permission management and the email send log are both
  // platform-wide (span every organization, no org to scope by) — only
  // super_admin sees either, same reasoning as the backend route guard
  // (requireSuperAdmin, not requireAdmin) on GET /email-logs.
  /* Send message — admin and super admin only, as the route allows. */
  const sendItem = { label: 'Send Message', href: '/send-message', icon: Send }
  const canView = (href: string) => {
    const perms = user?.permissions
    const resource = PAGE_RESOURCE[href]
    if (!perms || !resource || user?.role === 'super_admin') return true
    const row = perms.find(p => p.resource === resource)
    return !!row && (row.read || row.list)
  }
  const allNavItems = user?.role === 'super_admin'
    ? [...withClassroom, sendItem,
        { label: 'Roles',      href: '/roles',       icon: ShieldCheck },
        { label: 'Email Logs', href: '/email-logs',  icon: Mail },
        { label: 'WhatsApp Logs', href: '/whatsapp-logs', icon: MessageCircle },
        { label: 'Chats',      href: '/chats',       icon: MessagesSquare },
        /* Merging two accounts of one student — super admin only, as the routes are. */
        { label: 'Duplicates', href: '/duplicates',  icon: GitMerge },
      ]
    : user?.role === 'admin' ? [...withClassroom, sendItem]
    /* A department's sub admin (2026-11-20): the email and WhatsApp messages sent to their students — the server
       keeps it to them (backend utils/logScope.ts). */
    : isManager ? [...withClassroom,
        { label: 'Email Logs', href: '/email-logs',  icon: Mail },
        { label: 'WhatsApp Logs', href: '/whatsapp-logs', icon: MessageCircle },
        ...(teachingManager ? [
          { label: 'Messages',        href: '/messages',        icon: MessageCircle },
          { label: 'Availability',    href: '/availability',    icon: CalendarDays },
          { label: 'Mentor Calendar', href: '/mentor-calendar', icon: CalendarDays },
        ] : []),
      ]
    : withClassroom
  const navItems = allNavItems.filter(i => canView(i.href))
  const bottomItems: NavItem[] = (isInstructor ? [] : [settingsItem]).filter(i => canView(i.href))
  return { main: navItems, bottom: bottomItems }
}
