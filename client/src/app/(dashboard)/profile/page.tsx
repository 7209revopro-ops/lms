'use client'

/* Profile, as the mobile app's Profile tab (mobile/src/app/(tabs)/profile):
   the player card (who, level, status), the stats, shortcuts to learning, then
   the account, appearance, help, and signing out. */
import { Children, type ReactNode } from 'react'
import Link from 'next/link'
import {
  Award, BarChart3, Bell, CalendarDays, CheckCircle2, ChevronRight, Clock, FileText, Film, Flame, LifeBuoy, LogOut, Monitor, Moon,
  Pencil, Receipt, ScrollText, ShieldCheck, Star, Sun, Trophy, User, XCircle, Zap, Map as MapIcon, type LucideIcon,
} from 'lucide-react'
import { logout as apiLogout, useCurrentUser } from '@/lib/api/user'
import { useMyStreak } from '@/lib/api/streaks'
import { useMyAchievements } from '@/lib/api/achievements'
import { usePendingReviews } from '@/lib/api/instructorReviews'
import { useThemeStore } from '@/store/theme.store'
import { useSheets } from '@/store/sheets.store'
import { useLevel } from '@/components/home/AppHome'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { Dee } from '@/components/ui/Dee'

/* Enrolment status, as a pill on the blue card: a light face, a dark ink. */
const STATUS_LOOK = {
  approved:  { bg: '#D1FAE5', ink: '#047857', icon: CheckCircle2, label: 'Enrolled' },
  pending:   { bg: '#FEF3C7', ink: '#92400E', icon: Clock, label: 'Awaiting approval' },
  rejected:  { bg: '#FEE2E2', ink: '#B91C1C', icon: XCircle, label: 'Not approved' },
  cancelled: { bg: '#FEE2E2', ink: '#B91C1C', icon: XCircle, label: 'Cancelled' },
} as const

/* Every settings row gets its own colour, like the app's course colours. */
const TINT = { blue: '#0057B8', teal: '#0E7C8C', purple: '#7C3AED', amber: '#D97706', green: '#059669', pink: '#DB2777', slate: '#475569' } as const

const Heading = ({ text }: { text: string }) => <h2 className="ml-1 mt-1.5 text-xl">{text}</h2>

/** One number in the stats grid: an icon, the value, what it is. */
function Stat({ icon: Icon, tint, value, label }: { icon: LucideIcon; tint: string; value: string; label: string }) {
  return (
    <div className="card-lip flex items-center gap-3 p-3.5" aria-label={`${label}: ${value}`}>
      <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px]" style={{ background: `${tint}1F` }}><Icon size={22} color={tint} /></span>
      <span className="min-w-0">
        <span className="block truncate text-[22px] leading-[26px] tabular-nums" style={{ fontFamily: 'var(--font-display)', fontWeight: 700, color: 'var(--color-heading)' }}>{value}</span>
        <span className="block truncate text-xs font-semibold" style={{ color: 'var(--color-text-muted)' }}>{label}</span>
      </span>
    </div>
  )
}

/** A coloured shortcut: a white medal with the icon on the colour's face. */
function Tile({ icon: Icon, face, lip, label, detail, badge, href }: { icon: LucideIcon; face: string; lip: string; label: string; detail?: string; badge?: number; href: string }) {
  return (
    <Link href={href} className="chunky relative flex min-h-[112px] flex-col justify-between gap-3 overflow-hidden rounded-[22px] p-3.5"
      style={{ background: face, '--lip': lip } as React.CSSProperties}>
      <span aria-hidden className="absolute -bottom-6 -right-6 h-[90px] w-[90px] rounded-full" style={{ background: 'rgba(255,255,255,0.1)' }} />
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white" style={{ borderBottom: '3px solid rgba(0,0,0,0.15)' }}><Icon size={22} color={face} /></span>
      <span className="relative">
        <span className="block truncate text-[15px] font-bold text-white">{label}</span>
        {detail && <span className="block truncate text-xs font-medium" style={{ color: 'rgba(255,255,255,0.85)' }}>{detail}</span>}
      </span>
      {!!badge && (
        <span className="absolute right-3 top-3 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white" style={{ background: '#EF4444', border: '2px solid #fff' }}>{badge}</span>
      )}
    </Link>
  )
}

/** A white card on its lip, holding rows split by hairlines. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <section className="space-y-2.5">
      <Heading text={title} />
      <div className="card-lip overflow-hidden">
        {rows.map((r, i) => (
          <div key={i}>
            {i > 0 && <div className="ml-[66px] h-0.5" style={{ background: 'var(--color-bg-inset)' }} />}
            {r}
          </div>
        ))}
      </div>
    </section>
  )
}

/** A settings row: a coloured square with a white icon, the label, a chevron. */
function Row({ icon: Icon, tint, label, detail, href, onClick, right }: { icon: LucideIcon; tint: string; label: string; detail?: string; href?: string; onClick?: () => void; right?: ReactNode }) {
  const body = (
    <>
      <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl" style={{ background: tint, borderBottom: '3px solid rgba(0,0,0,0.18)' }}><Icon size={19} color="#fff" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold" style={{ color: 'var(--color-text-primary)' }}>{label}</span>
        {detail && <span className="block text-xs leading-[17px]" style={{ color: 'var(--color-text-muted)' }}>{detail}</span>}
      </span>
      {right ?? <ChevronRight size={18} style={{ color: 'var(--color-text-muted)' }} />}
    </>
  )
  const cls = 'flex min-h-[62px] w-full items-center gap-3.5 px-3.5 py-3 text-left transition-colors hover:bg-[var(--color-hover)]'
  return href ? <Link href={href} className={cls}>{body}</Link> : <button type="button" onClick={onClick} className={cls} style={{ border: 0, boxShadow: 'none', borderRadius: 0 }}>{body}</button>
}

export default function ProfilePage() {
  const { data: user } = useCurrentUser()
  const { data: streak } = useMyStreak()
  const { data: achievements } = useMyAchievements()
  const { data: pending } = usePendingReviews()
  const level = useLevel()
  const preference = useThemeStore(s => s.preference)
  const cycleTheme = useThemeStore(s => s.cycleTheme)
  const { setNotificationsOpen } = useSheets()
  if (!user) return null

  const status = user.enrollmentStatus ? STATUS_LOOK[user.enrollmentStatus] : null
  const days = streak?.currentStreak ?? 0
  const toRate = Array.isArray(pending) ? pending.length : 0
  const ThemeIcon = preference === 'dark' ? Moon : preference === 'light' ? Sun : Monitor
  const signOut = async () => { await apiLogout(); localStorage.removeItem('lms-cart'); window.location.href = '/login' }

  return (
    <div className="mx-auto max-w-[760px] space-y-3.5 pb-6">
      {/* The player card. */}
      <header className="page-hero space-y-4">
        <div className="relative flex items-center gap-4">
          <span className="relative shrink-0">
            <span className="flex h-[84px] w-[84px] items-center justify-center rounded-full" style={{ background: 'linear-gradient(135deg, #3EC4D6, #8ED0A8)' }}>
              <span className="block h-[76px] w-[76px] overflow-hidden rounded-full bg-white" style={{ border: '3px solid #0057B8' }}>
                <AvatarImg src={user.avatarUrl} className="h-full w-full object-cover"
                  fallback={<span className="flex h-full w-full items-center justify-center text-3xl font-bold" style={{ color: '#0057B8' }}>{(user.name?.trim()?.[0] ?? '?').toUpperCase()}</span>} />
              </span>
            </span>
            {level && (
              <span className="absolute -bottom-0.5 -right-1 flex h-[30px] min-w-[30px] items-center justify-center rounded-full px-1.5 text-[13px] font-bold tabular-nums"
                style={{ background: '#FCD34D', border: '3px solid #0057B8', color: '#122B4F' }}>{level.level}</span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate !text-[25px] !leading-[29px]">{user.name}</h1>
            {level && <p className="text-sm !font-semibold" style={{ color: '#CFE0F7' }}>Level {level.level} · {level.title}</p>}
            <p className="truncate text-[13px] !font-normal" style={{ color: '#A9C2E6' }}>{user.email}</p>
          </div>
        </div>
        <div className="relative flex items-center gap-2.5">
          {status && (
            <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[13px] font-bold" style={{ background: status.bg, color: status.ink }}>
              <status.icon size={16} />{status.label}
            </span>
          )}
          <Link href="/settings" className="chunky ml-auto inline-flex h-[34px] items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-bold"
            style={{ color: '#0057B8', '--lip': '#B8CDEA', boxShadow: '0 4px 0 #B8CDEA' } as React.CSSProperties}>
            <Pencil size={14} />Edit profile
          </Link>
        </div>
      </header>

      <Heading text="Your stats" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Stat icon={Flame} tint="#F97316" value={String(days)} label="Day streak" />
        <Stat icon={Zap} tint="#EAB308" value={level ? level.xp.toLocaleString('en-US') : '–'} label="Total XP" />
        <Stat icon={Trophy} tint="#0057B8" value={level ? String(level.level) : '–'} label="Level" />
        <Stat icon={Award} tint="#7C3AED" value={achievements ? `${achievements.earnedCount ?? 0}/${achievements.total ?? 0}` : '–'} label="Badges" />
      </div>

      <Link href="/journey" className="chunky flex items-center gap-1.5 overflow-hidden rounded-[22px] pr-4" style={{ background: '#0057B8', '--lip': '#003D80' } as React.CSSProperties}>
        <span className="-mb-0.5 -mt-1.5 shrink-0"><Dee size={86} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[19px] text-white" style={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>Your journey</span>
          <span className="block text-[13.5px]" style={{ color: 'rgba(255,255,255,0.85)' }}>See your levels on the map with Dee.</span>
        </span>
        <ChevronRight size={22} color="#fff" />
      </Link>

      <Heading text="Shortcuts" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Tile icon={BarChart3} face="#0057B8" lip="#003D80" label="My progress" href="/achievements" />
        <Tile icon={CalendarDays} face="#0E7C8C" lip="#095863" label="My bookings" href="/my-bookings" />
        <Tile icon={Film} face="#7C3AED" lip="#5B21B6" label="Recordings" href="/live-classes" />
        <Tile icon={Star} face="#D97706" lip="#92400E" label="Rate classes" badge={toRate || undefined} detail={toRate ? `${toRate} to rate` : undefined} href="/reviews" />
      </div>

      <Section title="Account">
        <Row icon={User} tint={TINT.blue} label="Personal details" href="/settings" />
        <Row icon={ShieldCheck} tint={TINT.green} label="Security" detail="Sign-in and your devices" href="/settings" />
        <Row icon={Bell} tint={TINT.amber} label="Notifications" onClick={() => setNotificationsOpen(true)} />
        <Row icon={Receipt} tint={TINT.teal} label="Purchases" href="/orders" />
        <Row icon={MapIcon} tint={TINT.purple} label="Learning paths" href="/learning-paths" />
      </Section>

      <Section title="Appearance">
        <Row icon={ThemeIcon} tint={TINT.pink} label="Theme" detail="Light, dark, or follow your device" onClick={cycleTheme}
          right={<span className="rounded-full px-3 py-1 text-xs font-bold capitalize" style={{ background: 'var(--color-bg-inset)', color: 'var(--color-text-secondary)' }}>{preference}</span>} />
      </Section>

      <Section title="Help">
        <Row icon={LifeBuoy} tint={TINT.purple} label="Support" href="/support" />
        <Row icon={FileText} tint={TINT.slate} label="Privacy policy" href="/privacy" />
        <Row icon={ScrollText} tint={TINT.slate} label="Terms of use" href="/terms" />
      </Section>

      <button type="button" onClick={() => void signOut()} className="chunky mt-3 flex h-[54px] w-full items-center justify-center gap-2 rounded-[18px] text-base font-bold"
        style={{ background: 'var(--color-bg-surface)', color: 'var(--color-primary-on-surface)', border: '2px solid var(--color-lip)', '--lip': 'var(--color-lip)' } as React.CSSProperties}>
        <LogOut size={20} />Sign out
      </button>
    </div>
  )
}
