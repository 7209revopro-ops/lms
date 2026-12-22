'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowLeft, BookOpen, ChevronRight } from 'lucide-react'
import { useCourses } from '@/lib/api/courses'
import { useExamList } from '@/lib/api/exams'
import { useSettled } from '@/hooks/useSettled'
import { Loading } from '@/components/ui/pageParts'
import { KButton, KEmpty, KNotice, KPageHeader, KSearch } from '@/components/kit'

/* Create exam (the user, 2026-11-09): pick the course — real courses only (no programmes' "Program: …" courses), and
   none that has an exam already; the exam builder (/exams/[courseId]) opens for it. */

export default function NewExamPage() {
  const [search, setSearch] = useState('')
  const courses = useCourses({ per_page: 200, search: useSettled(search.trim()) || undefined, programs: 'exclude' })
  const exams = useExamList()
  const taken = new Set((exams.data ?? []).map((e) => e.courseId))
  const list = (courses.data?.docs ?? []).filter((c) => !taken.has(c.id))

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <Link href="/exams" className="inline-flex min-h-9 w-fit items-center gap-1.5 font-semibold text-k-link hover:underline max-md:min-h-11"><ArrowLeft size={16} aria-hidden />All exams</Link>
      <KPageHeader title="Create exam" note="Pick the course. Courses that already have an exam are not listed." />
      <KSearch label="Search courses" value={search} onChange={setSearch} className="w-full sm:w-80" />
      {courses.isLoading || exams.isLoading ? <Loading />
        : courses.isError || exams.isError ? <KNotice tone="red" action={<KButton small onClick={() => { void courses.refetch(); void exams.refetch() }}>Try again</KButton>}>The courses could not be loaded.</KNotice>
        : (
          <div className="overflow-hidden rounded-[14px] border border-k-line bg-k-card">
            {!list.length ? <KEmpty icon={<BookOpen size={26} />} title={search ? 'No course matches' : 'Every course has an exam already'} body={search ? 'Try another name.' : undefined} />
              : <ul className="divide-y divide-k-line">{list.map((c) => <li key={c.id}><Link href={`/exams/${c.id}`} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 font-semibold hover:bg-k-raise hover:text-k-link"><span className="min-w-0 break-words">{c.title}</span><ChevronRight size={16} aria-hidden className="flex-none text-k-mute" /></Link></li>)}</ul>}
          </div>
        )}
    </div>
  )
}
