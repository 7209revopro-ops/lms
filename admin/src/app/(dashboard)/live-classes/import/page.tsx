'use client'

/* Import timetable — upload a weekly timetable (.xlsx), preview every class it
   would create, choose what to keep, then import. Nothing is written until
   "Import"; every import can be undone. Backend: classImport.service.ts */
import { useCallback, useEffect, useRef, useState } from 'react'
import readXlsxFile from 'read-excel-file/browser'
import { useQueryClient } from '@tanstack/react-query'
import {
  FileSpreadsheet, Upload, Download, CheckCircle2, AlertTriangle,
  Video, Monitor, Building2, RotateCcw, Undo2, Loader2, CalendarDays, Users,
} from 'lucide-react'
import { useCourses } from '@/lib/api/courses'
import { useOrganizations } from '@/lib/api/organizations'
import { useCurrentUser } from '@/lib/api/user'
import { CLASS_LANGUAGES } from '@/lib/languages'
import {
  usePreviewImport, useStartImport, useImportJob, useImportJobs, useResumeImport, useUndoImport, importKeys,
  type ImportSettings, type PreviewResult, type PreviewRow, type RowOverride, type ImportPlatform,
} from '@/lib/api/classImport'
import Spinner from '@/components/ui/Spinner'
import { useToast } from '@/store/ui.store'
import { DataGrid, KButton, KField, KInput, KNotice, KPageHeader, KSegment, KSelect, KStatus, ask, type GridColumn, type KTone } from '@/components/kit'
import { BackLink, LinkButton } from '@/components/courses/LinkButton'
import { getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'

/* ── look ─────────────────────────────────────────────── */
const BOX = 'min-w-0 rounded-[14px] border border-k-line bg-k-card p-5'
const PICK = 'h-9 max-w-[240px] rounded-[10px] border border-k-line bg-k-card px-2 text-[13px]'

const STATUS: Record<PreviewRow['status'], { tone: KTone; t: string }> = {
  ready:   { tone: 'green', t: 'Ready' },
  warning: { tone: 'amber', t: 'Check' },
  error:   { tone: 'red',   t: 'Blocked' },
}
const OCC = {
  new:      { c: 'var(--k-link)', bg: 'var(--k-tint)' },
  exists:   { c: 'var(--k-mute)', bg: 'var(--k-raise)' },
  conflict: { c: 'var(--k-amber)', bg: 'var(--k-amber-bg)' },
  past:     { c: 'var(--k-mute)', bg: 'var(--k-card)' },
} as const

/* "MALAYALAM BATCH" means Malayalam, in any case. A label that names exactly one
   language sets the class language: on 2 Oct a Malayalam batch went in as
   English, because only the file name was ever read, and only when the label
   was still empty. A label naming two ("ENG/HINDI") is left to the dropdown. */
function languageNamedIn(text: string): string | undefined {
  if (text.includes('/')) return undefined
  const hits = CLASS_LANGUAGES.filter(l => !l.value.includes('/')
    && new RegExp(`\\b${l.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text))
  return hits.length === 1 ? hits[0]!.value : undefined
}

/* ── reading the workbook (in the browser — the file is never uploaded) ── */
type SheetRow = Record<string, string>

function cellText(v: unknown, header: string): string {
  if (v == null) return ''
  const hm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  if (v instanceof Date) return hm(v.getUTCHours(), v.getUTCMinutes())
  if (typeof v === 'number') {
    /* A time cell stored as a fraction of a day (0.5 = 12:00). */
    if (/time|start|end/i.test(header) && v >= 0 && v < 1) {
      const mins = Math.round(v * 1440)
      return hm(Math.floor(mins / 60) % 24, mins % 60)
    }
    return String(v)
  }
  return String(v).trim()
}

async function readWorkbook(file: File): Promise<{ sheet: string; rows: SheetRow[] }> {
  const sheets = await readXlsxFile(file)
  const n = (s: unknown) => String(s ?? '').toLowerCase().trim()
  const chosen = sheets.find(s => n(s.sheet) === 'sessions' || n(s.sheet) === 'timetable')
    ?? sheets.find(s => (s.data[0] ?? []).some(c => n(c) === 'day'))
    ?? sheets[0]
  if (!chosen || chosen.data.length < 2) throw new Error('No rows found. Put one session per row under a header row.')
  const [head, ...body] = chosen.data
  const headers = (head ?? []).map(h => String(h ?? '').trim())
  const rows = body
    .filter(r => r.some(c => c != null && String(c).trim() !== ''))
    .map(r => Object.fromEntries(headers.map((h, i) => [h, cellText(r[i], h).slice(0, 500)]).filter(([h]) => h)) as SheetRow)
  if (rows.length > 500) throw new Error(`That sheet has ${rows.length} rows. Import at most 500 at a time.`)
  return { sheet: chosen.sheet, rows }
}

const nextTuesdayISO = () => {
  const d = new Date(); d.setDate(d.getDate() + ((2 - d.getDay() + 7) % 7 || 7))
  return d.toISOString().slice(0, 10)
}
const fmtKey = (k: string | null) => k
  ? new Date(`${k}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
  : '—'

export default function ImportTimetablePage() {
  const toast = useToast()
  const { data: courses } = useCourses({ per_page: 100, programs: 'exclude' })
  /* Each academy can have a course of the same name ("MARKET BREAK-OUT TRADING
     PROGRAM" in Dubai and in Bangalore), and picking the wrong one imports into
     the wrong academy at its hours. A super admin's list is every academy's, or
     whichever one the switcher is on — so for them each course names its
     academy, including when the switcher has quietly been left on the other. */
  const { data: me } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  const { data: orgs = [] } = useOrganizations(isSuper)
  const academyOf = new Map(orgs.map(o => [o.id, o.name]))
  const courseOption = (c: { title: string; organizationId?: string }) => {
    const academy = isSuper && c.organizationId ? academyOf.get(c.organizationId) : undefined
    return academy ? `${c.title}, ${academy}` : c.title
  }
  const preview = usePreviewImport()
  const start   = useStartImport()

  const [file, setFile]       = useState<{ name: string; sheet: string; rows: SheetRow[] } | null>(null)
  const [readErr, setReadErr] = useState<string | null>(null)
  const [settings, setSettings] = useState<ImportSettings>({
    courseId: '', startDate: nextTuesdayISO(), weeks: 4, capacity: 30, language: 'English',
    titleLabel: '', location: '', room: '', defaultPlatform: 'inapp',
  })
  const [overrides, setOverrides] = useState<Record<number, RowOverride>>({})
  /* Module picked in the preview, per session code ("MMC 1" → a module id, or
     'none'). Sent as each matching row's module column, which the importer reads
     the same way as one typed into the sheet. */
  const [moduleChoice, setModuleChoice] = useState<Record<string, string>>({})
  const [result, setResult]   = useState<PreviewResult | null>(null)
  const [jobId, setJobId]     = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const payload = useCallback((ov = overrides, mc = moduleChoice) => {
    const codeOf = new Map((result?.rows ?? []).map(r => [r.rowNumber, r.code]))
    return {
      settings: { ...settings, titleLabel: settings.titleLabel || undefined, location: settings.location || undefined, room: settings.room || undefined },
      /* rowNumber = index + 2 (the header is row 1), as the preview counts them */
      rows: (file?.rows ?? []).map((r, i) => {
        const code = codeOf.get(i + 2)
        return code && mc[code] ? { ...r, module: mc[code]! } : r
      }),
      overrides: Object.fromEntries(Object.entries(ov).map(([k, v]) => [String(k), v])),
      fileName: file?.name,
    }
  }, [settings, file, overrides, moduleChoice, result])

  const runPreview = useCallback(async (ov = overrides, mc = moduleChoice) => {
    if (!file || !settings.courseId) return
    try {
      setResult(await preview.mutateAsync(payload(ov, mc)))
    } catch (e: any) {
      toast.error('Could not preview', e?.response?.data?.error?.message ?? 'Please try again.')
    }
  }, [file, settings.courseId, overrides, moduleChoice, payload, preview, toast])

  /* Settings changed after a preview → refresh it (debounced). */
  const firstPreview = useRef(true)
  useEffect(() => {
    if (!result) { firstPreview.current = true; return }
    if (firstPreview.current) { firstPreview.current = false; return }
    const t = setTimeout(() => { void runPreview() }, 450)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])

  const setModuleFor = (code: string, value: string) => {
    const next = { ...moduleChoice, [code]: value }
    setModuleChoice(next)
    void runPreview(overrides, next)
  }

  const setOverride = (rowNumber: number, patch: RowOverride) => {
    const next = { ...overrides, [rowNumber]: { ...overrides[rowNumber], ...patch } }
    setOverrides(next)
    void runPreview(next)
  }

  async function onFile(f: File | undefined) {
    if (!f) return
    setReadErr(null); setResult(null); setOverrides({}); setModuleChoice({}); setJobId(null)
    try {
      const wb = await readWorkbook(f)
      setFile({ name: f.name, ...wb })
      if (!settings.titleLabel) {
        const guess = /english/i.test(f.name) ? 'English batch' : /malayalam/i.test(f.name) ? 'Malayalam batch' : ''
        if (guess) setSettings(s => ({ ...s, titleLabel: guess, language: languageNamedIn(guess) ?? s.language }))
      }
    } catch (e: any) {
      setFile(null); setReadErr(e?.message ?? 'Could not read that file.')
    }
  }

  async function onImport() {
    if (!result) return
    const n = result.summary.classes
    const where = (result.summary.courses ?? 1) > 1 ? `${result.summary.courses} courses` : `"${courseLabel(result)}"`
    if (!await ask(`Create ${n} classes in ${where}?\n\n${result.summary.meet} Google Meet, ${result.summary.inapp} in-app${result.summary.offline ? `, ${result.summary.offline} in person` : ''}\n${fmtKey(result.summary.firstDate)} to ${fmtKey(result.summary.lastDate)}\n\nYou can undo this import afterwards.`, 'Create classes')) return
    try {
      const r = await start.mutateAsync(payload())
      setJobId(r.jobId)
      toast.success('Import started', `${r.total} classes are being created.`)
    } catch (e: any) {
      toast.error('Could not start the import', e?.response?.data?.error?.message ?? 'Please try again.')
    }
  }

  const canPreview = !!file && !!settings.courseId && !preview.isPending
  const s = result?.summary

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 pb-10">
      <div className="grid gap-1">
        <BackLink href="/live-classes">Live classes</BackLink>
        <KPageHeader title="Import timetable" note="Upload a weekly timetable, check every class it will create, then import. Nothing is saved until you press Import."><span className="flex flex-wrap items-center gap-2.5 max-sm:w-full">
          <a href="/templates/live-class-import-template.xlsx" download className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-k-line bg-k-card px-3.5 font-semibold hover:bg-k-raise"><Download size={16} aria-hidden />Download template</a>
      </span></KPageHeader>
      </div>

      {jobId ? (
        <JobPanel jobId={jobId} onNew={() => { setJobId(null); setResult(null); setFile(null); setOverrides({}) }} />
      ) : (
        <>
          {/* ── 1 + 2: file and settings ───────────────── */}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <section className={BOX}>
              <h2 className="mb-3 text-base font-bold">1. Timetable file</h2>
              <button type="button" onClick={() => fileInput.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); void onFile(e.dataTransfer.files?.[0]) }}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-k-line px-4 py-8 text-center transition-colors hover:border-k-link">
                {file ? <FileSpreadsheet className="h-8 w-8 text-k-green" /> : <Upload className="h-8 w-8 text-k-mute" />}
                <span className="font-semibold">{file ? file.name : 'Choose or drop an .xlsx file'}</span>
                <span className="text-[13px] text-k-mute">
                  {file ? `${file.rows.length} sessions in sheet "${file.sheet}". Click to change.` : 'One row per weekly session, as in the template'}
                </span>
              </button>
              <input ref={fileInput} type="file" accept=".xlsx" className="hidden" onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
              {readErr && <p role="alert" className="mt-3 text-k-red">{readErr}</p>}
            </section>

            <section className={BOX}>
              <h2 className="mb-3 text-base font-bold">2. Where and when</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <KField label="Course"><KSelect value={settings.courseId} onChange={e => setSettings(s => ({ ...s, courseId: e.target.value }))}>
                    <option value="">Select a course</option>
                    {(courses?.docs ?? []).map(c => <option key={c.id} value={c.id}>{courseOption(c)}</option>)}
                  </KSelect></KField>
                  <p className="mt-1 text-[13px] text-k-mute">
                    Each row goes into the module its session code names (“MBT 4”, “IM 1”) or its module column gives. A module this course doesn&apos;t have is looked for in the academy&apos;s other courses of the same programme, and the row goes there.
                  </p>
                </div>
                <KField label="First week starts"><KInput type="date" value={settings.startDate} onChange={e => setSettings(s => ({ ...s, startDate: e.target.value }))} /></KField>
                <KField label="Number of weeks"><KInput type="number" min={1} max={52} value={settings.weeks} onChange={e => setSettings(s => ({ ...s, weeks: Math.max(1, Math.min(52, Number(e.target.value) || 1)) }))} /></KField>
                <KField label="Seats per class"><KInput type="number" min={1} max={500} value={settings.capacity} onChange={e => setSettings(s => ({ ...s, capacity: Math.max(1, Number(e.target.value) || 1) }))} /></KField>
                <KField label="Language"><KSelect value={settings.language} onChange={e => setSettings(s => ({ ...s, language: e.target.value }))}>{CLASS_LANGUAGES.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}</KSelect></KField>
                <KField label="Title label"><KInput placeholder="English batch" value={settings.titleLabel}
                  onChange={e => { const v = e.target.value; setSettings(s => ({ ...s, titleLabel: v, language: languageNamedIn(v) ?? s.language })) }} /></KField>
                <div className="grid content-start gap-1.5"><span className="font-semibold">Platform when the file doesn&apos;t say</span>
                  <KSegment label="Platform when the file doesn't say" value={settings.defaultPlatform} onChange={v => setSettings(s => ({ ...s, defaultPlatform: v }))} options={[['inapp', 'In-app'], ['meet', 'Google Meet']]} /></div>
                <KField label="Location (offline + online)"><KInput placeholder="Dubai Campus" value={settings.location} onChange={e => setSettings(s => ({ ...s, location: e.target.value }))} /></KField>
                <KField label="Room (unless the file sets one)"><KInput placeholder="Room 1" value={settings.room} onChange={e => setSettings(s => ({ ...s, room: e.target.value }))} /></KField>
              </div>
              <div className="mt-4 flex justify-end">
                <KButton tone={result ? 'plain' : 'main'} icon={<CalendarDays size={16} />} busy={preview.isPending} onClick={() => { setOverrides({}); void runPreview({}) }} disabled={!canPreview}>{result ? 'Refresh preview' : 'Preview classes'}</KButton>
              </div>
            </section>
          </div>

          {/* ── 3: preview ───────────────────────────────── */}
          {result && s && (
            <section className={BOX}>
              <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
                <h2 className="text-base font-bold">3. Preview: {(s.courses ?? 1) > 1 ? `${s.courses} courses` : courseLabel(result)}</h2>
                <Stat n={s.classes} t="classes to create" strong />
                <Stat n={s.meet} t="Google Meet" icon={<Video className="h-3.5 w-3.5" />} />
                <Stat n={s.inapp} t="in-app" icon={<Monitor className="h-3.5 w-3.5" />} />
                {s.offline > 0 && <Stat n={s.offline} t="in person" icon={<Building2 className="h-3.5 w-3.5" />} />}
                <Stat n={s.mentors} t="mentors" icon={<Users className="h-3.5 w-3.5" />} />
                <span className="text-[13px] text-k-mute">{fmtKey(s.firstDate)} to {fmtKey(s.lastDate)}, times in {result.academy.tag}</span>
                <span className="ml-auto flex gap-2 text-xs">
                  <Badge kind="ready" n={s.ready} /><Badge kind="warning" n={s.warnings} /><Badge kind="error" n={s.errors} />
                </span>
              </div>
              {result.settingsErrors.length > 0 && (
                <div className="mb-3"><KNotice tone="red">{result.settingsErrors.join(' ')}</KNotice></div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px]">
                  <thead>
                    <tr className="text-left text-[13px] text-k-mute">
                      <th className="py-2 pr-3"><span className="sr-only">Include</span></th>
                      <th className="py-2 pr-3 font-semibold">Day &amp; time</th>
                      <th className="py-2 pr-3 font-semibold">Session</th>
                      <th className="py-2 pr-3 font-semibold">Module</th>
                      <th className="py-2 pr-3 font-semibold">Mentor</th>
                      <th className="py-2 pr-3 font-semibold">Platform</th>
                      <th className="py-2 pr-3 font-semibold">Dates</th>
                      <th className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map(r => (
                      <Row key={r.rowNumber} r={r} tag={result.academy.tag} instructors={result.instructors}
                        home={result.course}
                        courses={result.courses ?? [{ ...result.course, modules: result.modules ?? [] }]}
                        picked={!!(r.code && moduleChoice[r.code])}
                        onModule={v => { if (r.code) setModuleFor(r.code, v) }}
                        onInclude={v => setOverride(r.rowNumber, { include: v })}
                        onPlatform={v => setOverride(r.rowNumber, { platform: v })}
                        onMentor={v => setOverride(r.rowNumber, { instructorId: v })} />
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-5 flex flex-col-reverse gap-3 border-t border-k-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] text-k-mute">
                  Mentors get one summary email instead of one per class. Students are not notified class by class.
                  {s.errors > 0 && ' Blocked rows are skipped. Fix them in the file and preview again.'}
                </p>
                <div className="flex gap-2">
                  <KButton onClick={() => { setResult(null); setOverrides({}); setModuleChoice({}) }}>Cancel</KButton>
                  <KButton tone="main" icon={<Upload size={16} />} busy={start.isPending} onClick={() => void onImport()} disabled={s.classes === 0 || result.settingsErrors.length > 0 || preview.isPending}>Import {s.classes} classes</KButton>
                </div>
              </div>
            </section>
          )}
        </>
      )}

      <RecentImports onOpen={setJobId} />
    </div>
  )
}

/* The one course every included row goes to (or the chosen one, if none is included). */
const courseLabel = (p: PreviewResult) => p.rows.find(r => r.include)?.course?.title ?? p.course.title

/* ── preview row ──────────────────────────────────────── */
function Row({ r, tag, instructors, home, courses, picked, onModule, onInclude, onPlatform, onMentor }: {
  r: PreviewRow; tag: string; instructors: PreviewResult['instructors']
  /* The chosen course, and every course a row may go to — the chosen one first. */
  home: PreviewResult['course']; courses: NonNullable<PreviewResult['courses']>
  /* A module was picked here for this row's session code. */
  picked: boolean; onModule: (v: string) => void
  onInclude: (v: boolean) => void; onPlatform: (v: ImportPlatform) => void; onMentor: (v: string) => void
}) {
  const st = STATUS[r.status]
  const blocked = r.status === 'error'
  const withModules = courses.filter(c => c.modules.length > 0)
  /* A chosen course with modules always offers the pick — it is how a blocked
     row is fixed and a found one corrected. One without modules imports as it
     always did, so only a row that went elsewhere, or is blocked, offers it. */
  const canPick = !!r.code && withModules.length > 0 && ((courses[0]?.modules.length ?? 0) > 0 || !!r.module || blocked)
  const routed = !!r.course && r.course.id !== home.id
  const how = r.moduleFrom === 'name' ? `matched “${r.code}”`
    : r.moduleFrom === 'sheet' || r.moduleFrom === 'none' ? (picked ? 'picked' : 'from the file') : ''
  return (
    <tr className={`border-t border-k-line ${r.include || blocked ? '' : 'opacity-60'}`}>
      <td className="py-3 pr-3 align-top">
        <input type="checkbox" className="h-4 w-4 accent-k-link" checked={r.include} disabled={blocked || r.newCount === 0}
          onChange={e => onInclude(e.target.checked)} aria-label={`Include ${r.title}`} />
      </td>
      <td className="py-3 pr-3 align-top whitespace-nowrap">
        <div className="font-semibold text-k-ink">{r.day}</div>
        <div className="text-[13px] text-k-mute">{r.startLabel} – {r.endLabel} {tag}</div>
      </td>
      <td className="py-3 pr-3 align-top">
        <div className="text-k-ink">{r.title}</div>
        <div className="text-[13px] text-k-mute">
          {r.sessionId !== '—' ? `${r.sessionId}, ` : ''}
          {r.mode === 'hybrid' ? `Offline + Online${r.room ? `, ${r.room}` : ''}` : r.mode === 'offline' ? `In person${r.room ? `, ${r.room}` : ''}` : 'Online only'}
        </div>
      </td>
      <td className="py-3 pr-3 align-top">
        {/* Which module the classes go into — and so which course. Picking
            applies to every row of this session code, and a row with no match
            stays blocked until a module (or "No module") is picked. */}
        {canPick ? (
          <select className={PICK}
            aria-label={`Module for ${r.code}`}
            value={r.module?.id ?? (r.moduleFrom === 'none' ? 'none' : '')}
            onChange={e => onModule(e.target.value)}>
            <option value="">Pick the module for “{r.code}”…</option>
            {withModules.length > 1
              ? withModules.map(c => (
                  <optgroup key={c.id} label={c.title}>
                    {c.modules.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
                  </optgroup>
                ))
              : withModules[0]!.modules.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
            <option value="none">No module (General sessions)</option>
          </select>
        ) : (
          <div className="text-k-ink">{r.module?.title ?? '—'}</div>
        )}
        {(routed || how) && (
          <div className="mt-0.5 max-w-[240px] truncate text-[13px] text-k-mute" title={r.course?.title}>
            {routed ? r.course!.title : ''}{routed && how ? ', ' : ''}{how}
          </div>
        )}
      </td>
      <td className="py-3 pr-3 align-top">
        {/* A guess — by first name, or a staff account that is not an
            instructor — keeps the picker, so it can be corrected here. */}
        {r.instructor && r.matchedBy !== 'first-name' && r.matchedBy !== 'staff' ? (
          <div className="text-k-ink">{r.instructor.name}</div>
        ) : (
          <select className={PICK} aria-label={`Mentor for ${r.title}`}
            value={r.instructor?.id ?? ''} onChange={e => onMentor(e.target.value)}>
            <option value="">Pick for “{r.mentorName || '?'}”…</option>
            {instructors.map(i => <option key={i.id} value={i.id}>{i.name}{i.email ? ` (${i.email})` : ''}</option>)}
          </select>
        )}
        <div className="text-[13px] text-k-mute">{r.mentorName && r.instructor?.name !== r.mentorName ? `“${r.mentorName}” in file` : ''}</div>
      </td>
      <td className="py-3 pr-3 align-top">
        {r.platform === null ? (
          <span className="text-[13px] text-k-mute">No link (in person)</span>
        ) : (
          <select className={PICK} aria-label={`Platform for ${r.title}`}
            value={r.platform} onChange={e => onPlatform(e.target.value as ImportPlatform)} disabled={blocked}>
            <option value="inapp">In-app</option>
            <option value="meet">Google Meet</option>
          </select>
        )}
      </td>
      <td className="py-3 pr-3 align-top">
        <div className="flex max-w-[260px] flex-wrap gap-1">
          {r.occurrences.map(o => (
            <span key={o.dateKey} title={o.note ?? (o.state === 'past' ? 'In the past, skipped' : 'Will be created')}
              className="rounded-md px-1.5 py-0.5 text-xs font-semibold"
              style={{ background: OCC[o.state].bg, color: OCC[o.state].c, textDecoration: o.state === 'past' || o.state === 'exists' ? 'line-through' : undefined }}>
              {o.label}
            </span>
          ))}
        </div>
      </td>
      <td className="py-3 align-top">
        <KStatus tone={st.tone}>{st.t}</KStatus>
        {r.messages.map((m, i) => <div key={i} className={`mt-1 max-w-[280px] text-[13px] ${blocked ? 'text-k-red' : 'text-k-mute'}`}>{m}</div>)}
      </td>
    </tr>
  )
}

function Stat({ n, t, icon, strong }: { n: number; t: string; icon?: React.ReactNode; strong?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-k-mute">
      {icon}<b className={strong ? 'text-base text-k-ink' : 'text-k-ink'}>{n}</b>{t}
    </span>
  )
}
function Badge({ kind, n }: { kind: keyof typeof STATUS; n: number }) {
  return <KStatus tone={STATUS[kind].tone}>{n} {STATUS[kind].t.toLowerCase()}</KStatus>
}

/* ── progress of a running / finished import ─────────── */
function JobPanel({ jobId, onNew }: { jobId: string; onNew: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const { data: job } = useImportJob(jobId)
  const resume = useResumeImport()
  const undo = useUndoImport()
  const busy = !!job && (job.running || job.status === 'running')
  /* The "Recent imports" list is not polled; refresh it when this run settles. */
  useEffect(() => {
    if (job && !busy) void qc.invalidateQueries({ queryKey: importKeys.list })
  }, [busy, job?.status, qc]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!job) return <div className="flex justify-center py-16"><Spinner /></div>
  const pct = job.total ? Math.round((job.done / job.total) * 100) : 0

  async function onUndo() {
    if (!await ask(`Undo this import?\n\nEvery class it created is deleted, except any a student has already booked, which are kept.\nGoogle Calendar invitations already sent for Meet classes stay on the mentors' calendars.`, 'Undo import')) return
    try {
      const r = await undo.mutateAsync(jobId)
      toast.success('Import undone', `${r.deleted} classes removed${r.kept ? `, ${r.kept} kept because they have bookings or have started` : ''}.`)
    } catch (e: any) { toast.error('Could not undo', e?.response?.data?.error?.message ?? 'Please try again.') }
  }

  return (
    <section className={BOX}>
      <div className="flex items-center gap-3">
        {busy ? <Loader2 className="h-5 w-5 animate-spin text-k-link" />
          : job.status === 'undone' ? <Undo2 className="h-5 w-5 text-k-mute" />
          : job.failed ? <AlertTriangle className="h-5 w-5 text-k-amber" />
          : <CheckCircle2 className="h-5 w-5 text-k-green" />}
        <h2 className="text-base font-bold text-k-ink">
          {busy ? 'Creating classes…' : job.status === 'undone' ? 'Import undone'
            : job.status === 'interrupted' ? 'Import interrupted' : job.failed ? 'Import finished with problems' : 'Import complete'}
        </h2>
        <span className="ml-auto text-[13px] text-k-mute">{job.fileName}</span>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-k-raise">
        <div className="h-full rounded-full bg-k-blue transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2">
        {job.done} of {job.total}: <span className="text-k-green">{job.created} created</span>
        {job.skipped > 0 && <span className="text-k-mute">, {job.skipped} already existed</span>}
        {job.failed > 0 && <span className="text-k-red">, {job.failed} failed</span>}
      </p>
      {job.failures.length > 0 && <ul className="mt-3 grid gap-1 rounded-[10px] bg-k-red-bg p-3 text-[13px] text-k-red">{job.failures.map((f, i) => <li key={i}>{fmtKey(f.dateKey)}, {f.title}: {f.error}</li>)}</ul>}
      {!busy && (
        <div className="mt-5 flex flex-wrap gap-2">
          {(job.failed > 0 || job.status === 'interrupted') && (
            <KButton tone="main" icon={<RotateCcw size={16} />} busy={resume.isPending} onClick={() => resume.mutate(jobId)}>Retry the rest</KButton>
          )}
          <LinkButton href="/live-classes/timetable" icon={<CalendarDays size={16} />}>Open timetable</LinkButton>
          {job.status !== 'undone' && job.created > 0 && <KButton tone="danger" icon={<Undo2 size={16} />} busy={undo.isPending} onClick={() => void onUndo()}>Undo this import</KButton>}
          <KButton onClick={onNew}>Import another file</KButton>
        </div>
      )}
    </section>
  )
}

type Import = NonNullable<ReturnType<typeof useImportJobs>['data']>[number]
const JOB_TONE: Record<string, KTone> = { completed: 'green', undone: 'grey' }
const IMPORTS: GridColumn<Import>[] = [
  { id: 'file', header: 'File', main: true, width: 260, value: j => j.fileName || 'Timetable' },
  { id: 'course', header: 'Course', width: 250, value: j => `${j.course}${(j.courses ?? 1) > 1 ? ` and ${j.courses! - 1} more` : ''}` },
  { id: 'started', header: 'Started', type: 'date', width: 170, value: j => isoToDatetimeLocal(j.startedAt, getActiveTimeZone()), text: j => new Date(j.startedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) },
  { id: 'created', header: 'Created', type: 'number', width: 125, value: j => j.created, text: j => `${j.created} of ${j.total}` },
  { id: 'failed', header: 'Failed', type: 'number', width: 100, value: j => j.failed || 0, cell: j => <span className={j.failed ? 'text-k-red' : undefined}>{j.failed || 0}</span> },
  { id: 'status', header: 'Status', width: 140, value: j => j.status, cell: j => <KStatus tone={JOB_TONE[j.status] ?? 'amber'}><span className="capitalize">{j.status}</span></KStatus> },
]
function RecentImports({ onOpen }: { onOpen: (id: string) => void }) {
  const { data } = useImportJobs()
  if (!data?.length) return null
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <h2 className="text-base font-bold">Recent imports</h2>
      <DataGrid id="class-imports" label="Recent imports" rows={data} columns={IMPORTS} rowId={j => j.id} onOpen={j => { onOpen(j.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
    </section>
  )
}
