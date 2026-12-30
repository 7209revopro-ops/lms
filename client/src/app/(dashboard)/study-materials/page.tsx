'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, Check, ClipboardList, ExternalLink, FileText, FolderOpen, Link2, Lock, PlayCircle, Presentation } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { useAfterClass, useRecordingWatched, dueWords, type AfterClassRow, type ClassMaterial } from '@/lib/api/afterClass'
import { useAllLiveClasses } from '@/lib/api/liveClasses'
import { assignmentHref } from '@/components/after-class/AfterClass'

/* Study materials, module by module (the user, 2026-12-30). A class's notes, slides and assignment open when
   the class ends; a class still to come shows as locked with its time, so a lock says when it opens. */

const NEW_FOR = 3 * 86_400_000
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const KIND_ICON = { notes: FileText, slides: Presentation, file: FileText, link: Link2 } as const

function Pill({ tone, children }: { tone: 'blue' | 'green' | 'amber' | 'red' | 'gray'; children: React.ReactNode }) {
  const c = { blue: ['#E6F0FF', 'var(--color-primary)'], green: ['#E6F7EC', '#15803D'], amber: ['#FFF4D6', '#B45309'], red: ['#FEE2E2', '#DC2626'], gray: ['var(--color-bg-muted)', 'var(--color-text-secondary)'] }[tone]
  return <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-bold" style={{ background: c[0], color: c[1] }}>{children}</span>
}

function MaterialRow({ m, fresh }: { m: ClassMaterial; fresh: boolean }) {
  const Icon = KIND_ICON[m.kind] ?? FileText
  return (
    <a href={m.url} target="_blank" rel="noopener noreferrer" className="flex min-h-[52px] items-center gap-3 rounded-2xl border-2 border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 transition-colors hover:border-[var(--color-primary)]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: '#E6F0FF', color: 'var(--color-primary)' }}><Icon size={18} /></span>
      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--color-text-primary)]">{m.title}</span>
      {fresh && <Pill tone="blue">New</Pill>}
      <ExternalLink size={15} className="shrink-0 text-[var(--color-text-muted)]" aria-hidden />
    </a>
  )
}

function AssignmentRow({ r }: { r: AfterClassRow }) {
  if (!r.taskCount) return null
  const s = r.submission
  const pill = !s ? <Pill tone={r.late ? 'red' : 'blue'}>{r.late ? 'Late' : 'To do'}</Pill>
    : s.status === 'pending' ? <Pill tone="amber">In review</Pill>
    : s.status === 'rejected' ? <Pill tone="red">Redo</Pill>
    : <Pill tone="green"><Check size={12} strokeWidth={3} />Approved</Pill>
  return (
    <Link href={s ? '/assignments' : assignmentHref(r)} className="flex min-h-[52px] items-center gap-3 rounded-2xl border-2 border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 transition-colors hover:border-[var(--color-primary)]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: '#FFF4D6', color: '#B45309' }}><ClipboardList size={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-[var(--color-text-primary)]">{r.tasks[0]?.title ?? 'Assignment'}</span>
        <span className="block truncate text-[12.5px] font-medium text-[var(--color-text-secondary)]">
          {s?.status === 'rejected' && s.reason ? `Mentor: ${s.reason}` : !s ? dueWords(r.dueAt) : `Sent ${day(s.submittedAt)}`}
        </span>
      </span>
      {pill}
    </Link>
  )
}

/* A class streamed here plays on its watch page, which records the unlock itself. One held on Zoom or Meet
   keeps its recording as an outside link: opening it from here is what unlocks. */
const LIP = { minHeight: 42, padding: '0 16px', borderRadius: 14, fontSize: 14 } as const
function RecordingButton({ r }: { r: AfterClassRow }) {
  const watched = useRecordingWatched()
  const { data: all } = useAllLiveClasses('all')
  if (r.recordingOnPage) return <Link href={`/live-classes/${r.id}/watch`} className="btn-lip mt-3 inline-flex" style={LIP}><PlayCircle size={17} />Watch the recording</Link>
  const url = all?.find(l => l.id === r.id)?.recordingUrl
  if (!url) return <Link href="/class-bookings" className="btn-lip mt-3 inline-flex" style={LIP}><PlayCircle size={17} />Find the recording on the schedule</Link>
  return <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => watched.mutate(r.id)} className="btn-lip mt-3 inline-flex" style={LIP}><PlayCircle size={17} />Watch the recording</a>
}

function ClassBlock({ r }: { r: AfterClassRow }) {
  const fresh = !!r.endedAt && Date.now() - new Date(r.endedAt).getTime() < NEW_FOR
  const opens = [r.materialCount ? `${r.materialCount} study material${r.materialCount === 1 ? '' : 's'}` : '', r.taskCount ? 'the assignment' : ''].filter(Boolean).join(' and ')
  return (
    <div id={`class-${r.id}`} className="scroll-mt-24">
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="text-[15px] font-bold" style={{ color: 'var(--color-heading)' }}>{r.title}</h3>
        <span className="text-[12.5px] font-medium text-[var(--color-text-muted)]">{r.state === 'upcoming' ? when(r.scheduledStart) : day(r.scheduledStart)}</span>
        {r.state === 'unlocked' && fresh && <Pill tone="green">Just opened</Pill>}
      </div>

      {r.state === 'upcoming' && (
        <div className="flex min-h-[52px] items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--color-border)] px-3 py-2 text-[var(--color-text-muted)]">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-bg-muted)]"><Lock size={17} /></span>
          <span className="min-w-0 flex-1 text-[14px] font-semibold">{opens ? `Opens after the class: ${opens}` : 'Opens after the class'}</span>
          <CalendarClock size={16} className="shrink-0" aria-hidden />
        </div>
      )}

      {r.state === 'needs_recording' && (
        <div className="rounded-2xl border-2 border-[#F2B531] bg-[#FFF8E1] p-3.5">
          <p className="text-[14.5px] font-bold" style={{ color: '#5A3306' }}>You missed this class</p>
          <p className="mt-0.5 text-[13.5px] font-medium" style={{ color: '#7A4A0C' }}>Watch the recording to open {opens || 'what was shared'}.</p>
          <RecordingButton r={r} />
        </div>
      )}

      {r.state === 'unlocked' && (
        <div className="flex flex-col gap-2">
          {r.materials.map(m => <MaterialRow key={m.id} m={m} fresh={fresh} />)}
          {r.hasRecording && r.recordingOnPage && (
            <Link href={`/live-classes/${r.id}/watch`} className="flex min-h-[52px] items-center gap-3 rounded-2xl border-2 border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 transition-colors hover:border-[var(--color-primary)]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: '#F3E8FF', color: '#7E22CE' }}><PlayCircle size={18} /></span>
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--color-text-primary)]">Recording</span>
            </Link>
          )}
          <AssignmentRow r={r} />
        </div>
      )}
    </div>
  )
}

const FIRST = 5

function ModuleCard({ g }: { g: { title: string; course: string; total: number; done: number; rows: AfterClassRow[] } }) {
  const [all, setAll] = useState(false)
  /* Arriving at one class (#class-…) that sits under "more": open the list and go to it. */
  useEffect(() => {
    const id = window.location.hash.replace('#class-', '')
    if (!id || !g.rows.some(r => r.id === id)) return
    if (g.rows.findIndex(r => r.id === id) >= FIRST) setAll(true)
    const t = setTimeout(() => document.getElementById(`class-${id}`)?.scrollIntoView({ block: 'start' }), 80)
    return () => clearTimeout(t)
  }, [g.rows])
  const rows = all ? g.rows : g.rows.slice(0, FIRST)
  return (
    <section className="card-lip p-4 sm:p-5">
      <h2 className="text-[19px] leading-6">{g.title}</h2>
      <p className="mt-0.5 text-[13px] font-medium text-[var(--color-text-muted)]">{g.course ? `${g.course} · ` : ''}{g.done} of {g.total} classes done</p>
      <div className="mb-4 mt-2.5 h-2.5 overflow-hidden rounded-full bg-[var(--color-border)]"><div className="h-full rounded-full bg-[#22C55E] transition-[width] duration-500" style={{ width: `${g.total ? g.done / g.total * 100 : 0}%` }} /></div>
      <div className="flex flex-col gap-4">{rows.map(r => <ClassBlock key={r.id} r={r} />)}</div>
      {g.rows.length > FIRST && (
        <button type="button" onClick={() => setAll(v => !v)} className="mt-4 min-h-[44px] w-full rounded-2xl border-2 border-[var(--color-border)] text-sm font-bold text-[var(--color-primary)]">
          {all ? 'Show fewer' : `Show ${g.rows.length - FIRST} more classes`}
        </button>
      )}
    </section>
  )
}

export default function StudyMaterialsPage() {
  const { data, isLoading, isError, refetch } = useAfterClass()

  /* Module by module, each in class order. */
  const groups = useMemo(() => {
    const by = new Map<string, { title: string; course: string; rows: AfterClassRow[] }>()
    for (const r of data ?? []) {
      const key = r.module?.id ?? `course-${r.course?.id ?? 'none'}`
      const g = by.get(key) ?? { title: r.module?.title ?? r.course?.title ?? 'Classes', course: r.module ? r.course?.title ?? '' : '', rows: [] }
      g.rows.push(r); by.set(key, g)
    }
    const t = (r: AfterClassRow) => new Date(r.scheduledStart).getTime()
    const up = (r: AfterClassRow) => r.state === 'upcoming'
    /* What just opened first (newest ended class on top), then the classes still to come, soonest first.
       A finished class that shared nothing is counted but not listed. */
    return [...by.values()].map(g => ({
      ...g, total: g.rows.length, done: g.rows.filter(r => !up(r)).length,
      rows: g.rows.filter(r => r.state !== 'unlocked' || r.materialCount > 0 || r.taskCount > 0 || r.hasRecording)
        .sort((a, b) => Number(up(a)) - Number(up(b)) || (up(a) ? t(a) - t(b) : t(b) - t(a))),
    })).filter(g => g.rows.length)
      /* The module with the newest ended class first. */
      .sort((a, b) => Math.max(...b.rows.filter(r => r.state !== 'upcoming').map(t), 0) - Math.max(...a.rows.filter(r => r.state !== 'upcoming').map(t), 0))
  }, [data])

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="mb-5">
        <h1 className="flex items-center gap-2 text-xl font-bold" style={{ color: 'var(--color-text-primary)' }}><FolderOpen size={20} style={{ color: 'var(--color-primary)' }} />Study materials</h1>
        <p className="mt-0.5 text-sm" style={{ color: 'var(--color-text-muted)' }}>Notes, slides and the assignment open when each class ends.</p>
      </div>

      {isLoading ? <div className="card-lip flex justify-center p-10"><Spinner /></div>
        : isError ? <div className="card-lip p-6 text-center"><p className="text-sm font-semibold">The study materials could not be loaded.</p><button type="button" onClick={() => void refetch()} className="mt-3 text-sm font-bold text-[var(--color-primary)]">Try again</button></div>
        : !groups.length ? (
          <div className="card-lip p-8 text-center">
            <FolderOpen size={24} className="mx-auto mb-2 text-[var(--color-text-muted)]" />
            <p className="text-[15px] font-bold" style={{ color: 'var(--color-heading)' }}>Nothing here yet</p>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Book a class: its study materials and assignment open here when it ends.</p>
            <Link href="/class-bookings" className="btn-lip mt-4 inline-flex" style={{ minHeight: 44, padding: '0 18px', borderRadius: 14, fontSize: 14 }}>See the class schedule</Link>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map(g => <ModuleCard key={g.title + g.course} g={g} />)}
          </div>
        )}
    </div>
  )
}
