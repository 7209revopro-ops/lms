'use client'

import { use } from 'react'
import { Radio } from 'lucide-react'
import { useCourse } from '@/lib/api/courses'
import { useLiveClassesForCourse } from '@/lib/api/liveClasses'
import { CourseForm } from '@/components/courses/CourseForm'
import { LiveClassesSection } from '@/components/courses/LiveClassesSection'
import { BackLink, LinkButton } from '@/components/courses/LinkButton'
import { KEmpty, KNotice, KPageHeader } from '@/components/kit'
import Spinner from '@/components/ui/Spinner'

/* ── Live alert banner ───────────────────────────────── */
function LiveAlertBanner({ courseId }: { courseId: string }) {
  const { data: classes } = useLiveClassesForCourse(courseId)
  const liveSession = classes?.find(c => c.status === 'live')
  if (!liveSession) return null
  return (
    <KNotice tone="red" action={<LinkButton small href={`/live-classes/${liveSession.id}/monitor`} icon={<Radio size={14} />}>Open monitor</LinkButton>}>
      <b>Live now: {liveSession.title}</b>{liveSession.viewerCount > 0 && `, ${liveSession.viewerCount.toLocaleString()} watching`}
    </KNotice>
  )
}

export default function EditCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { data: course, isLoading, isError, error } = useCourse(id)

  if (isLoading) return <div role="status" aria-label="Loading course" className="flex h-[60vh] items-center justify-center"><Spinner size={28} /></div>
  if (isError || !course) {
    const errCode = (error as any)?.response?.data?.error?.code
    const isForbidden = errCode === 'FORBIDDEN' || errCode === 'MISSING_TOKEN' || errCode === 'UNAUTHORIZED'
    return <KEmpty title={isForbidden ? "You don't have permission to edit this course. Please log in as an admin." : 'Course not found'}
      body={isForbidden ? 'Ask a super admin to grant you access to this course.' : undefined} action={<LinkButton href="/courses">Back to courses</LinkButton>} />
  }

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <LiveAlertBanner courseId={course.id} />
      <div className="grid gap-1"><BackLink href="/courses">Back to courses</BackLink><KPageHeader title="Edit course" note={course.title} /></div>
      <CourseForm course={course} />
      <LiveClassesSection courseId={course.id} />
    </div>
  )
}
