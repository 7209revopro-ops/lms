'use client'
/* ─────────────────────────────────────────────────────────────
   Instructor Reviews → All reviews (the user, 2026-11-10: "full review with
   filter … they can see their review and others review also"): every review
   of a mentor — their stars after a class, and the class feedback — newest
   first, by mentor ("My reviews" for an instructor), stars, kind, with words
   and a search, in the page's days and programme; the totals of what matches
   and an export (backend services/reviewFeed.service.ts).
───────────────────────────────────────────────────────────── */
import { useState } from 'react'
import { Loader2, Star, UserRound } from 'lucide-react'
import { fetchReviewFeed, instructorReviewKeys, useReviewFeed, type FeedReview, type InstructorLeaderboardRow, type ReviewFeedFilters, type ReviewRange } from '@/lib/api/instructorReviews'
import { useSettled } from '@/hooks/useSettled'
import { useQueryState } from '@/lib/useQueryState'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { StatTile } from '@/components/ui/pageParts'
import { KFilters, DataGrid, KButton, KDialog, KEmpty, KSearch, KSelect, useServerRows, type GridColumn } from '@/components/kit'

export const PROGRAMS: Array<[string, string]> = [['4x-trading', 'Forex'], ['digital-marketing', 'Digital Marketing'], ['ai', 'AI'], ['jura', 'JURA'], ['cma', 'CMA']]
const PROGRAM_LABEL: Record<string, string> = Object.fromEntries(PROGRAMS)
const KIND: Record<string, string> = { mentor_rating: 'Mentor rating', class_feedback: 'Class feedback' }
/* The page's days are Dubai days, for every academy. */
const DUBAI = 'Asia/Dubai'
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: DUBAI }) : '')
const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: DUBAI }) : '')

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span role="img" aria-label={`${value} of 5 stars`} className="inline-flex flex-none items-center gap-0.5 text-k-amber">
      {[1, 2, 3, 4, 5].map(n => <Star key={n} size={size} aria-hidden fill={n <= Math.round(value) ? 'currentColor' : 'transparent'} className={n <= Math.round(value) ? '' : 'text-k-strong'} />)}
    </span>
  )
}
/** How many of each, 5 down to 1; the widest bar is the commonest. */
export function RatingBars({ counts }: { counts: Record<1 | 2 | 3 | 4 | 5, number> }) {
  const max = Math.max(1, ...Object.values(counts))
  return (
    <div className="grid gap-1">
      {([5, 4, 3, 2, 1] as const).map(n => (
        <div key={n} className="flex items-center gap-2 text-xs tabular-nums text-k-mute"><span className="w-2">{n}</span><span aria-hidden className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-k-raise"><span className="block h-full rounded-full bg-[var(--k-chart)]" style={{ width: `${(counts[n] / max) * 100}%` }} /></span><span className="w-7 text-right">{counts[n]}</span></div>
      ))}
    </div>
  )
}

const COLUMNS: GridColumn<FeedReview>[] = [
  { id: 'mentor', header: 'Mentor', main: true, width: 180, value: v => v.instructor?.name || 'A mentor' },
  { id: 'stars', header: 'Stars', type: 'number', width: 130, value: v => v.rating, cell: v => <Stars value={v.rating} /> },
  { id: 'words', header: 'Words', width: 340, value: v => v.comment, cell: v => (v.comment ? <span title={v.comment}>{v.comment}</span> : <span className="text-k-mute">—</span>) },
  { id: 'student', header: 'Student', width: 170, value: v => v.student?.name || 'A student' },
  { id: 'class', header: 'Class', width: 230, value: v => v.class?.title },
  { id: 'left', header: 'Left', type: 'date', width: 180, value: v => isoToDatetimeLocal(v.createdAt, DUBAI), text: v => when(v.createdAt) },
  { id: 'kind', header: 'Kind', width: 145, value: v => KIND[v.kind] ?? v.kind },
  { id: 'classDate', header: 'Class date', type: 'date', width: 135, value: v => (v.class?.scheduledStart ? isoToDatetimeLocal(v.class.scheduledStart, DUBAI) : ''), text: v => day(v.class?.scheduledStart) },
  { id: 'program', header: 'Programme', width: 160, value: v => PROGRAM_LABEL[v.program] || v.program },
  { id: 'onClass', header: 'On the class', width: 260, value: v => v.classComment },
]

export function AllReviews({ range, mentors, myId }: { range: ReviewRange; mentors: InstructorLeaderboardRow[]; myId: string | null }) {
  const [mine, setMine] = useQueryState('mine', false)
  const [instructor, setInstructor] = useQueryState('mentor', '')
  const [rating, setRating] = useQueryState('stars', '')
  const [kind, setKind] = useQueryState('kind', '')
  const [withComment, setWithComment] = useQueryState('words', false)
  const [search, setSearch] = useQueryState('q', '', { history: 'replace' })
  const [shown, setShown] = useState<FeedReview | null>(null), [open, setOpen] = useState(false)
  const filters: ReviewFeedFilters = { ...range, instructor: mine && myId ? myId : instructor, rating, kind, withComment, q: useSettled(search.trim()) }
  const server = useServerRows<FeedReview>({ id: 'instructor-reviews-all', queryKey: instructorReviewKeys.feed({}).slice(0, 3), params: { ...filters },
    read: async (page, perPage) => { const d = await fetchReviewFeed(filters, page, perPage); return { rows: d.reviews, total: d.total } } })
  /* The totals are of everything that matches, whichever page is on screen. */
  const stats = useReviewFeed(filters, 1).data?.stats

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Student, class or words" value={search} onChange={setSearch} className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-64" />
        <KFilters on={[mine, instructor, rating, kind, withComment].filter(Boolean).length}>
        {myId && <KButton aria-pressed={mine} icon={<UserRound size={15} />} onClick={() => setMine(v => !v)} className={mine ? 'border-k-link bg-k-tint text-k-link hover:bg-k-tint' : undefined}>My reviews</KButton>}
        {!mine && (
          <KSelect aria-label="Mentor" value={instructor} onChange={e => setInstructor(e.target.value)} className="w-auto max-w-full">
            <option value="">Every mentor</option>
            {mentors.map(m => <option key={m.instructorId} value={m.instructorId}>{m.name}</option>)}
          </KSelect>
        )}
        <KSelect aria-label="Stars" value={rating} onChange={e => setRating(e.target.value)} className="w-auto">
          <option value="">Any stars</option>
          {[5, 4, 3, 2, 1].map(n => <option key={n} value={String(n)}>{n} star{n === 1 ? '' : 's'}</option>)}
          <option value="low">Low, 1 or 2 stars</option>
        </KSelect>
        <KSelect aria-label="Kind" value={kind} onChange={e => setKind(e.target.value)} className="w-auto max-w-full">
          <option value="">Mentor ratings and class feedback</option>
          <option value="mentor_rating">Mentor ratings</option>
          <option value="class_feedback">Class feedback</option>
        </KSelect>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1 max-md:min-h-11"><input type="checkbox" className="h-4 w-4" checked={withComment} onChange={e => setWithComment(e.target.checked)} />With words</label>
        </KFilters>
        {server.fetching && !server.loading && <Loader2 size={16} aria-label="Loading" className="animate-spin text-k-mute" />}
      </div>

      {stats && !server.error && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatTile label="Reviews" value={stats.count} />
          <StatTile label="Average" value={stats.average ?? '—'} note={stats.average != null ? 'of 5 stars' : undefined} />
          <StatTile label="Low, 1 or 2 stars" value={stats.low} alarm={stats.low > 0} />
          <StatTile label="With words" value={stats.withComment} />
          <div className="rounded-[14px] border border-k-line bg-k-card px-4 py-3 max-lg:col-span-2"><RatingBars counts={stats.counts} /></div>
        </div>
      )}

      <DataGrid id="instructor-reviews-all" label="All reviews" server={server} sort={{ id: 'left', dir: 'desc' }} columns={COLUMNS} rowId={v => v.id} onOpen={v => { setShown(v); setOpen(true) }}
        exportName={`instructor-reviews${range.from ? `-${range.from}` : ''}${range.to ? `-to-${range.to}` : ''}`}
        empty={<KEmpty icon={<Star size={26} />} title={mine ? 'No reviews of yours' : 'No reviews'} body="Nothing matches these filters." />} />

      <KDialog side open={open} onClose={() => setOpen(false)} title={`Review of ${shown?.instructor?.name || 'a mentor'}`}>
        {shown && (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2"><Stars value={shown.rating} size={18} /><b>{shown.rating} of 5</b><span className="text-k-mute">{when(shown.createdAt)}</span></div>
            {shown.comment ? <p className="whitespace-pre-wrap break-words text-[15px]">{shown.comment}</p> : <p className="text-k-mute">No words were left.</p>}
            {shown.classComment && <div><p className="text-[13px] font-semibold text-k-mute">On the class</p><p className="whitespace-pre-wrap break-words">{shown.classComment}</p></div>}
            <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-k-line pt-4">
              {([['Student', shown.student?.name || 'A student'], ['Class', shown.class?.title], ['Class date', day(shown.class?.scheduledStart)], ['Kind', KIND[shown.kind]], ['Programme', PROGRAM_LABEL[shown.program] || shown.program]] as const).map(([k, v]) => v ? <div key={k} className="contents"><dt className="text-k-mute">{k}</dt><dd className="break-words">{v}</dd></div> : null)}
            </dl>
          </div>
        )}
      </KDialog>
    </div>
  )
}
