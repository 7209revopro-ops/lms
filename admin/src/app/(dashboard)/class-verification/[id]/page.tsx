'use client'

/* ─────────────────────────────────────────────────────────────
   One class's verification: every booked student — phone, their CS from the
   CS Portal, how the LMS saw them join — with Present / Absent for
   the mentor to confirm or correct and an optional note, then a short review
   of the class. Submit saves the marks and the review and verifies the class
   (POST /admin/class-verification/:id). Re-submitting edits it.
───────────────────────────────────────────────────────────── */
import { use, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Star, Phone, UserCheck, UserX, Download } from 'lucide-react'
import { useVerifyClass, useSubmitVerification, type VerifyStudent } from '@/lib/api/classVerification'
import { useToast } from '@/store/ui.store'
import Spinner from '@/components/ui/Spinner'
import { BackLink, LinkButton } from '@/components/courses/LinkButton'
import { KButton, KEmpty, KField, KInput, KNotice, KPageHeader, KSearch, KSelect, KStatus } from '@/components/kit'

type Mark = { status: 'attended' | 'missed'; note: string }

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const BOX = 'rounded-[14px] border border-k-line bg-k-card'
const AREA = 'w-full rounded-[10px] border border-k-line bg-k-card px-3 py-2 disabled:opacity-50'
const TD = 'px-4 py-2.5 max-md:block max-md:px-0 max-md:py-0'

/* What the LMS saw, before the mentor's mark: joined (and how), or not. */
function joinedLabel(s: VerifyStudent): string {
  if (s.joinedAt) return `Joined ${new Date(s.joinedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}${s.joinedVia === 'click' ? ' (link)' : s.joinedVia === 'livekit' ? ' (in-app)' : ''}`
  return 'No join recorded'
}

/* A CSV with a BOM opens straight in Excel with accents and Malayalam intact —
   the same export the other admin pages use. */
function downloadCsv(name: string, head: string[], rows: unknown[][]) {
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const blob = new Blob(['﻿' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
}
const dubai = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
const NONE = '__none__'

export default function VerifyClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const toast = useToast()
  const { data: cls, isLoading, isError } = useVerifyClass(id)
  const submit = useSubmitVerification(id)
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const [rating, setRating] = useState(0)
  const [topics, setTopics] = useState('')
  const [issues, setIssues] = useState('')
  const [q, setQ] = useState('')
  const [fAtt, setFAtt] = useState<'' | 'attended' | 'missed'>('')
  const [fJoin, setFJoin] = useState<'' | 'joined' | 'none'>('')
  const [fCs, setFCs] = useState('')
  const [fTeam, setFTeam] = useState('')

  const students = cls?.students ?? []
  const csChoices = useMemo(() => [...new Set(students.map(s => s.cs).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b)), [students])
  const teamChoices = useMemo(() => [...new Set(students.map(s => s.team).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b)), [students])
  /* Filters only hide rows: every student's mark is still sent on submit. */
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return students.filter(s => {
      const st = marks[s.bookingId]?.status ?? 'missed'
      if (fAtt && st !== fAtt) return false
      if (fJoin === 'joined' && !s.joinedAt) return false
      if (fJoin === 'none' && s.joinedAt) return false
      if (fCs && (fCs === NONE ? !!s.cs : s.cs !== fCs)) return false
      if (fTeam && (fTeam === NONE ? !!s.team : s.team !== fTeam)) return false
      if (needle && ![s.name, s.email, s.phone, s.studentCode].some(v => v?.toLowerCase().includes(needle))) return false
      return true
    })
  }, [students, marks, q, fAtt, fJoin, fCs, fTeam])
  const filtered = !!(q.trim() || fAtt || fJoin || fCs || fTeam)

  /* Start from what is stored: the automatic Present/Absent (an unmarked seat
     counts as present if a join was recorded), and any earlier review. */
  useEffect(() => {
    if (!cls) return
    setMarks(Object.fromEntries(cls.students.map(s => [s.bookingId, {
      status: s.status === 'booked' ? (s.joinedAt ? 'attended' : 'missed') : s.status,
      note: s.note ?? '',
    }])))
    setRating(cls.review.rating ?? 0)
    setTopics(cls.review.topics ?? '')
    setIssues(cls.review.issues ?? '')
  }, [cls])

  if (isLoading) return <div className="flex justify-center py-24"><Spinner size={24} /></div>
  if (isError || !cls) {
    return <KEmpty title="Class not found, or not yours to verify." action={<LinkButton href="/class-verification">Back to class verification</LinkButton>} />
  }

  const present = Object.values(marks).filter(m => m.status === 'attended').length
  const setMark = (bookingId: string, patch: Partial<Mark>) =>
    setMarks(m => ({ ...m, [bookingId]: { ...(m[bookingId] ?? { status: 'missed', note: '' }), ...patch } }))

  function onExport() {
    if (!cls) return
    const day = new Date(cls.scheduledStart).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' })
    const slug = cls.title.trim().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'class'
    downloadCsv(`${slug}-${day}-attendance.csv`,
      ['Student', 'Email', 'Student code', 'Phone', 'CS', 'Team', 'LMS saw', 'Joined at (Dubai)', 'Attendance', 'Note'],
      shown.map(s => {
        const m = marks[s.bookingId] ?? { status: 'missed', note: '' }
        return [s.name, s.email ?? '', s.studentCode ?? '', s.phone ?? '', s.cs ?? (s.csOpen ? 'No CS yet' : ''), s.team ?? '',
          s.joinedAt ? `Joined${s.joinedVia === 'click' ? ' (link)' : s.joinedVia === 'livekit' ? ' (in-app)' : ''}` : 'No join recorded',
          s.joinedAt ? dubai(s.joinedAt) : '', m.status === 'attended' ? 'Present' : 'Absent', m.note]
      }))
  }

  async function onSubmit() {
    if (!rating) { toast.error('Give the class a rating, 1 to 5, first.'); return }
    try {
      const r = await submit.mutateAsync({
        marks: Object.entries(marks).map(([bookingId, m]) => ({ bookingId, status: m.status, ...(m.note.trim() ? { note: m.note.trim() } : {}) })),
        rating, topics: topics.trim(), issues: issues.trim(),
      })
      toast.success(`Attendance verified, ${r.marked} student${r.marked === 1 ? '' : 's'} saved`)
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message
      toast.error(msg ?? 'Could not save the verification.')
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid gap-1">
        <BackLink href="/class-verification">Class verification</BackLink>
        <KPageHeader title={cls.title} note={[when(cls.scheduledStart), `${cls.durationMins} min`, cls.course?.title, cls.isOnline ? 'online' : `in person${cls.location ? ` at ${[cls.location, cls.room].filter(Boolean).join(', ')}` : ''}`, cls.mentor?.name].filter(Boolean).join(', ')}>
          <KStatus tone={cls.status === 'verified' ? 'green' : cls.status === 'overdue' ? 'red' : 'amber'}>
            {cls.status === 'verified' ? `Verified${cls.verifiedBy ? ` by ${cls.verifiedBy}` : ''}${cls.verifiedAt ? `, ${when(cls.verifiedAt)}` : ''}` : cls.status === 'overdue' ? 'Overdue' : 'Waiting for verification'}
          </KStatus>
        </KPageHeader>
      </div>

      {!cls.ended && <KNotice tone="amber">This class has not ended yet. Attendance can be verified once it has.</KNotice>}

      <section className={BOX}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-k-line px-4 py-3">
          <h2 className="text-base font-bold">Students ({cls.students.length})</h2>
          <p className="font-semibold"><span className="text-k-green">{present} present</span>, <span className="text-k-red">{cls.students.length - present} absent</span></p>
        </div>
        {cls.students.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 border-b border-k-line px-4 py-3">
            <KSearch label="Name, email, phone, code" value={q} onChange={setQ} className="w-full sm:w-60" />
            <KSelect aria-label="Attendance" value={fAtt} onChange={e => setFAtt(e.target.value as typeof fAtt)} className="w-auto">
              <option value="">All attendance</option><option value="attended">Present</option><option value="missed">Absent</option>
            </KSelect>
            <KSelect aria-label="What the LMS saw" value={fJoin} onChange={e => setFJoin(e.target.value as typeof fJoin)} className="w-auto">
              <option value="">LMS saw: all</option><option value="joined">Joined</option><option value="none">No join recorded</option>
            </KSelect>
            <KSelect aria-label="CS" value={fCs} onChange={e => setFCs(e.target.value)} className="w-auto max-w-[200px]">
              <option value="">All CS</option><option value={NONE}>No CS</option>
              {csChoices.map(c => <option key={c} value={c}>{c}</option>)}
            </KSelect>
            <KSelect aria-label="Team" value={fTeam} onChange={e => setFTeam(e.target.value)} className="w-auto max-w-[200px]">
              <option value="">All teams</option><option value={NONE}>No team</option>
              {teamChoices.map(t => <option key={t} value={t}>{t}</option>)}
            </KSelect>
            {filtered && <KButton tone="quiet" onClick={() => { setQ(''); setFAtt(''); setFJoin(''); setFCs(''); setFTeam('') }}>Clear filters</KButton>}
            <span className="flex-1" />
            <span className="text-[13px] text-k-mute">Showing {shown.length.toLocaleString()} of {cls.students.length.toLocaleString()}</span>
            <KButton icon={<Download size={15} />} onClick={onExport} disabled={!shown.length}>Export to Excel</KButton>
          </div>
        )}
        {!cls.students.length ? <KEmpty title="Nobody was booked on this class." /> : !shown.length ? <KEmpty title="No students match these filters." /> : (
          <div className="md:overflow-x-auto">
            {/* A register of fields, so a table on a computer and a stack of students on a phone. */}
            <table className="w-full text-left max-md:block">
              <thead className="max-md:hidden"><tr className="text-[13px] text-k-mute">{['Student', 'Phone', 'CS in the CS Portal', 'LMS saw', 'Attendance', 'Note'].map(h => <th key={h} className="whitespace-nowrap px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead>
              <tbody className="max-md:block">
                {shown.map(s => {
                  const m = marks[s.bookingId] ?? { status: 'missed' as const, note: '' }
                  return (
                    <tr key={s.bookingId} className="border-t border-k-line max-md:grid max-md:gap-1.5 max-md:px-4 max-md:py-3">
                      <td className={TD}><b>{s.name}</b><p className="break-all text-[13px] text-k-mute">{[s.email, s.studentCode].filter(Boolean).join(', ')}</p></td>
                      <td className={`${TD} whitespace-nowrap`}>{s.phone ? <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1 hover:text-k-link hover:underline max-md:min-h-11"><Phone size={13} aria-hidden />{s.phone}</a> : <span className="text-k-mute max-md:hidden">—</span>}</td>
                      <td className={TD}>{[s.cs ?? (s.csOpen ? 'No CS yet' : ''), s.team].filter(Boolean).join(', ') || <span className="text-k-mute max-md:hidden">—</span>}</td>
                      <td className={`${TD} ${s.joinedAt ? 'text-k-green' : 'text-k-mute'}`}>{joinedLabel(s)}</td>
                      <td className={TD}>
                        <div role="group" aria-label={`Attendance of ${s.name}`} className="inline-flex overflow-hidden rounded-[10px] border border-k-line max-md:w-full">
                          {(['attended', 'missed'] as const).map(v => {
                            const on = m.status === v, Icon = v === 'attended' ? UserCheck : UserX
                            return (
                              <button key={v} type="button" aria-pressed={on} disabled={!cls.ended} onClick={() => setMark(s.bookingId, { status: v })}
                                className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 px-3 text-[13px] font-semibold disabled:opacity-50 max-md:min-h-11 ${on ? (v === 'attended' ? 'bg-k-green-bg text-k-green' : 'bg-k-red-bg text-k-red') : 'text-k-mute hover:bg-k-raise'}`}>
                                <Icon size={14} aria-hidden />{v === 'attended' ? 'Present' : 'Absent'}
                              </button>
                            )
                          })}
                        </div>
                      </td>
                      <td className={TD}><KInput aria-label={`Note about ${s.name}`} value={m.note} maxLength={500} disabled={!cls.ended} onChange={e => setMark(s.bookingId, { note: e.target.value })} placeholder="Optional note" className="min-w-[180px]" /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={`grid gap-4 p-5 ${BOX}`}>
        <h2 className="text-base font-bold">Class review</h2>
        <div>
          <p className="mb-1 font-semibold">How did the class go?</p>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map(n => (
              <button key={n} type="button" disabled={!cls.ended} onClick={() => setRating(n)} aria-label={`${n} of 5`} aria-pressed={rating === n} className="grid h-11 w-9 place-items-center disabled:opacity-50">
                <Star size={26} fill={n <= rating ? 'currentColor' : 'none'} className={n <= rating ? 'text-k-amber' : 'text-k-mute'} />
              </button>
            ))}
          </div>
        </div>
        <KField label="Topics covered"><textarea value={topics} onChange={e => setTopics(e.target.value)} maxLength={2000} rows={2} disabled={!cls.ended} className={AREA} /></KField>
        <KField label="Issues" hint="Optional"><textarea value={issues} onChange={e => setIssues(e.target.value)} maxLength={2000} rows={2} disabled={!cls.ended} placeholder="Audio, connection, students who left early" className={AREA} /></KField>
        <KButton tone="main" className="w-fit" busy={submit.isPending} disabled={!cls.ended} icon={<CheckCircle2 size={16} />} onClick={() => void onSubmit()}>{cls.status === 'verified' ? 'Save changes' : 'Verify attendance'}</KButton>
      </section>
    </div>
  )
}
