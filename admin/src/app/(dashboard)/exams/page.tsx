'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { FileCheck2, Plus } from 'lucide-react'
import { useQueryState } from '@/lib/useQueryState'
import { useExamList, type ExamSummary } from '@/lib/api/exams'
import { DataGrid, KButton, KEmpty, KPageHeader, KSearch, KSegment, KStatus, type GridColumn } from '@/components/kit'

/* The Exams page (the user, 2026-11-09): only the courses that have an exam, each with how its attempts stand —
   submitted, passed, failed, waiting for a grade, started and not submitted. "Create exam" picks a course on its own
   page (/exams/new). */

const FILTERS = [['all', 'All'], ['with', 'Has submissions'], ['without', 'No submissions yet'], ['grading', 'Needs grading']] as const
type FilterKey = typeof FILTERS[number][0]
const KEEP: Record<FilterKey, (e: ExamSummary) => boolean> = {
  all: () => true, with: e => e.attempts.submitted > 0, without: e => e.attempts.submitted === 0, grading: e => e.attempts.needsGrading > 0,
}

const COLUMNS: GridColumn<ExamSummary>[] = [
  /* A real link, so it can be opened in a new tab. */
  { id: 'course', header: 'Course', main: true, width: 260, value: e => e.courseTitle, cell: e => <Link href={`/exams/${e.courseId}`} title={e.courseTitle} className="hover:text-k-link hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center max-sm:text-k-link">{e.courseTitle}</Link> },
  { id: 'exam', header: 'Exam', width: 220, value: e => e.title },
  { id: 'status', header: 'Status', width: 120, value: e => (e.isPublished ? 'Published' : 'Draft'), cell: e => <KStatus tone={e.isPublished ? 'green' : 'grey'}>{e.isPublished ? 'Published' : 'Draft'}</KStatus> },
  { id: 'grading', header: 'To grade', type: 'number', width: 110, value: e => e.attempts.needsGrading, cell: e => <span className={e.attempts.needsGrading ? 'font-bold text-k-amber' : 'text-k-mute'}>{e.attempts.needsGrading}</span> },
  { id: 'submitted', header: 'Submitted', type: 'number', width: 120, value: e => e.attempts.submitted },
  { id: 'passed', header: 'Passed', type: 'number', width: 100, value: e => e.attempts.passed },
  { id: 'failed', header: 'Failed', type: 'number', width: 100, value: e => e.attempts.failed },
  { id: 'open', header: 'Started, not submitted', type: 'number', width: 190, value: e => e.attempts.inProgress + e.attempts.suspended },
  { id: 'questions', header: 'Questions', type: 'number', width: 115, value: e => e.questions },
  { id: 'minutes', header: 'Minutes', type: 'number', width: 105, value: e => e.durationMinutes },
  { id: 'pass', header: 'Pass mark', type: 'number', width: 115, value: e => e.passPercent, text: e => `${e.passPercent}%` },
]
const NONE: ExamSummary[] = []

export default function ExamsPage() {
  const router = useRouter()
  const [search, setSearch] = useQueryState('q', '', { history: 'replace' })
  const [filter, setFilter] = useQueryState<FilterKey>('show', 'all', { history: 'replace' })
  const list = useExamList()
  const rows = useMemo(() => (list.data ?? NONE).filter(KEEP[filter] ?? KEEP.all), [list.data, filter])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Exams" note="The courses with an exam, and how their students did. One exam per course.">
        <KButton tone="main" icon={<Plus size={16} />} onClick={() => router.push('/exams/new')}>Create exam</KButton>
      </KPageHeader>
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search exams or courses" value={search} onChange={setSearch} className="w-full sm:w-72" />
        <div className="scrollbar-none max-w-full overflow-x-auto"><KSegment label="Submissions" value={filter} onChange={setFilter} options={FILTERS} /></div>
      </div>
      <DataGrid id="exams" label="Exams" rows={rows} columns={COLUMNS} rowId={e => e.id} search={search}
        loading={list.isLoading} error={list.isError ? 'The exams could not be loaded.' : undefined} onRetry={() => void list.refetch()} exportName="exams"
        empty={list.data?.length ? <KEmpty title="No exam matches" body="Choose All to see every exam." /> : <KEmpty icon={<FileCheck2 size={26} />} title="No exams yet" body="Pick a course and write its first exam." />} />
    </div>
  )
}
