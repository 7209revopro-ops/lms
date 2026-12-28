'use client'

import { use, useState } from 'react'
import { Star, MessageSquare } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/axios'
import { CsTag, csLabel } from '@/components/ui/CsTag'
import { BackLink } from '@/components/courses/LinkButton'
import { getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'
import { DataGrid, KDialog, KEmpty, KPageHeader, type GridColumn } from '@/components/kit'
import type { TetraCs } from '@/lib/api/tetraCs'

interface FeedbackItem {
  _id:    string
  userId: { id: string; name: string; email: string; tetraCs?: TetraCs | null }
  rating: number
  comment?: string
  createdAt: string
}

interface FeedbackSummary {
  feedbacks:     FeedbackItem[]
  averageRating: number | null
  count:         number
}

const Stars = ({ rating }: { rating: number }) => (
  <span role="img" aria-label={`${rating} of 5 stars`} className="inline-flex gap-0.5">
    {[1, 2, 3, 4, 5].map(n => <Star key={n} size={14} fill={n <= rating ? 'currentColor' : 'none'} className={n <= rating ? 'text-k-amber' : 'text-k-mute'} />)}
  </span>
)
const NONE: FeedbackItem[] = []
const COLUMNS: GridColumn<FeedbackItem>[] = [
  { id: 'student', header: 'Student', main: true, width: 210, value: f => f.userId?.name ?? 'Unknown' },
  { id: 'rating', header: 'Rating', type: 'number', width: 130, value: f => f.rating, cell: f => <Stars rating={f.rating} /> },
  { id: 'comment', header: 'Comment', width: 440, value: f => f.comment },
  { id: 'date', header: 'Sent', type: 'date', width: 120, value: f => isoToDatetimeLocal(f.createdAt, getActiveTimeZone()), text: f => new Date(f.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) },
  { id: 'email', header: 'Email', width: 240, value: f => f.userId?.email },
  { id: 'cs', header: 'CS and team', width: 210, value: f => csLabel(f.userId?.tetraCs), cell: f => <CsTag cs={f.userId?.tetraCs} variant="cell" /> },
]

export default function FeedbackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)

  const [open, setOpen] = useState<FeedbackItem | null>(null)
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'feedback', id],
    queryFn:  () => apiGet<FeedbackSummary>(`/admin/live-classes/${id}/feedback`),
    staleTime: 30_000,
  })

  const summary   = data as FeedbackSummary | undefined
  const feedbacks = summary?.feedbacks ?? NONE
  const avg       = summary?.averageRating

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid gap-1">
        <BackLink href="/live-classes">Back to live classes</BackLink>
        <KPageHeader title="Session feedback" note="Student ratings and comments for this live class.">
          {avg != null && <p className="flex items-center gap-2 text-k-mute"><Stars rating={Math.round(avg)} /><b className="text-lg text-k-ink">{avg}</b> of 5, from {summary?.count} {summary?.count === 1 ? 'review' : 'reviews'}</p>}
        </KPageHeader>
      </div>
      {/* A row opens the whole comment. */}
      <DataGrid id="class-feedback" label="Feedback" rows={feedbacks} columns={COLUMNS} rowId={f => f._id} onOpen={setOpen} loading={isLoading}
        error={isError && !data ? 'The feedback could not be loaded.' : undefined} onRetry={() => void refetch()} exportName="class-feedback"
        empty={<KEmpty icon={<MessageSquare size={26} />} title="No feedback yet" body="Students haven't submitted feedback for this session." />} />
      <KDialog open={!!open} onClose={() => setOpen(null)} title={open?.userId?.name ?? 'Feedback'} small>
        {open && <div className="grid gap-2"><Stars rating={open.rating} /><p className="whitespace-pre-wrap">{open.comment || 'No comment.'}</p><p className="text-[13px] text-k-mute">{open.userId?.email}</p></div>}
      </KDialog>
    </div>
  )
}
