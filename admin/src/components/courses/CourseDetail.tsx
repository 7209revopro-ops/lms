'use client'

import type { ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Archive, BookOpen, Globe, Pencil, Trash2 } from 'lucide-react'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useCourse, useUpdateCourse, useDeleteCourse } from '@/lib/api/courses'
import { useToast } from '@/store/ui.store'
import Spinner from '@/components/ui/Spinner'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { CourseStudentsPanel } from '@/components/courses/CourseStudentsPanel'
import { useOrgCurrency, formatCoursePrice } from '@/lib/currency'
import { KButton, KEmpty, KPageHeader, KStatus, ask } from '@/components/kit'
import { StatTiles } from './StatTiles'
import { BackLink, LinkButton } from './LinkButton'
import { COURSE_STATUS, LEVELS, PROGRAMS } from './courseWords'

function fmtDuration(mins: number) {
  if (!mins) return '—'
  const h = Math.floor(mins / 60), m = mins % 60
  return h ? `${h}h${m > 0 ? ` ${m}m` : ''}` : `${m}m`
}
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

const Box = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="min-w-0 rounded-[14px] border border-k-line bg-k-card p-5"><h2 className="mb-2.5 text-base font-bold">{title}</h2>{children}</section>
)

export function CourseDetail({ id }: { id: string }) {
  const cur = useOrgCurrency(), router = useRouter(), toast = useToast()
  const { data: course, isLoading, isError } = useCourse(id)
  const update = useUpdateCourse(), remove = useDeleteCourse()
  /* The students panel open or not, in the address bar — a link can open it (lib/useQueryState.ts). */
  const [studentsOpen, setStudentsOpen] = useQueryState('students', false)

  if (isLoading) return <div role="status" aria-label="Loading course" className="flex h-[60vh] items-center justify-center"><Spinner size={28} /></div>
  if (isError || !course) return <KEmpty title="Course not found" action={<LinkButton href="/courses">Back to courses</LinkButton>} />

  const live = course.status === 'published'
  const toggleStatus = async () => {
    try {
      await update.mutateAsync({ id, data: { status: live ? 'archived' : 'published' } })
      toast.success(`Course ${live ? 'archived' : 'published'}`)
    } catch { toast.error('Failed to update status') }
  }
  const handleDelete = async () => {
    if (!await ask(`Delete ${course.title}? All enrolled students will lose access. This cannot be undone.`, 'Delete course')) return
    try { await remove.mutateAsync(id); toast.success('Course deleted'); router.push('/courses') }
    catch { toast.error('Failed to delete course') }
  }

  const facts: Array<[string, ReactNode]> = [
    ['Address', course.slug], ['Language', course.language],
    ['Level', course.level && LEVELS[course.level]], ['Programme', course.program && PROGRAMS[course.program]], ['Category', course.category?.name],
    ['Price', course.isFree ? 'Free' : formatCoursePrice(course, cur)],
    ['Created', fmtDate(course.createdAt)], ['Updated', fmtDate(course.updatedAt)],
  ]

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid gap-1">
        <BackLink href="/courses">Back to courses</BackLink>
        <KPageHeader title={course.title}>
          <KButton busy={update.isPending} icon={live ? <Archive size={16} /> : <Globe size={16} />} onClick={() => void toggleStatus()}>{live ? 'Archive' : 'Publish'}</KButton>
          <KButton tone="danger" busy={remove.isPending} icon={<Trash2 size={16} />} onClick={() => void handleDelete()}>Delete</KButton>
          <LinkButton main href={`/courses/${id}/edit`} icon={<Pencil size={16} />}>Edit course</LinkButton>
        </KPageHeader>
        <div className="mt-1"><KStatus tone={COURSE_STATUS[course.status].tone}>{COURSE_STATUS[course.status].label}</KStatus></div>
      </div>

      <StatTiles items={[
        /* The count was a dead number: it said how many, never who. It is the
           obvious place to ask the question, so it opens the roster. */
        { label: studentsOpen ? 'Enrolled, hide the list' : 'Enrolled, see who', value: course.enrolledCount, active: studentsOpen, onClick: () => setStudentsOpen(v => !v) },
        { label: `Rating, from ${course.ratingCount} ${course.ratingCount === 1 ? 'review' : 'reviews'}`, value: course.ratingAvg ? course.ratingAvg.toFixed(1) : '—' },
        { label: 'Lessons', value: course.lessonCount }, { label: 'Duration', value: fmtDuration(course.durationMins) },
      ]} />

      {/* Roster — opened from the Enrolled tile above. Full width rather than
          inside the 2-col body: it is a table, and a table squeezed into a
          third of the page is a table nobody reads. */}
      {studentsOpen && <CourseStudentsPanel courseId={course.id} onClose={() => setQueryParams({ students: null, sq: null, ssource: null })} />}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-5">
          {course.description && <Box title="About this course"><p className="whitespace-pre-wrap text-k-ink2">{course.description}</p></Box>}
          {!!course.tags?.length && <Box title="Tags"><div className="flex flex-wrap gap-1.5">{course.tags.map(t => <KStatus key={t} tone="grey">{t}</KStatus>)}</div></Box>}
          {course.previewUrl && <Box title="Preview video"><video src={course.previewUrl} controls className="max-h-[320px] w-full rounded-[10px] bg-black" /></Box>}
        </div>
        <div className="grid min-w-0 gap-5 max-lg:order-first">
          <div className="grid aspect-video place-items-center overflow-hidden rounded-[14px] border border-k-line bg-k-raise text-k-mute">
            {course.thumbnailUrl ? <img src={course.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <BookOpen size={40} aria-hidden />}
          </div>
          {course.instructor && (
            <Box title="Instructor"><div className="flex items-center gap-3">
              <span className="grid h-10 w-10 flex-none place-items-center overflow-hidden rounded-full bg-k-tint"><AvatarImg src={course.instructor.avatarUrl} name={course.instructor.name} className="h-full w-full object-cover" fallbackClassName="text-sm font-bold" fallbackStyle={{ color: 'var(--k-link)' }} /></span>
              <b className="min-w-0 truncate">{course.instructor.name}</b>
            </div></Box>
          )}
          <Box title="Course details"><dl className="divide-y divide-k-line">{facts.filter(f => f[1]).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="flex-none text-k-mute">{k}</dt><dd className="min-w-0 break-words text-right font-semibold">{v}</dd></div>)}</dl></Box>
        </div>
      </div>
    </div>
  )
}
