'use client'

/* Live-class continuity on Home, as in the mobile app
   (mobile/src/components/continuity.tsx): for each of your courses, the module
   you are on and its next classes. "The module you are on" is the first open
   module that still has classes ahead; the ones before it count as done. */
import { useMemo } from 'react'
import Link from 'next/link'
import { Check, ChevronRight, CircleCheck, Lock, Search, Sparkles, Video } from 'lucide-react'
import { useAllLiveClasses, type LiveClass } from '@/lib/api/liveClasses'
import { useMyBookings, type MyBooking } from '@/lib/api/bookings'
import { useJourney } from '@/lib/api/journey'
import { buildCatalog, getSlotStatus, type ClassGroup, type CourseNode, type ModuleNode } from '@/lib/classSchedule'
import { courseAccent } from '@/lib/courseAccent'
import { courseIcon } from '@/components/journey/JourneyMap'
import { SectionHeader } from './AppHome'

const ahead = (lc: LiveClass, now: number) =>
  lc.status !== 'cancelled' && now < new Date(lc.scheduledStart).getTime() + (lc.durationMins || 60) * 60_000

type Step = { node: ModuleNode; n: number; state: 'done' | 'current' | 'open' | 'locked' }
interface Track {
  course: CourseNode
  modules: Step[]
  current: { node: ModuleNode; n: number }
  next: { lc: LiveClass; group: ClassGroup; booking?: MyBooking }[]
}

function tracksOf(catalog: CourseNode[], bookingMap: Map<string, MyBooking>, now: number): Track[] {
  const out: Track[] = []
  for (const course of catalog) {
    const mods = course.modules
      .map((m, i) => ({ m, key: m.number ?? m.order ?? i }))
      .sort((a, b) => a.key - b.key)
      .map(({ m }, i) => ({ node: m, n: m.number ?? i + 1 }))
    const ci = mods.findIndex(x => !x.node.blocked && x.node.groups.some(g => g.slots.some(lc => ahead(lc, now))))
    if (ci < 0) continue
    const current = mods[ci]!
    const next = current.node.groups
      .flatMap(g => g.slots.filter(lc => ahead(lc, now)).map(lc => ({ lc, group: g, booking: bookingMap.get(lc.id) })))
      .sort((a, b) => +new Date(a.lc.scheduledStart) - +new Date(b.lc.scheduledStart))
      .slice(0, 2)
    out.push({
      course, current, next,
      modules: mods.map((x, i): Step => ({ ...x, state: x.node.blocked ? 'locked' : i < ci ? 'done' : i === ci ? 'current' : 'open' })),
    })
  }
  return out
}

/** Your courses' classes and your seats: the same two requests the Class Schedule makes. */
function useCatalog() {
  const classes = useAllLiveClasses('all', { mine: true })
  const bookings = useMyBookings({ per_page: 100 })
  const bookingMap = useMemo(() => {
    const m = new Map<string, MyBooking>()
    for (const b of bookings.data?.docs ?? []) {
      const lc = b.liveClassId as unknown as { id?: string; _id?: string } | string | null
      const id = lc && typeof lc === 'object' ? lc.id ?? lc._id : lc
      if (id) m.set(id, b)
    }
    return m
  }, [bookings.data])
  const catalog = useMemo(() => (classes.data ? buildCatalog(classes.data, bookingMap) : []), [classes.data, bookingMap])
  return { catalog, bookingMap }
}

const courseHref = (courseId: string, moduleId?: string) =>
  `/class-bookings?view=courses&course=${courseId}${moduleId === undefined ? '' : `&module=${moduleId || 'general'}`}`

/** A class as a row: its day on a tile in the course's colour, then when, what and its state. */
function SessionRow({ lc, booking, hasOther, hue, href }: { lc: LiveClass; booking?: MyBooking; hasOther: boolean; hue: { face: string; lip: string }; href: string }) {
  const start = new Date(lc.scheduledStart)
  const status = getSlotStatus(lc, booking, hasOther)
  const chip = status === 'booked' ? { label: 'Booked', bg: 'rgba(14,204,142,0.14)', fg: '#047857' }
    : status === 'live' ? { label: 'Live', bg: 'rgba(239,68,68,0.12)', fg: '#B91C1C' }
    : status === 'bookable' ? { label: 'Open', bg: `${hue.face}22`, fg: hue.face }
    : status === 'full' ? { label: 'Full', bg: 'var(--color-bg-inset)', fg: 'var(--color-text-muted)' }
    : status === 'locked' ? { label: 'Other slot booked', bg: 'var(--color-bg-inset)', fg: 'var(--color-text-muted)' }
    : status === 'closed' ? { label: 'Closed', bg: 'var(--color-bg-inset)', fg: 'var(--color-text-muted)' } : null
  return (
    <Link href={href} className="chunky flex items-center gap-3 rounded-[20px] p-2.5 pr-3"
      style={{ background: 'var(--color-bg-inset)', '--lip': 'var(--color-lip)', boxShadow: '0 4px 0 var(--color-lip)' } as React.CSSProperties}>
      <span className="flex h-[58px] w-[54px] shrink-0 flex-col items-center justify-center rounded-2xl text-white" style={{ background: hue.face, borderBottom: `4px solid ${hue.lip}` }}>
        <span className="text-[11px] font-semibold uppercase leading-3" style={{ opacity: 0.85 }}>{start.toLocaleDateString(undefined, { weekday: 'short' })}</span>
        <span className="text-[21px] font-bold leading-6 tabular-nums">{start.getDate()}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>
          {start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · {lc.durationMins || 60} min
        </span>
        <span className="block truncate text-[15px] font-bold" style={{ color: 'var(--color-text-primary)' }}>{lc.title}</span>
        {lc.instructor?.name && <span className="block truncate text-xs" style={{ color: 'var(--color-text-muted)' }}>{lc.instructor.name}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        {chip && <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: chip.bg, color: chip.fg }}>{chip.label}</span>}
        <ChevronRight size={18} style={{ color: 'var(--color-text-muted)' }} />
      </span>
    </Link>
  )
}

type Dot = { key: string; n: number; state: Step['state'] }

function TrackCard({ track: tr, total, all }: { track: Track; total: number; all?: { id: string; number: number; locked: boolean }[] }) {
  /* The catalogue only knows modules that have classes ahead. Where the journey
     lists every module of the course, the steps show them all. */
  const steps: Dot[] = all && all.length >= tr.modules.length && all.some(m => m.number === tr.current.n)
    ? all.map(m => ({ key: m.id, n: m.number, state: m.number === tr.current.n ? 'current' : m.locked ? 'locked' : m.number < tr.current.n ? 'done' : 'open' }))
    : tr.modules.map((m, i) => ({ key: m.node.id || String(i), n: m.n, state: m.state }))
  const done = steps.filter(m => m.state === 'done').length
  const hue = courseAccent(tr.course.id || tr.course.title)
  const Icon = courseIcon(`${tr.course.title} ${tr.course.program ?? ''}`)
  return (
    <div className="overflow-hidden rounded-[28px]" style={{ background: 'var(--color-bg-surface)', borderBottom: '6px solid var(--color-lip)' }}>
      {/* The course's banner: where you are in it, on its own colour. */}
      <div className="relative space-y-3 overflow-hidden p-4 sm:p-5" style={{ background: hue.face, borderBottom: `5px solid ${hue.lip}` }}>
        <span aria-hidden className="absolute -right-6 -top-8 flex h-[190px] w-[190px] items-center justify-center rounded-full" style={{ background: 'rgba(255,255,255,0.12)' }}>
          <span className="flex h-[136px] w-[136px] items-center justify-center rounded-full" style={{ background: 'rgba(255,255,255,0.16)' }}>
            <span className="journey-float flex h-[84px] w-[84px] items-center justify-center rounded-full bg-white" style={{ borderBottom: '5px solid rgba(0,0,0,0.14)' }}>
              <Icon size={38} color={hue.face} strokeWidth={2.4} />
            </span>
          </span>
          <Sparkles size={18} color="#fff" className="absolute left-7 top-12" style={{ opacity: 0.85 }} />
          <span className="absolute bottom-9 right-10 h-2.5 w-2.5 rounded-full" style={{ background: '#FFD43B' }} />
        </span>
        <div className="relative min-h-[92px] space-y-0.5 pr-[120px]">
          <p className="truncate text-xs font-bold uppercase" style={{ letterSpacing: 1, color: 'rgba(255,255,255,0.78)' }}>{tr.course.title}</p>
          <h3 className="text-[22px] leading-[26px]" style={{ color: '#fff', fontFamily: 'var(--font-display)', fontWeight: 700 }}>Module {tr.current.n} of {total}</h3>
          <p className="line-clamp-2 text-[15px] font-semibold text-white">{tr.current.node.title}</p>
        </div>
        {/* The modules as steps: done, the one you are on, ahead, locked. */}
        <div className="relative flex items-center" aria-label={`${done} of ${total} modules done`}>
          {steps.map((m, i) => {
            const cur = m.state === 'current', last = i === steps.length - 1
            const look = {
              done: { bg: '#0ECC8E', fg: '#fff' }, current: { bg: '#fff', fg: hue.face },
              open: { bg: 'rgba(255,255,255,0.22)', fg: '#fff' }, locked: { bg: 'rgba(255,255,255,0.14)', fg: 'rgba(255,255,255,0.7)' },
            }[m.state]
            return (
              <span key={m.key} className={`flex items-center ${last ? '' : 'min-w-0 flex-1'}`}>
                <span className="flex shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums"
                  style={{ width: cur ? 38 : 30, height: cur ? 38 : 30, background: look.bg, color: look.fg, border: cur ? '3px solid rgba(255,255,255,0.45)' : undefined, backgroundClip: 'padding-box' }}>
                  {m.state === 'done' ? <Check size={15} strokeWidth={3} /> : m.state === 'locked' ? <Lock size={13} /> : m.n}
                </span>
                {!last && <span className="mx-1 h-[5px] min-w-1 flex-1 rounded-full" style={{ background: m.state === 'done' ? '#0ECC8E' : 'rgba(255,255,255,0.22)' }} />}
              </span>
            )
          })}
          {done > 0 && (
            <span className="ml-2.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-white" style={{ background: 'rgba(255,255,255,0.16)' }}>
              <CircleCheck size={13} color="#8ED0A8" />{done} done
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3 p-3.5">
        {tr.next.length > 0 && (
          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase" style={{ letterSpacing: 1, color: 'var(--color-text-muted)' }}>Next classes in this module</p>
            {tr.next.map(x => (
              <SessionRow key={x.lc.id} lc={x.lc} booking={x.booking} hue={hue}
                hasOther={!!x.group.bookedSlot && x.group.bookedSlot.id !== x.lc.id}
                href={courseHref(tr.course.id, tr.current.node.id)} />
            ))}
          </div>
        )}
        <Link href={courseHref(tr.course.id)} className="flex min-h-11 items-center justify-center text-sm font-bold uppercase transition-opacity hover:opacity-70" style={{ letterSpacing: 0.8, color: hue.face }}>
          All classes in this course
        </Link>
      </div>
    </div>
  )
}

export function ModuleJourney() {
  const { catalog, bookingMap } = useCatalog()
  const journey = useJourney()
  const tracks = useMemo(() => tracksOf(catalog, bookingMap, Date.now()), [catalog, bookingMap])
  /* The journey's count of all modules (the catalogue only sees ones with classes). */
  const levels = useMemo(() => new Map((journey.data?.programmes ?? []).flatMap(p => p.levels).map(l => [l.courseId, l])), [journey.data])
  if (!tracks.length) return null
  return (
    <section className="space-y-3">
      <SectionHeader title="Your modules" action={{ label: 'Schedule', href: '/class-bookings' }} />
      <div className={`grid gap-4 ${tracks.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {tracks.map((tr, i) => <TrackCard key={tr.course.id || `_${i}`} track={tr} total={Math.max(levels.get(tr.course.id)?.modulesTotal ?? 0, tr.modules.length)} all={levels.get(tr.course.id)?.modules} />)}
      </div>
    </section>
  )
}

/** Nothing booked: the nudge to book, as in the app. */
export function BookClassCard() {
  return (
    <div className="space-y-3.5 rounded-[28px] p-4" style={{ background: 'var(--color-bg-surface)', borderBottom: '6px solid var(--color-lip)' }}>
      <div className="flex items-center gap-3.5">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[18px]" style={{ background: 'rgba(124,58,237,0.14)' }}>
          <Video size={28} color="#7C3AED" fill="#7C3AED" className="journey-float" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>Book your next live class</p>
          <p className="text-[13px] font-medium leading-[18px]" style={{ color: 'var(--color-text-secondary)' }}>Learn live with a mentor, and tick off today&rsquo;s quest.</p>
        </div>
      </div>
      <Link href="/class-bookings" className="btn-lip w-full"><Search size={18} />Browse the schedule</Link>
    </div>
  )
}
