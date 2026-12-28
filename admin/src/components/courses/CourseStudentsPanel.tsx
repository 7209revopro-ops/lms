'use client'

import { useMemo } from 'react'
import { X } from 'lucide-react'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { isoToDatetimeLocal, getActiveTimeZone } from '@/lib/timezone'
import { useSettled } from '@/hooks/useSettled'
import { courseKeys, readCourseStudents, useCourseStudents, type CourseStudentRow, type EnrollmentSource } from '@/lib/api/courses'
import { SalesCrmBadge } from '@/components/ui/SalesCrmBadge'
import { CsTag, csName, csTeam } from '@/components/ui/CsTag'
import { DataGrid, KEmpty, KIconButton, KNotice, KSearch, KStatus, KTabs, useServerRows, type GridColumn, type KTone } from '@/components/kit'

/* ─────────────────────────────────────────────────────
   Who is on this course, and how they got here.

   The four sources are not decoration — they answer different questions an
   admin actually has. "Purchase" is revenue. "Admin" and "Script" are people
   who were let in, and are the ones worth auditing. "Free" is self-service.
   They are shown as a filter row with counts taken over the WHOLE course, not
   the rows found, because a tab that counts only what is on screen is worse
   than no count.

   `unknown` is deliberately visible rather than hidden or folded into
   "admin". It means the enrolment pre-dates the source field and the answer
   is not recoverable — an admin grant and a bulk import wrote identical rows.
   Presenting that as a guess would be worse than presenting it as a gap.
───────────────────────────────────────────────────── */

const SOURCE_META: Record<EnrollmentSource, { label: string; tone: KTone; hint: string }> = {
  purchase: { label: 'Purchased', tone: 'green', hint: 'Paid through a payment gateway' },
  free:     { label: 'Free',      tone: 'blue',  hint: 'Self-enrolled on a course with no price' },
  admin:    { label: 'By admin',  tone: 'grey',  hint: 'Granted from the admin panel' },
  script:   { label: 'By script', tone: 'amber', hint: 'Written by a bulk-import script' },
  unknown:  { label: 'Unknown',   tone: 'grey',  hint: 'From before the source was recorded, so it cannot be known' },
}
const ORDER: EnrollmentSource[] = ['purchase', 'free', 'admin', 'script', 'unknown']
const sourceOf = (r: CourseStudentRow) => SOURCE_META[r.source] ?? SOURCE_META.unknown
const STATUS: Record<CourseStudentRow['status'], [string, KTone]> = { active: ['Active', 'blue'], completed: ['Completed', 'green'], dropped: ['Dropped', 'grey'] }

const COLUMNS: GridColumn<CourseStudentRow>[] = [
  { id: 'name', header: 'Student', main: true, width: 210, value: r => r.student.name },
  { id: 'email', header: 'Email', width: 240, value: r => r.student.email },
  { id: 'phone', header: 'Phone', width: 150, value: r => r.student.phone },
  { id: 'cs', header: 'CS and team', width: 200, value: r => [csName(r.student.tetraCs), csTeam(r.student.tetraCs)].filter(Boolean).join(', '), cell: r => <CsTag cs={r.student.tetraCs} variant="cell" /> },
  /* How they got in, and — for a sale finance enrolled — which CRM sold it. */
  { id: 'source', header: 'Source', width: 190, value: r => sourceOf(r).label, cell: r => <span className="flex items-center gap-1.5" title={sourceOf(r).hint}><KStatus tone={sourceOf(r).tone}>{sourceOf(r).label}</KStatus><SalesCrmBadge crm={r.salesCrm} /></span> },
  { id: 'status', header: 'Status', width: 125, value: r => STATUS[r.status]?.[0] ?? r.status, cell: r => <KStatus tone={STATUS[r.status]?.[1] ?? 'grey'}>{STATUS[r.status]?.[0] ?? r.status}</KStatus> },
  { id: 'progress', header: 'Progress', type: 'number', width: 120, value: r => r.progressPercent ?? 0, text: r => `${r.progressPercent ?? 0}%` },
  { id: 'enrolled', header: 'Enrolled', type: 'date', width: 135, value: r => isoToDatetimeLocal(r.enrolledAt, getActiveTimeZone()), text: r => new Date(r.enrolledAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) },
]

export function CourseStudentsPanel({ courseId, onClose }: { courseId: string; onClose?: () => void }) {
  /* In the address bar (lib/useQueryState.ts), prefixed so they never clash with the page's own keys. */
  const [search] = useQueryState('sq', '', { history: 'replace' })
  const [source] = useQueryState<'all' | EnrollmentSource>('ssource', 'all')
  const asked = useSettled(search.trim())
  const params = { search: asked || undefined, source: source === 'all' ? undefined : source }
  const server = useServerRows<CourseStudentRow>({ id: 'course-students', queryKey: courseKeys.students(courseId, {}), params, read: readCourseStudents(courseId, params), pageKey: 'spage', enabled: !!courseId })
  /* The counts by source are the course's, whatever the search. */
  const { data } = useCourseStudents(courseId, { ...params, per_page: 1 })

  const bySource = data?.bySource ?? {}
  const allCount = useMemo(() => Object.values(data?.bySource ?? {}).reduce((a: number, b) => a + (b ?? 0), 0), [data?.bySource])

  return (
    <section aria-label="Students" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="flex-1 text-lg font-bold">Students</h2>
        <KSearch label="Search name or email" value={search} onChange={v => setQueryParams({ sq: v || null }, 'replace')} className="w-full max-sm:order-1 sm:w-64" />
        {onClose && <KIconButton label="Close the student list" onClick={onClose}><X size={17} /></KIconButton>}
      </div>

      {/* Source filter — counts span the whole course, not the rows found */}
      <KTabs label="How they were enrolled" value={source} onChange={v => setQueryParams({ ssource: v === 'all' ? null : v })}
        tabs={[['all', `All ${allCount}`] as const, ...ORDER.filter(s => (bySource[s] ?? 0) > 0 || s === source).map(s => [s, `${SOURCE_META[s].label} ${bySource[s] ?? 0}`] as const)]} />

      {/* Orphaned enrolments — the reason this list can be shorter than the
          course's enrolled count. Stated rather than silently swallowed. */}
      {!!data?.orphaned && (
        <KNotice tone="amber"><b>{data.orphaned}</b> enrolment{data.orphaned === 1 ? ' belongs' : 's belong'} to accounts that no longer exist, so they cannot be listed here. They still count in this course&apos;s enrolled total.</KNotice>
      )}

      <DataGrid id="course-students" label="Students on this course" server={server} columns={COLUMNS} rowId={r => r._id}
        exportName={`${data?.courseTitle ?? 'course'}-students`}
        empty={<KEmpty title={asked || source !== 'all' ? 'No students match that filter' : 'Nobody is enrolled yet'} />} />
    </section>
  )
}
