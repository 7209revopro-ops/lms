'use client'

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Star } from 'lucide-react'
import { useInstructorLeaderboard, useInstructorReviews, type InstructorLeaderboardRow, type ReviewRange } from '@/lib/api/instructorReviews'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { AllReviews, PROGRAMS, RatingBars, Stars } from '@/components/instructor-reviews/AllReviews'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { CsTag } from '@/components/ui/CsTag'
import { DayField, Loading } from '@/components/ui/pageParts'
import { DataGrid, KButton, KDialog, KEmpty, KIconButton, KNotice, KPageHeader, KSelect, KStatus, KTabs, type GridColumn } from '@/components/kit'

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/* Highest avgRating first, ties broken by totalReviews, both computed server-side: that order is the rank,
   and it stays with the mentor however the table is sorted. */
type Ranked = InstructorLeaderboardRow & { rank: number }
const COLUMNS: GridColumn<Ranked>[] = [
  {
    id: 'name', header: 'Instructor', main: true, width: 230, value: r => r.name,
    cell: r => <span className="flex min-w-0 items-center gap-2.5"><span className="flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-full bg-k-tint"><AvatarImg src={r.avatarUrl} name={r.name} className="h-full w-full object-cover" fallbackClassName="text-xs font-bold" fallbackStyle={{ color: 'var(--k-link)' }} /></span><span className="truncate">{r.name}</span></span>,
  },
  { id: 'rank', header: 'Rank', type: 'number', width: 90, value: r => r.rank },
  { id: 'rating', header: 'Rating', type: 'number', width: 160, value: r => r.avgRating, text: r => r.avgRating.toFixed(1), cell: r => <span className="inline-flex items-center gap-2"><Stars value={r.avgRating} /><b>{r.avgRating.toFixed(1)}</b></span> },
  { id: 'reviews', header: 'Reviews', type: 'number', width: 105, value: r => r.totalReviews },
  { id: 'attention', header: 'Attention', width: 160, value: r => (r.lowRatingCount > 0 ? 'Needs attention' : ''), cell: r => (r.lowRatingCount > 0 ? <KStatus tone="red">Needs attention</KStatus> : <span className="text-k-mute">—</span>) },
  ...([5, 4, 3, 2, 1] as const).map((n): GridColumn<Ranked> => ({ id: `star${n}`, header: n === 1 ? '1 star' : `${n} stars`, type: 'number', width: 100, value: r => r.ratingCounts[n], cell: r => <span className={r.ratingCounts[n] ? undefined : 'text-k-mute'}>{r.ratingCounts[n]}</span> })),
]
const NONE: InstructorLeaderboardRow[] = []

/** One mentor's reviews, newest first, ten at a time. */
function MentorReviews({ row, range }: { row: InstructorLeaderboardRow; range: ReviewRange }) {
  const [page, setPage] = useState(1)
  const { data, isLoading, isError, refetch } = useInstructorReviews(row.instructorId, page, range)
  const meta = data?.meta
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-5"><div><p className="text-3xl font-bold tabular-nums">{row.avgRating.toFixed(1)}</p><p className="text-[13px] text-k-mute">{row.totalReviews} review{row.totalReviews === 1 ? '' : 's'}</p></div><div className="min-w-0 flex-1"><RatingBars counts={row.ratingCounts} /></div></div>
      {isLoading ? <Loading /> : isError ? <KNotice tone="red" action={<KButton small onClick={() => void refetch()}>Try again</KButton>}>The reviews could not be loaded.</KNotice> : !data?.docs.length ? <KEmpty title="No reviews yet" /> : (
        <ul className="divide-y divide-k-line border-t border-k-line">
          {data.docs.map(r => (
            <li key={r._id} className="grid gap-1 py-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><Stars value={r.rating} /><b>{r.studentId?.name ?? 'Student'}</b><CsTag cs={r.studentId?.tetraCs} /><span className="ml-auto text-[13px] text-k-mute">{fmtDate(r.createdAt)}</span></div>
              {r.comment && <p className="whitespace-pre-wrap break-words">{r.comment}</p>}
              {r.liveClassId && <p className="text-[13px] text-k-mute">{r.liveClassId.title}, {fmtDate(r.liveClassId.scheduledStart)}</p>}
            </li>
          ))}
        </ul>
      )}
      {meta && meta.total_pages > 1 && (
        <div className="flex items-center justify-between text-[13px] text-k-mute">Page {meta.page} of {meta.total_pages}
          <span className="flex gap-1"><KIconButton label="Newer reviews" disabled={!meta.has_prev} onClick={() => setPage(p => p - 1)} className="max-md:h-11 max-md:w-11"><ChevronLeft size={17} /></KIconButton><KIconButton label="Older reviews" disabled={!meta.has_next} onClick={() => setPage(p => p + 1)} className="max-md:h-11 max-md:w-11"><ChevronRight size={17} /></KIconButton></span>
        </div>
      )}
    </div>
  )
}

/* 2026-11-10 ("instructor review page also need to show on the lms … full review with filter … they can see their review
   and others review also"): instructors open it too — their academy's mentors, themselves among them — and two tabs,
   the Leaderboard and All reviews (components/instructor-reviews/AllReviews.tsx), in the days and programme picked. */
const DAY = /^\d{4}-\d{2}-\d{2}$/

export default function InstructorReviewsPage() {
  const { data: me } = useCurrentUser()
  const isInstructor = me?.role === 'instructor'
  const [tab, setTab] = useQueryState<'leaderboard' | 'all'>('tab', 'leaderboard')
  const [fromQ] = useQueryState('from', '', { history: 'replace' })
  const [toQ] = useQueryState('to', '', { history: 'replace' })
  const [program] = useQueryState('program', '', { history: 'replace' })
  const range: ReviewRange = { from: DAY.test(fromQ) ? fromQ : '', to: DAY.test(toQ) ? toQ : '', program }
  const wrongWay = !!range.from && !!range.to && range.from > range.to
  const board = useInstructorLeaderboard(wrongWay ? { program } : range)
  const rows = useMemo(() => (board.data ?? NONE).map((r, i): Ranked => ({ ...r, rank: i + 1 })), [board.data])
  const [shown, setShown] = useState<Ranked | null>(null), [open, setOpen] = useState(false)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Instructor reviews" note={isInstructor ? 'What students said after each class, about you and every other mentor in your academy.' : 'What students said about their mentors after each class.'} />
      <KTabs label="Reviews" value={tab} onChange={setTab} tabs={[['leaderboard', 'Leaderboard'], ['all', 'All reviews']]} />

      <div className="flex flex-wrap items-center gap-2.5">
        <DayField label="From" value={range.from} onChange={e => setQueryParams({ from: e.target.value || null }, 'replace')} />
        <DayField label="To" value={range.to} onChange={e => setQueryParams({ to: e.target.value || null }, 'replace')} />
        <KSelect aria-label="Programme" value={program} onChange={e => setQueryParams({ program: e.target.value || null }, 'replace')} className="w-auto">
          <option value="">Every programme</option>
          {PROGRAMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </KSelect>
        {(range.from || range.to || program) && <KButton tone="quiet" onClick={() => setQueryParams({ from: null, to: null, program: null }, 'replace')}>Clear</KButton>}
      </div>
      {wrongWay && <KNotice tone="red">The From day is after the To day, so the days are not used.</KNotice>}

      {tab === 'all' ? <AllReviews range={wrongWay ? { program } : range} mentors={board.data ?? NONE} myId={isInstructor ? String(me?.id ?? '') || null : null} /> : (
        <DataGrid id="instructor-reviews" label="Leaderboard" rows={rows} columns={COLUMNS} rowId={r => r.instructorId} onOpen={r => { setShown(r); setOpen(true) }}
          loading={board.isLoading} error={board.isError ? 'The instructor reviews could not be loaded.' : undefined} onRetry={() => void board.refetch()}
          exportName="instructor-leaderboard" empty={<KEmpty icon={<Star size={26} />} title="No reviews yet" body={range.from || range.to || program ? 'Nothing matches these filters.' : 'Students rate a mentor after a class.'} />} />
      )}

      <KDialog side open={open} onClose={() => setOpen(false)} title={shown ? `Reviews of ${shown.name}` : ''}>
        {shown && <MentorReviews key={shown.instructorId} row={shown} range={wrongWay ? {} : range} />}
      </KDialog>
    </div>
  )
}
