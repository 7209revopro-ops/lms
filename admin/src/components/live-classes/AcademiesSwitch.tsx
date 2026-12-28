'use client'

/* For a course shared by both academies: who this class is for. "This academy"
   is the default; "Both academies" lets the other academy's students on the
   same course see, book and join it, from one shared pool of seats. */
export function AcademiesSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const opt = (on: boolean, label: string) => (
    <button type="button" onClick={() => onChange(on)}
      className="flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-all"
      style={{ background: value === on ? 'var(--k-blue)' : 'var(--k-raise)', color: value === on ? '#fff' : 'var(--k-ink2)' }}>
      {label}
    </button>
  )
  return (
    <div>
      <label className="mb-1 block text-[13px] font-semibold" style={{ color: 'var(--k-ink2)' }}>Academies</label>
      <div className="flex gap-1 rounded-xl p-1" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
        {opt(false, 'This academy')}
        {opt(true, 'Both academies')}
      </div>
      {value && (
        <p className="mt-1 text-xs" style={{ color: 'var(--k-mute)' }}>
          Students of both academies on this course can book it — one shared set of seats.
        </p>
      )}
    </div>
  )
}
