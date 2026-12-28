'use client'

import { useMemo } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, DoorOpen, School } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { DataGrid, KButton, KIconButton, KNotice, KPageHeader, KStatus, type GridColumn, type KTone } from '@/components/kit'
import { usePods, type PodBookingRow, type PodMentor } from '@/lib/api/pods'
import { useQueryState } from '@/lib/useQueryState'

/* Pods (the user, 2026-10-18): the HRMS meeting pods online classes are given — pods 4 and 6–11 — and who has
   each through the day: classes (yours marked), and staff meetings booked in the HRMS. Online classes with no
   pod are listed under it. A Dubai day, 07:00–23:00.

   2026-10-19: the class rooms offline classes are given (Class Room 1, 2, Ball Room 1, Meeting Room 3) under the
   pods, and every mentor teaching online that day as the HRMS knows them — only office staff in Dubai get a pod,
   and a mentor the HRMS doesn't know, or knows by another email, stands out. */

const HRMS_LABEL: Record<PodMentor['hrms'], { text: string; tone: KTone }> = {
  office: { text: 'Office, Dubai', tone: 'green' },
  email_differs: { text: 'Office, email differs', tone: 'amber' },
  wfh: { text: 'Works from home', tone: 'red' },
  not_dubai: { text: 'Not in Dubai', tone: 'red' },
  left: { text: 'Left (HRMS)', tone: 'red' },
  not_found: { text: 'Not in the HRMS', tone: 'red' },
  excluded: { text: 'Excluded (no pod)', tone: 'grey' },
  other_academy: { text: 'Other academy', tone: 'grey' },
  unknown: { text: 'HRMS not reached', tone: 'grey' },
}

const TZ = 'Asia/Dubai'
const FIRST_HOUR = 7, LAST_HOUR = 23
const SPAN_MS = (LAST_HOUR - FIRST_HOUR) * 3600_000
/** Midnight in Dubai (no summer time) of the Dubai day `offset` days from today. */
const dubaiMidnight = (offset: number) => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ })
  return new Date(new Date(`${today}T00:00:00+04:00`).getTime() + offset * 864e5)
}
const at = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ })

/* A mentor the HRMS doesn't know, or knows by another email, is worth checking. */
const MENTORS: GridColumn<PodMentor>[] = [
  { id: 'mentor', header: 'Mentor', main: true, width: 200, value: m => m.name || m.email },
  { id: 'classes', header: 'Classes', type: 'number', width: 105, value: m => m.classes },
  { id: 'hrms', header: 'In the HRMS', width: 190, value: m => HRMS_LABEL[m.hrms].text, cell: m => <KStatus tone={HRMS_LABEL[m.hrms].tone}>{HRMS_LABEL[m.hrms].text}</KStatus> },
  { id: 'pod', header: 'Pod', width: 260, value: m => (m.getsPod ? 'Gets one' : `No, ${m.reason}`), cell: m => <span className={m.getsPod ? 'text-k-green' : undefined}>{m.getsPod ? 'Gets one' : `No, ${m.reason}`}</span> },
  { id: 'email', header: 'Email', width: 240, value: m => m.email },
  { id: 'hrmsName', header: 'HRMS name', width: 180, value: m => m.hrmsName },
  { id: 'designation', header: 'Designation', width: 190, value: m => m.designation },
  { id: 'hrmsEmail', header: 'HRMS email', width: 240, value: m => (m.hrms === 'email_differs' ? m.hrmsEmail : '') },
]

export default function PodsPage() {
  /* The day in the address bar (lib/useQueryState.ts) as a Dubai YYYY-MM-DD; none = today. */
  const [date, setDate] = useQueryState('date', '')
  const offset = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 0
    const n = Math.round((Date.parse(`${date}T00:00:00+04:00`) - dubaiMidnight(0).getTime()) / 864e5)
    return Number.isFinite(n) ? n : 0
  }, [date])
  const setOffset = (next: number | ((o: number) => number)) => {
    const n = typeof next === 'function' ? next(offset) : next
    setDate(n === 0 ? '' : dubaiMidnight(n).toLocaleDateString('en-CA', { timeZone: TZ }))
  }
  const day = useMemo(() => dubaiMidnight(offset), [offset])
  const from = new Date(day.getTime()).toISOString()
  const to = new Date(day.getTime() + 864e5).toISOString()
  const { data, isLoading, error } = usePods(from, to)
  const axisStart = day.getTime() + FIRST_HOUR * 3600_000
  const now = Date.now()
  const today = offset === 0

  const byPod = useMemo(() => {
    const m = new Map<string, PodBookingRow[]>()
    for (const b of data?.bookings ?? []) m.set(b.podId, [...(m.get(b.podId) ?? []), b])
    return m
  }, [data])
  const podRows = (data?.pods ?? []).filter(p => p.kind !== 'room')
  const roomRows = (data?.pods ?? []).filter(p => p.kind === 'room')
  const freeNow = today ? podRows.filter(p => !(byPod.get(p.id) ?? []).some(b => new Date(b.start).getTime() <= now && new Date(b.end).getTime() > now)) : []
  const pct = (t: number) => Math.min(100, Math.max(0, ((t - axisStart) / SPAN_MS) * 100))

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Pods" note="Who has each HRMS pod (online classes) and each room (offline classes) through the day. Times are Dubai." />
      <div className="flex flex-wrap items-center gap-2">
        <KIconButton label="Previous day" onClick={() => setOffset(o => o - 1)}><ChevronLeft size={16} /></KIconButton>
        <KButton onClick={() => setOffset(0)} title="Back to today" icon={<CalendarDays size={16} />}>{today ? 'Today' : day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ })}</KButton>
        <KIconButton label="Next day" onClick={() => setOffset(o => o + 1)}><ChevronRight size={16} /></KIconButton>
        {today && data?.configured && data.pods.length > 0 && (
          <span className="text-k-mute max-sm:w-full">
            {freeNow.length ? <>Free now: <b className="text-k-green">{freeNow.map(p => p.name).join(', ')}</b></> : <b className="text-k-red">Every pod is in use now</b>}
          </span>
        )}
      </div>

      {isLoading && <div className="flex justify-center py-12"><Spinner /></div>}
      {error && <KNotice tone="red">{(error as Error).message || 'The pods did not load'}</KNotice>}
      {data && !data.configured && <KNotice>Pods are not set up on this server yet (the HRMS link).</KNotice>}
      {data?.configured && !data.pods.length && <KNotice>The HRMS has none of the pods (Pod 4, Pod 6–11) as active meeting rooms.</KNotice>}

      {!!data?.pods.length && (
        <div className="overflow-x-auto rounded-[14px] border border-k-line bg-k-card">
          <div className="min-w-[860px] p-3">
            <div className="relative ml-28 h-5 text-xs text-k-mute">
              {Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => (
                <span key={i} className="absolute -translate-x-1/2" style={{ left: `${(i / (LAST_HOUR - FIRST_HOUR)) * 100}%` }}>{String(FIRST_HOUR + i).padStart(2, '0')}:00</span>
              ))}
            </div>
            {[podRows, roomRows].map((list, i) => list.length > 0 && (
              <div key={i}>
                {i === 1 && <p className="mt-3 border-t border-k-line pt-2 text-[13px] font-bold">Rooms for offline classes</p>}
            {list.map(p => (
              <div key={p.id} className="flex items-center border-t border-k-line py-1.5">
                <span className="flex w-28 shrink-0 items-center gap-1 text-[13px] font-semibold">{p.kind === 'room' ? <School className="h-3.5 w-3.5 opacity-60" /> : <DoorOpen className="h-3.5 w-3.5 opacity-60" />}{p.name}</span>
                <div className="relative h-10 flex-1 rounded bg-k-page">
                  {today && now > axisStart && now < axisStart + SPAN_MS && <span className="absolute inset-y-0 w-px bg-k-red-fill" style={{ left: `${pct(now)}%` }} />}
                  {(byPod.get(p.id) ?? []).map(b => {
                    const left = pct(new Date(b.start).getTime()), right = pct(new Date(b.end).getTime())
                    const tone = b.mine ? 'bg-k-blue text-white' : b.classId ? 'bg-k-violet-bg text-k-violet' : 'bg-k-raise text-k-ink2'
                    return (
                      <div key={b.id} className={`absolute inset-y-0.5 overflow-hidden rounded px-1.5 py-0.5 text-xs leading-tight ${tone}`}
                        style={{ left: `${left}%`, width: `${Math.max(0.8, right - left)}%` }}
                        title={`${at(b.start)}–${at(b.end)} ${b.title}${b.holder ? `, ${b.holder}` : ''}`}>
                        <span className="block truncate font-medium">{b.title.replace(/^Class: /, '')}</span>
                        <span className="block truncate">{at(b.start)}–{at(b.end)}{b.holder ? `, ${b.holder.replace(/^LMS class · /, '')}` : ''}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
              </div>
            ))}
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-k-mute">
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-k-blue" />Your classes</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-k-violet-bg" />Other classes</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-k-raise" />Staff meetings (HRMS)</span>
            </div>
          </div>
        </div>
      )}

      {!!data?.waiting.length && (
        <div className="rounded-[14px] border border-k-red-line bg-k-card p-4">
          <p className="mb-2 text-sm font-semibold text-k-red">Classes with no pod or room</p>
          <ul className="space-y-1 text-sm">
            {data.waiting.map(w => (
              <li key={w.classId} className={w.mine ? 'font-semibold text-k-link' : undefined}>
                {at(w.start)} {w.title}{w.mentor ? `, ${w.mentor}` : ''}: {w.state === 'no_room' ? (w.kind === 'room' ? (w.note || 'every room is booked then') : 'every pod is booked then') : 'waiting for the HRMS'}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!!data?.mentors?.length && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div><h2 className="text-base font-bold">Mentors teaching online this day</h2><p className="text-k-mute">Only office staff in Dubai get a pod. A mentor the HRMS doesn&apos;t know, or knows by another email, is worth checking.</p></div>
          <DataGrid id="pod-mentors" label="Mentors teaching online" rows={data.mentors} columns={MENTORS} rowId={m => m.id} exportName="pod-mentors" />
        </section>
      )}
    </div>
  )
}
