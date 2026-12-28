'use client'

import { useState } from 'react'
import { KButton, KDialog, KNotice } from '@/components/kit'
import { useMarkTimeOff, wallInZone, timeOffLabel, refusal, type AlreadyBooked } from '@/lib/api/mentorCalendar'

/* "Not available" for a mentor (2026-10-23): whole days, or from one time to another. From then on no portal books
   them inside it. What was already booked there is shown back — it stays; moving or cancelling it is up to whoever
   booked it. Used by the Mentor Calendar and the Availability page. */
export function TimeOffDialog({ mentorId, mentorName, tz, onClose }: {
  /** 'me' for the caller's own. */
  mentorId: string | 'me'
  mentorName: string
  tz: string
  onClose: () => void
}) {
  const mark = useMarkTimeOff()
  const today = new Date().toLocaleDateString('en-CA', { timeZone: tz })
  const [f, setF] = useState({ allDay: true, fromDate: today, toDate: today, fromTime: '14:00', toTime: '18:00', reason: '' })
  const [err, setErr] = useState('')
  const [booked, setBooked] = useState<AlreadyBooked[] | null>(null)
  const set = (k: keyof typeof f, v: unknown) => setF(x => ({ ...x, [k]: v }))

  const span = () => {
    if (f.allDay) {
      const end = new Date(`${f.toDate}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 1)
      return { startsAt: wallInZone(f.fromDate, '00:00', tz), endsAt: wallInZone(end.toISOString().slice(0, 10), '00:00', tz) }
    }
    return { startsAt: wallInZone(f.fromDate, f.fromTime, tz), endsAt: wallInZone(f.toDate, f.toTime, tz) }
  }
  const { startsAt, endsAt } = span()
  const valid = !Number.isNaN(startsAt.getTime()) && !Number.isNaN(endsAt.getTime()) && endsAt > startsAt

  const submit = async () => {
    setErr('')
    try {
      const r = await mark.mutateAsync({ mentorId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), allDay: f.allDay, reason: f.reason.trim() })
      if (r.alreadyBooked?.length) setBooked(r.alreadyBooked)
      else onClose()
    } catch (e) { setErr(refusal(e, 'Could not save it')) }
  }

  const at = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const field = 'w-full min-h-10 rounded-[10px] border border-k-line bg-k-card px-3 py-2'
  return (
    <KDialog open onClose={onClose} title={booked ? `Marked. ${mentorName} can't be booked then` : mentorId === 'me' ? 'Mark yourself not available' : `Mark ${mentorName} not available`}
      footer={booked ? <KButton tone="main" onClick={onClose}>Done</KButton> : <><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={mark.isPending} disabled={!valid} onClick={() => void submit()}>Mark not available</KButton></>}>
      <div className="grid gap-3.5">
        {booked ? (
          <>
            <p>These were already booked inside it and still stand. Move or cancel them if they shouldn't:</p>
            <ul className="divide-y divide-k-line rounded-[10px] border border-k-line">
              {booked.map(b => (
                <li key={`${b.kind}-${b.id}`} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>{b.title || (b.kind === 'class' ? 'Class' : 'Session')}<span className="ml-1.5 text-[13px] text-k-mute">{b.kind === 'class' ? 'class' : 'session'}</span></span>
                  <span className="shrink-0 text-[13px] text-k-mute">{at(b.startsAt)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="text-k-mute">Nobody can book {mentorId === 'me' ? 'you' : 'them'} in this time: no class, programme or session, from the LMS, the CS Portal or the CRMs. Times are {tz.replace('_', ' ')}.</p>
            <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={f.allDay} onChange={e => set('allDay', e.target.checked)} />Whole days</label>
            {f.allDay ? (
              <div className="grid sm:grid-cols-2 gap-2">
                <label className="grid gap-1 text-[13px] font-semibold">From<input type="date" className={field} value={f.fromDate} min={today} onChange={e => { set('fromDate', e.target.value); if (e.target.value > f.toDate) set('toDate', e.target.value) }} /></label>
                <label className="grid gap-1 text-[13px] font-semibold">To (included)<input type="date" className={field} value={f.toDate} min={f.fromDate} onChange={e => set('toDate', e.target.value)} /></label>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                <label className="grid gap-1 text-[13px] font-semibold">From<input type="date" className={field} value={f.fromDate} min={today} onChange={e => { set('fromDate', e.target.value); if (e.target.value > f.toDate) set('toDate', e.target.value) }} /></label>
                <label className="grid gap-1 text-[13px] font-semibold">at<input type="time" className={field} value={f.fromTime} onChange={e => set('fromTime', e.target.value)} /></label>
                <label className="grid gap-1 text-[13px] font-semibold">To<input type="date" className={field} value={f.toDate} min={f.fromDate} onChange={e => set('toDate', e.target.value)} /></label>
                <label className="grid gap-1 text-[13px] font-semibold">at<input type="time" className={field} value={f.toTime} onChange={e => set('toTime', e.target.value)} /></label>
              </div>
            )}
            <input className={field} maxLength={300} aria-label="Reason" placeholder="Reason (optional), only the mentor and admins see it" value={f.reason} onChange={e => set('reason', e.target.value)} />
            {valid ? <p className="text-k-mute">Not available: {timeOffLabel({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), allDay: f.allDay }, tz)}</p>
              : <p className="text-k-red">The end must be after the start.</p>}
            {err && <KNotice tone="red">{err}</KNotice>}
          </>
        )}
      </div>
    </KDialog>
  )
}
