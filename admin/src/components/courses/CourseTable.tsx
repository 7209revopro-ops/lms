'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { Archive, BookOpen, Eye, Globe, Pencil, Plus, Send, Star, Trash2, X } from 'lucide-react'
import { courseKeys, useBulkCourses, useUpdateCourse } from '@/lib/api/courses'
import { useAdminStats } from '@/lib/api/stats'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useUIStore, useToast } from '@/store/ui.store'
import type { Course, CourseLevel } from '@/types/index'
import { useOrgCurrency, formatCoursePrice } from '@/lib/currency'
import { getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'
import { useCurrentUser } from '@/lib/api/user'
import { categoryScopeOf, isProgrammeScoped } from '@/lib/programScope'
import { useSettled } from '@/hooks/useSettled'
import { KFilters, DataGrid, KButton, KEmpty, KIconButton, KMenu, KPageHeader, KSearch, KSegment, KSelect, KStatus, SPRING, ask, usePageSize, useServerRows, type GridColumn, type ServerRows } from '@/components/kit'
import { StatTiles } from './StatTiles'
import { LinkButton } from './LinkButton'
import { COURSE_STATUS, LEVELS, PROGRAMS } from './courseWords'

const SORTS = [
  ['createdAt:desc', 'Newest first'], ['createdAt:asc', 'Oldest first'], ['title:asc', 'Title, A to Z'], ['title:desc', 'Title, Z to A'],
  ['enrolledCount:desc', 'Most students'], ['enrolledCount:asc', 'Fewest students'], ['ratingAvg:desc', 'Best rated'], ['ratingAvg:asc', 'Lowest rated'],
  ['price:desc', 'Highest price'], ['price:asc', 'Lowest price'],
] as const
type Action = 'publish' | 'archive' | 'delete'

export function CourseTable() {
  /* A department's sub_admin only ever gets its own department's courses
     (plan.md §10), so the programme choice — which offered the other three —
     becomes a fixed label for them. */
  const { data: me } = useCurrentUser()
  const scoped = isProgrammeScoped(me), myDepartment = scoped ? categoryScopeOf(me) : undefined
  const canMessage = me?.role === 'super_admin' || me?.role === 'admin'
  /* Every filter in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [search,  setSearch] = useQueryState('q', '', { history: 'replace' })
  const [status]             = useQueryState<string>('status', 'all')
  const [program]            = useQueryState<string>('program', '')
  const [sortKey]            = useQueryState<string>('sort', 'createdAt')
  const [sortDir]            = useQueryState<string>('dir', 'desc')
  const [view,    setView]   = useQueryState<'table' | 'grid'>('view', 'table')
  const { openDeleteModal } = useUIStore()
  const router = useRouter(), qc = useQueryClient(), toast = useToast(), cur = useOrgCurrency()
  const bulk = useBulkCourses(), update = useUpdateCourse()
  const { data: stats } = useAdminStats()
  const asked = useSettled(search.trim())
  const server = useServerRows<Course>({ id: 'courses', queryKey: courseKeys.all, url: '/admin/courses', params: {
    search: asked || undefined, status, program: program || undefined,
    /* Programmes have their own page — their hidden "Program: …" courses are not listed here (2026-10-24). */
    programs: 'exclude',
    sort: `${sortKey}:${sortDir}`,
  } })
  const rows = server.rows

  const runBulk = async (list: Course[], action: Action, clear: () => void) => {
    if (action === 'delete' && !await ask(`Delete ${list.length} ${list.length === 1 ? 'course' : 'courses'}? Enrolled students will lose access. This cannot be undone.`, 'Delete')) return
    try {
      /* The route takes 100 at a time. */
      for (let i = 0; i < list.length; i += 100) await bulk.mutateAsync({ ids: list.slice(i, i + 100).map(c => c.id), action })
      clear()
      toast.success(`${list.length} ${list.length === 1 ? 'course' : 'courses'} ${action === 'publish' ? 'published' : action === 'archive' ? 'archived' : 'deleted'}`)
    } catch (err: any) {
      /* mutateAsync rejects on a permission error, a course with enrolments,
         or a dropped connection. Keep the selection so it can be
         retried, and say what happened. */
      toast.error(`Could not ${action} the selected courses`, err?.response?.data?.error?.message ?? 'The selection is still here. Check the list before trying again.')
    }
  }
  const bulkButtons = (list: Course[], clear: () => void) => <>
    <KButton small disabled={bulk.isPending} icon={<Globe size={14} />} onClick={() => void runBulk(list, 'publish', clear)}>Publish</KButton>
    <KButton small disabled={bulk.isPending} icon={<Archive size={14} />} onClick={() => void runBulk(list, 'archive', clear)}>Archive</KButton>
    <KButton small tone="danger" disabled={bulk.isPending} icon={<Trash2 size={14} />} onClick={() => void runBulk(list, 'delete', clear)}>Delete</KButton>
  </>

  const columns = useMemo<GridColumn<Course>[]>(() => {
    const save = async (c: Course, data: Parameters<typeof update.mutateAsync>[0]['data']) => {
      try { await update.mutateAsync({ id: c.id, data }) } catch (err: any) { throw new Error(err?.response?.data?.error?.message ?? 'The course could not be saved.') }
      await qc.invalidateQueries({ queryKey: courseKeys.all })
    }
    return [
      {
        id: 'title', header: 'Course', main: true, width: 320, value: c => c.title,
        cell: c => <span className="flex min-w-0 items-center gap-2.5"><Thumb course={c} className="h-8 w-[54px] rounded-[6px]" /><span className="truncate" title={c.title}>{c.title}</span></span>,
        edit: { kind: 'text', check: v => (v.length < 3 ? 'A title needs at least 3 letters.' : v.length > 255 ? 'A title can be 255 letters at most.' : null), save: (c, v) => save(c, { title: v }) },
      },
      { id: 'program', header: 'Programme', width: 165, value: c => c.program && PROGRAMS[c.program] },
      { id: 'status', header: 'Status', width: 125, value: c => COURSE_STATUS[c.status].label, cell: c => <KStatus tone={COURSE_STATUS[c.status].tone}>{COURSE_STATUS[c.status].label}</KStatus> },
      { id: 'level', header: 'Level', width: 135, value: c => c.level && LEVELS[c.level],
        edit: { kind: 'select', from: c => c.level ?? '', options: c => [...(c.level ? [] : [{ value: '', label: 'Not set' }]), ...Object.entries(LEVELS).map(([value, label]) => ({ value, label }))], save: (c, v) => save(c, { level: v as CourseLevel }) } },
      { id: 'instructor', header: 'Instructor', width: 170, value: c => c.instructor?.name },
      { id: 'category', header: 'Category', width: 150, value: c => c.category?.name },
      /* With a shortcut to message them (admin / super admin). */
      { id: 'students', header: 'Students', type: 'number', width: 125, value: c => c.enrolledCount, text: c => c.enrolledCount.toLocaleString('en-US'),
        cell: c => <span className="flex items-center justify-end gap-1">{canMessage && c.enrolledCount > 0 && <Link href={`/send-message?courseId=${c.id}`} aria-label={`Message the students of ${c.title}`} title="Message this course's students" className="grid h-8 w-8 place-items-center rounded-[8px] text-k-mute hover:bg-k-tint hover:text-k-link"><Send size={14} /></Link>}{c.enrolledCount.toLocaleString('en-US')}</span> },
      { id: 'rating', header: 'Rating', type: 'number', width: 125, value: c => c.ratingAvg || null, text: c => (c.ratingAvg > 0 ? c.ratingAvg.toFixed(1) : ''), cell: c => c.ratingAvg > 0 ? <Rating course={c} /> : <span className="text-k-mute">—</span> },
      { id: 'price', header: 'Price', type: 'number', width: 125, value: c => (c.isFree ? 0 : c.price), text: c => (c.isFree ? 'Free' : formatCoursePrice(c, cur)) },
      { id: 'academies', header: 'Academies', width: 150, value: c => (c.sharedAcademies ? 'Both academies' : ''), cell: c => c.sharedAcademies ? <KStatus tone="green">Both academies</KStatus> : <span className="text-k-mute">—</span> },
      { id: 'created', header: 'Created', type: 'date', width: 130, value: c => isoToDatetimeLocal(c.createdAt, getActiveTimeZone()), text: c => new Date(c.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) },
      { id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '', cell: c => <Actions course={c} onDelete={() => openDeleteModal(c.id, c.title)} /> },
    ]
  }, [canMessage, cur, openDeleteModal, qc]) // eslint-disable-line react-hooks/exhaustive-deps

  const empty = <KEmpty icon={<BookOpen size={26} />} title="No courses found" body="Try fewer filters, or create a new course." />

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Courses" note="Your course catalogue. Create, change and publish courses.">
        <LinkButton href="/courses/new" main icon={<Plus size={16} />}>New course</LinkButton>
      </KPageHeader>

      <StatTiles items={[
        { label: 'Total courses', value: stats?.totalCourses }, { label: 'Published', value: stats?.publishedCourses },
        { label: 'Draft', value: stats?.draftCourses }, { label: 'Total students', value: stats?.totalStudents },
      ]} />

      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search courses" value={search} onChange={setSearch} className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-64" />
        <KFilters on={[status !== 'all', program].filter(Boolean).length} onClear={() => setQueryParams({ status: null, program: null })}>
        <KSelect aria-label="Status" value={status} onChange={e => setQueryParams({ status: e.target.value === 'all' ? null : e.target.value })} className="w-auto">
          <option value="all">All statuses</option>
          {Object.entries(COURSE_STATUS).map(([v, s]) => <option key={v} value={v}>{s.label}</option>)}
        </KSelect>
        {/* A fixed label for a department's sub_admin */}
        {scoped ? <KStatus tone={myDepartment ? 'grey' : 'red'}>{myDepartment ? `${PROGRAMS[myDepartment] ?? myDepartment} department` : 'No department'}</KStatus> : (
          <KSelect aria-label="Programme" value={program} onChange={e => setQueryParams({ program: e.target.value || null })} className="w-auto">
            <option value="">All programmes</option>
            {Object.entries(PROGRAMS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </KSelect>
        )}
        {/* The table sorts by its headings. */}
        {view === 'grid' && (
          <KSelect aria-label="Order" value={`${sortKey}:${sortDir}`} onChange={e => { const [k, d] = e.target.value.split(':'); setQueryParams({ sort: k === 'createdAt' ? null : k, dir: d === 'desc' ? null : d }) }} className="w-auto">
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </KSelect>
        )}
        </KFilters>
        <span className="flex-1 max-sm:hidden" />
        <KSegment label="View" value={view} onChange={setView} options={[['table', 'Table'], ['grid', 'Cards']]} />
      </div>

      {view === 'table' ? (
        <DataGrid id="courses" label="Courses" server={server} columns={columns} rowId={c => c.id} onOpen={c => router.push(`/courses/${c.id}`)}
          bulk={bulkButtons} exportName="courses" empty={empty} />
      ) : server.loading && !server.error ? (
        <div role="status" aria-label="Loading" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-[290px] animate-pulse rounded-[14px] border border-k-line bg-k-card" />)}</div>
      ) : server.error ? <KEmpty title="Could not load the courses" body="The courses could not be loaded." action={<KButton onClick={server.refetch}>Try again</KButton>} />
        : !rows.length ? empty
        /* Another filter is another set of cards: a selection you cannot see is not one you can confirm. */
        : <Cards key={`${asked}|${status}|${program}|${server.page}`} server={server} price={c => formatCoursePrice(c, cur)} onDelete={c => openDeleteModal(c.id, c.title)} bulk={bulkButtons} />}
    </div>
  )
}

function Thumb({ course, className }: { course: Course; className: string }) {
  return (
    <span className={`grid flex-none place-items-center overflow-hidden bg-k-raise ${className}`}>
      {course.thumbnailUrl ? <img src={course.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <BookOpen size={15} aria-hidden className="text-k-mute" />}
    </span>
  )
}

const Rating = ({ course }: { course: Course }) => (
  <span className="inline-flex items-center gap-1 tabular-nums"><Star size={13} aria-hidden fill="currentColor" className="text-k-amber" />{course.ratingAvg.toFixed(1)} <span className="text-k-mute">({course.ratingCount})</span></span>
)

function Actions({ course, onDelete }: { course: Course; onDelete: () => void }) {
  const router = useRouter()
  return (
    <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      <KIconButton label={`Edit ${course.title}`} onClick={() => router.push(`/courses/${course.id}/edit`)}><Pencil size={15} /></KIconButton>
      <KMenu label={`More actions for ${course.title}`} items={[
        { label: 'View', icon: <Eye size={16} />, onSelect: () => router.push(`/courses/${course.id}`) },
        { label: 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: onDelete },
      ]} />
    </span>
  )
}

function Cards({ server, price, onDelete, bulk }: { server: ServerRows<Course>; price: (c: Course) => string; onDelete: (c: Course) => void; bulk: (list: Course[], clear: () => void) => React.ReactNode }) {
  const { rows, total, page, setPage, needAll } = server
  const [size, setSize] = usePageSize('courses'), pages = size ? Math.max(1, Math.ceil(total / size)) : 1
  /* The table may have asked for every row to filter or sort; the cards need one page. */
  useEffect(() => needAll(false), [needAll])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const chosen = rows.filter(c => picked.has(c.id)), clear = () => setPicked(new Set())
  return (
    <div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {rows.map(c => (
          <article key={c.id} className={`relative flex min-w-0 flex-col overflow-hidden rounded-[14px] border bg-k-card ${picked.has(c.id) ? 'border-k-link' : 'border-k-line'}`}>
            <Link href={`/courses/${c.id}`} tabIndex={-1} aria-hidden><Thumb course={c} className="aspect-video w-full" /></Link>
            <label className="absolute left-2 top-2 grid h-9 w-9 cursor-pointer place-items-center rounded-[10px] bg-k-card max-md:h-11 max-md:w-11">
              <input type="checkbox" aria-label={`Select ${c.title}`} className="h-4 w-4" checked={picked.has(c.id)} onChange={() => setPicked(p => { const s = new Set(p); if (!s.delete(c.id)) s.add(c.id); return s })} />
            </label>
            <div className="flex flex-1 flex-col gap-1.5 p-3.5">
              <div className="flex flex-wrap items-center gap-1.5"><KStatus tone={COURSE_STATUS[c.status].tone}>{COURSE_STATUS[c.status].label}</KStatus>{c.sharedAcademies && <KStatus tone="green">Both academies</KStatus>}</div>
              <h2 className="line-clamp-2 text-[15px] font-bold leading-snug"><Link href={`/courses/${c.id}`} className="hover:text-k-link hover:underline">{c.title}</Link></h2>
              <p className="text-[13px] text-k-mute">{[c.program && PROGRAMS[c.program], c.level && LEVELS[c.level], c.category?.name].filter(Boolean).join(', ')}</p>
              {c.instructor && <p className="truncate text-[13px] text-k-ink2">{c.instructor.name}</p>}
              <div className="mt-auto flex items-center gap-3 pt-1">
                <span className="text-[13px] text-k-ink2">{c.enrolledCount.toLocaleString('en-US')} {c.enrolledCount === 1 ? 'student' : 'students'}</span>
                {c.ratingAvg > 0 && <span className="text-[13px]"><Rating course={c} /></span>}
              </div>
              <div className="flex items-center justify-between"><b>{price(c)}</b><Actions course={c} onDelete={() => onDelete(c)} /></div>
            </div>
          </article>
        ))}
      </div>
      <nav aria-label="Pages of courses" className="mt-4 flex flex-wrap items-center gap-2.5 text-[13px] text-k-mute">
        <span className="flex-1">Page {page} of {pages}, {total.toLocaleString('en-US')} {total === 1 ? 'course' : 'courses'}</span>
        <KSelect aria-label="Courses per page" value={size} onChange={e => { setSize(Number(e.target.value) as typeof size); setPage(1) }} className="w-auto"><option value={25}>25 per page</option><option value={50}>50 per page</option><option value={100}>100 per page</option><option value={0}>All</option></KSelect>
        <KButton disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</KButton>
        <KButton disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</KButton>
      </nav>
      <AnimatePresence>{chosen.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }} transition={SPRING} role="region" aria-label="Selected courses"
          className="fixed inset-x-0 bottom-[calc(var(--dock,0px)+20px)] z-40 mx-auto flex w-fit max-w-[calc(100vw-32px)] flex-wrap items-center gap-2.5 rounded-[14px] border border-k-line bg-k-card px-3.5 py-2.5 shadow-[var(--k-shadow)]">
          <b>{chosen.length} selected</b>{bulk(chosen, clear)}<KIconButton label="Clear selection" onClick={clear}><X size={16} /></KIconButton>
        </motion.div>
      )}</AnimatePresence>
    </div>
  )
}
