'use client'

import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, CircleSlash, Plus, Users, X } from 'lucide-react'
import { PodBadge } from '@/components/live-classes/PodBadge'
import Spinner from '@/components/ui/Spinner'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useMentorCalendar, useBookMeeting, useCancelMeeting, useMentorClass, useRemoveTimeOff, useStaffMeetingReach, wallInZone, timeOffLabel, refusal, type CalendarMentor, type MentorClass, type MentorMeeting, type MentorTimeOff } from '@/lib/api/mentorCalendar'
import { StaffMeetingDialog } from '@/components/live-classes/StaffMeetingDialog'
import { TimeOffDialog } from '@/components/live-classes/TimeOffDialog'
import { isProgramCourse } from '@/lib/api/courses'
import { useMeetingDetail } from '@/lib/api/meetings'
import { useCsMentor } from '@/lib/api/csMeetings'
import Link from 'next/link'
import { KFilters, KButton, KDialog, KEmpty, KField, KIconButton, KInput, KNotice, KPageHeader, KSearch, KSelect, KStatus, ask, type KTone } from '@/components/kit'

/* Mentor Calendar (CS Portal's user, 2026-10-08): every mentor's week — the hours they set as free,
   their classes and the sessions booked with them — for instructors as well as admins, and a session booked
   with any mentor from here. The LMS checks clashes and sends the emails, as from the portals; an instructor
   cancels only what they booked. Sessions can be searched by title (a booked session by who is on it too) and
   classes narrowed to a course and its module (2026-10-09); booked sessions have no course, so they stay.
   Time off (2026-10-23): a mentor marks when they're not available — an admin for any mentor — and it shows on every
   portal's calendar; nothing is booked inside it. */

const DAY_MS = 864e5
/** Midnight at the start of this date. The calendar shows seven days from today (the user, 2026-11-12: "show from the day
 *  today"), not a Monday-to-Sunday week; the arrows step seven days at a time, back as well as forward. */
const dayStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
const pad2 = (n: number) => String(n).padStart(2, '0')
/** A local date as YYYY-MM-DD — the first day on show, as the address bar keeps it. */
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

export default function MentorCalendarPage() {
  const { data: me } = useCurrentUser()
  const myEmail = String((me as any)?.email ?? '').toLowerCase()
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared.
     The first day on show is kept as YYYY-MM-DD (an older link's Monday still opens there); none = from today. */
  const [week, setWeek] = useQueryState('week', '')
  const start = useMemo(() => {
    const s = /^\d{4}-\d{2}-\d{2}$/.test(week) ? dayStart(new Date(`${week}T00:00:00`)) : null
    return s && Number.isFinite(s.getTime()) ? s : dayStart(new Date())
  }, [week])
  const fromToday = ymd(start) === ymd(new Date())
  /** Seven days back (-1) or forward (+1) from the first day on show; 0 = back to today. */
  const step = (n: number) => {
    if (n === 0) return setWeek('')
    const s = new Date(start); s.setDate(s.getDate() + n * 7)
    setWeek(ymd(s) === ymd(new Date()) ? '' : ymd(s))
  }
  const [onlyMe, setOnlyMe] = useQueryState('mine', false)
  const [query, setQuery] = useQueryState('mq', '', { history: 'replace' })   // a mentor's name or email
  const [booking, setBooking] = useState<CalendarMentor | null>(null)
  const [infoFor, setInfoFor] = useState<{ c: MentorClass; mentor: string } | null>(null)   // the class whose Info is open
  const [meetingFor, setMeetingFor] = useState<{ v: MentorMeeting; mentor: string } | null>(null)   // the booked session that is open
  const [offFor, setOffFor] = useState<CalendarMentor | null>(null)   // marking this mentor not available
  /* A staff meeting with several mentors in it (2026-11-14) — an admin with anyone, a Chief Mentor (the CS Portal says)
     with their team. */
  const staffReach = useStaffMeetingReach()
  const [staffOpen, setStaffOpen] = useState(false)
  const [find, setFind] = useQueryState('q', '', { history: 'replace' })          // a session's title, its course or module, or who a booked one is with
  const [course] = useQueryState('course', '')      // courseId
  const [mod, setMod] = useQueryState('module', '')      // moduleId, within the course
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + i * DAY_MS)), [start])
  const { data, isLoading, error } = useMentorCalendar(new Date(start.getTime() - DAY_MS).toISOString(), new Date(start.getTime() + 8 * DAY_MS).toISOString())
  const cancel = useCancelMeeting()
  const removeOff = useRemoveTimeOff()
  const tz = data?.timezone || 'Asia/Dubai'
  const isAdmin = !!me && (me as any)?.role !== 'instructor'
  /* Their own, or — an admin — anyone's. */
  const mayMark = (m: CalendarMentor) => isAdmin || m.email.toLowerCase() === myEmail
  /** The part of a time off that falls on this academy day, as the calendar shows it. */
  const offOnDay = (t: MentorTimeOff, key: string) => {
    const dayFrom = wallInZone(key, '00:00', tz).getTime(), dayTo = dayFrom + DAY_MS
    const a = Math.max(new Date(t.startsAt).getTime(), dayFrom), b = Math.min(new Date(t.endsAt).getTime(), dayTo)
    if (b <= a) return null
    return a === dayFrom && b === dayTo ? 'All day' : `${at(new Date(a).toISOString())}–${b === dayTo ? '24:00' : at(new Date(b).toISOString())}`
  }
  const dayKey = (d: Date | string) => new Date(d).toLocaleDateString('en-CA', { timeZone: tz })
  const at = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })

  const mentors = useMemo(() => {
    const all = data?.mentors ?? []
    const mine = all.filter(m => m.email.toLowerCase() === myEmail)
    if (onlyMe) return mine
    const q = query.trim().toLowerCase()
    const rest = all.filter(m => m.email.toLowerCase() !== myEmail && (!q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)))
    return [...mine, ...rest]
  }, [data, myEmail, onlyMe, query])

  // The courses and modules of this week's classes, for the two filters. Programmes' hidden courses are left out.
  const { courses, modules } = useMemo(() => {
    const cs = new Map<string, string>(), ms = new Map<string, string>()
    for (const m of data?.mentors ?? []) for (const c of m.classes) {
      if (c.courseId && !isProgramCourse(c.course)) cs.set(c.courseId, c.course || 'Course')
      if (c.courseId === course && c.moduleId) ms.set(c.moduleId, c.module || 'Module')
    }
    const sorted = (m: Map<string, string>) => [...m].sort((a, b) => a[1].localeCompare(b[1]))
    return { courses: sorted(cs), modules: sorted(ms) }
  }, [data, course])
  const needle = find.trim().toLowerCase()
  const filtering = !!(needle || course)
  const has = (...vs: (string | null | undefined)[]) => vs.some(v => String(v ?? '').toLowerCase().includes(needle))
  const classShown = (c: CalendarMentor['classes'][number]) =>
    (!course || c.courseId === course) && (!mod || c.moduleId === mod) && (!needle || (c.mine && has(c.title, c.course, c.module)))
  // Booked sessions belong to no course: the course and module leave them be, the search does not.
  const meetingShown = (v: CalendarMentor['meetings'][number]) => !needle || has(v.title, ...v.attendeeNames)
  const shownMentors = filtering
    ? mentors.filter(m => m.classes.some(c => c.status !== 'cancelled' && classShown(c)) || m.meetings.some(meetingShown))
    : mentors

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Mentor calendar" note={`Every mentor's free hours, classes, booked sessions and time off. Times are ${tz.replace('_', ' ')}.`}>
        {staffReach.data?.may && <KButton tone="main" icon={<Users size={16} />} onClick={() => setStaffOpen(true)} data-testid="staff-meeting-button">Staff meeting</KButton>}
      </KPageHeader>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="flex items-center gap-1.5">
          <KIconButton label="Previous 7 days" onClick={() => step(-1)}><ChevronLeft size={16} /></KIconButton>
          <KButton title="Back to today" icon={<CalendarDays size={16} />} onClick={() => step(0)}>{fromToday ? 'From today' : days[0].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</KButton>
          <KIconButton label="Next 7 days" onClick={() => step(1)}><ChevronRight size={16} /></KIconButton>
        </span>
        <KButton aria-pressed={onlyMe} onClick={() => setOnlyMe(v => !v)} className={onlyMe ? 'border-k-link bg-k-tint text-k-link hover:bg-k-tint' : undefined}>Only me</KButton>
        {!onlyMe && <KSearch label="Find a mentor" value={query} onChange={setQuery} className="w-full sm:w-52" />}
        <KSearch label="Search sessions: title, course, module, person" value={find} onChange={setFind} className="w-full sm:w-80" />
        <KFilters on={[course, mod].filter(Boolean).length} onClear={() => setQueryParams({ course: null, module: null })}>
        <KSelect aria-label="Course" value={course} onChange={e => setQueryParams({ course: e.target.value, module: null })} className="w-auto max-w-[210px]">
          <option value="">All courses</option>
          {courses.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </KSelect>
        <KSelect aria-label="Module" value={mod} onChange={e => setMod(e.target.value)} disabled={!course || !modules.length} className="w-auto max-w-[210px]">
          <option value="">{course && !modules.length ? 'No modules' : 'All modules'}</option>
          {modules.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </KSelect>
        </KFilters>
        {filtering && <KButton tone="quiet" onClick={() => setQueryParams({ q: null, course: null, module: null })}>Clear</KButton>}
      </div>

      {isLoading && <div className="flex justify-center py-12"><Spinner /></div>}
      {error && <KNotice tone="red">{(error as Error).message || 'The calendar did not load'}</KNotice>}

      {shownMentors.map(m => (
        <div key={m.id} className="rounded-[14px] border border-k-line bg-k-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">{m.name}{m.email.toLowerCase() === myEmail && <span className="ml-2 text-[13px] text-k-link">you</span>}{m.shared && <span className="ml-2 text-[13px] text-k-mute">lent</span>}</h2>
            <div className="flex flex-wrap gap-2">
              {mayMark(m) && <KButton small icon={<CircleSlash size={14} />} onClick={() => setOffFor(m)} className="max-md:min-h-11">Not available</KButton>}
              <KButton small icon={<Plus size={14} />} onClick={() => setBooking(m)} className="max-md:min-h-11">Book a session</KButton>
            </div>
          </div>
          <div className="grid gap-2 md:grid-cols-7">
            {days.map(d => {
              const key = dayKey(d)
              const slots = m.slots.filter(s => s.dayOfWeek === d.getDay())
              // Cancelled ones too, marked (2026-10-17): a day emptied by cancellations says so rather than looking free.
              const classes = m.classes.filter(c => dayKey(c.startsAt) === key && classShown(c))
              const meetings = m.meetings.filter(v => dayKey(v.startsAt) === key && meetingShown(v))
              const offs = (m.timeOff ?? []).map(t => ({ t, when: offOnDay(t, key) })).filter(x => x.when)
              return (
                <div key={key} className="min-h-[72px] min-w-0 break-words rounded-[10px] border border-k-line bg-k-page p-2 text-xs">
                  <p className="mb-1 font-semibold text-k-ink2">{d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</p>
                  {offs.map(({ t, when }) => (
                    <p key={t.id} className="mb-1 flex items-start justify-between gap-1 rounded bg-k-amber-bg px-1 text-k-amber"
                      title={`Not available ${timeOffLabel(t, tz)}${t.reason ? `, ${t.reason}` : ''}${t.createdByName ? ` (marked by ${t.createdByName})` : ''}`}>
                      <span className="min-w-0">{when} Not available{t.reason ? <span className="block">{t.reason}</span> : null}</span>
                      {mayMark(m) && (
                        <button type="button" disabled={removeOff.isPending} aria-label="Take this time off away"
                          onClick={async () => { if (await ask(`Take away "${timeOffLabel(t, tz)}"? ${m.name} can be booked then again.`, 'Take away')) removeOff.mutate({ mentorId: m.email.toLowerCase() === myEmail ? 'me' : m.id, id: t.id }) }}
                          className="grid h-6 w-6 flex-none place-items-center rounded hover:bg-k-card max-md:h-11 max-md:w-11"><X size={14} /></button>
                      )}
                    </p>
                  ))}
                  {slots.map((s, i) => <p key={i} className="mb-1 rounded bg-k-green-bg px-1 text-k-green">{s.startTime}–{s.endTime}</p>)}
                  {classes.map(c => (
                    <button type="button" key={c.id} onClick={() => setInfoFor({ c, mentor: m.name })}
                      className={`mb-1 block w-full rounded px-1 text-left ${c.status === 'cancelled' ? 'bg-k-raise text-k-mute line-through' : 'bg-k-tint text-k-link hover:underline'} max-md:min-h-11`}
                      title={`${c.status === 'cancelled' ? 'Cancelled' : c.mine ? `${c.booked}/${c.capacity} booked` : c.academy || 'Another academy'}. Click for its info`}>
                      {at(c.startsAt)} {c.mine ? (c.title || 'Class') : 'Booked elsewhere'}
                      {c.status === 'cancelled' && <span className="ml-1 inline-block rounded bg-k-red-bg px-1 text-xs font-medium text-k-red">Cancelled</span>}
                      {c.mine && c.course && <span className="block">{c.course}{c.module ? `, ${c.module}` : ''}</span>}
                    </button>
                  ))}
                  {meetings.map(v => (
                    <div key={v.id} className="mb-1 flex items-start justify-between gap-1 rounded bg-k-violet-bg px-1 text-k-violet" title={`${v.staffMeeting ? `Staff meeting${v.mentorName ? ` (${v.mentorName}'s)` : ''}: ` : ''}${v.title}, ${v.attendeeNames.join(', ')}${v.inPerson ? `, in person, ${v.location}` : ''}`}>
                      <button type="button" onClick={() => setMeetingFor({ v, mentor: m.name })} className="min-w-0 flex-1 break-words text-left hover:underline max-md:min-h-11">{at(v.startsAt)} {v.title}{v.staffMeeting && <span className="block">Staff meeting, {v.attendeeNames.length + 1} mentors</span>}</button>
                      {(v.bookedByEmail.toLowerCase() === myEmail || (me as any)?.role !== 'instructor') && (
                        <button type="button" disabled={cancel.isPending} onClick={async () => { if (await ask(`Cancel "${v.title}"? Everyone on it is emailed.`, 'Cancel the session', 'Keep it')) cancel.mutate(v.id) }} aria-label="Cancel this session" className="grid h-6 w-6 flex-none place-items-center rounded hover:bg-k-card max-md:h-11 max-md:w-11"><X size={14} /></button>
                      )}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {!isLoading && !shownMentors.length && !error && <KEmpty title={filtering ? 'Nothing in these 7 days matches' : 'No mentors to show'} body={filtering ? 'Clear the search or filters.' : undefined} />}
      {booking && <BookDialog mentor={booking} tz={tz} onClose={() => setBooking(null)} />}
      {staffOpen && staffReach.data?.may && (
        <StaffMeetingDialog mentors={data?.mentors ?? []} team={staffReach.data.team} myEmail={myEmail} days={days} tz={tz} onClose={() => setStaffOpen(false)} />
      )}
      {infoFor && <ClassInfoDialog known={infoFor.c} mentor={infoFor.mentor} tz={tz} onClose={() => setInfoFor(null)} />}
      {meetingFor && <MeetingInfoDialog v={meetingFor.v} mentor={meetingFor.mentor} tz={tz} onClose={() => setMeetingFor(null)} />}
      {offFor && <TimeOffDialog mentorId={offFor.email.toLowerCase() === myEmail ? 'me' : offFor.id} mentorName={offFor.name} tz={tz} onClose={() => setOffFor(null)} />}
    </div>
  )
}

/* A class's Info: its students (booked, cancelled, joined, reviewed) and a timeline from booking to the reviews. */
const EVENT_TEXT: Record<string, (e: { who: string }) => string> = {
  booked: e => `${e.who} booked`, cancelled: e => `${e.who} cancelled`, started: () => 'Class started',
  mentor_joined: e => `${e.who || 'The mentor'} (mentor) joined`, joined: e => `${e.who} joined`, ended: () => 'Class ended',
  review: e => `${e.who} sent a review`,
}
const STATUS_TONE: Record<string, KTone> = { attended: 'green', missed: 'red', cancelled: 'grey', booked: 'blue' }
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n))

const is404 = (e: unknown) => (e as { response?: { status?: number } } | null)?.response?.status === 404
/** "Tue 29 Dec, 14:00–15:00" on the academy's clock. */
const spanIn = (iso: string, mins: number, tz: string) => {
  const a = new Date(iso), hm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })
  return `${a.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz })}, ${hm(a)}–${hm(new Date(a.getTime() + mins * 60_000))}`
}
/** The lines of a session's details; an empty one is left out. */
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
      {rows.filter(([, v]) => v).map(([k, v]) => <Fragment key={k}><dt className="text-k-mute">{k}</dt><dd className="min-w-0 break-words">{v}</dd></Fragment>)}
    </dl>
  )
}

/* A session booked with a mentor (2026-12-29: every session opens). What the calendar already lists, for everyone; its
   link, notes and addresses only for whoever the server lets read them — who booked it, or an admin. */
function MeetingInfoDialog({ v, mentor, tz, onClose }: { v: MentorMeeting; mentor: string; tz: string; onClose: () => void }) {
  const { data: d, isLoading, error } = useMeetingDetail(v.id)
  const link = d && !d.inPerson && /^https?:\/\//i.test(d.meetingUrl) ? d.meetingUrl : ''
  const people = d?.attendees.map(a => (a.email ? `${a.name} (${a.email})` : a.name)) ?? v.attendeeNames
  return (
    <KDialog open onClose={onClose} title={v.title || 'Session'}>
      <div className="grid gap-4">
        <Facts rows={[
          ['When', spanIn(v.startsAt, v.durationMins, tz)],
          ['Mentor', v.mentorName || mentor],
          ['Type', v.staffMeeting ? 'Staff meeting' : ({ staff: 'With staff', student: 'With a student', client: 'With a client' } as Record<string, string>)[v.kind]],
          ['With', people.length ? <ul>{people.map((p, i) => <li key={i}>{p}</li>)}</ul> : null],
          ['Where', v.inPerson ? `In person${v.location ? `, ${v.location}` : ''}` : 'Online'],
          ['Link', link ? <a href={link} target="_blank" rel="noreferrer" className="text-k-link underline">{link}</a> : null],
          ['Booked by', v.bookedByEmail],
          ['Notes', d?.notes ? <span className="whitespace-pre-wrap">{d.notes}</span> : null],
        ]} />
        {isLoading && <div className="flex justify-center py-2"><Spinner /></div>}
        {error && (is404(error)
          ? <p className="text-[13px] text-k-mute">The link and notes are shown to whoever booked it and to admins.</p>
          : <KNotice tone="red">{refusal(error, 'The rest of its details did not load')}</KNotice>)}
      </div>
    </KDialog>
  )
}

function ClassInfoDialog({ known, mentor, tz, onClose }: { known: MentorClass; mentor: string; tz: string; onClose: () => void }) {
  const { data: c, isLoading, error } = useMentorClass(known.id)
  /* Another academy's class, for somebody of this one: its hour, its academy and its seats, not its subject. */
  const closed = !known.mine && is404(error)
  const at = (iso: string) => (iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz }) : '')
  return (
    <KDialog open onClose={onClose} title={c?.title || known.title || (known.mine ? 'Class' : 'Booked elsewhere')}>
      <div className="grid gap-4">
        {known.status === 'cancelled' && <div><KStatus tone="red">Cancelled</KStatus></div>}
        <Facts rows={[
          ['When', spanIn(known.startsAt, known.durationMins, tz)],
          ['Course', c?.courseTitle || known.course],
          ['Module', known.module],
          ['Mentor', c?.instructorName || mentor],
          ['Academy', known.academy],
          ['Where', c ? (c.inPerson ? ['In person', c.room || c.location].filter(Boolean).join(', ') : 'Online') : known.online === undefined ? null : known.online ? 'Online' : 'In person'],
          ['Booked', `${known.booked} of ${known.capacity}`],
        ]} />
        {c?.pod && <div><PodBadge pod={c.pod} /></div>}
        {isLoading && <div className="flex justify-center py-6"><Spinner /></div>}
        {closed && <p className="text-[13px] text-k-mute">This class belongs to {known.academy || 'another academy'}. Its title and students are shown to that academy, its mentor and super admins.</p>}
        {error && !closed && <KNotice tone="red">{(error as Error).message || 'The class did not load'}</KNotice>}
        {c && (
          <>
            <div>
              <h3 className="mb-1.5 font-bold">Students ({c.students?.length ?? 0})</h3>
              {!c.students?.length ? <p className="text-k-mute">Nobody has booked this class.</p> : (
                <ul className="divide-y divide-k-line rounded-[10px] border border-k-line">
                  {c.students.map((s, i) => (
                    <li key={i} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-2"><span className="font-medium">{s.name}</span><KStatus tone={STATUS_TONE[s.status] ?? 'grey'}><span className="capitalize">{s.status}</span></KStatus></div>
                      <p className="text-[13px] text-k-mute">{[s.bookedAt && `Booked ${at(s.bookedAt)}`, s.cancelledAt && `cancelled ${at(s.cancelledAt)}`, s.joinedAt && `joined ${at(s.joinedAt)}`].filter(Boolean).join(', ')}</p>
                      {s.review && <p className="mt-1 text-[13px] text-k-amber">{stars(s.review.rating)}{s.review.comment ? <span className="ml-1.5 text-k-ink">“{s.review.comment}”</span> : null}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="mb-1.5 font-bold">Timeline</h3>
              {!c.timeline?.length ? <p className="text-k-mute">Nothing has happened yet.</p> : (
                <ol className="space-y-1.5">
                  {c.timeline.map((e, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="w-28 shrink-0 text-[13px] leading-5 text-k-mute">{at(e.at)}</span>
                      <span>{(EVENT_TEXT[e.kind] ?? (() => e.kind))(e)}{e.kind === 'review' && e.rating ? <span className="ml-1.5 text-k-amber">{stars(e.rating)}{e.comment ? <span className="ml-1 text-k-ink2">“{e.comment}”</span> : null}</span> : null}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}
      </div>
    </KDialog>
  )
}

function BookDialog({ mentor, tz, onClose }: { mentor: CalendarMentor; tz: string; onClose: () => void }) {
  const book = useBookMeeting()
  /* A Senior, Junior or Sub-junior Mentor asks for a student meeting on Meeting requests instead (2026-11-10), as in
     the CS Portal — the student's CS picks the time. The server refuses it too. */
  const { data: me } = useCurrentUser()
  const { data: cs } = useCsMentor((me as any)?.role === 'instructor')
  const asks = !!(cs?.mentor && cs.asks)
  const [f, setF] = useState({ date: new Date().toLocaleDateString('en-CA', { timeZone: tz }), time: '10:00', durationMins: 30, title: '', kind: 'staff' as 'staff' | 'student' | 'client', name: '', email: '', inPerson: false, location: '', notes: '' })
  const [err, setErr] = useState('')
  const set = (k: string, v: unknown) => setF(x => ({ ...x, [k]: v }))
  // The time is the academy's (tz): turn it into an instant.
  const startsAt = wallInZone(f.date, f.time, tz)
  /* In their time off: said here, and the LMS refuses it anyway. */
  const off = (mentor.timeOff ?? []).find(t => new Date(t.startsAt).getTime() < startsAt.getTime() + Number(f.durationMins) * 60_000 && new Date(t.endsAt).getTime() > startsAt.getTime())
  const submit = async () => {
    setErr('')
    try {
      await book.mutateAsync({ mentorEmail: mentor.email, title: f.title.trim(), kind: f.kind, scheduledStart: startsAt.toISOString(), durationMins: Number(f.durationMins), attendees: [{ name: f.name.trim(), email: f.email.trim() }], inPerson: f.inPerson, location: f.location.trim(), notes: f.notes.trim() })
      onClose()
    } catch (e) { setErr(refusal(e, 'Could not book it')) }
  }
  return (
    <KDialog open onClose={onClose} title={`Book a session with ${mentor.name}`}
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={book.isPending} disabled={!!off || f.title.trim().length < 3 || !f.name.trim() || (f.inPerson && f.location.trim().length < 2)} onClick={() => void submit()}>Book and email them</KButton></>}>
      <div className="grid gap-3.5">
        <KField label="Title"><KInput data-first-focus placeholder="Intro call, review" value={f.title} onChange={e => set('title', e.target.value)} /></KField>
        <div className="grid gap-3 sm:grid-cols-3">
          <KField label="Date"><KInput type="date" value={f.date} onChange={e => set('date', e.target.value)} /></KField>
          <KField label="Time"><KInput type="time" value={f.time} onChange={e => set('time', e.target.value)} /></KField>
          <KField label="Length"><KSelect value={f.durationMins} onChange={e => set('durationMins', Number(e.target.value))}>{[15, 30, 45, 60, 90].map(n => <option key={n} value={n}>{n} min</option>)}</KSelect></KField>
        </div>
        <KField label="Who with"><KSelect value={f.kind} onChange={e => set('kind', e.target.value)}><option value="staff">With staff</option>{!asks && <option value="student">With a student</option>}<option value="client">With a client</option></KSelect></KField>
        {asks && <p className="text-[13px] text-k-mute">A meeting with a student? <Link href="/meeting-requests?new=1" className="text-k-link underline">Ask for it on Meeting requests</Link>. The student's CS picks the time.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <KField label="Their name"><KInput value={f.name} onChange={e => set('name', e.target.value)} /></KField>
          <KField label="Their email"><KInput type="email" value={f.email} onChange={e => set('email', e.target.value)} /></KField>
        </div>
        <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={f.inPerson} onChange={e => set('inPerson', e.target.checked)} />In person (no Meet link)</label>
        {f.inPerson && <KField label="Where"><KInput placeholder="Room or office" value={f.location} onChange={e => set('location', e.target.value)} /></KField>}
        <KField label="Notes" hint="Optional"><textarea rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} className="w-full rounded-[10px] border border-k-line bg-k-card px-3 py-2" /></KField>
        {off && <KNotice tone="amber">{mentor.name} is not available then ({timeOffLabel(off, tz)}). Pick another time.</KNotice>}
        {err && <KNotice tone="red">{err}</KNotice>}
      </div>
    </KDialog>
  )
}
