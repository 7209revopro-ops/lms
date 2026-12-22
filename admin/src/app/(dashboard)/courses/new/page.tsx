import { KPageHeader } from '@/components/kit'
import { CourseForm } from '@/components/courses/CourseForm'
import { BackLink } from '@/components/courses/LinkButton'

export default function NewCoursePage() {
  return (
    <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid gap-1"><BackLink href="/courses">Back to courses</BackLink><KPageHeader title="New course" note="Fill in the details, then add its modules." /></div>
      <CourseForm />
    </div>
  )
}
