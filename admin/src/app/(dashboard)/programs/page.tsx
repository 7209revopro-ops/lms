'use client'

import { useMemo, useState } from 'react'
import { CalendarClock, Check, Copy, Plus, Square, UserMinus, UserPlus, X } from 'lucide-react'
import { useCurrentUser } from '@/lib/api/user'
import { useMentorCalendar } from '@/lib/api/mentorCalendar'
import { useQueryState } from '@/lib/useQueryState'
import { isoToDatetimeLocal } from '@/lib/timezone'
import {
  PROGRAMS_KEY, useCreateProgram, useChangeProgramStudents, useRescheduleProgram, useStopProgram, useProgramStudentSearch,
  useProgramAudiences, fetchProgramGroup, useProgramGuests,
  type Program, type ProgramPerson,
} from '@/lib/api/programs'
import { AREA } from '@/components/ui/pageParts'
import { DataGrid, KButton, KDialog, KEmpty, KField, KIconButton, KInput, KMenu, KNotice, KPageHeader, KSearch, KSegment, KSelect, KStatus, ask, useServerRows, type GridColumn } from '@/components/kit'
import { useToast } from '@/store/ui.store'
import { cn } from '@/lib/utils'

/* Programs (CS Portal's user, 2026-10-09): a live class that repeats weekly or monthly until an end date, for
   the students picked for it and nobody else. Each date becomes an ordinary class with a seat booked for every student,
   so reminders, the join button and attendance work as for any class. Instructors see and change their own; admins all. */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const LANGUAGES = ['English', 'Hindi', 'Hindi/English', 'Malayalam', 'Tamil', 'Arabic', 'Urdu']
const TZ = 'Asia/Dubai'
const errText = (e: unknown) => (e as any)?.response?.data?.error?.message || (e as Error)?.message || 'Something went wrong'
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const repeatText = (p: Pick<Program, 'repeat' | 'weekdays' | 'monthDay' | 'time' | 'startDate'>) =>
  p.repeat === 'weekly'
    ? `Every ${p.weekdays.map(d => DAYS[d]).join(', ')} at ${p.time}`
    : `Monthly on day ${p.monthDay ?? Number(p.startDate.slice(8))} at ${p.time}`

const toCome = (p: Program) => p.classes.filter(c => c.status === 'scheduled' && new Date(c.startsAt).getTime() > Date.now())
/* The Google Meet link to show (2026-11-27: "show the google meet link also there"): the next class's, else — all
   held — the latest one that had a link. Each class of a weekly program can have its own room. */
const meetUrlOf = (p: Program) => toCome(p).find(c => c.meetUrl)?.meetUrl
  || [...p.classes].sort((a, b) => +new Date(b.startsAt) - +new Date(a.startsAt)).find(c => c.meetUrl && c.status !== 'cancelled')?.meetUrl
  || ''
const placeOf = (p: Program) => (p.isOnline ? (p.meetingMode === 'app' ? 'In-app stream' : p.meetingMode === 'link' ? 'Own Meet link' : 'Google Meet') : p.location)

export default function ProgramsPage() {
  const toast = useToast()
  const stop = useStopProgram()
  /* `n` makes each opening a fresh form; the old one keeps its words while it leaves the screen. */
  const [form, setForm] = useState<{ n: number; open: boolean; program?: Program }>({ n: 0, open: false })
  const openForm = (program?: Program) => { setOpen(false); setForm(f => ({ n: f.n + 1, open: true, program })) }
  const [openId, setOpenId] = useState(''), [open, setOpen] = useState(false)
  const [showStopped, setShowStopped] = useQueryState('stopped', false)   // in the address bar (lib/useQueryState.ts)
  const server = useServerRows<Program>({ id: 'programs', queryKey: PROGRAMS_KEY, url: '/admin/programs', params: showStopped ? {} : { status: 'active' } })
  const shown = server.rows.find(p => p.id === openId)

  const copy = async (url: string, what: string) => { try { await navigator.clipboard.writeText(url); toast.success(`${what} copied`) } catch { toast.error('Could not copy the link', url) } }
  const stopIt = async (p: Program) => {
    if (!await ask(`Stop "${p.title}"? Every class still to come is cancelled; past ones stay.`, 'Stop program')) return
    setOpen(false)
    try { await stop.mutateAsync(p.id); toast.success('Program stopped') } catch (e) { toast.error('Could not stop the program', errText(e)) }
  }

  const columns: GridColumn<Program>[] = [
    { id: 'title', header: 'Program', main: true, width: 240, value: p => p.title, cell: p => <span title={p.title}>{p.title}</span> },
    { id: 'repeats', header: 'Repeats', width: 230, value: repeatText },
    { id: 'next', header: 'Next class', type: 'date', width: 180, value: p => (p.nextClassAt ? isoToDatetimeLocal(p.nextClassAt, TZ) : ''), text: p => (p.nextClassAt ? when(p.nextClassAt) : '') },
    { id: 'mentor', header: 'Mentor', width: 170, value: p => p.mentor?.name },
    { id: 'students', header: 'Students', type: 'number', width: 110, value: p => p.students.length },
    { id: 'coming', header: 'To come', type: 'number', width: 105, value: p => toCome(p).length },
    { id: 'until', header: 'Until', type: 'date', width: 120, value: p => p.endDate },
    { id: 'status', header: 'Status', width: 110, value: p => (p.status === 'active' ? 'Active' : 'Stopped'), cell: p => <KStatus tone={p.status === 'active' ? 'green' : 'grey'}>{p.status === 'active' ? 'Active' : 'Stopped'}</KStatus> },
    { id: 'length', header: 'Minutes', type: 'number', width: 105, value: p => p.durationMins },
    { id: 'place', header: 'Where', width: 150, value: placeOf },
    { id: 'co', header: 'Co-mentors', width: 170, value: p => p.coMentors?.map(m => m.name).join(', ') },
    { id: 'language', header: 'Language', width: 120, value: p => p.language },
    { id: 'from', header: 'Made in', width: 190, value: p => (p.source === 'portal' ? `CS Portal${p.createdByName ? ` by ${p.createdByName}` : ''}` : 'LMS') },
    {
      id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '',
      cell: p => {
        const meet = meetUrlOf(p)
        return (
          <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
            {p.joinUrl && <KIconButton label={`Copy the link of ${p.title}`} onClick={() => void copy(p.joinUrl!, 'Link')}><Copy size={15} /></KIconButton>}
            <KMenu label={`More actions for ${p.title}`} items={[
              !!meet && { label: 'Copy the Meet link', icon: <Copy size={16} />, onSelect: () => void copy(meet, 'Meet link') },
              p.status === 'active' && { label: 'Change time or dates', icon: <CalendarClock size={16} />, onSelect: () => openForm(p) },
              p.status === 'active' && { label: 'Stop program', icon: <Square size={16} />, danger: true, onSelect: () => void stopIt(p) },
            ]} />
          </span>
        )
      },
    },
  ]

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Programs" note="A class that repeats weekly or monthly for the students you pick. Only they see it and get its reminders.">
        <KButton tone="main" icon={<Plus size={16} />} onClick={() => openForm()}>New program</KButton>
      </KPageHeader>
      <label className="flex min-h-10 w-fit cursor-pointer items-center gap-2 max-md:min-h-11"><input type="checkbox" className="h-4 w-4" checked={showStopped} onChange={e => setShowStopped(e.target.checked)} />Show stopped programs</label>
      <DataGrid id="programs" label="Programs" server={server} columns={columns} rowId={p => p.id} onOpen={p => { setOpenId(p.id); setOpen(true) }}
        exportName="programs"
        empty={<KEmpty title={showStopped ? 'No programs yet' : 'No active programs'} body={showStopped ? 'Make one for a class that repeats.' : 'Make one for a class that repeats, or show the stopped ones.'} />} />

      <KDialog side open={open && !!shown} onClose={() => setOpen(false)} title={shown?.title ?? ''}
        footer={shown?.status === 'active' ? <><KButton tone="danger" icon={<Square size={14} />} busy={stop.isPending} onClick={() => void stopIt(shown)}>Stop program</KButton><KButton icon={<CalendarClock size={16} />} onClick={() => openForm(shown)}>Change time or dates</KButton></> : undefined}>
        {shown && <ProgramDetails key={shown.id} p={shown} />}
      </KDialog>
      {form.n > 0 && <ProgramDialog key={form.n} open={form.open} program={form.program} onClose={() => setForm(f => ({ ...f, open: false }))} />}
    </div>
  )
}

const Heading = ({ children }: { children: React.ReactNode }) => <h3 className="mb-2 font-bold">{children}</h3>

function ProgramDetails({ p }: { p: Program }) {
  const change = useChangeProgramStudents()
  const [err, setErr] = useState('')
  const meetUrl = meetUrlOf(p), active = p.status === 'active'
  const remove = async (s: ProgramPerson) => {
    if (!await ask(`Take ${s.name} off "${p.title}"? Their seats on the classes still to come are freed.`, 'Take off')) return
    try { setErr(''); await change.mutateAsync({ id: p.id, remove: [s.id] }) } catch (e) { setErr(errText(e)) }
  }
  const add = async (s: ProgramPerson) => { try { setErr(''); await change.mutateAsync({ id: p.id, add: [s.id] }) } catch (e) { setErr(errText(e)) } }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-3">
        <p className="text-k-ink2">{repeatText(p)}, {p.durationMins} minutes, until {p.endDate}. {p.mentor?.name ?? 'No mentor'}{p.coMentors?.length ? ` with ${p.coMentors.map(m => m.name).join(', ')}` : ''}. {placeOf(p)}.</p>
        {p.joinUrl && <ProgramLink url={p.joinUrl} />}
        {meetUrl && <ProgramLink url={meetUrl} label="Meet" />}
      </div>
      {err && <KNotice tone="red">{err}</KNotice>}
      <section>
        <Heading>Students <span className="font-normal text-k-mute">{p.students.length}</span></Heading>
        {active && <div className="mb-2"><StudentSearch label="Add a student by name or email" exclude={p.students.map(s => s.id)} onPick={add} /></div>}
        <ul className="divide-y divide-k-line">
          {p.students.map(s => (
            <li key={s.id} className="flex min-h-11 items-center gap-2"><span className="min-w-0 flex-1 truncate" title={s.email}>{s.name} <span className="text-[13px] text-k-mute">{s.email}</span></span>
              {active && <KIconButton label={`Take ${s.name} off`} disabled={change.isPending} onClick={() => void remove(s)} className="max-md:h-11 max-md:w-11"><UserMinus size={15} /></KIconButton>}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <Heading>Classes <span className="font-normal text-k-mute">{toCome(p).length} to come</span></Heading>
        <ul className="flex flex-wrap gap-1.5 text-[13px]">
          {p.classes.map(c => { const off = c.status === 'cancelled', past = new Date(c.startsAt).getTime() < Date.now(); return <li key={c.id} className={cn('rounded-[8px] px-2 py-1', off ? 'bg-k-raise text-k-mute line-through' : past ? 'bg-k-raise text-k-mute' : 'bg-k-tint text-k-link')}>{when(c.startsAt)}{off && <span className="sr-only"> cancelled</span>}</li> })}
        </ul>
      </section>
      <Guests id={p.id} />
    </div>
  )
}

/** Type two letters of a student's name or email, then press one to pick them. */
function StudentSearch({ label, exclude, onPick }: { label: string; exclude: string[]; onPick: (s: ProgramPerson) => Promise<void> | void }) {
  const [q, setQ] = useState('')
  const { data, isFetching } = useProgramStudentSearch(q)
  const hits = (data ?? []).filter(s => !exclude.includes(s.id))
  return (
    <div>
      <KSearch label={label} value={q} onChange={setQ} />
      {q.trim().length >= 2 && (
        <div className="mt-1.5 max-h-48 overflow-auto rounded-[10px] border border-k-line">
          {!hits.length ? <p className="px-3 py-2.5 text-k-mute">{isFetching ? 'Searching' : 'No student found'}</p>
            : hits.map(s => (
              <button key={s.id} type="button" onClick={async () => { await onPick(s); setQ('') }} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-k-raise">
                <span className="min-w-0 truncate">{s.name} <span className="text-[13px] text-k-mute">{s.email}</span></span><UserPlus size={15} aria-hidden className="flex-none text-k-link" />
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

const Person = ({ name, title, onRemove }: { name: string; title?: string; onRemove: () => void }) => (
  <span title={title} className="flex items-center rounded-full bg-k-raise pl-3 text-[13px]">{name}<button type="button" onClick={onRemove} aria-label={`Remove ${name}`} className="grid h-8 w-8 place-items-center rounded-full text-k-mute hover:text-k-ink max-md:h-11 max-md:w-11"><X size={13} /></button></span>
)

function ProgramDialog({ program, open, onClose }: { program?: Program; open: boolean; onClose: () => void }) {
  const toast = useToast()
  const { data: me } = useCurrentUser()
  const isInstructor = (me as any)?.role === 'instructor'
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ })
  /* Fixed once: a range built from "now" on every render is a new query key every render, so the list
     was refetched forever and never shown. Only the mentors are read from it. */
  const [range] = useState(() => [new Date().toISOString(), new Date(Date.now() + 864e5).toISOString()] as const)
  const { data: cal, isLoading: mentorsLoading } = useMentorCalendar(range[0], range[1])
  const create = useCreateProgram()
  const reschedule = useRescheduleProgram()
  const [start] = useState({
    title: program?.title ?? '', description: program?.description ?? '', repeat: program?.repeat ?? 'weekly' as 'weekly' | 'monthly',
    weekdays: program?.weekdays ?? [] as number[], monthDay: program?.monthDay ?? '' as number | '',
    startDate: program?.startDate ?? today, endDate: program?.endDate ?? '', time: program?.time ?? '19:00', durationMins: program?.durationMins ?? 60,
    isOnline: program?.isOnline ?? true, location: program?.location ?? '', instructorId: program?.mentor?.id ?? '',
    coMentorIds: [] as string[], meetingMode: 'auto' as 'auto' | 'link' | 'app', meetingUrl: '', language: program?.language ?? 'English',
  })
  const [f, setF] = useState(start)
  const [students, setStudents] = useState<ProgramPerson[]>([])
  const [err, setErr] = useState('')
  const set = (k: string, v: unknown) => setF(x => ({ ...x, [k]: v }))
  const mentors = useMemo(() => cal?.mentors ?? [], [cal])
  const busy = create.isPending || reschedule.isPending
  const submit = async () => {
    setErr('')
    const sched = { repeat: f.repeat, weekdays: f.repeat === 'weekly' ? f.weekdays : [], monthDay: f.repeat === 'monthly' && f.monthDay !== '' ? Number(f.monthDay) : null, startDate: f.startDate, endDate: f.endDate, time: f.time, durationMins: Number(f.durationMins) }
    try {
      if (program) {
        await reschedule.mutateAsync({ id: program.id, title: f.title.trim(), description: f.description.trim(), isOnline: f.isOnline, location: f.location.trim(), ...sched })
      } else {
        const made = await create.mutateAsync({
          title: f.title.trim(), description: f.description.trim(), ...sched, isOnline: f.isOnline, location: f.location.trim(),
          ...(f.instructorId ? { instructorId: f.instructorId } : {}), students: students.map(s => s.id), language: f.language,
          ...(f.coMentorIds.length ? { coInstructorIds: f.coMentorIds.filter(id => id !== f.instructorId) } : {}),
          ...(f.isOnline ? { meetingMode: f.meetingMode, ...(f.meetingMode === 'link' ? { meetingUrl: f.meetingUrl.trim() } : {}) } : {}),
        })
        if (made.missing?.length) toast.error('Some people were not added', `Not students on the LMS: ${made.missing.join(', ')}`)
      }
      onClose()
    } catch (e) { setErr(errText(e)) }
  }
  /* A press outside the box must not lose what was typed. */
  const leave = async () => { if ((!students.length && JSON.stringify(f) === JSON.stringify(start)) || await ask('Leave without saving? What you typed will be lost.', 'Leave', 'Keep editing')) onClose() }
  const cannot = f.title.trim().length < 3 || !f.endDate || (f.repeat === 'weekly' && !f.weekdays.length) || (!program && !students.length) || (!f.isOnline && f.location.trim().length < 2)
    || (!program && f.isOnline && f.meetingMode === 'link' && !/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i.test(f.meetingUrl.trim())) || (!program && !isInstructor && !f.instructorId)
  return (
    <KDialog open={open} onClose={() => void leave()} title={program ? 'Change program' : 'New program'}
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={busy} disabled={cannot} onClick={() => void submit()}>{busy ? 'Saving' : program ? 'Save' : 'Create program'}</KButton></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {program && <KNotice tone="amber">The classes still to come are cancelled and made again with the new settings. The students are told as for any moved class.</KNotice>}
        <KField label="Title"><KInput placeholder="Weekly trade review" value={f.title} onChange={e => set('title', e.target.value)} /></KField>
        <KField label="What it is" hint="Optional"><textarea className={AREA} rows={2} value={f.description} onChange={e => set('description', e.target.value)} /></KField>
        {!program && (
          <KField label="Mentor">
            <KSelect value={f.instructorId} onChange={e => set('instructorId', e.target.value)}>
              <option value="">{mentorsLoading ? 'Loading mentors' : isInstructor ? 'Me' : 'Pick the mentor'}</option>
              {mentors.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </KSelect>
          </KField>
        )}
        {!program && (
          <div className="grid gap-2">
            <KField label="Co-mentors" hint="Optional. They co-host every class in Meet, see it in their schedule and get the WhatsApp 10 minutes before.">
              <KSelect value="" onChange={e => { const v = e.target.value; if (v && !f.coMentorIds.includes(v)) set('coMentorIds', [...f.coMentorIds, v]) }}>
                <option value="">{mentorsLoading ? 'Loading mentors' : 'Add a co-mentor'}</option>
                {mentors.filter(m => m.id !== f.instructorId && !f.coMentorIds.includes(m.id)).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </KSelect>
            </KField>
            {f.coMentorIds.length > 0 && <div className="flex flex-wrap gap-1.5">{f.coMentorIds.map(id => <Person key={id} name={mentors.find(x => x.id === id)?.name ?? id} onRemove={() => set('coMentorIds', f.coMentorIds.filter(x => x !== id))} />)}</div>}
          </div>
        )}
        <div className="grid justify-items-start gap-3">
          <KSegment label="Repeats" value={f.repeat} onChange={v => set('repeat', v)} options={[['weekly', 'Weekly'], ['monthly', 'Monthly']]} />
          {f.repeat === 'weekly' ? (
            <div role="group" aria-label="Days" className="flex flex-wrap gap-1.5">
              {DAYS.map((d, i) => { const on = f.weekdays.includes(i); return <KButton key={d} aria-pressed={on} onClick={() => set('weekdays', on ? f.weekdays.filter(x => x !== i) : [...f.weekdays, i].sort())} className={cn('min-w-12 px-2.5 max-md:min-h-11', on && 'border-k-link bg-k-tint text-k-link hover:bg-k-tint')}>{d}</KButton> })}
            </div>
          ) : (
            <KField label="Day of the month" hint="A shorter month takes its last day.">
              <KInput type="number" min={1} max={31} placeholder={`${Number(f.startDate.slice(8)) || 1}`} value={f.monthDay} onChange={e => set('monthDay', e.target.value === '' ? '' : Number(e.target.value))} />
            </KField>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <KField label="From"><KInput type="date" value={f.startDate} onChange={e => set('startDate', e.target.value)} /></KField>
          <KField label="Until"><KInput type="date" value={f.endDate} onChange={e => set('endDate', e.target.value)} /></KField>
          <KField label="Time in Dubai"><KInput type="time" value={f.time} onChange={e => set('time', e.target.value)} /></KField>
          <KField label="Length"><KSelect value={f.durationMins} onChange={e => set('durationMins', Number(e.target.value))}>{[30, 45, 60, 90, 120].map(n => <option key={n} value={n}>{n} min</option>)}</KSelect></KField>
          {!program && <KField label="Language"><KSelect value={f.language} onChange={e => set('language', e.target.value)}>{LANGUAGES.map(l => <option key={l} value={l}>{l}</option>)}</KSelect></KField>}
        </div>
        <label className="flex min-h-10 w-fit cursor-pointer items-center gap-2.5 max-md:min-h-11"><input type="checkbox" className="h-4 w-4" checked={!f.isOnline} onChange={e => set('isOnline', !e.target.checked)} />In person, with no Meet link</label>
        {!f.isOnline && <KField label="Where"><KInput placeholder="Room or office" value={f.location} onChange={e => set('location', e.target.value)} /></KField>}
        {!program && f.isOnline && (
          <fieldset className="grid gap-2">
            <legend className="mb-1.5 text-[13px] font-semibold">How it meets</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {([['auto', 'Google Meet', 'A room made for each class'], ['link', 'Paste a Meet link', 'Your own link, every class'], ['app', 'In-app stream', 'Live in the LMS']] as const).map(([v, label, hint]) => (
                <button key={v} type="button" aria-pressed={f.meetingMode === v} onClick={() => set('meetingMode', v)} className={cn('rounded-[10px] border px-3 py-2 text-left', f.meetingMode === v ? 'border-k-link bg-k-tint' : 'border-k-line hover:bg-k-raise')}>
                  <span className={cn('block font-semibold', f.meetingMode === v && 'text-k-link')}>{label}</span><span className="text-[13px] text-k-mute">{hint}</span>
                </button>
              ))}
            </div>
            {f.meetingMode === 'link' && <KInput aria-label="Meet link" placeholder="https://meet.google.com/abc-defg-hij" value={f.meetingUrl} onChange={e => set('meetingUrl', e.target.value)} />}
            {f.meetingMode === 'link' && f.coMentorIds.length > 0 && <p className="text-[13px] text-k-amber">With your own link, co-mentors are not made co-hosts automatically. Add them in Meet yourself.</p>}
          </fieldset>
        )}
        {!program && <PickStudents students={students} setStudents={setStudents} />}
        {err && <KNotice tone="red">{err}</KNotice>}
      </div>
    </KDialog>
  )
}

/* Who the program is for — the CS Portal's way of grouping students (each student's team and CS, kept on
   the LMS from CS Portal), everyone, or one by one. A group adds its students to the list; anyone can still
   be taken off before the program is made. */
function PickStudents({ students, setStudents }: { students: ProgramPerson[]; setStudents: (f: (xs: ProgramPerson[]) => ProgramPerson[]) => void }) {
  const { data: aud } = useProgramAudiences()
  const [loading, setLoading] = useState('')
  const [err, setErr] = useState('')
  const [showAll, setShowAll] = useState(false)
  const addMany = (list: ProgramPerson[]) => setStudents(xs => {
    const have = new Set(xs.map(x => x.id))
    return [...xs, ...list.filter(s => !have.has(s.id))]
  })
  const pick = async (label: string, g: { team?: string; cs?: string; all?: boolean }) => {
    setErr(''); setLoading(label)
    try { addMany(await fetchProgramGroup(g)) } catch (e) { setErr(errText(e)) } finally { setLoading('') }
  }
  const csByTeam = useMemo(() => {
    const m = new Map<string, { name: string; team: string; count: number }[]>()
    for (const c of aud?.cs ?? []) m.set(c.team || 'No team', [...(m.get(c.team || 'No team') ?? []), c])
    return [...m.entries()]
  }, [aud])
  const shown = showAll ? students : students.slice(0, 24)
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-2.5 border-t border-k-line pt-4">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="font-bold">Students{students.length > 0 && <span className="font-normal text-k-mute"> {students.length} picked</span>}</h3>
        {students.length > 0 && <KButton small tone="quiet" onClick={() => setStudents(() => [])}>Clear all</KButton>}
      </div>
      <StudentSearch label="Find a student by name or email" exclude={students.map(s => s.id)} onPick={s => addMany([s])} />
      <div className="grid gap-2.5 sm:grid-cols-2">
        <KSelect aria-label="Add a whole team" value="" disabled={!!loading} onChange={e => { const t = e.target.value; if (t) void pick(t, { team: t }) }}>
          <option value="">{loading && !loading.startsWith('cs:') && loading !== 'all' ? 'Adding' : 'Add a whole team'}</option>
          {(aud?.teams ?? []).map(t => <option key={t.team} value={t.team}>{t.team} ({t.count})</option>)}
        </KSelect>
        <KSelect aria-label="Add the students of a CS" value="" disabled={!!loading} onChange={e => { const v = e.target.value; if (!v) return; const [team, name] = JSON.parse(v); void pick(`cs:${name}`, { cs: name, ...(team ? { team } : {}) }) }}>
          <option value="">{loading.startsWith('cs:') ? 'Adding' : 'Add the students of a CS'}</option>
          {csByTeam.map(([team, list]) => (
            <optgroup key={team} label={team}>
              {list.map(c => <option key={`${team}|${c.name}`} value={JSON.stringify([c.team, c.name])}>{c.name} ({c.count})</option>)}
            </optgroup>
          ))}
        </KSelect>
      </div>
      <KButton busy={loading === 'all'} disabled={!!loading || !aud?.total} onClick={() => void pick('all', { all: true })} className="w-fit">{loading === 'all' ? 'Adding' : `Add all students${aud ? ` (${aud.total})` : ''}`}</KButton>
      {students.length > 0 && (
        <>
          <div className="flex max-h-44 flex-wrap gap-1.5 overflow-auto">
            {shown.map(s => <Person key={s.id} name={s.name} title={s.email} onRemove={() => setStudents(xs => xs.filter(x => x.id !== s.id))} />)}
            {students.length > shown.length && <KButton small tone="quiet" onClick={() => setShowAll(true)}>Show {students.length - shown.length} more</KButton>}
          </div>
          <p className="text-[13px] text-k-mute">Only they see it. When you create it, each one is told in the app, by email and on WhatsApp, with the days and time.</p>
        </>
      )}
      {err && <KNotice tone="red">{err}</KNotice>}
    </section>
  )
}

/* The programme's shareable link — sign in, or a short form for people without an LMS account — and, labelled "Meet",
   its Google Meet room. */
function ProgramLink({ url, label = 'Link' }: { url: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2 rounded-[10px] border border-k-line py-1 pl-3 pr-1">
      <span className="w-9 flex-none text-[13px] text-k-mute">{label}</span>
      <span className="min-w-0 flex-1 truncate" title={url}>{url}</span>
      <KButton small tone="quiet" icon={copied ? <Check size={14} /> : <Copy size={14} />} className="max-md:min-h-11"
        onClick={() => { void navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? 'Copied' : 'Copy'}</KButton>
    </div>
  )
}

/* Who filled in the link's form — people without an LMS account. */
function Guests({ id }: { id: string }) {
  const { data, isLoading, isError } = useProgramGuests(id, true)
  const list = data ?? []
  return (
    <section>
      <Heading>Guests from the link{list.length > 0 && <span className="font-normal text-k-mute"> {list.length}</span>}</Heading>
      {isLoading ? <p className="text-k-mute">Loading</p> : isError ? <p className="text-k-red">The guests could not be loaded.</p> : !list.length ? <p className="text-k-mute">Nobody has filled in the form yet.</p> : (
        <ul className="max-h-60 divide-y divide-k-line overflow-auto">
          {list.map(g => <li key={g.id} className="flex items-baseline gap-3 py-2"><span className="min-w-0 flex-1 break-words"><b>{g.name}</b><br /><span className="text-[13px] text-k-mute">{[g.email, g.phone].filter(Boolean).join(', ')}</span></span><span className="flex-none text-[13px] text-k-mute">{g.joins ? `Joined ${g.joins} time${g.joins === 1 ? '' : 's'}` : 'Not joined yet'}</span></li>)}
        </ul>
      )}
    </section>
  )
}
