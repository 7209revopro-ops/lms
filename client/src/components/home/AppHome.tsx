'use client'

/* The mobile app's home screen, on the site: the blue header with the
   greeting, Dee and what he has to say, and your level; the daily quests;
   your badges; the tiles to explore. Each piece mirrors its counterpart in
   mobile/src/app/(tabs)/index.tsx and mobile/src/components/game.tsx. */
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import {
  Bell, ArrowRight, Zap, Flame, Award, BookOpen, Flag, Video, CheckCircle2, Map as MapIcon, Film, Library, Trophy,
  Rocket, Star, Medal, Crown, Heart, GraduationCap, ChevronRight, CalendarDays, type LucideIcon,
} from 'lucide-react'
import { useCurrentUser } from '@/lib/api/user'
import { useMyEnrollments } from '@/lib/api/enrollments'
import { useMyStreak, type UserStreak } from '@/lib/api/streaks'
import { useMyAchievements, type Achievement } from '@/lib/api/achievements'
import { useUnreadCount } from '@/lib/api/notifications'
import { useMyBookings, type MyBooking } from '@/lib/api/bookings'
import { useSheets } from '@/store/sheets.store'
import { levelOf, totalXp } from '@/lib/gamify'
import { Dee } from '@/components/ui/Dee'

const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** The student's booked classes that have not ended, soonest first. */
export function useUpcomingBookings() {
  const q = useMyBookings({ status: 'booked', per_page: 50 })
  const list = useMemo(() => {
    const now = Date.now()
    return (q.data?.docs ?? [])
      .filter(b => b.liveClassId && b.liveClassId.status !== 'cancelled'
        && new Date(b.liveClassId.scheduledStart).getTime() + (b.liveClassId.durationMins ?? 0) * 60_000 > now)
      .sort((a, b) => +new Date(a.liveClassId.scheduledStart) - +new Date(b.liveClassId.scheduledStart))
  }, [q.data])
  return { list, isLoading: q.isLoading }
}

export function fmtWhen(iso: string) {
  const start = new Date(iso), t = new Date()
  const d0 = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()
  const days = Math.round((new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime() - d0) / 86_400_000)
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day}, ${start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

export function useLevel() {
  const enrollments = useMyEnrollments()
  const achievements = useMyAchievements()
  const streak = useMyStreak()
  if (!enrollments.data || achievements.isPending || streak.isPending) return null
  return levelOf(totalXp({
    enrollments: enrollments.data.map(e => ({
      progressPercent: e.progressPercent, status: e.status,
      lessonCount: typeof e.courseId === 'object' && e.courseId ? e.courseId.lessonCount : undefined,
    })),
    achievementsEarned: achievements.data?.earnedCount ?? 0,
    daysActive: streak.data?.totalDaysActive ?? 0,
  }))
}

type Tip = { text: string; action?: string; href?: string; onGo?: () => void }
const GLASS = { background: 'rgba(255,255,255,0.14)', border: '1.5px solid rgba(255,255,255,0.24)' } as const

/** The top of Home: the greeting and the bell, Dee with what he has to say,
    then your level and XP. */
export function HomeHeader() {
  const reduce = useReducedMotion()
  const router = useRouter()
  const { data: user } = useCurrentUser()
  const { data: streak } = useMyStreak()
  const { data: achievements } = useMyAchievements()
  const { data: unread = 0 } = useUnreadCount()
  const { list: upcoming, isLoading } = useUpcomingBookings()
  const { setNotificationsOpen } = useSheets()
  const level = useLevel()

  const first = (user?.name ?? '').trim().split(/\s+/)[0] || 'there'
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const days = streak?.currentStreak ?? 0
  const onFire = days > 0 && (streak?.lastActiveDate ?? '').slice(0, 10) === todayKey()
  const next = upcoming[0]?.liveClassId

  const tips: Tip[] = [{ text: `Hi ${first}! I’m Dee, your guide. Tap me for tips.` }]
  if (next) tips.push({ text: `${next.title} is your next class: ${fmtWhen(next.scheduledStart)}.`, action: 'Open my classes', href: '/my-bookings' })
  else if (!isLoading) tips.push({ text: 'No class booked yet. Shall we pick one?', action: 'See classes', href: '/class-bookings' })
  if (streak) tips.push({
    text: onFire ? `You learned today. That is ${days} ${days === 1 ? 'day' : 'days'} in a row!`
      : days > 0 ? `Your ${days}-day streak is waiting. Do one lesson today to keep it.` : 'Do one lesson today to start a streak.',
    action: 'My progress', href: '/streaks',
  })
  if (unread) tips.push({ text: `You have ${unread} new ${unread === 1 ? 'update' : 'updates'}.`, action: 'Open updates', onGo: () => setNotificationsOpen(true) })

  /* He says hello, then moves on to the first real tip by himself. */
  const [at, setAt] = useState(0)
  const many = tips.length > 1
  useEffect(() => {
    if (!many) return
    const id = setTimeout(() => setAt(v => (v === 0 ? 1 : v)), 4500)
    return () => clearTimeout(id)
  }, [many])
  const tip = tips[at % tips.length] ?? tips[0]!
  const go = tip.onGo ?? (tip.href ? () => router.push(tip.href!) : undefined)

  return (
    <header className="home-header relative overflow-hidden text-white">
      <span aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full" style={{ border: '34px solid rgba(255,255,255,0.06)' }} />
      <span aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full" style={{ background: 'rgba(255,255,255,0.05)' }} />

      {/* Side by side on a wide screen: Dee on the left, your level on the right. */}
      <div className="relative md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] md:items-end md:gap-6 lg:grid-cols-[minmax(0,520px)_minmax(0,1fr)] lg:items-center lg:gap-10">
      <div className="min-w-0">
      <div className="relative flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold" style={{ color: 'rgba(255,255,255,0.82)' }}>{greeting}</p>
          <h1 className="truncate text-[32px] leading-[38px]" style={{ color: '#fff', fontFamily: 'var(--font-display)' }}>{first}</h1>
        </div>
        <button type="button" onClick={() => setNotificationsOpen(true)}
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
          className="relative flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/25 md:hidden" style={GLASS}>
          <Bell size={21} color="#fff" />
          {!!unread && (
            <span className="absolute -right-1.5 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
              style={{ background: 'var(--color-danger)', border: '2px solid #0A66D4' }}>{unread > 99 ? '99+' : unread}</span>
          )}
        </button>
      </div>

      {/* Dee and his speech bubble. */}
      <div className="relative mt-1.5 flex items-end">
        <motion.div key={at % tips.length} className="mb-10 mr-[-4px] min-w-0 flex-1 sm:max-w-md"
          initial={reduce ? false : { opacity: 0, scale: 0.92, y: 6 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 22 }}>
          <div role={go ? 'button' : undefined} tabIndex={go ? 0 : undefined} onClick={go} onKeyDown={e => { if (go && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go() } }}
            className={`rounded-[20px] rounded-br-[5px] bg-white px-3.5 py-3 ${go ? 'cursor-pointer hover:bg-[#E8F1FE]' : ''}`}
            style={{ borderBottom: '4px solid rgba(0,20,70,0.22)' }}>
            <p className="line-clamp-3 text-sm font-semibold leading-[19px]" style={{ color: '#122B4F' }}>{tip.text}</p>
            {tip.action && (
              <span className="mt-1.5 inline-flex items-center gap-1 text-[13px] font-bold" style={{ color: '#0057B8' }}>{tip.action}<ArrowRight size={14} /></span>
            )}
          </div>
        </motion.div>
        <button type="button" onClick={() => setAt(v => v + 1)} aria-label="Dee, your guide. Tap for the next tip."
          className="-mr-3 -mt-2 shrink-0 rounded-full outline-none transition-transform duration-200 hover:scale-105 active:scale-95 motion-reduce:transition-none">
          <Dee size={150} />
        </button>
      </div>

      </div>

      {level && (
        <Link href="/achievements" aria-label={`Level ${level.level}, ${level.title}. ${level.xp} XP. ${level.toNext} XP to the next level.`}
          className="relative mt-0.5 block overflow-hidden rounded-3xl p-4 transition-colors hover:bg-white/20 md:mb-2 lg:mb-0 lg:p-6" style={GLASS}>
          <div className="flex items-center gap-3">
            <span className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-full text-[22px]"
              style={{ background: 'linear-gradient(135deg,#FDE68A,#F59E0B)', border: '3px solid rgba(255,255,255,0.85)', color: '#7A4B00', fontFamily: 'var(--font-display)', fontWeight: 700 }}>{level.level}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold" style={{ color: '#CFE0F7' }}>Level {level.level} · {level.title}</span>
              <span className="flex items-center gap-1.5 text-[27px] font-bold leading-8 tabular-nums text-white"><Zap size={20} color="#FBBF24" fill="#FBBF24" />{level.xp.toLocaleString('en-US')} XP</span>
            </span>
            <span className="max-w-[104px] text-right text-xs font-medium leading-4" style={{ color: '#CFE0F7' }}>{level.toNext} XP to Level {level.level + 1}</span>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full" style={{ background: 'rgba(0,20,70,0.35)' }}>
            <motion.div className="h-full rounded-full" style={{ background: 'linear-gradient(90deg,#FDE68A,#F59E0B)' }}
              initial={reduce ? false : { width: 0 }} animate={{ width: `${Math.max(4, level.percent)}%` }} transition={{ duration: 0.9, ease: 'easeOut' }} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {streak && <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-[7px] text-[13px] font-bold text-white" style={{ background: 'rgba(255,255,255,0.13)' }}>
              <Flame size={15} color={days ? '#FDBA74' : '#A9C2E6'} />{days}-day streak</span>}
            {achievements && <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-[7px] text-[13px] font-bold text-white" style={{ background: 'rgba(255,255,255,0.13)' }}>
              <Award size={15} color="#FCD34D" />{achievements.earnedCount}/{achievements.total} badges</span>}
          </div>
        </Link>
      )}
      </div>
    </header>
  )
}

/** A section's title, with a link on the right when there is more to see. */
export function SectionHeader({ title, action }: { title: string; action?: { label: string; href: string } }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[22px] leading-7">{title}</h2>
      {action && <Link href={action.href} className="inline-flex items-center gap-0.5 text-sm font-bold" style={{ color: 'var(--color-primary-on-surface)' }}>{action.label}<ChevronRight size={16} /></Link>}
    </div>
  )
}

/** Three small things to do today, each with its own bar. */
export function DailyQuests({ streak, booked }: { streak?: UserStreak; booked: boolean }) {
  if (!streak) return null
  const learnedToday = (streak.lastActiveDate ?? '').slice(0, 10) === todayKey()
  const quests: { icon: LucideIcon; tint: string; title: string; done: number; of: number; href: string }[] = [
    { icon: BookOpen, tint: '#0057B8', title: 'Complete a lesson today', done: learnedToday ? 1 : 0, of: 1, href: '/streaks' },
    { icon: Flag, tint: '#0E7C8C', title: `Reach your weekly goal of ${streak.weeklyGoal}`, done: Math.min(streak.weekProgress, streak.weeklyGoal), of: Math.max(1, streak.weeklyGoal), href: '/streaks' },
    { icon: Video, tint: '#7C3AED', title: 'Book a live class', done: booked ? 1 : 0, of: 1, href: '/class-bookings' },
  ]
  const finished = quests.filter(q => q.done >= q.of).length
  return (
    <section className="rounded-[28px] p-4" style={{ background: 'var(--color-bg-surface)', borderBottom: '6px solid var(--color-lip)' }}>
      <div className="mb-3.5 flex items-center gap-2.5">
        <h2 className="flex-1 text-xl">Daily quests</h2>
        <span className="text-[13px] font-bold" style={{ color: finished === quests.length ? '#047857' : 'var(--color-text-muted)' }}>
          {finished === quests.length ? 'All done today!' : `${finished} of ${quests.length} done`}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3 md:gap-5">
        {quests.map(q => {
          const complete = q.done >= q.of, Icon = complete ? CheckCircle2 : q.icon, tint = complete ? '#0ECC8E' : q.tint
          return (
            <Link key={q.title} href={q.href} aria-label={`${q.title}, ${q.done}/${q.of}${complete ? ', done' : ''}`} className="flex items-center gap-3 transition-opacity hover:opacity-80">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px]" style={{ background: complete ? 'rgba(14,204,142,0.15)' : `${q.tint}1F` }}>
                <Icon size={24} color={complete ? '#047857' : q.tint} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold" style={{ color: 'var(--color-text-primary)' }}>{q.title}</span>
                <span className="mt-1.5 flex items-center gap-2">
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--color-bg-inset)' }}>
                    <span className="block h-full rounded-full" style={{ width: `${Math.round((q.done / q.of) * 100)}%`, background: tint }} />
                  </span>
                  <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--color-text-muted)' }}>{q.done}/{q.of}</span>
                </span>
              </span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

const BADGE_ICON: Record<Achievement['iconKey'], LucideIcon> = { rocket: Rocket, flame: Flame, trophy: Trophy, star: Star, medal: Medal, crown: Crown, heart: Heart, graduation: GraduationCap }
const BADGE_TINT = ['#0057B8', '#D97706', '#7C3AED', '#059669', '#DB2777', '#0E7C8C']

/** Your badges as white medals on their lip, tilted like the app's; the ones
    not earned yet are grey. */
export function BadgeShelf({ items }: { items: Achievement[] }) {
  const sorted = [...items].sort((a, b) => Number(b.earned) - Number(a.earned))
  return (
    <section className="space-y-3">
      <SectionHeader title="Your badges" action={{ label: 'See all', href: '/achievements' }} />
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 scrollbar-none lg:mx-0 lg:grid lg:grid-cols-3 lg:justify-items-center lg:gap-x-2 lg:gap-y-4 lg:overflow-visible lg:px-0 lg:[&>a:nth-child(n+7)]:hidden">
        {sorted.slice(0, 12).map((a, i) => {
          const Icon = BADGE_ICON[a.iconKey] ?? Award, tint = a.earned ? BADGE_TINT[i % BADGE_TINT.length]! : '#9AA3B2'
          return (
            <Link key={a.id} href="/achievements" title={a.description} className="flex w-[92px] shrink-0 flex-col items-center gap-2 text-center">
              <span className="flex h-[68px] w-[68px] items-center justify-center rounded-full"
                style={{ background: a.earned ? '#fff' : 'var(--color-bg-inset)', border: `3px solid ${a.earned ? tint : 'var(--color-lip-strong)'}`, borderBottomWidth: 7, transform: 'rotate(-8deg)' }}>
                <Icon size={28} color={tint} />
              </span>
              <span className="line-clamp-2 text-xs font-bold leading-4" style={{ color: a.earned ? 'var(--color-text-primary)' : 'var(--color-text-muted)' }}>{a.title}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

/** Chunky coloured tiles to the rest of the site. */
export function ExploreTiles() {
  const tiles: { icon: LucideIcon; label: string; face: string; lip: string; href: string }[] = [
    { icon: MapIcon, label: 'Your journey', face: '#0057B8', lip: '#003D80', href: '/journey' },
    { icon: Film, label: 'Recordings', face: '#0E7C8C', lip: '#095863', href: '/live-classes' },
    { icon: Library, label: 'Catalog', face: '#7C3AED', lip: '#5B21B6', href: '/courses' },
    { icon: Trophy, label: 'Badges', face: '#D97706', lip: '#92400E', href: '/achievements' },
  ]
  return (
    <section className="space-y-3">
      <SectionHeader title="Explore" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
        {tiles.map(t => (
          <Link key={t.label} href={t.href} className="chunky relative flex flex-col items-center gap-2 overflow-hidden rounded-[20px] py-4 text-white"
            style={{ background: t.face, '--lip': t.lip } as React.CSSProperties}>
            <span aria-hidden className="pointer-events-none absolute -right-5 -top-5 h-[70px] w-[70px] rounded-full" style={{ background: 'rgba(255,255,255,0.1)' }} />
            <t.icon size={30} />
            <span className="text-[13px] font-bold">{t.label}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

/** The way in to the journey map. */
export function JourneyEntry() {
  return (
    <Link href="/journey" className="chunky relative flex items-center gap-4 overflow-hidden rounded-[24px] p-4 text-white"
      style={{ background: 'linear-gradient(180deg,#8FDD9F,#55C476)', '--lip': '#228B4A' } as React.CSSProperties}>
      <span aria-hidden className="pointer-events-none absolute -bottom-16 left-1/3 h-36 w-[70%] rounded-full" style={{ background: 'rgba(255,255,255,0.22)' }} />
      <span className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white" style={{ borderBottom: '5px solid rgba(0,0,0,0.16)' }}>
        <MapIcon size={26} color="#228B4A" />
      </span>
      <span className="relative min-w-0 flex-1">
        <span className="block text-xl font-bold leading-6" style={{ fontFamily: 'var(--font-display)', color: '#0F3D22' }}>Your journey</span>
        <span className="block text-sm font-semibold" style={{ color: 'rgba(15,61,34,0.78)' }}>Your levels on the map: what is open and what comes next.</span>
      </span>
      <ChevronRight size={22} color="#0F3D22" className="relative" />
    </Link>
  )
}

/** The classes booked after the next one, as rows. */
export function ComingUp({ rows }: { rows: MyBooking[] }) {
  if (!rows.length) return null
  return (
    <section className="space-y-3">
      <SectionHeader title="Coming up" action={{ label: 'All bookings', href: '/my-bookings' }} />
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-1">
        {rows.slice(0, 4).map(b => {
          const c = b.liveClassId
          return (
            <Link key={b.id} href="/my-bookings" className="card-lip flex items-center gap-3 p-3.5">
              <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl" style={{ background: 'var(--color-primary-light)' }}>
                <CalendarDays size={18} style={{ color: 'var(--color-primary)' }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold" style={{ color: 'var(--color-text-primary)' }}>{c.title}</span>
                <span className="block truncate text-[13px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>{fmtWhen(c.scheduledStart)} · {c.isOnline === false ? 'In person' : 'Online'}</span>
              </span>
              <ChevronRight size={18} style={{ color: 'var(--color-text-muted)' }} />
            </Link>
          )
        })}
      </div>
    </section>
  )
}
