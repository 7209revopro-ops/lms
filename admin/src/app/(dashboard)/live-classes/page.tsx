'use client'

import React, { useState, useMemo, useEffect } from 'react'
import { PodBadge } from '@/components/live-classes/PodBadge'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { Video, Radio, Calendar, Clock, AlertCircle, ExternalLink, BookOpen, ChevronRight, PlayCircle, Pencil, X, Plus, ChevronLeft, UserCheck, Building2, MapPin, UserPlus, Share2, FileSpreadsheet, LifeBuoy, Link2, Send } from 'lucide-react'
import { useAllLiveClasses, defaultClassWindow, gridClassWindow, dayFromToday, useCreateLiveClass, useMyMeetings, markInstructorJoined, type LiveClass, type LiveClassType, type MentorMeeting } from '@/lib/api/liveClasses'
import { CLASS_LANGUAGES, withFlagAndNative } from '@/lib/languages'
import { datetimeLocalToISO, isoToDatetimeLocal, getActiveTimeZone, zoneOf, foreignZoneTag } from '@/lib/timezone'
import { useCourses } from '@/lib/api/courses'
import { useCourseOutline } from '@/lib/api/outline'
import { GuestCohortsField, cohortsProblem } from '@/components/live-classes/GuestCohortsField'
import { AcademiesSwitch } from '@/components/live-classes/AcademiesSwitch'
import type { GuestCohortInput } from '@/lib/api/liveClasses'
import { useOrgStore } from '@/store/org.store'
import { useUsers, useProgramInstructors, useDropInstructorOutside } from '@/lib/api/users'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { EditLiveClassModal } from '@/components/live-classes/EditLiveClassModal'
import { WeekCalendarView, weekWindow } from '@/components/live-classes/WeekCalendarView'
import {
  useViewerAcademy, useAcademyView, academyViewOf,
  SharedAcademiesChip, GuestReadOnlyNote, seatBarColor, seatBreakdown,
} from '@/components/live-classes/CrossAcademy'
import { CreateOfflineClassModal } from '@/components/live-classes/CreateOfflineClassModal'
import { BookForStudentModal } from '@/components/live-classes/BookForStudentModal'
import { BackupLinkModal } from '@/components/live-classes/BackupLinkModal'
import { DarkSelect, DarkDateTimePicker, PillToggle } from '@/components/live-classes/FormWidgets'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import { useToast } from '@/store/ui.store'
import { shareOrCopyLink } from '@/lib/shareLink'
import { categoryScopeOf } from '@/lib/programScope'
import { StatTiles } from '@/components/courses/StatTiles'
import { LinkButton } from '@/components/courses/LinkButton'
import { DataGrid, KButton, KEmpty, KFilters, KIconButton, KInput, KMenu, KPageHeader, KSearch, KSegment, KSelect, KStatus, KTabs, type GridColumn, type KTone } from '@/components/kit'
import { useIsMobile } from '@/hooks/useIsMobile'

/* Hover text on a cancelled class: why, who and when (2026-10-27). */
function cancelledTitle(live: LiveClass): string {
  if (!live.cancelReason && !live.cancelledByName) return 'Cancelled'
  const when = live.cancelledAt
    ? new Date(live.cancelledAt).toLocaleString('en-GB', { timeZone: getActiveTimeZone(), day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : ''
  const by = [live.cancelledByName, when].filter(Boolean).join(', ')
  return `Cancelled${by ? ` (${by})` : ''}${live.cancelReason ? `: ${live.cancelReason}` : ''}`
}
import { useBackdropClose } from '@/hooks/useBackdropClose'
import {
  IN_APP_COLOR, MEET_COLOR, ROOM_COLOR, BROADCAST_COLOR,
  LIVEKIT_MAX_SEATS, OPEN_SEATS_DEFAULT,
} from '@/lib/liveClassTheme'



/* ── Helpers ─────────────────────────────────────────── */
/* ─────────────────────────────────────────────────────────
   A CLASS IS SHOWN IN ITS OWN ACADEMY'S CLOCK.

   Everything else on this screen stays in the viewer's zone, deliberately.
   Only the rendered TIME of a class moves, never the day-grouping keys: the
   calendar cells, the day dividers and the month headings all stay in one zone
   so the grid remains one grid. Bucket per class instead and a Bangalore class
   at 01:00 IST files under the 19th while the Dubai class thirty minutes later
   files under the 18th, and the list reads backwards with nothing on screen to
   explain it.

   The tz argument is always zoneOf(...), never orgTimeZone(...): an unresolved
   academy must fall back to the viewer's zone, not to Dubai.
───────────────────────────────────────────────────────── */
function fmtDate(iso: string, tz?: string): string {
  const d = new Date(iso)
  const today    = new Date()
  const tomorrow = new Date(Date.now() + 86_400_000)
  if (d.toDateString() === today.toDateString())    return 'Today'
  if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow'
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(tz ? { timeZone: tz } : {}) })
}

function fmtTime(iso: string, tz?: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) })
}

/* "YYYY-MM-DD" `days` after today, on the viewer's own academy calendar — what
   the Today / Tomorrow / Next 7 days picks mean. */
function dayKeyFromToday(days: number): string {
  const [y, m, d] = isoToDatetimeLocal(new Date().toISOString(), getActiveTimeZone()).slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10)
}

function fmtDuration(mins: number): string {
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60), m = mins % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function fmtCountdown(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now()
  if (diff <= 0) return 'now'
  const s = Math.floor(diff / 1000)
  if (s < 3600) return `in ${Math.floor(s / 60)}m`
  if (s < 86400) return `in ${Math.floor(s / 3600)}h`
  return `in ${Math.floor(s / 86400)}d`
}

const FILTERS = [
  { key: 'all',       label: 'All' },
  { key: 'live',      label: 'Live now' },
  { key: 'scheduled', label: 'Upcoming' },
  { key: 'ended',     label: 'Ended' },
  { key: 'cancelled', label: 'Cancelled' },
] as const

type FilterKey = typeof FILTERS[number]['key']

/* ── The table ───────────────────────────────────────── */
const STATUS_TONE: Record<LiveClass['status'], KTone> = { live: 'red', scheduled: 'blue', ended: 'grey', cancelled: 'grey' }
const statusText = (l: LiveClass) => ({ live: 'Live', scheduled: 'Upcoming', ended: 'Ended', cancelled: 'Cancelled' })[l.status] ?? l.status
const typeText = (l: LiveClass) => (l.isOnline === false ? 'In person' : l.type === 'internal' ? 'In-app' : 'External')
/** Its start as "YYYY-MM-DDTHH:mm" on its own academy's clock: the clock the row prints. */
const wallStart = (l: LiveClass) => isoToDatetimeLocal(l.scheduledStart, zoneOf(l.organizationSlug))
/* The API sends the module as `section` (sectionId is its id); the object
   form of sectionId is kept for older payloads. */
const moduleOf = (l: LiveClass) => l.section?.title ?? (typeof l.sectionId === 'object' ? l.sectionId?.title : undefined)
/** What a row opens on the page. It lives on the PAGE, not the row: the list refetches every 15 s, and a class just
 *  switched to a link can leave a filtered list (In-app), which would unmount a row-owned dialog and
 *  take the new link and its Copy button with it. */
type RowOpens = { edit: (l: LiveClass) => void; book: (l: LiveClass) => void; backup: (l: LiveClass) => void }

function classColumns(showInstructor: boolean, opens: RowOpens): GridColumn<LiveClass>[] {
  const none = <span className="text-k-mute">—</span>
  return [
    { id: 'title', header: 'Session', main: true, width: 260, value: l => l.title, cell: l => <span className={`truncate ${l.status === 'cancelled' ? 'text-k-mute line-through' : ''}`} title={l.title}>{l.title}</span> },
    { id: 'status', header: 'Status', width: 150, value: statusText, cell: l => <span title={l.status === 'cancelled' ? cancelledTitle(l) : undefined}><KStatus tone={STATUS_TONE[l.status]}>{l.status === 'scheduled' ? `Upcoming, ${fmtCountdown(l.scheduledStart)}` : statusText(l)}</KStatus></span> },
    { id: 'date', header: 'Date', type: 'date', width: 135, value: wallStart, text: l => fmtDate(l.scheduledStart, zoneOf(l.organizationSlug)) },
    { id: 'time', header: 'Time', width: 160, value: l => wallStart(l).slice(11), text: l => `${fmtTime(l.scheduledStart, zoneOf(l.organizationSlug))}, ${fmtDuration(l.durationMins)}`,
      cell: l => <span>{fmtTime(l.scheduledStart, zoneOf(l.organizationSlug))}{foreignZoneTag(l.organizationSlug) && <b className="text-k-amber"> {foreignZoneTag(l.organizationSlug)}</b>}<span className="text-k-mute">, {fmtDuration(l.durationMins)}</span></span> },
    { id: 'actions', header: 'Actions', noFilter: true, width: 235, value: () => '', cell: l => <RowActions live={l} opens={opens} /> },
    /* On a shared class the room total answers a question nobody is
       asking. What the admin needs first is how many seats THEIR OWN
       students can still take; the room stays, demoted. */
    { id: 'seats', header: 'Booked', type: 'number', width: 190, value: l => l.bookedCount, text: l => `${l.bookedCount} of ${l.sessionCapacity}`, cell: l => <Seats live={l} /> },
    ...(showInstructor ? [{ id: 'instructor', header: 'Instructor', width: 165, value: l => l.instructor?.name } satisfies GridColumn<LiveClass>] : []),
    { id: 'course', header: 'Course', width: 210, value: l => l.course?.title },
    { id: 'module', header: 'Module', width: 170, value: moduleOf },
    { id: 'type', header: 'Type', width: 190, value: typeText, cell: l => (
      <span className="flex items-center gap-1.5">
        <KStatus tone={l.isOnline === false ? 'green' : 'blue'}>{typeText(l)}</KStatus>
        {l.backupLink && <span title={`On a backup link (${l.backupLink.mode === 'generated' ? 'new Google Meet' : 'pasted link'})${l.backupLink.previousType === 'internal' ? ', was the in-app room' : ''}`}><KStatus tone="red">Backup</KStatus></span>}
      </span>
    ) },
    { id: 'both', header: 'Online and offline', width: 200, value: l => (l.hybridPairId || hasPlace(l) ? 'Online and offline' : ''), cell: l => (l.hybridPairId || hasPlace(l) ? <HybridChip live={l} /> : none) },
    { id: 'pod', header: 'Pod', width: 140, value: l => (l.pod ? l.pod.roomName ?? (l.pod.state === 'no_room' ? 'No pod free' : 'Pod pending') : ''), cell: l => (l.pod ? <PodBadge pod={l.pod} /> : none) },
    { id: 'academies', header: 'Academies', width: 290, value: l => ((l.servesAcademies?.length ?? 0) > 1 ? 'Shared' : ''), cell: l => ((l.servesAcademies?.length ?? 0) > 1 ? <Academies live={l} /> : none) },
    { id: 'reason', header: 'Cancel reason', width: 220, value: l => (l.status === 'cancelled' ? l.cancelReason : ''), cell: l => (l.status === 'cancelled' && l.cancelReason ? <span className="truncate" title={cancelledTitle(l)}>{l.cancelReason}</span> : none) },
  ]
}

/** A class on a phone: when, what, who, and what can be done, in the height of three lines. */
function ClassCard({ live, opens, showInstructor, onOpen }: { live: LiveClass; opens: RowOpens; showInstructor: boolean; onOpen: (l: LiveClass) => void }) {
  const zone = zoneOf(live.organizationSlug), off = live.status === 'cancelled', who = [showInstructor && live.instructor?.name, live.course?.title].filter(Boolean).join(', ')
  return (
    <div className="flex gap-3 px-4 py-3">
      <div className="w-[70px] flex-none pt-0.5">
        <p className={`font-bold tabular-nums leading-tight ${off ? 'text-k-mute line-through' : ''}`}>{fmtTime(live.scheduledStart, zone)}</p>
        <p className="text-xs text-k-mute">{fmtDuration(live.durationMins)}{foreignZoneTag(live.organizationSlug) && <b className="text-k-amber"> {foreignZoneTag(live.organizationSlug)}</b>}</p>
      </div>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => onOpen(live)} className={`block w-full break-words text-left text-[15px] font-bold leading-snug ${off ? 'text-k-mute line-through' : 'text-k-link'}`}>{live.title}</button>
        {who && <p className="truncate text-[13px] text-k-ink2">{who}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <KStatus tone={STATUS_TONE[live.status]}>{live.status === 'scheduled' ? `Upcoming, ${fmtCountdown(live.scheduledStart)}` : statusText(live)}</KStatus>
          <KStatus tone={live.isOnline === false ? 'green' : 'blue'}>{typeText(live)}</KStatus>
          {live.backupLink && <KStatus tone="red">Backup</KStatus>}
          {(live.hybridPairId || hasPlace(live)) && <HybridChip live={live} />}
          {live.pod && <PodBadge pod={live.pod} />}
        </div>
        {off && live.cancelReason && <p className="mt-1 break-words text-[13px] text-k-mute">{live.cancelReason}</p>}
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1 text-[13px] [&>span]:justify-start"><Seats live={live} /></span>
          <RowActions live={live} opens={opens} />
        </div>
      </div>
    </div>
  )
}
/** The day a class is on, as the heading over that day's classes. */
function dayHeading(l: LiveClass): string {
  const day = wallStart(l).slice(0, 10), text = new Date(l.scheduledStart).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: zoneOf(l.organizationSlug) })
  return day === dayKeyFromToday(0) ? `Today, ${text}` : day === dayKeyFromToday(1) ? `Tomorrow, ${text}` : text
}

function Academies({ live }: { live: LiveClass }) {
  const { isHost, hostLabel } = useAcademyView(live)
  return <span className="flex items-center gap-1.5"><SharedAcademiesChip live={live} />{!isHost && <GuestReadOnlyNote hostLabel={hostLabel} />}</span>
}

function Seats({ live }: { live: LiveClass }) {
  const { mine } = useAcademyView(live)
  const fill = live.sessionCapacity > 0 ? Math.min(100, (live.bookedCount / live.sessionCapacity) * 100) : 0
  return (
    <span className="flex w-full items-center justify-end gap-2" title={seatBreakdown(live)}>
      {mine !== null && <b className={mine <= 0 ? 'text-k-red' : undefined}>{mine} left for you</b>}
      <span className={mine !== null ? 'text-k-mute' : undefined}>{live.bookedCount} of {live.sessionCapacity}</span>
      <span aria-hidden className="h-1.5 w-8 flex-none overflow-hidden rounded-full bg-k-raise"><span className="block h-full rounded-full" style={{ width: `${fill}%`, background: seatBarColor(fill, mine) }} /></span>
    </span>
  )
}

function RowActions({ live, opens }: { live: LiveClass; opens: RowOpens }) {
  const router = useRouter(), toast = useToast()
  const { data: me } = useCurrentUser()
  const isLiveNow = live.status === 'live', isScheduled = live.status === 'scheduled'
  const isInternal = live.type === 'internal', isOffline = live.isOnline === false

  /* Join button: external online class, 15 min before start → end */
  const now = Date.now(), startMs = new Date(live.scheduledStart).getTime(), endMs = startMs + live.durationMins * 60_000
  const canJoin = !isInternal && !isOffline && !!live.meetingUrl && (isLiveNow || isScheduled) && startMs - now <= 15 * 60_000 && now < endMs

  /* OWNER ONLY: monitor, backup, edit and book for student. Managing a class stays with the academy that
     owns it — only seats are shared — so they all funnel through callerMayManageSession and
     answer 404 across the wall. Offering them to a guest academy's
     admin promised something the server will always refuse. */
  const { isHost } = useAcademyView(live)
  /* Backup link (BackupLinkModal) — the instructor can't get into the room.
     Any online class the owning academy runs, until it is over (end + the
     students' 20-minute join grace). A button from 15 min before the start, when
     it is an emergency; in the menu before that, for switching early. */
  const canBackup = isHost && !isOffline && (isLiveNow || isScheduled) && now < endMs + 20 * 60_000
  const urgent    = canBackup && startMs - now <= 15 * 60_000
  const canBook   = isHost && isScheduled && startMs > now
  /* Sharing the link is a staff privilege, not a host one — a sub_admin
     helping a co-admin's class still needs to paste the link into a WhatsApp
     group. Scoped to the three roles asked for; support/instructor don't get
     this even though they can see the row. */
  const canShare   = me?.role === 'super_admin' || me?.role === 'admin' || me?.role === 'sub_admin'
  const canMessage = me?.role === 'super_admin' || me?.role === 'admin'

  /* A phone gets the native share sheet (WhatsApp, mail,
     SMS…), everything else falls back to the clipboard. The link itself is the
     server's shareUrl — the class's own gated landing page, or its meetingUrl
     when it has one — never anything minted here, so there is nothing to
     expire or leak by copying it twice. */
  const copy = async (url: string, done: string) => {
    try { if (await shareOrCopyLink(url, live.title) === 'copied') toast.success(done) }
    /* 'shared' and 'cancelled' need no toast of their own — the share sheet
       (or backing out of it) already told the admin what happened. */
    catch { toast.error('Could not copy the link') }
  }
  const { shareUrl, admissionJoinUrl } = live as LiveClass & { shareUrl?: string; admissionJoinUrl?: string }
  const go = (href: string) => () => router.push(href)
  /* Join and an urgent Backup come first; two controls at most stand beside the menu, and the rest are in it. */
  const loud = Number(canJoin) + Number(urgent), attendanceOut = loud < 2, editOut = isHost && loud < 1
  return (
    <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      {canJoin && <a href={live.meetingUrl!} target="_blank" rel="noopener noreferrer" onClick={() => markInstructorJoined(live.id)} title="Join Google Meet"
        className="inline-flex min-h-8 items-center gap-1 rounded-[10px] bg-k-green-fill px-2.5 text-[13px] font-semibold text-white max-md:min-h-11"><ExternalLink size={13} aria-hidden />Join</a>}
      {urgent && <button type="button" onClick={() => opens.backup(live)} title="Instructor can't join? Switch this class to a backup link"
        className="inline-flex min-h-8 items-center gap-1 rounded-[10px] bg-k-red-fill px-2.5 text-[13px] font-semibold text-white max-md:min-h-11"><LifeBuoy size={13} aria-hidden />Backup</button>}
      {attendanceOut && <KIconButton label={`Attendance of ${live.title}`} onClick={go(`/live-classes/${live.id}/attendance`)}><UserCheck size={16} /></KIconButton>}
      {editOut && <KIconButton label={`Edit ${live.title}`} onClick={() => opens.edit(live)}><Pencil size={15} /></KIconButton>}
      <KMenu label={`More actions for ${live.title}`} items={[
        !attendanceOut && { label: 'Attendance', icon: <UserCheck size={16} />, onSelect: go(`/live-classes/${live.id}/attendance`) },
        /* Monitor / Go live — internal + live or scheduled only */
        isHost && isInternal && (isLiveNow || isScheduled) && { label: isLiveNow ? 'Monitor' : 'Go live', icon: <Radio size={16} />, onSelect: go(`/live-classes/${live.id}/monitor`) },
        isHost && !editOut && { label: 'Edit session', icon: <Pencil size={16} />, onSelect: () => opens.edit(live) },
        /* What opens for students when the class ends (2026-12-30). */
        isHost && { label: 'Study materials and homework', icon: <BookOpen size={16} />, onSelect: go(`/live-classes/${live.id}/homework`) },
        /* Any scheduled class, online or offline */
        canBook && { label: 'Book a seat for a student', icon: <UserPlus size={16} />, onSelect: () => opens.book(live) },
        canMessage && { label: 'Message booked students', icon: <Send size={16} />, onSelect: go(`/send-message?liveClassId=${live.id}`) },
        canShare && !!shareUrl && { label: admissionJoinUrl ? 'Copy class link (checks the booking)' : 'Copy class link', icon: <Share2 size={16} />, onSelect: () => void copy(shareUrl, 'Class link copied') },
        /* CLT's own no-login join-by-code link, for people who
           were never going to have an LMS account (an admissions prospect, a guest
           sitting in before they enrol). It skips every LMS entitlement check — a
           host's own lobby admission is the only gate left — so it is labelled as
           exactly what it is rather than left for someone to discover the hard way. */
        canShare && !!shareUrl && !!admissionJoinUrl && { label: 'Copy admission link (no login, for prospects)', icon: <Link2 size={16} />, onSelect: () => void copy(admissionJoinUrl, 'Admission link copied') },
        /* A Google Meet recording in Drive, or the in-app stream's (2026-11-16) */
        live.status === 'ended' && !!live.recordingUrl && { label: 'Open the recording', icon: <PlayCircle size={16} />, onSelect: () => void window.open(live.recordingUrl!, '_blank', 'noopener') },
        canBackup && !urgent && { label: 'Switch to a backup link', icon: <LifeBuoy size={16} />, onSelect: () => opens.backup(live) },
        !!live.course && { label: 'Open course', icon: <BookOpen size={16} />, onSelect: go(`/courses/${live.course.id ?? live.courseId}/edit`) },
      ]} />
    </span>
  )
}

/* ── Calendar view ───────────────────────────────────── */
function CalendarView({ items, meetings = [], onSlotClick }: {
  items: LiveClass[]
  /* Booked from the Root portal and not classes: nobody enrols and no cohort is
     told. Carried separately rather than folded into `items` because they are
     genuinely a different thing — pretending otherwise would mean inventing
     LiveClass fields nothing would fill honestly. */
  meetings?: MentorMeeting[]
  onSlotClick: (date: Date) => void
}) {
  const todayRef = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }, [])

  /* The month shown, in the address bar (lib/useQueryState.ts) as its first day
     YYYY-MM-DD on the local clock the grid is built from; none = this month. */
  const [monthKey, setMonthKey] = useQueryState('date', '')
  const monthDate = useMemo(() => {
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(monthKey)
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date()
    if (Number.isNaN(d.getTime())) { const t = new Date(); t.setDate(1); t.setHours(0, 0, 0, 0); return t }
    d.setDate(1); d.setHours(0, 0, 0, 0); return d
  }, [monthKey])
  const setMonthDate = (d: Date) => {
    const now = new Date()
    setMonthKey(d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
      ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`)
  }
  const [editLive, setEditLive] = useState<LiveClass | null>(null)
  /* Resolved ONCE for the whole grid rather than per chip — the hook reads the
     viewer's academy, and a month can hold a hundred chips. */
  const calendarViewer = useViewerAcademy()
  /* The day whose full session list is open. A month cell can only show a few
     chips before it stops being a calendar, so everything past the cap lives
     here rather than being unreachable — which is what "+N more" used to be:
     plain text, no handler, no way in. */
  const [dayPanel, setDayPanel] = useState<Date | null>(null)
  const phone = useIsMobile(640)

  const year  = monthDate.getFullYear()
  const month = monthDate.getMonth()

  /* Sunday-anchored grid start (matches reference design) */
  const gridStart = useMemo(() => {
    const first = new Date(year, month, 1)
    const dow   = first.getDay() // 0 = Sun
    const d     = new Date(first)
    d.setDate(first.getDate() - dow)
    return d
  }, [year, month])

  /* Always 42 cells = 6 rows × 7 cols so layout never shifts */
  const calDays = useMemo(() =>
    Array.from({ length: 42 }, (_, i) => {
      const d = new Date(gridStart); d.setDate(gridStart.getDate() + i); return d
    })
  , [gridStart])

  /* Split into weeks for row-based rendering */
  const weeks = useMemo(() =>
    Array.from({ length: 6 }, (_, wi) => calDays.slice(wi * 7, wi * 7 + 7))
  , [calDays])

  const prevMonth = () => { const d = new Date(monthDate); d.setMonth(month - 1); setMonthDate(d) }
  const nextMonth = () => { const d = new Date(monthDate); d.setMonth(month + 1); setMonthDate(d) }
  const goToday   = () => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); setMonthDate(d) }

  /* Built from the same `year`/`month` integers the grid is, NOT by formatting
     a Date. toLocaleDateString renders in the timezone Intl resolves, while
     getMonth() — which gridStart and every cell come from — renders in the
     runtime's local zone. When those two disagree the label and the grid
     disagree with them: a browser resolving Asia/Dubai (+04:00) while Date
     runs in IST (+05:30) turns local midnight on Aug 1 into Jul 31 22:30, so
     the header read "July 2026" above a grid of August. Deriving the label
     from the integers removes the timezone from the question entirely. */
  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]
  const monthLabel = `${MONTH_NAMES[month]} ${year}`
  const DAY_ABBRS  = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const MAX_CHIPS  = 3

  /* Sorted by start time. Without this the three chips a cell shows were
     whichever three happened to come first out of the API — so the 9am class
     could be hidden behind the 6pm one, and "+2 more" gave no clue what was
     missing. */
  const getSessionsForDay = (day: Date) =>
    items
      .filter(l => new Date(l.scheduledStart).toDateString() === day.toDateString())
      .sort((a, b) => +new Date(a.scheduledStart) - +new Date(b.scheduledStart))

  const getMeetingsForDay = (day: Date) =>
    meetings
      .filter(m => new Date(m.startsAt).toDateString() === day.toDateString())
      .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt))

  const chipColor = (live: LiveClass) => {
    const isOffline = (live as any).isOnline === false
    if (live.status === 'live')      return { bg: 'var(--k-red-bg)',   color: 'var(--k-red)',                border: 'var(--k-red-line)' }
    if (live.status === 'scheduled') {
      if (isOffline) return { bg: 'var(--k-green-bg)', color: 'var(--k-green)', border: 'var(--k-green-line)' }
      return { bg: 'var(--k-tint)', color: 'var(--k-link)', border: 'var(--k-blue-line)' }
    }
    if (live.status === 'ended')     return { bg: 'var(--k-raise)', color: 'var(--k-mute)', border: 'var(--k-line)' }
    /* cancelled */                  return { bg: 'var(--k-card)', color: 'var(--k-mute)', border: 'var(--k-line)' }
  }

  const BORDER = '1px solid var(--k-line)'

  return (
    <div>
      {/* Month navigation */}
      <div className="mb-3 flex items-center gap-2">
        <KIconButton label="Previous month" onClick={prevMonth}><ChevronLeft size={16} /></KIconButton>
        <KButton onClick={goToday}>Today</KButton>
        <KIconButton label="Next month" onClick={nextMonth}><ChevronRight size={16} /></KIconButton>
        <h2 className="ml-1 text-lg font-bold">{monthLabel}</h2>
      </div>

      {/* Calendar table */}
      <div className="overflow-x-auto rounded-[14px] border border-k-line bg-k-card"><div className="sm:min-w-[760px]">

        {/* Day-of-week header row */}
        <div className="grid grid-cols-7" style={{ background: 'var(--k-card)', borderBottom: BORDER }}>
          {DAY_ABBRS.map((d, i) => (
            <div
              key={d}
              className="py-3 text-center text-xs font-bold"
              style={{
                color: 'var(--k-mute)',
                borderRight: i < 6 ? BORDER : 'none',
              }}>
              {d}
            </div>
          ))}
        </div>

        {/* Week rows */}
        {weeks.map((week, wi) => (
          <div
            key={wi}
            className="grid grid-cols-7"
            style={{ borderBottom: wi < 5 ? BORDER : 'none' }}>
            {week.map((day, di) => {
              const isCurrentMonth = day.getMonth() === month
              const isToday        = day.toDateString() === todayRef.toDateString()
              const sessions       = getSessionsForDay(day)
              const dayMeetings    = getMeetingsForDay(day)
              const overflow       = sessions.length - MAX_CHIPS

              return (
                <div
                  key={di}
                  /* A phone's cell has room for dots only: a tap there opens that day's list, which can add a class too. */
                  onClick={() => (phone && sessions.length + dayMeetings.length > 0 ? setDayPanel(day) : onSlotClick(day))}
                  className="min-h-[62px] cursor-pointer transition-colors hover:bg-k-raise sm:min-h-[128px]"
                  style={{
                    borderRight: di < 6 ? BORDER : 'none',
                    background: isToday ? 'var(--k-tint)' : 'transparent',
                  }}>

                  {/* Day number — top-left, orange circle for today.
                      Doubles as a way into the full day list once the day has
                      anything on it, so a busy day is reachable from the
                      obvious place as well as from "+N more". */}
                  <div className="flex items-center justify-between px-3 pb-1.5 pt-2.5 max-sm:justify-center max-sm:px-0 max-sm:pb-1 max-sm:pt-1.5">
                    <span
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold leading-none"
                      style={isToday
                        ? { background: 'var(--k-blue)', color: '#fff' }
                        : { color: isCurrentMonth ? 'var(--k-ink2)' : 'var(--k-mute)' }}>
                      {day.getDate()}
                    </span>
                    {sessions.length > 0 && (
                      <button
                        type="button"
                        title={`View all ${sessions.length} ${sessions.length === 1 ? 'class' : 'classes'}`}
                        onClick={e => { e.stopPropagation(); setDayPanel(day) }}
                        className="rounded-md px-1.5 py-0.5 text-xs font-bold leading-none transition-colors hover:bg-k-raise max-sm:hidden"
                        style={{ color: 'var(--k-mute)' }}>
                        {sessions.length}
                      </button>
                    )}
                  </div>

                  {sessions.length + dayMeetings.length > 0 && <p className="flex flex-col items-center gap-0.5 pb-1.5 sm:hidden">
                    <span aria-hidden className="flex gap-0.5">{sessions.slice(0, 3).map(s => <span key={s.id} className="h-1.5 w-1.5 rounded-full" style={{ background: chipColor(s).color }} />)}{dayMeetings.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-k-violet" />}</span>
                    <span className="text-xs font-semibold leading-none text-k-mute">{sessions.length + dayMeetings.length}<span className="sr-only"> on this day</span></span>
                  </p>}

                  {/* Session chips */}
                  <div className="space-y-0.5 px-1.5 pb-2 max-sm:hidden" onClick={e => e.stopPropagation()}>
                    {sessions.slice(0, MAX_CHIPS).map(s => {
                      const c = chipColor(s)
                      return (
                        /* OWNERSHIP DECIDES WHETHER THIS CHIP OPENS.
                           Every chip opened the Edit modal, including a class
                           the OTHER academy hosts — and Edit, Delete and Repeat
                           all answer 404 to a guest academy, so the month view
                           was the one screen that still offered three routes to
                           an error. The list and card views on this same page
                           already gate on isHost. A guest's chip stays visible
                           and readable, because seeing the other academy's
                           session is the point of sharing; it simply does not
                           pretend to be editable. */
                        <Button
                          key={s.id}
                          variant="ghost"
                          size="sm"
                          disabled={!academyViewOf(s, calendarViewer).isHost}
                          onClick={() => setEditLive(s)}
                          title={academyViewOf(s, calendarViewer).isHost
                            ? undefined
                            : `Shared by ${academyViewOf(s, calendarViewer).hostLabel}, only they can change it`}
                          className="w-full text-left rounded-md px-2 py-1 h-auto hover:brightness-125 disabled:cursor-default disabled:opacity-100 disabled:hover:brightness-100"
                          style={{ background: c.bg, border: `1px solid ${c.border}` }}>
                          <p className="truncate text-xs font-semibold leading-tight" style={{ color: c.color }}>
                            {fmtTime(s.scheduledStart, zoneOf(s.organizationSlug))} {s.title}
                          </p>
                        </Button>
                      )
                    })}
                    {/* Meetings booked from the Root portal. Violet, the same
                        colour that calendar uses, so somebody looking at both
                        screens is not asked to learn two vocabularies for one
                        hour. Labelled by who rather than by what: on a month
                        cell "Rahul Menon" says whether it can move and "Intro
                        call" does not. */}
                    {dayMeetings.map(mt => (
                      <div
                        key={mt.id}
                        title={`${mt.title}, with ${mt.attendees.map(a => a.name).join(', ')}, ${mt.durationMins} min, booked by ${mt.bookedByEmail}`}
                        className="w-full rounded-md px-2 py-1"
                        style={{ background: 'var(--k-violet-bg)', border: '1px solid var(--k-violet-line)' }}>
                        <p className="truncate text-xs font-semibold leading-tight" style={{ color: 'var(--k-violet)' }}>
                          {fmtTime(mt.startsAt, undefined)} {mt.attendees.map(a => a.name).join(', ') || mt.title}
                        </p>
                      </div>
                    ))}

                    {overflow > 0 && (
                      <button
                        type="button"
                        onClick={() => setDayPanel(day)}
                        className="w-full rounded-md px-2 py-1 text-left text-xs font-semibold transition-colors hover:bg-k-raise"
                        style={{ color: 'var(--k-mute)' }}>
                        +{overflow} more
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div></div>

      <AnimatePresence>
        {dayPanel && (
          <DaySessionsModal
            day={dayPanel}
            sessions={getSessionsForDay(dayPanel)}
            chipColor={chipColor}
            canEdit={s => academyViewOf(s, calendarViewer).isHost}
            onEdit={s => { setDayPanel(null); setEditLive(s) }}
            onAdd={() => { const d = dayPanel; setDayPanel(null); onSlotClick(d) }}
            onClose={() => setDayPanel(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editLive && (
          <EditLiveClassModal
            live={editLive}
            onClose={() => setEditLive(null)}
            onSuccess={() => setEditLive(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── All sessions on one day ─────────────────────────────
   A month cell can show three chips before it stops looking like a calendar,
   so this is where the rest live: every session for the day, in time order,
   each one editable. That last part is what was missing — "+N more" was plain
   text with no handler, so a seventh class on a day could not be opened at all.

   The list scrolls here rather than inside the cell, because a ~70px scroll
   region within a grid cell is awkward on a trackpad and worse on touch. It
   also has room for the time, instructor and status a chip has to truncate. */
function DaySessionsModal({
  day, sessions, chipColor, canEdit, onEdit, onAdd, onClose,
}: {
  day:       Date
  sessions:  LiveClass[]
  chipColor: (l: LiveClass) => { bg: string; color: string; border: string }
  /** Its own academy's: a guest's opens nothing, as its chip in the month. */
  canEdit:   (l: LiveClass) => boolean
  onEdit:    (l: LiveClass) => void
  onAdd:     () => void
  onClose:   () => void
}) {
  /* Escape closes, matching the other modals on this screen. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const heading = day.toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  })

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={onClose}
      className="k-sheet fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true"
      style={{ background: 'rgba(0,0,0,0.65)' }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        onClick={e => e.stopPropagation()}
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', maxHeight: '80vh' }}>

        <div className="flex items-start justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div className="min-w-0">
            <p className="text-sm font-bold text-k-ink">{heading}</p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--k-mute)' }}>
              {sessions.length} {sessions.length === 1 ? 'class' : 'classes'} scheduled
            </p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose}
            className="h-7 w-7 flex-shrink-0 rounded-lg"
            style={{ color: 'var(--k-mute)' }}>
            <X size={15} />
          </Button>
        </div>

        {/* The scroll lives here, so any number of classes stays reachable. */}
        <div className="flex-1 overflow-y-auto px-3 py-3">
          {sessions.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm" style={{ color: 'var(--k-mute)' }}>
              Nothing scheduled on this day.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {sessions.map(s => {
                const c = chipColor(s)
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      disabled={!canEdit(s)}
                      onClick={() => onEdit(s)}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-k-raise"
                      style={{ border: '1px solid var(--k-line)' }}>
                      <span className="w-14 flex-shrink-0 text-xs font-bold" style={{ color: c.color }}>
                        {fmtTime(s.scheduledStart, zoneOf(s.organizationSlug))}{foreignZoneTag(s.organizationSlug) && <span style={{ color: 'var(--k-amber)' }}> {foreignZoneTag(s.organizationSlug)}</span>}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-k-ink">{s.title}</span>
                        <span className="mt-0.5 block truncate text-xs" style={{ color: 'var(--k-mute)' }}>
                          {s.instructor?.name ?? 'No instructor'}
                          {s.course?.title ? ` · ${s.course.title}` : ''}
                          {` · ${s.durationMins} min`}
                        </span>
                      </span>
                      <span className="flex-shrink-0 rounded-md px-2 py-0.5 text-xs font-bold capitalize"
                        style={{ background: c.bg, color: c.color, border: `1px solid ${c.border}` }}>
                        {s.status}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="px-5 py-3" style={{ borderTop: '1px solid var(--k-line)' }}>
          <Button variant="ghost" size="sm" onClick={onAdd}
            className="w-full rounded-xl py-2 text-xs font-bold"
            style={{ background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }}>
            + Add a class on this day
          </Button>
        </div>
      </motion.div>
    </motion.div>
  )
}

/* ── Quick create modal ──────────────────────────────── */
/* Hybrid class (plan.md §12): this row and its twin are one session in two
   rooms — say so on both, so nobody edits one thinking it is the whole class. */
/* Students can come in person: a classroom class (isOnline false), or an online class with a place
   written on it — "online + offline", one class and one booking list (December 2026). */
const hasPlace   = (l: LiveClass) => (l as any).isOnline !== false && !!String((l as any).location ?? '').trim()
const isInPerson = (l: LiveClass) => (l as any).isOnline === false || hasPlace(l)

function HybridChip({ live }: { live: LiveClass }) {
  if (!live.hybridPairId && hasPlace(live)) return (
    <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold"
      style={{ background: 'var(--k-green-bg)', color: 'var(--k-green)', border: '1px solid var(--k-green-line)' }}
      title={`Online + offline — students join online or come to ${String((live as any).location)}. One class, one booking list.`}>
      <Building2 size={8} />Online + Offline
    </span>
  )
  if (!live.hybridPairId) return null
  return <PairChip live={live} />
}

/* Every loaded class by its hybridPairId — so a pair's chip can show both halves' seats. */
const PairsContext = React.createContext<Map<string, LiveClass[]>>(new Map())

function PairChip({ live }: { live: LiveClass }) {
  const pairs = React.useContext(PairsContext)
  const twin = (pairs.get(String(live.hybridPairId)) ?? []).find(x => x.id !== live.id)
  const other = live.isOnline === false ? 'online' : 'in person'
  /* Online + offline as two linked classes: one seat per student, in one of them — so the two
     booked counts are how many come online and how many come in person. */
  const online  = live.isOnline === false ? twin : live
  const offline = live.isOnline === false ? live : twin
  return (
    <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold"
      style={{ background: 'var(--k-green-bg)', color: 'var(--k-green)', border: '1px solid var(--k-green-line)' }}
      title={`Online + offline as two linked classes — this one is ${live.isOnline === false ? 'in person' : 'online'}, its twin runs ${other} at the same time. A student books one of them. Each class is edited on its own.`}>
      <Link2 size={8} />
      {online && offline
        ? <>Online {online.bookedCount} · Offline {offline.bookedCount}</>
        : <>Online + Offline</>}
    </span>
  )
}

function QuickCreateModal({ onClose, onSuccess, categoryProgram }: { onClose: () => void; onSuccess: () => void; categoryProgram?: string }) {
  const backdrop = useBackdropClose(onClose)
  const createMutation = useCreateLiveClass()
  const { data: coursesData,     isLoading: loadingCourses }     = useCourses({ per_page: 200, programs: 'exclude', ...(categoryProgram ? { program: categoryProgram } : {}) })
  /* Archived courses are not offered for a new class (2026-10-25): a class put on an old copy (the archived
     Bangalore duplicates) belongs to the wrong academy and shows the wrong time. */
  const courses     = (coursesData?.docs ?? []).filter(c => c.status !== 'archived')

  const [courseId,        setCourseId]        = useState(courses[0]?.id ?? '')
  /* Only the chosen course's programme teaches it — a Forex class offers Forex
     instructors, not the whole academy's staff. */
  const courseProgram = courses.find(c => c.id === courseId)?.program
  const instructorsQuery = useProgramInstructors(courseProgram)
  const { data: instructorsData, isLoading: loadingInstructors } = instructorsQuery
  const allInstructors = instructorsData?.docs ?? []
  const [title,           setTitle]           = useState('')
  const [start,           setStart]           = useState('')
  const [durationMins,    setDurationMins]    = useState(60)
  /* Google Meet is the house default, so the form opens on it.

     The seat count has to move with it. Seats are mode-dependent by an order
     of magnitude — an interactive LiveKit room is capped at LIVEKIT_MAX_SEATS
     by the meeting platform, while a Meet class opens at OPEN_SEATS_DEFAULT —
     and seatsFor() only refills the field when a mode is CLICKED. Leaving the
     old default here would open every new Meet session at 30 seats, silently,
     for anyone who never touched the type buttons. */
  const [sessionCapacity, setSessionCapacity] = useState<number | ''>(seatsFor(DEFAULT_TYPE, DEFAULT_PROVIDER))
  const [type,            setType]            = useState<LiveClassType>(DEFAULT_TYPE)
  /* Which in-app engine backs an internal class. Mux is a one-way broadcast
     that scales to hundreds; LiveKit is an interactive room capped at
     LIVEKIT_MAX_SEATS by the meeting platform. */
  const [provider,        setProvider]        = useState<'mux' | 'livekit'>(DEFAULT_PROVIDER)
  const chooseType = (t: LiveClassType) => {
    setType(t); setSessionCapacity(seatsFor(t, provider))
  }
  const chooseProvider = (p: 'mux' | 'livekit') => {
    setProvider(p); setSessionCapacity(seatsFor(type, p))
  }

  /* Only an interactive room is capped; broadcast and Google Meet are not. */
  const overCapacity =
    type === 'internal' && provider === 'livekit'
    && sessionCapacity !== '' && Number(sessionCapacity) > LIVEKIT_MAX_SEATS
  const [sectionId,       setSectionId]       = useState('')
  const [instructorId,    setInstructorId]    = useState('')
  const [language,        setLanguage]        = useState('English')
  const [error,           setError]           = useState<string | null>(null)

  /* Cross-academy sharing. The modal has no `me` of its own — the page's is a
     sibling scope — so it reads the caller here. Same pair the backend guard
     accepts (liveClass.controller.ts) and the same pair that may already lend
     an instructor to the other academy — a sub_admin manages one academy and
     may not author into another's timetable. */
  const { data: me } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  const canShareAcrossOrgs = isSuper || me?.role === 'admin'
  const activeOrgId = useOrgStore((st: { activeOrgId: string | null }) => st.activeOrgId)
  const [cohorts,  setCohorts]  = useState<GuestCohortInput[]>([])
  /* A course shared by both academies: this academy only (default), or both. */
  const [bothAcademies, setBothAcademies] = useState(false)
  const [overflow, setOverflow] = useState(0)

  const { data: outline } = useCourseOutline(courseId)
  const sections = outline?.sections ?? []

  /* THE HOST ACADEMY is the one the server will stamp on the class, and that
     is the org switcher when it is set — not the chosen course's academy. A
     super admin switched to Bangalore creating a class from a Dubai course
     gets a Bangalore class, so excluding Dubai from the guest list would be
     the wrong exclusion. Falls back to the course's academy when the switcher
     is off ("All Orgs"), which is what the server falls back to as well. */
  const hostOrgId = activeOrgId
    ?? (courses.find(c => c.id === courseId) as { organizationId?: string } | undefined)?.organizationId

  /* ONLY INSTRUCTORS THIS CLASS'S ACADEMY CAN ACTUALLY USE.
     A super admin's instructor list is unscoped — the Users endpoint returns
     both academies' staff when the caller has no academy of their own — while
     the class is stamped with whichever academy the org switcher is pointing
     at. So the dropdown offered every instructor in the organisation and the
     save answered 404 INSTRUCTOR_NOT_FOUND for half of them, naming nothing
     the admin could act on.

     This is #assertInstructorUsable's rule, client-side and in the same order:
     compare academies only when BOTH are known (a legacy account with no
     organizationId stays usable — tenancy rule 3b), and a LENT instructor is
     always usable, because being schedulable by the other academy is the whole
     point of lending them.

     It must sit AFTER hostOrgId is fully resolved, including the fallback to
     the selected course's academy above — that fallback is what makes the
     filter mean anything while the switcher is on "All Orgs", which is the
     persisted default. */
  const instructors = allInstructors.filter(i => {
    if (!hostOrgId || !i.organizationId) return true
    if (String(i.organizationId) === String(hostOrgId)) return true
    return i.sharedAcrossOrgs === true
  })
  useDropInstructorOutside(instructorsQuery.isSuccess ? instructors : undefined, instructorId, setInstructorId)

  const handleCourseChange = (id: string) => { setCourseId(id); setSectionId(''); setBothAcademies(false) }
  const courseShared = !!(courses.find(c => c.id === courseId) as { sharedAcademies?: boolean } | undefined)?.sharedAcademies

  const base   = 'w-full rounded-xl px-3 py-2 text-sm text-k-ink outline-none placeholder:text-k-mute'
  const iStyle = { background: 'var(--k-card)', border: '1px solid var(--k-line)' } as const

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    /* An empty "Add an academy" row reaches zod as organizationId: '' and comes
       back as "String must contain at least 1 character(s)" with the field path
       stripped — a sentence about a string, for a problem about an academy. */
    if (canShareAcrossOrgs) {
      const problem = cohortsProblem(cohorts, !!sectionId)
      if (problem) { setError(problem); return }
    }
    try {
      await createMutation.mutateAsync({
        courseId,
        title:           title.trim(),
        scheduledStart:  datetimeLocalToISO(start),
        durationMins,
        sessionCapacity: sessionCapacity !== '' ? sessionCapacity : undefined,
        /* Only meaningful for an in-app class; the API defaults it to 'mux'. */
        ...(type === 'internal' ? { provider } : {}),
        type,
        sectionId:       sectionId || undefined,
        instructorId:    instructorId || undefined,
        language,
        /* Omitted entirely unless there is something to send. The server
           refuses a NON-EMPTY list from anyone who is not a super admin, so
           an empty array would be harmless — but sending nothing keeps an
           ordinary class on the exact request shape it had before. */
        ...(canShareAcrossOrgs && cohorts.length
          ? { guestCohorts: cohorts, overflowSeats: overflow }
          : {}),
        ...(canShareAcrossOrgs && courseShared && bothAcademies && !cohorts.length ? { bothAcademies: true } : {}),
      })
      onSuccess()
    } catch (err: any) {
      /* details FIRST. validate() always fills `message` with the generic
         'Request validation failed', and ?? only falls through on null — so
         the field-level reason was unreachable and every rejected field read
         as the same unhelpful sentence. */
      const e = err?.response?.data?.error
      setError(e?.details?.[0]?.message ?? e?.message ?? 'Could not create session.')
    }
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="k-sheet fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      style={{ background: 'rgba(0,0,0,0.65)' }}
      {...backdrop}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl p-6 shadow-2xl overflow-y-auto"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', maxHeight: '90vh' }}>

        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-k-ink" style={{ }}>
            New session
          </h2>
          <button onClick={onClose}
            className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-xl transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-mute)' }}>
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {/* Course */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Course</label>
            <DarkSelect
              value={courseId}
              onChange={handleCourseChange}
              options={courses.map(c => ({ value: c.id, label: c.title }))}
              placeholder="Select a course…"
              loading={loadingCourses}
              loadingText="Loading courses…"
            />
          </div>

          {/* Type */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Type</label>
            {/* In-app first: it is what the platform actually runs. Green is
                now its colour — Google Meet moves to amber, because two
                controls in one row must not read as the same signal. */}
            <div className="flex gap-2">
              <PillToggle active={type === 'internal'} onClick={() => chooseType('internal')} rgb={IN_APP_COLOR}>
                <Radio size={11} />In-app stream
              </PillToggle>
              <PillToggle active={type === 'external'} onClick={() => chooseType('external')} rgb={MEET_COLOR}>
                <Video size={11} />Google Meet
              </PillToggle>
            </div>
            {type === 'external' && (
              <p className="mt-1.5 flex items-center gap-1 text-xs" style={{ color: `color-mix(in srgb, ${MEET_COLOR} 70%, transparent)` }}>
                <span className="h-1.5 w-1.5 rounded-full inline-block" style={{ background: MEET_COLOR }} />
                Google Meet link will be auto-generated
              </p>
            )}

            {/* Engine picker — only meaningful for an in-app class. Broadcast
                scales to hundreds one-way; an interactive room lets students
                speak but the meeting platform caps it. */}
            {type === 'internal' && (
              <div className="mt-2">
                <div className="flex gap-2">
                  <PillToggle small active={provider === 'livekit'} onClick={() => chooseProvider('livekit')} rgb={ROOM_COLOR}>
                    Interactive room
                  </PillToggle>
                  <PillToggle small active={provider === 'mux'} onClick={() => chooseProvider('mux')} rgb={BROADCAST_COLOR}>
                    Broadcast
                  </PillToggle>
                </div>
                <p className="mt-1.5 text-xs" style={{ color: 'var(--k-mute)' }}>
                  {provider === 'mux'
                    ? 'One-way stream. Students watch; no seat limit.'
                    : `Two-way room — students can speak and share. Up to ${LIVEKIT_MAX_SEATS} seats.`}
                </p>
              </div>
            )}
          </div>

          {/* Title */}
          <input value={title} onChange={e => setTitle(e.target.value)} required minLength={3} maxLength={255}
            placeholder="Session title…"
            className={base} style={iStyle} />

          {/* Start + Duration + Max seats.
              Full-width start time below `sm` — same reason as the offline
              modal: a third of this modal at 375px cannot show a picked date
              and its time together. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-[13px] font-semibold"
                style={{ color: 'var(--k-ink2)' }}>Start time</label>
              <DarkDateTimePicker value={start} onChange={setStart} />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-semibold"
                style={{ color: 'var(--k-ink2)' }}>Duration (mins)</label>
              <input type="number" min={5} max={600} step={5} value={durationMins}
                onChange={e => setDurationMins(Number(e.target.value))}
                className={base} style={iStyle} />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-semibold"
                style={{ color: 'var(--k-ink2)' }}>Max seats</label>
              <input type="number" min={1} max={10000} step={1}
                value={sessionCapacity}
                onChange={e => setSessionCapacity(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder={String(seatsFor(type, provider))}
                className={base} style={iStyle} />
            </div>
          </div>

          {/* Caught here as well as server-side: the API refuses it either way,
              but an admin should learn the limit while choosing the number, not
              after submitting the form. */}
          {overCapacity && (
            <p className="-mt-1 flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--k-red)' }}>
              <span className="h-1.5 w-1.5 rounded-full inline-block" style={{ background: 'var(--k-red-fill)' }} />
              An interactive room holds {LIVEKIT_MAX_SEATS} seats. Reduce the count, or switch to Broadcast for a larger session.
            </p>
          )}

          {/* Module */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Module (optional)</label>
            <DarkSelect
              value={sectionId}
              onChange={setSectionId}
              options={sections.map(s => ({ value: s.id, label: s.title }))}
              placeholder="No specific module"
            />
          </div>

          {/* Instructor */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Instructor</label>
            <DarkSelect
              value={instructorId}
              onChange={setInstructorId}
              options={instructors.map(i => ({ value: i.id, label: i.name }))}
              placeholder={courseProgram && instructorsQuery.isSuccess && instructors.length === 0
                ? 'No instructors in this programme, default (current user)'
                : 'Default (current user)'}
              loading={loadingInstructors}
              loadingText="Loading…"
            />
          </div>

          {/* Language */}
          <div>
            <label className="mb-1 block text-[13px] font-semibold"
              style={{ color: 'var(--k-ink2)' }}>Language</label>
            <DarkSelect
              value={language}
              onChange={setLanguage}
              /* One list, from lib/languages — this dropdown and the filter on
                 the same page used to hold two different hardcoded sets. */
              options={CLASS_LANGUAGES.map(l => ({ value: l.value, label: withFlagAndNative(l) }))}
            />
          </div>

          {canShareAcrossOrgs && courseShared && !cohorts.length && (
            <AcademiesSwitch value={bothAcademies} onChange={setBothAcademies} />
          )}

          {canShareAcrossOrgs && !bothAcademies && (
            <GuestCohortsField
              value={cohorts}
              onChange={setCohorts}
              hostOrgId={hostOrgId}
              hostGated={!!sectionId}
              overflowSeats={overflow}
              onOverflowChange={setOverflow}
              /* A blank seat count is "not decided yet", not zero. Passing 0
                 made the panel shout that every floor over-allocates a room
                 the form would happily submit — the server defaults it. */
              sessionCapacity={sessionCapacity === '' ? OPEN_SEATS_DEFAULT : Number(sessionCapacity)}
            />
          )}

          {error && (
            <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--k-red)' }}>
              <AlertCircle size={11} />{error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-medium transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)' }}>
              Cancel
            </button>
            <button type="submit" disabled={createMutation.isPending}
              className="flex items-center gap-2 rounded-xl px-5 py-2 text-sm font-bold disabled:opacity-60"
              style={{ background: 'var(--k-blue)', color: '#fff' }}>
              {createMutation.isPending
                ? <><Spinner size={14} />Creating…</>
                : 'Create session'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  )
}

/* ── Grid calendar view ──────────────────────────────── */
function GridCalendarView({ items, onEditClick }: { items: LiveClass[]; onEditClick: (live: LiveClass) => void }) {
  const router = useRouter()
  const [editLive, setEditLive] = useState<LiveClass | null>(null)
  /* Resolved ONCE for the whole grid. The cards are rendered from a map, not
     from a component, so a hook per card would change hook order whenever the
     list length changes — academyViewOf() is the pure half for exactly this. */
  const viewer = useViewerAcademy()

  const sorted = useMemo(() =>
    [...items].sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime())
  , [items])

  const groups = useMemo(() => {
    const map = new Map<string, LiveClass[]>()
    for (const item of sorted) {
      const key = new Date(item.scheduledStart).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(item)
    }
    return Array.from(map.entries()).map(([label, list]) => ({ label, list }))
  }, [sorted])

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-20 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-3xl"
          style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
          <Video size={26} style={{ color: 'var(--k-link)' }} />
        </div>
        <p className="text-base font-bold text-k-ink">No sessions found</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {groups.map(({ label, list }) => (
        <div key={label}>
          {/* Month group header */}
          <div className="mb-4 flex items-center gap-3">
            <span className="text-xs font-bold" style={{ color: 'var(--k-link)' }}>{label}</span>
            <div className="h-px flex-1" style={{ background: 'var(--k-tint)' }} />
            <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>
              {list.length} {list.length === 1 ? 'session' : 'sessions'}
            </span>
          </div>

          {/* Session cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map(live => {
              const isLive      = live.status === 'live'
              const isScheduled = live.status === 'scheduled'
              const isEnded     = live.status === 'ended'
              const isCancelled = live.status === 'cancelled'
              const isInternal  = live.type === 'internal'
              const { isHost, mine, hostLabel } = academyViewOf(live, viewer)
              const fillPct     = live.sessionCapacity > 0 ? Math.min(100, (live.bookedCount / live.sessionCapacity) * 100) : 0
              const barColor    = seatBarColor(fillPct, mine)

              const accentColor  = isLive ? 'var(--k-red)' : isScheduled ? 'var(--k-link)' : 'var(--k-mute)'
              const cardBg       = isLive ? 'var(--k-red-bg)' : isScheduled ? 'var(--k-tint)' : 'var(--k-card)'
              const cardBorder   = isLive ? 'var(--k-red-line)' : isScheduled ? 'var(--k-blue-line)' : 'var(--k-line)'

              return (
                <motion.div
                  key={live.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: isCancelled ? 0.45 : 1, y: 0 }}
                  className="flex flex-col overflow-hidden rounded-2xl"
                  style={{ background: cardBg, border: `1px solid ${cardBorder}` }}>

                  {/* Top colour stripe */}
                  <div className="h-[3px] w-full" style={{ background: accentColor }} />

                  {/* Body */}
                  <div className="flex flex-1 flex-col gap-2.5 p-4">
                    {/* Badges */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isLive && (
                        <motion.span
                          animate={{ opacity: [1, 0.5, 1] }}
                          transition={{ duration: 1.4, repeat: Infinity }}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold text-white"
                          style={{ background: 'var(--k-red-fill)' }}>
                          <span className="h-1 w-1 rounded-full bg-white" />LIVE
                        </motion.span>
                      )}
                      {isScheduled && (
                        <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold"
                          style={{ background: 'var(--k-tint)', color: 'var(--k-link)' }}>
                          {fmtCountdown(live.scheduledStart)}
                        </span>
                      )}
                      {isEnded && (
                        <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold"
                          style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
                          Ended
                        </span>
                      )}
                      {isCancelled && (
                        <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold"
                          title={cancelledTitle(live)}
                          style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
                          Cancelled
                        </span>
                      )}
                      {isCancelled && live.cancelReason && (
                        <span className="max-w-[260px] truncate text-xs" title={cancelledTitle(live)} style={{ color: 'var(--k-mute)' }}>
                          {live.cancelReason}
                        </span>
                      )}
                      {(live as any).isOnline === false ? (
                        <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold"
                          style={{ background: 'var(--k-green-bg)', color: 'var(--k-green)' }}>
                          <Building2 size={8} />Offline
                        </span>
                      ) : (
                        <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold"
                          style={{
                            background: isInternal ? 'var(--k-tint)' : 'var(--k-tint)',
                            color:      isInternal ? 'var(--k-link)' : 'var(--k-link)',
                          }}>
                          {isInternal ? 'In-app' : 'External'}
                        </span>
                      )}
                      <HybridChip live={live} />
                      <SharedAcademiesChip live={live} />
                    </div>

                    {/* Title */}
                    <h3 className={`text-sm font-bold leading-snug text-k-ink ${isCancelled ? 'line-through opacity-40' : ''}`}>
                      {live.title}
                    </h3>

                    {/* Course */}
                    {live.course && (
                      <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--k-mute)' }}>
                        <BookOpen size={11} className="flex-shrink-0" style={{ color: 'var(--k-mute)' }} />
                        <span className="truncate">{typeof live.course === 'object' ? live.course.title : ''}</span>
                      </p>
                    )}
                    {/* Offline location */}
                    {isInPerson(live) && (live as any).location && (
                      <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--k-green)' }}>
                        <MapPin size={10} className="flex-shrink-0" />
                        <span className="truncate">{(live as any).location}{(live as any).room ? ` · ${(live as any).room}` : ''}</span>
                      </p>
                    )}
                    {/* Its HRMS meeting pod (2026-10-18). */}
                    {live.pod && <p className="text-xs"><PodBadge pod={live.pod} /></p>}

                    {/* Date · time · duration */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--k-mute)' }}>
                      <span className="flex items-center gap-1">
                        <Calendar size={10} />{fmtDate(live.scheduledStart, zoneOf(live.organizationSlug))}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock size={10} />{fmtTime(live.scheduledStart, zoneOf(live.organizationSlug))}{foreignZoneTag(live.organizationSlug) && <span style={{ color: 'var(--k-amber)' }}> {foreignZoneTag(live.organizationSlug)}</span>}
                      </span>
                      <span style={{ color: 'var(--k-mute)' }}>{fmtDuration(live.durationMins)}</span>
                    </div>

                    {/* Seats progress — on a shared class the viewer's OWN pool
                        leads and the room total follows, because "15 / 30" is a
                        true figure about a room their students may already be
                        locked out of. */}
                    <div className="space-y-1" title={seatBreakdown(live)}>
                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--k-mute)' }}>
                        <span>Seats</span>
                        {mine !== null
                          ? <span className="font-semibold" style={{ color: mine <= 0 ? 'var(--k-red)' : 'var(--k-ink2)' }}>
                              {mine} left for you
                            </span>
                          : <span>{live.bookedCount} / {live.sessionCapacity}</span>}
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: 'var(--k-raise)' }}>
                        <div className="h-full rounded-full transition-all" style={{ width: `${fillPct}%`, background: barColor }} />
                      </div>
                      {mine !== null && (
                        <p className="text-xs" style={{ color: 'var(--k-mute)' }}>
                          {live.bookedCount} / {live.sessionCapacity} in the room
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Footer actions */}
                  <div className="flex items-center justify-between px-4 py-2.5"
                    style={{ borderTop: '1px solid var(--k-line)' }}>
                    <div className="flex items-center gap-1">
                      <Link href={`/live-classes/${live.id}/attendance`}
                        className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-lg transition-colors hover:bg-k-raise"
                        style={{ color: 'var(--k-mute)' }} title="Attendance">
                        <UserCheck size={13} />
                      </Link>
                      {/* Owner only — see the note in the table row. */}
                      {isHost && isInternal && (isLive || isScheduled) && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => router.push(`/live-classes/${live.id}/monitor`)}
                          className="h-8 w-8 rounded-lg max-md:h-11 max-md:w-11"
                          style={{ color: isLive ? 'var(--k-red)' : 'var(--k-link)' }}
                          title={isLive ? 'Monitor' : 'Go Live'}>
                          {isLive ? <Radio size={13} /> : <PlayCircle size={13} />}
                        </Button>
                      )}
                      {isHost ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => setEditLive(live)}
                          className="h-8 w-8 rounded-lg max-md:h-11 max-md:w-11"
                          style={{ color: 'var(--k-mute)' }}
                          title="Edit">
                          <Pencil size={12} />
                        </Button>
                      ) : (
                        <GuestReadOnlyNote hostLabel={hostLabel} />
                      )}
                    </div>
                    {live.course && (
                      <Link
                        href={`/courses/${typeof live.course === 'object' ? live.course.id : live.courseId}/edit`}
                        className="flex items-center gap-0.5 text-xs font-semibold transition-opacity hover:opacity-70"
                        style={{ color: 'var(--k-mute)' }}>
                        Course <ChevronRight size={10} />
                      </Link>
                    )}
                  </div>
                </motion.div>
              )
            })}
          </div>
        </div>
      ))}

      <AnimatePresence>
        {editLive && (
          <EditLiveClassModal
            live={editLive}
            onClose={() => setEditLive(null)}
            onSuccess={() => setEditLive(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── Page ────────────────────────────────────────────── */
/* WHAT A NEW SESSION OPENS ON.

   In-app, because that is what this academy runs most of the time and the
   old default quietly made Google Meet the norm: the type buttons are two
   equal pills, so anyone who did not touch them got Meet.

   Seats have to move with it, and this is the trap the comment below the
   state warns about — seatsFor only refills the field when a mode is
   CLICKED, so a default type that disagrees with the default seat count is
   silently wrong for everyone who never touches the buttons. LiveKit is an
   interactive room capped at LIVEKIT_MAX_SEATS; opening it at
   OPEN_SEATS_DEFAULT would offer 500 seats in a room that holds 30. Both
   defaults and the rule that ties them now sit together, above the
   component, so the initialiser can use the same function the buttons do. */
const DEFAULT_TYPE: LiveClassType = 'internal'
const DEFAULT_PROVIDER: 'mux' | 'livekit' = 'livekit'

/* Seats follow the mode, because the sensible number differs by an order of
   magnitude. Refilled only when a mode is CLICKED — never on re-render — so a
   hand-typed count survives everything except deliberately switching mode. */
const seatsFor = (t: LiveClassType, p: 'mux' | 'livekit') =>
  t === 'internal' && p === 'livekit' ? LIVEKIT_MAX_SEATS : OPEN_SEATS_DEFAULT

export default function LiveClassesPage() {
  const router = useRouter()
  /* Every filter in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [activeFilter,   setActiveFilter]   = useQueryState<FilterKey>('status', 'all')
  const [typeFilter,     setTypeFilter]     = useQueryState<'all' | 'internal' | 'external'>('type', 'all')
  const [deliveryFilter, setDeliveryFilter] = useQueryState<'all' | 'online' | 'offline'>('delivery', 'all')
  const [courseFilter,      setCourseFilter]      = useQueryState('course', '')
  const [languageFilter,    setLanguageFilter]    = useQueryState('lang', '')
  const [instructorFilter,  setInstructorFilter]  = useQueryState('mentor', '')
  const [search,         setSearch]         = useQueryState('q', '', { history: 'replace' })
  /* A date window and a time-of-day window. Both read each class on its OWN
     academy's clock — the clock its row prints — so "4–7 PM" means the times
     you can see, whichever academy hosts the class. */
  const [dateFrom, setDateFrom] = useQueryState('from', '')   // YYYY-MM-DD
  const [dateTo,   setDateTo]   = useQueryState('to', '')
  const [timeFrom, setTimeFrom] = useQueryState('tfrom', '', { history: 'replace' })   // HH:mm
  const [timeTo,   setTimeTo]   = useQueryState('tto', '', { history: 'replace' })
  const rangeActive = !!(dateFrom || dateTo || timeFrom || timeTo)
  const [createOpen,         setCreateOpen]         = useState(false)
  const [offlineCreateOpen,  setOfflineCreateOpen]  = useState(false)
  /* The one dialog of each kind — see RowOpens. */
  const [editLive,           setEditLive]           = useState<LiveClass | null>(null)
  const [bookLive,           setBookLive]           = useState<LiveClass | null>(null)
  const [backupLive,         setBackupLive]         = useState<LiveClass | null>(null)
  const [view,               setView]               = useQueryState<'table' | 'week' | 'day' | 'month' | 'grid'>('view', 'table')

  const { data: me } = useCurrentUser()
  const isInstructor = me?.role === 'instructor'

  /* Time booked with this person from the Root portal — a staff catch-up, one
     student, an outside client. Not classes, but the same hours: a calendar
     showing only classes would say they were free when they are not. */
  const { data: myMeetings = [] } = useMyMeetings(me?.id)

  /* THE DATES THIS SCREEN SHOWS, asked of the server (lib/api/liveClasses.ts
     useAllLiveClasses). The month view: its 6-week grid, from the same `date`
     address-bar key CalendarView reads. The table and grid: the date filter
     when one is set, otherwise the last 14 days and the next 45. Every
     midnight-based, so the key holds steady all day. */
  const [monthKey] = useQueryState('date', '')
  /* The week / day calendar's day (WeekCalendarView): the week around it. */
  const [calendarDay] = useQueryState('day', '')
  const today = dayFromToday(0).getTime()
  const classWindow = useMemo(() => {
    const ymd = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y!, m! - 1, d!) }
    const plus = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
    if (view === 'week' || view === 'day') return weekWindow(calendarDay)
    if (view === 'month') {
      const mm = /^(\d{4})-(\d{2})-\d{2}$/.exec(monthKey)
      const first = mm ? new Date(Number(mm[1]), Number(mm[2]) - 1, 1) : dayFromToday(0)
      if (!mm) first.setDate(1)
      return gridClassWindow(plus(first, -first.getDay()))
    }
    const okKey = (k: string) => /^\d{4}-\d{2}-\d{2}$/.test(k)
    if (okKey(dateFrom) || okKey(dateTo)) {
      /* A day of slack each side: the filter reads each class on its own
         academy's clock, which can sit either side of this browser's. */
      const from = okKey(dateFrom) ? plus(ymd(dateFrom), -1) : plus(ymd(dateTo), -60)
      const to   = okKey(dateTo)   ? plus(ymd(dateTo), 2)    : plus(ymd(dateFrom), 61)
      return { from: from.toISOString(), to: to.toISOString() }
    }
    return defaultClassWindow()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, monthKey, calendarDay, dateFrom, dateTo, today])
  const statsWindow = useMemo(() => defaultClassWindow(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [today])

  const { data: rawItems = [], isLoading, isError, refetch } = useAllLiveClasses(activeFilter, classWindow)
  /* Courses only: programmes' hidden "Program: …" courses are left out of the filter, as on the Courses page. */
  const { data: coursesData } = useCourses({ per_page: 200, programs: 'exclude' })
  const courses = coursesData?.docs ?? []
  /* Pre-fetch instructors so they're in TanStack cache before the modal mounts */
  const { data: instructorsData } = useUsers('instructor', { per_page: 200 })
  const instructors = instructorsData?.docs ?? []

  /* For stats bar: every status, the last 14 days and the next 45 — the same
     query (and cache entry) as the table's when no filter is set. */
  const { data: allItems = [] } = useAllLiveClasses('all', statsWindow)
  /* Both halves of each online + offline pair, for the chip's online/offline seat counts. */
  const pairsById = useMemo(() => {
    const m = new Map<string, LiveClass[]>()
    for (const l of [...rawItems, ...allItems]) {
      if (!l.hybridPairId) continue
      const k = String(l.hybridPairId), list = m.get(k) ?? []
      if (!list.some(x => x.id === l.id)) list.push(l)
      m.set(k, list)
    }
    return m
  }, [rawItems, allItems])

  /* Each class's start as "YYYY-MM-DDTHH:mm" on its academy's clock. Worked out
     once per load, and only while a date or time filter is set — not on every
     keystroke in the search box. */
  const localStart = useMemo(() => {
    const m = new Map<string, string>()
    if (rangeActive) for (const l of rawItems) m.set(l.id, isoToDatetimeLocal(l.scheduledStart, zoneOf(l.organizationSlug)))
    return m
  }, [rawItems, rangeActive])

  /* Apply type + course + search + instructor + delivery + date/time filters client-side */
  const items = useMemo(() => {
    let list = rawItems
    if (typeFilter !== 'all') list = list.filter(l => l.type === typeFilter)
    if (deliveryFilter === 'online')  list = list.filter(l => (l as any).isOnline !== false)
    if (deliveryFilter === 'offline') list = list.filter(isInPerson)
    if (courseFilter) {
      /* A SHARED CLASS BELONGS TO BOTH COURSES.
         `course` is the HOST academy's, and a guest academy reaches the class
         through its OWN course named in guestCohorts[].courseId. Matching only
         the host's meant a Bangalore admin filtering by their own course lost
         the very class that course is the door to — the filter hid the feature.
         The course dropdown lists the caller's own courses, so without the
         second clause no cohort course could ever be selected usefully. */
      list = list.filter(l => {
        const cId = typeof l.course === 'object' ? l.course?.id : l.courseId
        if (cId === courseFilter) return true
        return (l.guestCohorts ?? []).some(c => String(c.courseId) === courseFilter)
      })
    }
    if (languageFilter) list = list.filter(l => (l as any).language === languageFilter)
    if (instructorFilter) {
      list = list.filter(l => {
        const instrId = typeof l.instructor === 'object' ? (l.instructor as any)?.id : l.instructorId
        return instrId === instructorFilter
      })
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter(l =>
        l.title.toLowerCase().includes(q) ||
        (typeof l.course === 'object' && l.course?.title?.toLowerCase().includes(q))
      )
    }
    if (isInstructor && me?.id) {
      list = list.filter(l => {
        const instrId = typeof l.instructor === 'object' ? l.instructor?.id : l.instructorId
        return instrId === me.id
      })
    }
    if (rangeActive) {
      list = list.filter(l => {
        const local = localStart.get(l.id) ?? ''
        const day = local.slice(0, 10), hm = local.slice(11, 16)
        if (dateFrom && day < dateFrom) return false
        if (dateTo   && day > dateTo)   return false
        /* By START time. A window that runs past midnight (10 PM – 2 AM) wraps
           rather than matching nothing. */
        if (timeFrom && timeTo && timeFrom > timeTo) return hm >= timeFrom || hm <= timeTo
        if (timeFrom && hm < timeFrom) return false
        if (timeTo   && hm > timeTo)   return false
        return true
      })
    }
    return list
  }, [rawItems, typeFilter, deliveryFilter, courseFilter, languageFilter, instructorFilter, search, isInstructor, me?.id,
      rangeActive, localStart, dateFrom, dateTo, timeFrom, timeTo])

  /* Offline stats for the dashboard panel */
  const offlineStats = useMemo(() => {
    const offline = allItems.filter(isInPerson)
    const todayStr = new Date().toDateString()
    const upcoming = offline.filter(l => l.status === 'scheduled' && new Date(l.scheduledStart).toDateString() !== todayStr && new Date(l.scheduledStart) > new Date())
    const todayClasses = offline.filter(l => new Date(l.scheduledStart).toDateString() === todayStr)
    const totalSeats = offline.filter(l => l.status === 'scheduled').reduce((s, l) => s + Math.max(0, l.sessionCapacity - l.bookedCount), 0)
    return { total: offline.length, today: todayClasses.length, upcoming: upcoming.length, availableSeats: totalSeats }
  }, [allItems])

  /* The table's own order: today and what is ahead, soonest first, then the past, newest first — or, with dates
     chosen, simply as they run. A heading sorts it otherwise. */
  const tableRows = useMemo(() => {
    const at = (l: LiveClass) => new Date(l.scheduledStart).getTime()
    const up = [...items].sort((a, b) => at(a) - at(b))
    return dateFrom || dateTo ? up : [...up.filter(l => at(l) >= today), ...up.filter(l => at(l) < today).reverse()]
  }, [items, dateFrom, dateTo, today])

  const liveNowCount = allItems.filter(l => l.status === 'live').length

  /* Open the quick-create modal pre-filled with a date when user clicks an empty calendar slot */
  const handleCalendarSlotClick = (_date: Date) => {
    setCreateOpen(true)
  }

  /* Countdowns, Join and Backup depend on the clock, not only on the 15 s refresh, which draws nothing when nothing changed. */
  const [minute, setMinute] = useState(0)
  useEffect(() => { const t = setInterval(() => setMinute(m => m + 1), 60_000); return () => clearInterval(t) }, [])
  const rowOpens = useMemo<RowOpens>(() => ({ edit: setEditLive, book: setBookLive, backup: setBackupLive }), [])
  const columns = useMemo(() => classColumns(!isInstructor, rowOpens), [isInstructor, minute, rowOpens])
  const viewer = useViewerAcademy()
  const openRow = (l: LiveClass) => (academyViewOf(l, viewer).isHost ? setEditLive(l) : router.push(`/live-classes/${l.id}/attendance`))
  const phone = useIsMobile(640)
  const filtersOn = [courseFilter, instructorFilter, typeFilter !== 'all', languageFilter, deliveryFilter !== 'all', dateFrom || dateTo, timeFrom || timeTo].filter(Boolean).length
  const delivery = <KSegment label="Delivery" value={deliveryFilter} onChange={setDeliveryFilter} options={[['all', 'All sessions'], ['online', 'Online'], ['offline', 'In person']]} />
  const stats = [
    { label: 'Live now', value: liveNowCount },
    { label: 'Scheduled today', value: allItems.filter(l => l.status === 'scheduled' && new Date(l.scheduledStart).toDateString() === new Date().toDateString()).length },
    { label: 'Watching now', value: allItems.filter(l => l.status === 'live').reduce((n, l) => n + (l.viewerCount ?? 0), 0) },
    { label: 'Total sessions', value: allItems.length },
  ]

  return (
    <PairsContext.Provider value={pairsById}>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title={isInstructor ? 'My live classes' : 'Live classes'} note={isInstructor ? 'Your scheduled sessions.' : 'All sessions across every course.'}><span className="flex flex-wrap items-center gap-2.5 max-sm:w-full">
        {/* Import a weekly timetable (.xlsx) — admin-side roles only */}
        <span className="contents max-sm:hidden">
          {!isInstructor && <LinkButton href="/live-classes/import" icon={<FileSpreadsheet size={16} />}>Import timetable</LinkButton>}
          <KButton icon={<Building2 size={16} />} onClick={() => setOfflineCreateOpen(true)}>Offline class</KButton>
        </span>
        <KButton tone="main" icon={<Plus size={16} />} onClick={() => setCreateOpen(true)} className="max-sm:flex-1">New session</KButton>
        {/* A phone has room for one button: the other ways to add a class are in the menu beside it. */}
        <span className="sm:hidden"><KMenu label="More ways to add classes" items={[
          { label: 'Offline class', icon: <Building2 size={16} />, onSelect: () => setOfflineCreateOpen(true) },
          !isInstructor && { label: 'Import timetable', icon: <FileSpreadsheet size={16} />, onSelect: () => router.push('/live-classes/import') },
        ]} /></span>
      </span></KPageHeader>

      <div className="flex flex-wrap items-center gap-2.5">
        <KSegment label="View" value={view} onChange={setView} options={[['table', phone ? 'List' : 'Table'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['grid', 'Cards']]} />
        <span className="contents max-sm:hidden">{delivery}{liveNowCount > 0 && <KStatus tone="red">{liveNowCount} live now</KStatus>}</span>
        {deliveryFilter !== 'all' && <span className="text-[13px] text-k-mute max-sm:hidden">{deliveryFilter === 'online' ? 'Sessions students join online (online + offline included)' : 'Sessions students can attend in person (online + offline included)'}</span>}
      </div>

      {/* In person has its own numbers. */}
      <StatTiles items={deliveryFilter !== 'offline' ? stats : [
        { label: 'Total sessions', value: offlineStats.total }, { label: "Today's classes", value: offlineStats.today },
        { label: 'Upcoming sessions', value: offlineStats.upcoming }, { label: 'Available seats', value: offlineStats.availableSeats },
      ]} />

      <KTabs label="Status" value={activeFilter} onChange={setActiveFilter} tabs={FILTERS.map(f => [f.key, f.key === 'live' && liveNowCount > 0 ? `${f.label} (${liveNowCount})` : f.label] as [FilterKey, string])} />

      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search sessions or courses" value={search} onChange={setSearch} className="max-sm:flex-1 sm:w-64" />
        <KFilters on={filtersOn} onClear={() => setQueryParams({ course: null, mentor: null, type: null, lang: null, delivery: null, from: null, to: null, tfrom: null, tto: null })}>
        {phone && delivery}
        {courses.length > 0 && <KSelect aria-label="Course" value={courseFilter} onChange={e => setCourseFilter(e.target.value)} className="w-auto max-w-[210px]"><option value="">All courses</option>{courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</KSelect>}
        {instructors.length > 0 && !isInstructor && <KSelect aria-label="Instructor" value={instructorFilter} onChange={e => setInstructorFilter(e.target.value)} className="w-auto max-w-[210px]"><option value="">All instructors</option>{instructors.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</KSelect>}
        <KSelect aria-label="Type" value={typeFilter} onChange={e => setTypeFilter(e.target.value as typeof typeFilter)} className="w-auto"><option value="all">All types</option><option value="internal">In-app</option><option value="external">External</option></KSelect>
        {/* Shared with course creation via lib/languages so the two can never drift. */}
        <KSelect aria-label="Language" value={languageFilter} onChange={e => setLanguageFilter(e.target.value)} className="w-auto"><option value="">All languages</option>{CLASS_LANGUAGES.map(l => <option key={l.value} value={l.value}>{l.flag} {l.label}</option>)}</KSelect>
      <div className="flex basis-full flex-wrap items-center gap-2.5">
        {([['Today', 0, 0], ['Tomorrow', 1, 1], ['Next 7 days', 0, 6]] as const).map(([label, a, b]) => {
          const from = dayKeyFromToday(a), to = dayKeyFromToday(b), on = dateFrom === from && dateTo === to
          return <KButton key={label} aria-pressed={on} onClick={() => setQueryParams({ from: on ? null : from, to: on ? null : to })} className={on ? 'border-k-link bg-k-tint text-k-link hover:bg-k-tint' : undefined}>{label}</KButton>
        })}
        <span className="flex items-center gap-2 max-sm:w-full">
          <KInput type="date" aria-label="From date" value={dateFrom} max={dateTo || undefined} onChange={e => setDateFrom(e.target.value)} className="sm:w-[145px]" />
          <span className="text-k-mute">to</span>
          <KInput type="date" aria-label="To date" value={dateTo} min={dateFrom || undefined} onChange={e => setDateTo(e.target.value)} className="sm:w-[145px]" />
        </span>
        <span className="flex items-center gap-2 max-sm:w-full">
          <span className="text-k-mute">Starts</span>
          <KInput type="time" aria-label="Starting from" value={timeFrom} onChange={e => setTimeFrom(e.target.value)} className="sm:w-[120px]" />
          <span className="text-k-mute">to</span>
          <KInput type="time" aria-label="Starting until" value={timeTo} onChange={e => setTimeTo(e.target.value)} className="sm:w-[120px]" />
        </span>
        {rangeActive && <KButton tone="quiet" onClick={() => setQueryParams({ from: null, to: null, tfrom: null, tto: null })}>Clear</KButton>}
      </div>
        </KFilters>
      </div>

      {/* Week / day calendar — classes with the meetings and time off beside them (2026-11-18) */}
      {(view === 'week' || view === 'day') && (
        <WeekCalendarView items={items} mode={view} onMode={setView}
          mentorFilter={instructorFilter} search={search} me={me} />
      )}

      {/* Monthly calendar view */}
      {view === 'month' && (
        <CalendarView items={items} meetings={myMeetings} onSlotClick={handleCalendarSlotClick} />
      )}

      {/* Grid calendar view */}
      {view === 'grid' && (
        <GridCalendarView items={items} onEditClick={() => {}} />
      )}

      {/* Table view */}
      {view === 'table' && (
        <DataGrid id="live-classes" label="Live classes" rows={tableRows} columns={columns} rowId={l => l.id} exportName="live-classes"
          onOpen={openRow} phoneGroup={dayHeading} phoneCard={l => <ClassCard live={l} opens={rowOpens} showInstructor={!isInstructor} onOpen={openRow} />}
          loading={isLoading} error={isError && !rawItems.length ? "Couldn't load live classes." : undefined} onRetry={() => void refetch()}
          empty={<KEmpty icon={<Video size={26} />} title="No sessions found" body={rangeActive
            ? 'Nothing in this date or time range. Widen it or press Clear.'
            : { all: 'Create a live class inside any course to get started.', live: 'No streams are live right now.', scheduled: 'No upcoming sessions scheduled.', ended: 'No ended sessions yet.', cancelled: 'No cancelled sessions.' }[activeFilter]} />} />
      )}

      {/* Quick create modal (online) */}
      <AnimatePresence>
        {createOpen && (
          <QuickCreateModal
            onClose={() => setCreateOpen(false)}
            onSuccess={() => setCreateOpen(false)}
            categoryProgram={categoryScopeOf(me)}
          />
        )}
      </AnimatePresence>

      {/* Offline class create modal */}
      <AnimatePresence>
        {offlineCreateOpen && (
          <CreateOfflineClassModal
            onClose={() => setOfflineCreateOpen(false)}
            onSuccess={() => setOfflineCreateOpen(false)}
            categoryProgram={categoryScopeOf(me)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {editLive && <EditLiveClassModal key={`edit-${editLive.id}`} live={editLive} onClose={() => setEditLive(null)} onSuccess={() => setEditLive(null)} />}
        {bookLive && <BookForStudentModal key={`book-${bookLive.id}`} live={bookLive} onClose={() => setBookLive(null)} onSuccess={() => setBookLive(null)} />}
        {backupLive && <BackupLinkModal key={backupLive.id} live={backupLive} onClose={() => setBackupLive(null)} />}
      </AnimatePresence>
    </div>
    </PairsContext.Provider>
  )
}
