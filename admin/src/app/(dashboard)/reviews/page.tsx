'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { MessageSquare, Star, Trash2 } from 'lucide-react'
import { useDeleteReview, type AdminReview } from '@/lib/api/reviews'
import { useToast } from '@/store/ui.store'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { CsTag, csName, csTeam } from '@/components/ui/CsTag'
import { DataGrid, KButton, KDialog, KEmpty, KIconButton, KPageHeader, ask, useServerRows, type GridColumn } from '@/components/kit'

const reviewer = (r: AdminReview) => (typeof r.userId === 'object' && r.userId !== null ? r.userId : null)
const course = (r: AdminReview) => (typeof r.courseId === 'object' && r.courseId !== null ? r.courseId : null)
const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const NEWEST = { id: 'date', dir: 'desc' } as const   // the order the server gives

const Stars = ({ n }: { n: number }) => (
  <span role="img" aria-label={`${n} out of 5`} className="inline-flex items-center gap-0.5 text-k-amber">
    {[1, 2, 3, 4, 5].map(s => <Star key={s} size={14} fill={s <= n ? 'currentColor' : 'transparent'} aria-hidden />)}
  </span>
)
const Student = ({ r }: { r: AdminReview }) => (
  <span className="flex min-w-0 items-center gap-2.5">
    <span className="grid h-8 w-8 flex-none place-items-center overflow-hidden rounded-full bg-k-tint text-xs font-bold text-k-link">
      <AvatarImg src={reviewer(r)?.avatarUrl} className="h-full w-full object-cover" fallback={<span>{reviewer(r)?.name?.[0] ?? '?'}</span>} />
    </span>
    <span className="truncate">{reviewer(r)?.name ?? 'Student'}</span>
  </span>
)
const CourseLink = ({ r }: { r: AdminReview }) => { const c = course(r); return c ? <Link href={`/courses/${c.id}/edit`} className="font-semibold text-k-link hover:underline">{c.title}</Link> : <span className="text-k-mute">—</span> }

export default function ReviewsPage() {
  const server  = useServerRows<AdminReview>({ id: 'reviews', queryKey: ['admin', 'reviews'], url: '/admin/reviews' })
  const del     = useDeleteReview()
  const toast   = useToast()
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<AdminReview | null>(null)   // stays while the panel leaves the screen

  const onDelete = async (r: AdminReview) => {
    if (!await ask('Delete this review? This action cannot be undone.', 'Delete')) return
    try {
      await del.mutateAsync(r.id)
      setOpen(false)
      toast.success('Review deleted')
    } catch (err: any) {
      toast.error('Could not delete review', err?.response?.data?.error?.message)
    }
  }

  const columns = useMemo<GridColumn<AdminReview>[]>(() => [
    { id: 'student', header: 'Student', main: true, width: 190, value: r => reviewer(r)?.name ?? 'Student', cell: r => <Student r={r} /> },
    { id: 'rating', header: 'Rating', type: 'number', width: 120, value: r => r.rating, cell: r => <Stars n={r.rating} /> },
    { id: 'comment', header: 'Comment', width: 290, value: r => r.comment, cell: r => r.comment ? <span title={r.comment} className="max-sm:line-clamp-4">{r.comment}</span> : <span className="text-k-mute">—</span> },
    { id: 'course', header: 'Course', width: 185, value: r => course(r)?.title, cell: r => <CourseLink r={r} /> },
    { id: 'date', header: 'Date', type: 'date', width: 130, value: r => isoToDatetimeLocal(r.createdAt), text: r => fmtDate(r.createdAt) },
    { id: 'actions', header: 'Actions', noFilter: true, width: 90, value: () => '', cell: r => <span onClick={e => e.stopPropagation()}><KIconButton label={`Delete the review by ${reviewer(r)?.name ?? 'a student'}`} disabled={del.isPending} onClick={() => void onDelete(r)} className="text-k-red max-md:h-11 max-md:w-11"><Trash2 size={15} /></KIconButton></span> },
    { id: 'email', header: 'Email', width: 230, value: r => reviewer(r)?.email },
    { id: 'cs', header: 'CS and team', width: 190, value: r => [csName(reviewer(r)?.tetraCs), csTeam(reviewer(r)?.tetraCs)].filter(Boolean).join(', '), cell: r => <CsTag cs={reviewer(r)?.tetraCs} variant="cell" /> },
  ], [del.isPending]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Reviews" note="Every review students have submitted, newest first." />
      <DataGrid id="reviews" label="Reviews" server={server} sort={NEWEST} columns={columns} rowId={r => r.id} onOpen={r => { setShown(r); setOpen(true) }}
        exportName="reviews" empty={<KEmpty icon={<MessageSquare size={26} />} title="No reviews submitted yet" />} />

      <KDialog side open={open} onClose={() => setOpen(false)} title={`Review by ${shown ? reviewer(shown)?.name ?? 'a student' : ''}`}
        footer={shown && <KButton tone="danger" icon={<Trash2 size={15} />} busy={del.isPending} onClick={() => void onDelete(shown)}>Delete</KButton>}>
        {shown && (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-3"><Stars n={shown.rating} /><span className="text-k-mute">{fmtDate(shown.createdAt)}</span></div>
            <p className="whitespace-pre-line break-words leading-relaxed">{shown.comment || <span className="text-k-mute">No comment written.</span>}</p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t border-k-line pt-3">
              <dt className="text-k-mute">Course</dt><dd><CourseLink r={shown} /></dd>
              <dt className="text-k-mute">Email</dt><dd className="break-words">{reviewer(shown)?.email ?? '—'}</dd>
              <dt className="text-k-mute">CS</dt><dd><CsTag cs={reviewer(shown)?.tetraCs} variant="cell" /></dd>
            </dl>
          </div>
        )}
      </KDialog>
    </div>
  )
}
