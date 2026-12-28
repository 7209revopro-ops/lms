'use client'

import { useState, useEffect } from 'react'
import { CircleSlash, Plus, Trash2 } from 'lucide-react'
import { useMyAvailability, useUpdateMyAvailability, type AvailabilitySlot } from '@/lib/api/liveClasses'
import { useTimeOff, useRemoveTimeOff, timeOffLabel } from '@/lib/api/mentorCalendar'
import { TimeOffDialog } from '@/components/live-classes/TimeOffDialog'
import { Loading, Panel } from '@/components/ui/pageParts'
import { KButton, KIconButton, KInput, KNotice, KPageHeader, ask } from '@/components/kit'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function timeToMinutes(t: string) {
  const [h, m] = t.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function defaultSlot(dayOfWeek: number): AvailabilitySlot {
  return { dayOfWeek, startTime: '09:00', endTime: '10:00' }
}

/* ── Day row ──────────────────────────────────────────── */
function DayRow({
  day, slots, onChange, onAdd, onRemove,
}: {
  day:      number
  slots:    AvailabilitySlot[]
  onChange: (idx: number, field: 'startTime' | 'endTime', value: string) => void
  onAdd:    () => void
  onRemove: (idx: number) => void
}) {
  return (
    <div role="group" aria-label={DAYS[day]} className="grid gap-x-4 gap-y-2 py-3 sm:grid-cols-[130px_minmax(0,1fr)_auto] sm:items-start">
      <p className="flex min-h-10 items-center font-semibold">{DAYS[day]}</p>
      <div className="grid gap-2">
        {slots.length === 0 ? <p className="flex min-h-10 items-center text-k-mute max-sm:min-h-0">No slots</p> : slots.map((slot, idx) => {
          const invalid = timeToMinutes(slot.startTime) >= timeToMinutes(slot.endTime)
          return (
            <div key={idx}>
              <div className="flex items-center gap-2">
                <KInput type="time" aria-label={`${DAYS[day]} slot ${idx + 1} from`} value={slot.startTime} onChange={e => onChange(idx, 'startTime', e.target.value)} className="min-w-0 sm:w-[130px]" />
                <span className="text-k-mute">to</span>
                <KInput type="time" aria-label={`${DAYS[day]} slot ${idx + 1} to`} aria-invalid={invalid} value={slot.endTime} onChange={e => onChange(idx, 'endTime', e.target.value)} className={invalid ? 'min-w-0 border-k-red sm:w-[130px]' : 'min-w-0 sm:w-[130px]'} />
                <KIconButton label={`Remove ${DAYS[day]} slot ${idx + 1}`} onClick={() => onRemove(idx)} className="max-md:h-11 max-md:w-11"><Trash2 size={15} /></KIconButton>
              </div>
              {invalid && <p className="mt-1 text-[13px] text-k-red">End must be after start</p>}
            </div>
          )
        })}
      </div>
      {slots.length < 3 && <KButton icon={<Plus size={14} />} aria-label={`Add a slot on ${DAYS[day]}`} onClick={onAdd} className="w-fit">Add slot</KButton>}
    </div>
  )
}

/* ── Page ──────────────────────────────────────────────── */
export default function AvailabilityPage() {
  const { data: availability, isLoading } = useMyAvailability()
  const updateMutation = useUpdateMyAvailability()

  const [slots, setSlots] = useState<AvailabilitySlot[]>([])
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /* Sync from server when loaded */
  useEffect(() => {
    if (availability) setSlots(availability.slots ?? [])
  }, [availability])

  /* Group slots by day */
  const byDay: Record<number, AvailabilitySlot[]> = {}
  for (let d = 0; d < 7; d++) byDay[d] = []
  for (const s of slots) {
    const arr = byDay[s.dayOfWeek]
    if (arr) arr.push(s)
  }

  const handleChange = (day: number, idx: number, field: 'startTime' | 'endTime', value: string) => {
    const daySlots = byDay[day] ?? []
    const newDaySlots = daySlots.map((s, i) => i === idx ? { ...s, [field]: value } : s)
    setSlots(slots.filter(s => s.dayOfWeek !== day).concat(newDaySlots))
  }

  const handleAdd = (day: number) => {
    const daySlots = byDay[day] ?? []
    if (daySlots.length >= 3) return
    setSlots([...slots, defaultSlot(day)])
  }

  const handleRemove = (day: number, idx: number) => {
    const daySlots = byDay[day] ?? []
    const newDaySlots = daySlots.filter((_, i) => i !== idx)
    setSlots(slots.filter(s => s.dayOfWeek !== day).concat(newDaySlots))
  }

  const handleSave = async () => {
    setError(null)
    // Validate no invalid slots
    const invalid = slots.some(s => timeToMinutes(s.startTime) >= timeToMinutes(s.endTime))
    if (invalid) { setError('All slots must have an end time after start time'); return }
    try {
      await updateMutation.mutateAsync(slots)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? 'Failed to save availability')
    }
  }

  const totalSlots = slots.length

  const days = Object.values(byDay).filter(d => d.length > 0).length

  if (isLoading) return <Loading text="Loading availability" />

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="My availability" note="The weekly times when you can mentor. They repeat every week, and admins use them to schedule sessions. At most 3 slots a day.">
        <KButton tone="main" busy={updateMutation.isPending} onClick={handleSave}>{updateMutation.isPending ? 'Saving' : saved ? 'Saved' : 'Save'}</KButton>
      </KPageHeader>
      {error && <KNotice tone="red">{error}</KNotice>}
      <Panel title="Every week" note={totalSlots > 0 ? `${totalSlots} slot${totalSlots !== 1 ? 's' : ''} across ${days} day${days !== 1 ? 's' : ''}` : 'No slots yet'}>
        <div className="-my-3 divide-y divide-k-line">
          {[1, 2, 3, 4, 5, 6, 0].map(day => (
            <DayRow
              key={day}
              day={day}
              slots={byDay[day] ?? []}
              onChange={(idx, field, value) => handleChange(day, idx, field, value)}
              onAdd={() => handleAdd(day)}
              onRemove={(idx) => handleRemove(day, idx)}
            />
          ))}
        </div>
      </Panel>
      <TimeOffSection />
    </div>
  )
}

/* ── Time off (2026-10-23) ────────────────────────────────────────────────
   One-off "not available" — a day, a week, an afternoon. Nobody books you
   inside it: no class, programme or session, from any portal. */
const TZ = 'Asia/Dubai'
function TimeOffSection() {
  const { data: offs, isLoading } = useTimeOff('me')
  const remove = useRemoveTimeOff()
  const [open, setOpen] = useState(false)
  return (
    <Panel title="Not available" note="Leave, an appointment or a day off. Nobody can book you then, from the LMS, the CS Portal or the CRMs. Times are Dubai time."
      action={<KButton icon={<CircleSlash size={15} />} onClick={() => setOpen(true)}>Mark not available</KButton>}>
      {isLoading ? <p className="text-k-mute">Loading</p>
        : !offs?.length ? <p className="text-k-mute">Nothing marked. You can be booked in your free hours.</p>
        : (
          <ul className="-my-2 divide-y divide-k-line">
            {offs.map(t => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0"><p className="font-medium">{timeOffLabel(t, TZ)}</p>{(t.reason || t.createdByName) && <p className="break-words text-[13px] text-k-mute">{[t.reason, t.createdByName && `marked by ${t.createdByName}`].filter(Boolean).join(', ')}</p>}</div>
                <KIconButton label={`Take away ${timeOffLabel(t, TZ)}`} disabled={remove.isPending} className="max-md:h-11 max-md:w-11"
                  onClick={async () => { if (await ask(`Take away "${timeOffLabel(t, TZ)}"? You can be booked then again.`, 'Take away')) remove.mutate({ mentorId: 'me', id: t.id }) }}><Trash2 size={15} /></KIconButton>
              </li>
            ))}
          </ul>
        )}
      {open && <TimeOffDialog mentorId="me" mentorName="you" tz={TZ} onClose={() => setOpen(false)} />}
    </Panel>
  )
}
