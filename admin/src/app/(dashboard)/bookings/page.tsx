'use client'

import { useState, useMemo, useEffect, useCallback } from 'react'
import { Calendar, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Download, Filter, UserMinus, XCircle } from 'lucide-react'
import {
  useAdminBookingStats, useUpdateAttendance, useCancelBooking, useBulkAttendance,
  fetchAllAdminBookings,
  type AdminBookingParams, type ClassBooking, type BookingStatus,
} from '@/lib/api/liveClasses'
import { useCourses } from '@/lib/api/courses'
import { useUsers } from '@/lib/api/users'
import { useCurrentUser } from '@/lib/api/user'
import { categoryScopeOf, isProgrammeScoped } from '@/lib/programScope'
import { useToast } from '@/store/ui.store'
import { datetimeLocalToISO, getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'
import { CLASS_LANGUAGES } from '@/lib/languages'
import { hasJoined, joinedLabel } from '@/lib/attendance'
import { CsTag, csLabel, csName, csTeam } from '@/components/ui/CsTag'
import { MeetingsView } from '@/components/bookings/MeetingsView'
import { StatTiles } from '@/components/courses/StatTiles'
import { commit, useQueryState } from '@/lib/useQueryState'
import { useSettled } from '@/hooks/useSettled'
import { KFilters, DataGrid, KButton, KEmpty, KIconButton, KInput, KMenu, KPageHeader, KSearch, KSegment, KSelect, KStatus, KTabs, ask, useServerRows, type GridColumn, type KTone } from '@/components/kit'
import { useIsMobile } from '@/hooks/useIsMobile'

/* ─── Helpers ────────────────────────────────────────────── */
function toYMD(d: Date): string {
  /* No explicit timeZone: the patched Intl.DateTimeFormat injects the active
     academy zone (Dubai or Bangalore) resolved by TimezoneScope. */
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d)
}

/* The inverse of toYMD, and it has to be: toYMD formats in the ACADEMY zone
   while `new Date('2026-09-17T00:00:00')` parses in the DEVICE zone, so the
   two did not round-trip. An admin on a device east of the academy — Dubai
   academy, Singapore laptop — picked a day and watched the input snap back to
   the day before, then got that wrong day's bookings, because the same value
   is what goes to the server. Both directions now speak the academy zone, so
   toYMD(ymdToStart(x)) === x for every x. */
/* On a DST spring-forward day the local midnight does not exist, and the
   conversion lands on the day before — filtering the wrong day. Neither
   supported academy zone observes DST, but ORG_TIMEZONES is the kind of map
   that grows, so step to the nearest hour that does exist instead of
   inheriting a silent off-by-one the day an academy opens in one. */
function onSameDay(ymd: string, wall: string): Date | null {
  const d = new Date(datetimeLocalToISO(`${ymd}T${wall}`))
  return toYMD(d) === ymd ? d : null
}
function ymdToStart(ymd: string): Date {
  return onSameDay(ymd, '00:00') ?? onSameDay(ymd, '01:00') ?? new Date(datetimeLocalToISO(`${ymd}T12:00`))
}
function ymdToEnd(ymd: string): Date {
  return onSameDay(ymd, '23:59') ?? onSameDay(ymd, '22:59') ?? new Date(datetimeLocalToISO(`${ymd}T12:00`))
}

/* Start/end of the academy-zone day that `d` falls in. Anchoring to the
   academy day (rather than setHours, which is the device day) keeps the
   presets and the arrows on the same grid as the pickers. */
const dayStart = (d: Date) => ymdToStart(toYMD(d))
const dayEnd   = (d: Date) => ymdToEnd(toYMD(d))

function fmtDay(iso: string): string {
  const ymd = toYMD(new Date(iso)), near = [-1, 0, 1].find(n => toYMD(new Date(Date.now() + n * 86_400_000)) === ymd)
  return near !== undefined ? ['Yesterday', 'Today', 'Tomorrow'][near + 1]! : new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const wall = (iso?: string) => (iso ? isoToDatetimeLocal(iso, getActiveTimeZone()) : null)

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit',
  })
}
function fmtDuration(mins: number): string {
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60); const m = mins % 60
  return m ? `${h}h ${m}m` : `${h}h`
}
function addDays(d: Date, n: number): Date {
  const r = new Date(d); r.setDate(r.getDate() + n); return r
}

/* Built from lib/languages so a language added there shows its flag here
   without a second edit — this map had no Tamil, so a Tamil class rendered
   with whatever the lookup's fallback was. */
const LANG_FLAG: Record<string, string> =
  Object.fromEntries(CLASS_LANGUAGES.map(l => [l.value, l.flag]))

/* The allowed sort values, shared by the control and the URL parser so the two
   can never disagree about what is valid. */
const SORT_VALUES = ['scheduledStart', '-scheduledStart', '-bookedAt', 'bookedAt'] as const

/* ─── Status ─────────────────────────────────────────────── */
const STATUS: Record<BookingStatus, { label: string; tone: KTone }> = {
  booked:    { label: 'Booked',    tone: 'blue'  },
  attended:  { label: 'Attended',  tone: 'green' },
  missed:    { label: 'Missed',    tone: 'amber' },
  cancelled: { label: 'Cancelled', tone: 'grey'  },
}
const statusOf = (b: ClassBooking) => (hasJoined(b) ? { label: 'Joined', tone: 'green' as KTone } : STATUS[b.status])

const SORTS: [NonNullable<AdminBookingParams['sort']>, string][] = [
  ['scheduledStart', 'Session: earliest first'], ['-scheduledStart', 'Session: latest first'], ['-bookedAt', 'Recently booked'], ['bookedAt', 'Oldest booked'],
]
const GRID = 'bookings'

/* ─── One seat's actions ─────────────────────────────────── */
function RowActions({ booking }: { booking: ClassBooking }) {
  const update = useUpdateAttendance(), cancel = useCancelBooking(), toast = useToast()
  if (booking.status === 'cancelled') return null
  const past = new Date(booking.liveClassId.scheduledStart) < new Date()
  const mark = (status: 'attended' | 'missed') => update.mutate({ id: booking.id, status }, { onError: () => toast.error('Could not update attendance', 'Nothing was changed. Please try again.') })
  /* Release a seat on the student's behalf.

     There was no admin path to cancel a booking anywhere in the product, so a
     seat taken by mistake kept a session full for ever. Only offered while the
     seat is actually live — a past or already-cancelled booking has nothing to
     release, and the server refuses it. Asked first, because a misclick here removes
     a student from a class they are expecting to attend. */
  const release = async () => {
    if (!await ask(`Release ${booking.userId.name}'s seat? Their booking on ${booking.liveClassId.title} is cancelled and the seat is free again.`, 'Release', 'Keep')) return
    cancel.mutate(booking.id, { onError: (e: any) => toast.error('Could not release the seat', e?.response?.data?.error?.message ?? 'Nothing was changed. Please try again.') })
  }
  return (
    <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      {past ? <>
        <KIconButton label={`Mark ${booking.userId.name} attended`} aria-pressed={booking.status === 'attended'} disabled={update.isPending} onClick={() => mark('attended')} className={booking.status === 'attended' ? 'bg-k-green-bg text-k-green' : undefined}><CheckCircle2 size={16} /></KIconButton>
        <KIconButton label={`Mark ${booking.userId.name} missed`} aria-pressed={booking.status === 'missed'} disabled={update.isPending} onClick={() => mark('missed')} className={booking.status === 'missed' ? 'bg-k-amber-bg text-k-amber' : undefined}><XCircle size={16} /></KIconButton>
      </> : booking.status === 'booked' && <KMenu label={`Actions for ${booking.userId.name}`} items={[{ label: 'Release seat', icon: <UserMinus size={16} />, danger: true, disabled: cancel.isPending, onSelect: () => void release() }]} />}
    </span>
  )
}

const COLUMNS: GridColumn<ClassBooking>[] = [
  { id: 'student', header: 'Student', main: true, width: 200, value: b => b.userId.name },
  { id: 'date', header: 'Session date', type: 'date', width: 165, value: b => wall(b.liveClassId.scheduledStart), text: b => fmtDay(b.liveClassId.scheduledStart) },
  { id: 'time', header: 'Time', width: 105, value: b => wall(b.liveClassId.scheduledStart)?.slice(11), text: b => fmtTime(b.liveClassId.scheduledStart) },
  { id: 'session', header: 'Session', width: 240, value: b => b.liveClassId.title },
  { id: 'status', header: 'Status', width: 125, value: b => statusOf(b).label, cell: b => <KStatus tone={statusOf(b).tone}>{statusOf(b).label}</KStatus> },
  { id: 'actions', header: 'Actions', noFilter: true, width: 105, value: () => '', cell: b => <RowActions booking={b} /> },
  /* Who looks after the student in CS Portal. */
  { id: 'cs', header: 'CS and team', width: 210, value: b => csLabel(b.userId.tetraCs).replace(' · ', ', '), cell: b => <CsTag cs={b.userId.tetraCs} variant="cell" /> },
  { id: 'course', header: 'Course', width: 210, value: b => b.liveClassId.courseId?.title },
  { id: 'instructor', header: 'Instructor', width: 165, value: b => b.liveClassId.instructorId?.name },
  { id: 'delivery', header: 'Delivery', width: 120, value: b => (b.liveClassId.isOnline === false ? 'In person' : 'Online'), cell: b => <KStatus tone={b.liveClassId.isOnline === false ? 'green' : 'blue'}>{b.liveClassId.isOnline === false ? 'In person' : 'Online'}</KStatus> },
  { id: 'place', header: 'Place', width: 170, value: b => (b.liveClassId.isOnline === false ? [b.liveClassId.location, b.liveClassId.room].filter(Boolean).join(', ') : '') },
  { id: 'language', header: 'Language', width: 130, value: b => b.liveClassId.language, cell: b => b.liveClassId.language ? <span>{LANG_FLAG[b.liveClassId.language] ?? '🌐'} {b.liveClassId.language}</span> : <span className="text-k-mute">—</span> },
  { id: 'length', header: 'Length', type: 'number', width: 105, value: b => b.liveClassId.durationMins, text: b => fmtDuration(b.liveClassId.durationMins) },
  { id: 'joined', header: 'Joined', type: 'date', width: 200, value: b => wall(b.attendedAt), text: b => joinedLabel(b)?.replace(' · ', ', ') ?? '' },
  { id: 'booked', header: 'Booked on', type: 'date', width: 130, value: b => wall(b.bookedAt), text: b => fmtDate(b.bookedAt) },
  { id: 'cancelled', header: 'Cancelled on', type: 'date', width: 135, value: b => wall(b.cancelledAt), text: b => fmtDate(b.cancelledAt) },
  { id: 'email', header: 'Email', width: 230, value: b => b.userId.email },
]

/* ─── Export CSV ─────────────────────────────────────────── */
function exportCSV(bookings: ClassBooking[], filename: string) {
  const header = ['Student', 'Email', 'CS', 'CS Team', 'Session', 'Date', 'Time', 'Duration', 'Language', 'Course', 'Instructor', 'Status', 'Booked At', 'Cancelled At', 'Joined At']
  const rows = bookings.map(b => {
    const lc = b.liveClassId as typeof b.liveClassId | null
    return [
      (b.userId?.name ?? '(deleted student)'),
      (b.userId?.email ?? ''),
      csName(b.userId?.tetraCs),
      csTeam(b.userId?.tetraCs),
      lc?.title ?? '(deleted session)',
      lc ? new Date(lc.scheduledStart).toLocaleDateString('en-US') : '',
      lc ? fmtTime(lc.scheduledStart) : '',
      lc ? fmtDuration(lc.durationMins) : '',
      lc?.language ?? 'English',
      lc?.courseId?.title ?? '',
      lc?.instructorId?.name ?? '',
      hasJoined(b) ? 'joined' : b.status,
      new Date(b.bookedAt).toLocaleDateString('en-US'),
      b.cancelledAt ? new Date(b.cancelledAt).toLocaleDateString('en-US') : '',
      b.attendedAt ? new Date(b.attendedAt).toLocaleString('en-US') : '',
    ].map(v => `"${String(v).replace(/"/g, '""')}"`)
  })
  const csv = [header.join(','), ...rows.map(r => r.join(','))].join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a'); a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

/* ─── Main page ──────────────────────────────────────────── */
export default function BookingsPage() {
  const { data: me }    = useCurrentUser()
  const toast           = useToast()
  const isInstructor    = me?.role === 'instructor'
  /* The department a sub_admin is confined to. This read `me.categoryScope`,
     which /admin/auth/me has never returned, so it was always undefined. */
  const userScope       = isProgrammeScoped(me) ? categoryScopeOf(me) : undefined

  /* Date range — default: past 30 days to 90 days ahead (shows upcoming bookings) */
  const [dateFrom, setDateFrom] = useState<Date>(() => dayStart(addDays(new Date(), -30)))
  const [dateTo,   setDateTo]   = useState<Date>(() => dayEnd(addDays(new Date(),  90)))

  /* Filters */
  const [statusFilter,     setStatusFilter]     = useState<BookingStatus | ''>('')
  const [deliveryFilter,   setDeliveryFilter]   = useState<'all' | 'online' | 'offline'>('all')
  const [needsMarking,     setNeedsMarking]     = useState(false)
  /* Chronological by default. */
  const [sort, setSort] = useState<NonNullable<AdminBookingParams['sort']>>('scheduledStart')
  const [courseFilter,     setCourseFilter]     = useState('')
  const [instructorFilter, setInstructorFilter] = useState('')
  /* Class bookings, or the mentors' meetings (2026-10-24) — same dates, its own cards and list. */
  /* ?tab=meetings — through lib/useQueryState.ts, so the URL writer below must leave it alone. */
  const [view, setView] = useQueryState<'classes' | 'meetings'>('tab', 'classes')
  const [langFilter,       setLangFilter]       = useState('')
  const [search,           setSearch]           = useState('')

  /* The whole filter lives in the URL, so a view can be bookmarked, shared with
     a colleague, and survives a refresh or a back-button. It used to reset to
     the default range on every reload, which on a console people keep open all
     day meant re-applying the same four filters over and over.

     Read in an effect rather than a useState initializer: the date helpers
     resolve against the ACTIVE ACADEMY zone, which TimezoneScope sets during
     render, so parsing a day at initializer time could land a day out for a
     Bangalore admin. `hydrated` gates the writer so the mount write cannot
     clobber the URL before it has been read.
     It is STATE, not a ref: a ref flips synchronously, so the writer would run
     in the same commit as the reader — seeing the still-default state, because
     the setters below only take effect on the next render — and overwrite the
     URL with defaults before it had been applied. As state it forces the writer
     to wait one render, by which time the parsed values are actually in place. */
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') { setHydrated(true); return }
    const sp = new URLSearchParams(window.location.search)
    /* [0-9] rather than a backslash-d class: this file is edited by script and
       a lost backslash would silently reject every valid date. */
    const ymd = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/

    /* Shape-valid is NOT date-valid. "2026-13-99" matches the pattern above but
       is not a real day, and the academy-zone helpers run it through
       Intl.formatToParts, which THROWS on an Invalid Date rather than returning
       one — so a hand-edited or stale link took the whole page down with it,
       during the mount effect, leaving it stuck on the auth spinner. Reject
       anything Date itself cannot parse before the helpers ever see it. */
    const parseDay = (v: string | null, endOfDay: boolean): Date | null => {
      if (!v || !ymd.test(v)) return null
      if (Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())) return null
      return endOfDay ? ymdToEnd(v) : ymdToStart(v)
    }
    const from = parseDay(sp.get('from'), false)
    const to   = parseDay(sp.get('to'),   true)
    if (from) setDateFrom(from)
    if (to)   setDateTo(to)

    /* Every value is validated against the same list the control offers. A URL
       is user-editable, and a bogus one would otherwise be forwarded to the API
       and answered 422 with an empty table and no explanation. */
    const st = sp.get('status')
    if (st && (['booked', 'attended', 'missed', 'cancelled'] as const).includes(st as BookingStatus)) setStatusFilter(st as BookingStatus)
    const dv = sp.get('delivery')
    if (dv === 'online' || dv === 'offline') setDeliveryFilter(dv)
    const so = sp.get('sort')
    if (so && (SORT_VALUES as readonly string[]).includes(so)) setSort(so as NonNullable<AdminBookingParams['sort']>)
    if (sp.get('unmarked') === '1') setNeedsMarking(true)
    if (sp.get('course'))     setCourseFilter(sp.get('course')!)
    if (sp.get('instructor')) setInstructorFilter(sp.get('instructor')!)
    if (sp.get('lang'))       setLangFilter(sp.get('lang')!)
    if (sp.get('q'))          setSearch(sp.get('q')!)

    setHydrated(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* Supporting data for filter dropdowns — course list scoped to this admin's program */
  const { data: coursesData }     = useCourses({ per_page: 200, program: userScope, programs: 'exclude' })
  const { data: instructorsData } = useUsers('instructor', { per_page: 200 })
  const courses     = coursesData?.docs ?? []
  const instructors = instructorsData?.docs ?? []

  /* Settled first, because search runs on the SERVER: every
     keystroke would be a round trip. The server requires two characters. */
  const asked = useSettled(search.trim())

  /* One object, so the list and the stats strip can never describe different
     filters — the strip used to be computed from the loaded page instead. */
  const query = useMemo(() => ({
    dateFrom:     toYMD(dateFrom),
    dateTo:       toYMD(dateTo),
    status:       statusFilter || undefined,
    courseId:     courseFilter || undefined,
    instructorId: instructorFilter || undefined,
    language:     langFilter || undefined,
    q:            asked.length >= 2 ? asked : undefined,
    isOnline:     deliveryFilter === 'all' ? undefined : deliveryFilter === 'online' ? 'true' as const : 'false' as const,
    needsMarking: needsMarking ? 'true' as const : undefined,
    sort,
  }), [dateFrom, dateTo, statusFilter, courseFilter, instructorFilter, langFilter, asked, deliveryFilter, needsMarking, sort])

  /* Mirror the live filter into the URL. replaceState rather than router.push:
     typing in the search box changes this on nearly every keystroke, and each
     one would otherwise become a separate history entry, so Back would walk
     letter by letter instead of leaving the page. */
  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return
    /* Start from the address as it is and rewrite only this writer's own keys:
       ?tab, ?page and the Meetings view's ?mbucket / ?mentor / ?mq live there
       too (lib/useQueryState.ts) and a fresh URLSearchParams() wiped them. */
    const sp = new URLSearchParams(window.location.search)
    for (const k of ['from', 'to', 'status', 'delivery', 'sort', 'unmarked', 'course', 'instructor', 'lang', 'q']) sp.delete(k)
    /* Only non-defaults, so a clean view has a clean URL. */
    /* The usual range moves with the day, so it is not written: kept from last week it would still be last week's. */
    if (toYMD(dateFrom) !== toYMD(addDays(new Date(), -30))) sp.set('from', toYMD(dateFrom))
    if (toYMD(dateTo)   !== toYMD(addDays(new Date(),  90))) sp.set('to',   toYMD(dateTo))
    if (statusFilter)             sp.set('status', statusFilter)
    if (deliveryFilter !== 'all') sp.set('delivery', deliveryFilter)
    if (sort !== 'scheduledStart') sp.set('sort', sort)
    if (needsMarking)             sp.set('unmarked', '1')
    if (courseFilter)             sp.set('course', courseFilter)
    if (instructorFilter)         sp.set('instructor', instructorFilter)
    if (langFilter)               sp.set('lang', langFilter)
    if (search.trim())            sp.set('q', search.trim())
    commit(sp, 'replace')
  }, [hydrated, dateFrom, dateTo, statusFilter, deliveryFilter, sort, needsMarking,
      courseFilter, instructorFilter, langFilter, search])

  /* Not before the address has been read, or the default range is fetched for nothing. */
  const list = useServerRows<ClassBooking>({ id: GRID, queryKey: ['admin', 'bookings'], url: '/admin/bookings', params: query, max: 200, enabled: hydrated })
  const { data: stats } = useAdminBookingStats(query)
  const loaded = list.rows, totalCount = list.total
  const isCancelledView = statusFilter === 'cancelled'

  /* Rows whose class or student was deleted are left out, and counted in a note under the filters.
     A seat marked or released here changes in place, so one that no longer fits the filter leaves the list. */
  const fit = useCallback((all: ClassBooking[]) => {
    const own = all.filter(b => !!b.liveClassId && !!b.userId && (!statusFilter || b.status === statusFilter) && (!needsMarking || b.status === 'booked'))
    /* Newest cancellation first, which is what that view is for (of the page: the server cannot order by it). */
    return isCancelledView ? own.sort((a, b) => Date.parse(b.cancelledAt ?? b.bookedAt) - Date.parse(a.cancelledAt ?? a.bookedAt)) : own
  }, [statusFilter, needsMarking, isCancelledView])
  const rows = useMemo(() => fit(loaded), [fit, loaded])
  const server = { ...list, rows, loading: list.loading || !hydrated, every: async () => fit(await list.every()) }
  const orphanCount = useMemo(() => loaded.filter(b => !b.liveClassId || !b.userId).length, [loaded])

  /* The grid remembers an order picked on a heading. Choosing one here is the later wish, so it wins. */
  const [ordered, setOrdered] = useState(0)
  const chooseSort = (v: NonNullable<AdminBookingParams['sort']>) => {
    try {
      const kept = JSON.parse(localStorage.getItem(`lms-grid:${GRID}`) ?? 'null')
      if (kept) { delete kept.sort; localStorage.setItem(`lms-grid:${GRID}`, JSON.stringify(kept)) }
    } catch { /* nothing kept */ }
    setSort(v); setOrdered(n => n + 1)
  }

  const bulk = useBulkAttendance()
  async function markSelected(picked: ClassBooking[], status: 'attended' | 'missed', clear: () => void) {
    /* Only undecided seats are sent — marking an already
       attended seat is a no-op and marking a cancelled one would resurrect it. */
    const seats = picked.filter(b => b.status === 'booked')
    if (bulk.isPending) return
    if (!seats.length) { toast.info('Nothing to update', 'Those seats are already marked or cancelled.'); return }
    /* The heading's tick takes every row on the page, not one day's. */
    const days = new Set(seats.map(b => toYMD(new Date(b.liveClassId.scheduledStart)))).size
    if (days > 1 && !await ask(`Mark ${seats.length} seats ${status}? They are on ${days} different days.`, `Mark ${status}`)) return
    try {
      const r = await bulk.mutateAsync({ ids: seats.map(b => b.id), status })
      clear()
      /* Report what the SERVER did, not what was asked. A seat cancelled in
         another tab is skipped, and claiming otherwise would be a lie the
         operator only discovers later. */
      if (r.updated === 0) toast.info('Nothing to update', 'Those seats were already marked or are no longer bookable.')
      else if (r.skipped > 0) toast.success(`Marked ${r.updated} ${status}`, `${r.skipped} skipped: already marked or no longer bookable.`)
      else toast.success(`Marked ${r.updated} ${status}`)
    } catch (e) {
      const done = (e as { done?: number }).done ?? 0
      toast.error('Could not update attendance', done ? `${done} were marked before it stopped. The rest are unchanged.` : 'Nothing was changed. Please try again.')
    }
  }

  /* The grid's own export reads every row, up to 5000. Past that this one walks the whole
     filter. Disabled while running: a second click would start a
     competing walk and hand over two half-files. */
  const [exporting, setExporting] = useState<{ loaded: number; total: number } | null>(null)
  async function handleExport() {
    if (exporting) return
    setExporting({ loaded: 0, total: totalCount })
    try {
      const { docs, truncated } = await fetchAllAdminBookings(query, {
        onProgress: (loaded, total) => setExporting({ loaded, total }),
      })
      /* Rows whose class or student was deleted are hidden in the table; keep
         them out of the file too, so the CSV and the screen agree. */
      const rows = docs.filter(b => !!b.liveClassId && !!b.userId)
      exportCSV(rows, `bookings-${toYMD(dateFrom)}-${toYMD(dateTo)}.csv`)
      if (truncated) {
        toast.info('Export truncated',
          'The file holds the first 20,000 bookings. Narrow the date range and export again for the rest.')
      }
    } catch {
      toast.error('Export failed', 'Nothing was downloaded. Please try again.')
    } finally {
      setExporting(null)
    }
  }

  const isSingleDay  = toYMD(dateFrom) === toYMD(dateTo)
  const isToday      = toYMD(dateFrom) === toYMD(new Date())
  const hasFilters   = !!(search || statusFilter || deliveryFilter !== 'all' || courseFilter || instructorFilter || langFilter || needsMarking)
  const more         = [courseFilter, instructorFilter, langFilter].filter(Boolean).length
  const phone = useIsMobile(640)
  const moreFilters = <>
            <KSelect aria-label="Course" value={courseFilter} onChange={e => setCourseFilter(e.target.value)} className="w-auto max-w-[240px]"><option value="">All courses</option>{courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</KSelect>
            {!isInstructor && <KSelect aria-label="Instructor" value={instructorFilter} onChange={e => setInstructorFilter(e.target.value)} className="w-auto max-w-[240px]"><option value="">All instructors</option>{instructors.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</KSelect>}
            <KSelect aria-label="Language" value={langFilter} onChange={e => setLangFilter(e.target.value)} className="w-auto"><option value="">All languages</option>{CLASS_LANGUAGES.map(l => <option key={l.value} value={l.value}>{l.flag} {l.value}</option>)}</KSelect>
  </>
  const [showFilters, setShowFilters] = useState(false)

  function shiftDay(n: number) { setDateFrom(d => dayStart(addDays(d, n))); setDateTo(d => dayEnd(addDays(d, n))) }
  function goToday() { setDateFrom(dayStart(new Date())); setDateTo(dayEnd(new Date())) }
  function clearFilters() {
    setSearch(''); setStatusFilter(''); setDeliveryFilter('all'); setCourseFilter(''); setInstructorFilter(''); setLangFilter(''); setNeedsMarking(false)
    // Restore default range: -30 days to +90 days
    setDateFrom(dayStart(addDays(new Date(), -30)))
    setDateTo(dayEnd(addDays(new Date(),  90)))
  }

  function handleStatusChange(val: BookingStatus | '') {
    setStatusFilter(val)
    // Cancelled bookings aren't tied to today — expand to all time automatically
    if (val === 'cancelled') {
      setDateFrom(new Date('2020-01-01T00:00:00'))
      setDateTo(new Date(Date.now() + 365 * 86_400_000))
    } else if (statusFilter === 'cancelled') {
      // Switching away from cancelled — restore default -30/+90 range
      const s = addDays(new Date(), -30); s.setHours(0,0,0,0)
      const e = addDays(new Date(),  90); e.setHours(23,59,59,999)
      setDateFrom(s); setDateTo(e)
    }
  }

  /* Preset ranges */
  const presets = [
    { label: 'Today', from: toYMD(new Date()), to: toYMD(new Date()) },
    { label: 'This week',  from: toYMD(addDays(new Date(), -3)), to: toYMD(addDays(new Date(), 3)) },
    { label: 'This month', from: toYMD(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: toYMD(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)) },
    { label: 'Upcoming',   from: toYMD(new Date()), to: toYMD(addDays(new Date(), 90)) },
    { label: 'All time',   from: '2020-01-01', to: toYMD(addDays(new Date(), 365)) },
  ]

  const preset = presets.find(p => toYMD(dateFrom) === p.from && toYMD(dateTo) === p.to)?.label ?? ''

  const SCOPE_TITLE: Record<string, string> = {
    '4x-trading': 'FOREX', 'digital-marketing': 'Digital Marketing', ai: 'AI', jura: 'JURA', cma: 'CMA',
  }
  const scopeLabel = userScope
    ? `${SCOPE_TITLE[userScope] ?? userScope} bookings`
    : isInstructor ? 'Bookings on your own sessions' : 'All bookings'

  /* A seat still `booked` after its session has run is not upcoming — it is a
     session nobody took attendance for. Showing the whole `booked` bucket as
     "Upcoming" hid exactly the rows that need an admin. Fall back to the old
     meaning only for a cached response that predates the split. */
  const concluded = (stats?.attended ?? 0) + (stats?.missed ?? 0)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Bookings" note={scopeLabel} />
      <KTabs label="What to show" value={view} onChange={setView} tabs={[['classes', 'Class bookings'], ['meetings', 'Meetings']]} />

      <div className="flex flex-wrap items-center gap-2.5">
        <KSelect aria-label="Dates" value={preset} onChange={e => { const p = presets.find(x => x.label === e.target.value); if (p) { setDateFrom(ymdToStart(p.from)); setDateTo(ymdToEnd(p.to)) } }} className="w-auto">
          {!preset && <option value="">Chosen dates</option>}
          {presets.map(p => <option key={p.label} value={p.label}>{p.label}</option>)}
        </KSelect>
        <span className="flex items-center gap-2 max-sm:w-full">
          <KInput type="date" aria-label="From" value={toYMD(dateFrom)} onChange={e => { if (e.target.value) setDateFrom(ymdToStart(e.target.value)) }} className="sm:w-[145px]" />
          <span className="text-k-mute">to</span>
          <KInput type="date" aria-label="To" value={toYMD(dateTo)} onChange={e => { if (e.target.value) setDateTo(ymdToEnd(e.target.value)) }} className="sm:w-[145px]" />
        </span>
        {isSingleDay && <span className="flex items-center gap-1">
          <KIconButton label="Previous day" onClick={() => shiftDay(-1)}><ChevronLeft size={16} /></KIconButton>
          {!isToday && <KButton onClick={goToday}>Today</KButton>}
          <KIconButton label="Next day" onClick={() => shiftDay(1)}><ChevronRight size={16} /></KIconButton>
        </span>}
      </div>

      {view === 'meetings' ? (
        /* Not before the URL has been read: the dates would change under it on mount. */
        hydrated && <MeetingsView dateFrom={toYMD(dateFrom)} dateTo={toYMD(dateTo)} isInstructor={isInstructor} mentors={instructors.map(i => ({ id: i.id, name: i.name }))} />
      ) : <>
        {/* Fed by /admin/bookings/stats — the totals for the WHOLE filtered set. */}
        <StatTiles items={[
          { label: 'Total', value: stats?.total }, { label: 'Upcoming', value: stats?.upcoming ?? stats?.booked },
          /* Worth a tile only when there is something to act on — and then it is a
             button, because a count of work with no way to reach it is just nagging.
             Stays mounted while the filter is on, so it can be switched back off. */
          ...((stats?.unmarked ?? 0) > 0 || needsMarking ? [{ label: 'Needs marking', value: stats?.unmarked, active: needsMarking, onClick: () => setNeedsMarking(v => !v), hint: needsMarking ? 'Showing only sessions that need marking. Click to clear.' : 'Show only sessions that need marking' }] : []),
          { label: 'Attended', value: stats?.attended }, { label: 'Attendance rate', value: concluded > 0 ? `${stats?.attendanceRate ?? 0}%` : '—' },
        ]} />

        <div className="flex flex-wrap items-center gap-2.5">
          <KSearch label="Search student, session, course" value={search} onChange={setSearch} className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-72" />
          <KFilters on={[statusFilter, deliveryFilter !== 'all'].filter(Boolean).length + more} onClear={clearFilters}>
          <KSelect aria-label="Status" value={statusFilter} onChange={e => handleStatusChange(e.target.value as BookingStatus | '')} className="w-auto">
            <option value="">All statuses</option>{Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{l.label}</option>)}
          </KSelect>
          <KSelect aria-label="Order" value={sort} onChange={e => chooseSort(e.target.value as typeof sort)} className="w-auto">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</KSelect>
          <KSegment label="Delivery" value={deliveryFilter} onChange={setDeliveryFilter} options={[['all', 'All'], ['online', 'Online'], ['offline', 'In person']]} />
          <KButton className="max-sm:hidden" aria-expanded={showFilters} icon={<Filter size={15} />} onClick={() => setShowFilters(f => !f)}>Filters{more ? ` (${more})` : ''}<ChevronDown size={14} aria-hidden className={showFilters ? 'rotate-180' : ''} /></KButton>
          {hasFilters && <KButton className="max-sm:hidden" tone="quiet" onClick={clearFilters}>Clear all</KButton>}
          {phone && moreFilters}
          </KFilters>
          {/* Only past the grid's own limit: under it, the grid's export has every row. */}
          {totalCount > 5000 && <KButton icon={<Download size={15} />} disabled={!!exporting} onClick={() => void handleExport()}>
            {exporting ? `Exporting ${exporting.loaded.toLocaleString()} of ${(exporting.total || totalCount).toLocaleString()}` : `Export all ${totalCount.toLocaleString()}`}
          </KButton>}
        </div>
        {showFilters && !phone && <div className="flex flex-wrap items-center gap-2.5">{moreFilters}</div>}
        {orphanCount > 0 && <p className="text-[13px] text-k-mute">{orphanCount} hidden: their class or student was deleted.</p>}

        {/* A failed request used to fall through to the empty state, so a dead
            API, an expired session or a rejected query all rendered as a
            confident "No bookings found" — the one message that says the filter
            worked and the answer is genuinely nothing. On a console used to
            decide who attended a class, that is the worst available lie.
            The grid only hands over ticked rows that are still listed, so no hidden seat can be marked. */}
        <DataGrid key={ordered} id={GRID} label="Bookings" server={server} columns={COLUMNS} rowId={b => b.id}
          bulk={(picked, clear) => <>
            <KButton small icon={<CheckCircle2 size={14} />} disabled={bulk.isPending} onClick={() => void markSelected(picked, 'attended', clear)}>Mark attended</KButton>
            <KButton small icon={<XCircle size={14} />} disabled={bulk.isPending} onClick={() => void markSelected(picked, 'missed', clear)}>Mark missed</KButton>
          </>}
          exportName={`bookings-${toYMD(dateFrom)}-${toYMD(dateTo)}`}
          empty={<KEmpty icon={<Calendar size={26} />} title="No bookings found" body={hasFilters ? 'Try adjusting or clearing the filters.' : 'No sessions are booked for the selected date range.'} action={hasFilters ? <KButton onClick={clearFilters}>Clear filters</KButton> : undefined} />} />
      </>}
    </div>
  )
}
