'use client'

/* The gold "next class" card from the mobile app's home screen, and the blue
   greeting above it. The class is the student's earliest booked one that has
   not ended; times are in the device's zone, like everywhere on this site. */
import Link from 'next/link'
import { CalendarDays, Clock, MapPin, Video, ChevronRight } from 'lucide-react'
import { useMyBookings } from '@/lib/api/bookings'
import { useCurrentUser } from '@/lib/api/user'
import { Dee } from '@/components/ui/Dee'

const GOLD = { face: 'linear-gradient(180deg, #FFE680, #FFD43B)', lip: '#E0A800', ink: '#3B2F00', soft: 'rgba(59,47,0,0.72)' }

function when(start: Date) {
  const today = new Date(); const d0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const days = Math.round((new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime() - d0) / 86_400_000)
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow'
    : start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
  return { day, time: start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) }
}

export function HomeHero() {
  const { data: user } = useCurrentUser()
  const first = (user?.name ?? '').trim().split(/\s+/)[0]
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <div className="page-hero flex items-center gap-4">
      <div className="relative min-w-0 flex-1">
        <p className="text-[13px] font-bold uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.8)' }}>{hello}</p>
        <h1 className="truncate">{first ? `Hi, ${first}` : 'Welcome back'}</h1>
        <p className="mt-1 text-sm">Pick up where you left off.</p>
      </div>
      <Dee size={92} className="relative -mb-3 -mr-1" />
    </div>
  )
}

export function NextClassCard() {
  const { data, isLoading } = useMyBookings({ status: 'booked', per_page: 50 })
  if (isLoading) return null

  const now = Date.now()
  const next = (data?.docs ?? [])
    .filter(b => b.liveClassId && b.liveClassId.status !== 'cancelled'
      && new Date(b.liveClassId.scheduledStart).getTime() + (b.liveClassId.durationMins ?? 0) * 60_000 > now)
    .sort((a, b) => +new Date(a.liveClassId.scheduledStart) - +new Date(b.liveClassId.scheduledStart))[0]

  if (!next) {
    return (
      <Link href="/class-bookings" className="card-lip flex items-center gap-3 p-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: 'var(--color-primary-light)' }}>
          <CalendarDays size={20} style={{ color: 'var(--color-primary)' }} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold" style={{ color: 'var(--color-text-primary)' }}>No class booked yet</span>
          <span className="block text-sm" style={{ color: 'var(--color-text-secondary)' }}>Open the schedule and reserve your next seat.</span>
        </span>
        <ChevronRight size={18} style={{ color: 'var(--color-text-muted)' }} />
      </Link>
    )
  }

  const c = next.liveClassId
  const start = new Date(c.scheduledStart)
  const { day, time } = when(start)
  const live = start.getTime() <= now
  const course = c.yourCohort?.courseTitle ?? c.courseId?.title
  const module = c.yourCohort?.sectionTitle ?? c.sectionId?.title
  const inPerson = c.isOnline === false
  const place = inPerson ? [c.location, c.room].filter(Boolean).join(' · ') || 'In person' : 'Online'

  return (
    <Link href="/my-bookings" aria-label={`Next class: ${c.title}, ${day} at ${time}`}
      className="relative block overflow-hidden rounded-[28px] p-5 transition-transform duration-150 active:translate-y-1 motion-reduce:transition-none"
      style={{ background: GOLD.face, boxShadow: `0 6px 0 ${GOLD.lip}`, marginBottom: 6, color: GOLD.ink }}>
      <span aria-hidden className="pointer-events-none absolute -right-14 -top-16 h-52 w-52 rounded-full" style={{ border: '26px solid rgba(255,255,255,0.28)' }} />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-widest"
            style={{ background: 'rgba(59,47,0,0.12)', color: GOLD.ink }}>
            {live && <span className="h-1.5 w-1.5 rounded-full" style={{ background: '#DC2626' }} />}
            {live ? 'Happening now' : 'Next class'}
          </span>
          <p className="mt-2.5 line-clamp-2 text-[22px] font-bold leading-7" style={{ fontFamily: 'var(--font-display)', color: GOLD.ink }}>{c.title}</p>
          {(course || module) && (
            <p className="mt-0.5 truncate text-[13px] font-semibold" style={{ color: GOLD.soft }}>{[course, module].filter(Boolean).join(' · ')}</p>
          )}
        </div>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white" style={{ boxShadow: `0 3px 0 ${GOLD.lip}` }}>
          <ChevronRight size={20} color={GOLD.ink} />
        </span>
      </div>
      <div className="relative mt-4 flex flex-wrap gap-2 text-[13px] font-bold">
        {[{ I: CalendarDays, t: day }, { I: Clock, t: `${time} · ${c.durationMins} min` }, { I: inPerson ? MapPin : Video, t: place }].map(({ I, t }) => (
          <span key={t} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5" style={{ background: 'rgba(255,255,255,0.6)', color: GOLD.ink }}>
            <I size={14} />{t}
          </span>
        ))}
      </div>
    </Link>
  )
}
