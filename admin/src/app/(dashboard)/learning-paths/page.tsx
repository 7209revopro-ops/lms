'use client'

import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, ChevronUp, GraduationCap, Lock, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  readLearningPaths, useCreateLearningPath, useUpdateLearningPath, useDeleteLearningPath,
  type AdminLearningPath, type AdminLearningPathCourse,
} from '@/lib/api/stats'
import { useCourses } from '@/lib/api/courses'
import { useOrgCurrency, formatCoursePrice } from '@/lib/currency'
import { useSettled } from '@/hooks/useSettled'
import { DataGrid, KButton, KDialog, KEmpty, KField, KIconButton, KInput, KNotice, KPageHeader, KSearch, KSelect, KStatus, ask, useServerRows, type GridColumn } from '@/components/kit'
import { cn } from '@/lib/utils'
import { useToast } from '@/store/ui.store'

/* ─── Local types ────────────────────────────────────── */
interface CourseItem {
  courseId:       string
  title:          string
  thumbnailUrl?:  string
  isPrerequisite: boolean
}

interface FormState {
  title:        string
  description:  string
  thumbnailUrl: string
  status:       'draft' | 'published'
  courses:      CourseItem[]
}

/* ─── Helpers ─────────────────────────────────────────── */
function normaliseCourses(raw: AdminLearningPathCourse[]): CourseItem[] {
  return [...raw]
    .sort((a, b) => a.order - b.order)
    .map(c => {
      if (typeof c.courseId === 'object') {
        return { courseId: c.courseId.id, title: c.courseId.title, thumbnailUrl: c.courseId.thumbnailUrl, isPrerequisite: c.isPrerequisite }
      }
      return { courseId: c.courseId, title: 'Unknown course', thumbnailUrl: undefined, isPrerequisite: c.isPrerequisite }
    })
}

const Thumb = ({ src, className }: { src?: string; className?: string }) => (
  <span className={cn('grid h-8 w-12 flex-none place-items-center overflow-hidden rounded-[6px] bg-k-tint text-k-link', className)}>
    {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <GraduationCap size={15} aria-hidden />}
  </span>
)

/* ─── Course picker ───────────────────────────────────── */
/* The found courses are part of the form, under the box, so that on a phone nothing covers what is being typed. */
function CoursePicker({ selectedIds, onAdd }: { selectedIds: string[]; onAdd: (item: CourseItem) => void }) {
  const cur = useOrgCurrency()
  const [query, setQuery] = useState('')
  const [open,  setOpen]  = useState(false)
  const asked = useSettled(query.trim())
  const { data, isFetching } = useCourses({ search: asked || undefined, status: 'published', per_page: 15 })
  const available = (data?.docs ?? []).filter(c => !selectedIds.includes(c.id))

  return (
    <div onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <KSearch label="Search published courses to add" value={query} onChange={v => { setQuery(v); setOpen(true) }} />
      {open && (
        <div tabIndex={-1} className="mt-1.5 max-h-56 overflow-y-auto rounded-[10px] border border-k-line bg-k-card p-1.5">
          {available.length === 0 ? (
            <p className="px-2 py-2.5 text-k-mute">{isFetching ? 'Searching' : 'No matching published courses'}</p>
          ) : available.map(c => (
            <button key={c.id} type="button"
              onClick={() => { onAdd({ courseId: c.id, title: c.title, thumbnailUrl: c.thumbnailUrl ?? undefined, isPrerequisite: false }); setQuery(''); setOpen(false) }}
              className="flex min-h-11 w-full items-center gap-3 rounded-[8px] px-2 py-1.5 text-left hover:bg-k-raise">
              <Thumb src={c.thumbnailUrl ?? undefined} />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.title}</span><span className="block text-[13px] text-k-mute">{formatCoursePrice(c, cur)}, {c.level}</span></span>
              <Plus size={16} aria-hidden className="flex-none text-k-link" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ─── Sortable course row ─────────────────────────────── */
function CourseRow({ item, index, total, onMove, onTogglePrereq, onRemove }: { item: CourseItem; index: number; total: number; onMove: (dir: -1 | 1) => void; onTogglePrereq: () => void; onRemove: () => void }) {
  return (
    <motion.li layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2.5 rounded-[10px] border border-k-line bg-k-card px-3 py-2 max-sm:flex-wrap">
      <span className="w-5 flex-none text-center font-bold tabular-nums text-k-mute">{index + 1}</span>
      <Thumb src={item.thumbnailUrl} className="max-sm:hidden" />
      <span className="min-w-0 flex-1 truncate font-medium max-sm:whitespace-normal">{item.title}</span>
      <span className="flex items-center gap-1 max-sm:w-full max-sm:justify-end">
        <KButton small aria-pressed={item.isPrerequisite} icon={<Lock size={13} />} onClick={onTogglePrereq} title={item.isPrerequisite ? 'Mark as optional' : 'Mark as prerequisite'}
          className={cn('max-md:min-h-11', item.isPrerequisite && 'border-k-link bg-k-tint text-k-link hover:bg-k-tint')}>Prerequisite</KButton>
        <KIconButton label={`Move ${item.title} up`} disabled={index === 0} onClick={() => onMove(-1)} className={TOUCH}><ChevronUp size={16} /></KIconButton>
        <KIconButton label={`Move ${item.title} down`} disabled={index === total - 1} onClick={() => onMove(1)} className={TOUCH}><ChevronDown size={16} /></KIconButton>
        <KIconButton label={`Remove ${item.title}`} onClick={onRemove} className={TOUCH}><X size={16} /></KIconButton>
      </span>
    </motion.li>
  )
}
const TOUCH = 'max-md:h-11 max-md:w-11'

/* ─── Form ────────────────────────────────────────────── */
const EMPTY: FormState = { title: '', description: '', thumbnailUrl: '', status: 'draft', courses: [] }

function PathForm({ open, initial, onClose }: { open: boolean; initial?: AdminLearningPath; onClose: () => void }) {
  const create = useCreateLearningPath()
  const update = useUpdateLearningPath()

  const [start] = useState<FormState>(() => initial ? {
    title:        initial.title,
    description:  initial.description ?? '',
    thumbnailUrl: initial.thumbnailUrl ?? '',
    status:       initial.status,
    courses:      normaliseCourses(initial.courses),
  } : EMPTY)
  const [form,   setForm]   = useState(start)
  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState<string | null>(null)
  const set = (part: Partial<FormState>) => setForm(f => ({ ...f, ...part }))

  /* ── Course list helpers ─────────────────────────── */
  const addCourse = (item: CourseItem) => {
    if (form.courses.some(c => c.courseId === item.courseId)) return
    setForm(f => ({ ...f, courses: [...f.courses, item] }))
  }

  const removeCourse = (index: number) =>
    setForm(f => ({ ...f, courses: f.courses.filter((_, i) => i !== index) }))

  const moveCourse = (index: number, dir: -1 | 1) => {
    setForm(f => {
      const arr = [...f.courses]
      const swap = index + dir
      if (swap < 0 || swap >= arr.length) return f
      ;[arr[index], arr[swap]] = [arr[swap]!, arr[index]!]
      return { ...f, courses: arr }
    })
  }

  const togglePrereq = (index: number) =>
    setForm(f => ({
      ...f,
      courses: f.courses.map((c, i) => i === index ? { ...c, isPrerequisite: !c.isPrerequisite } : c),
    }))

  /* ── Save ────────────────────────────────────────── */
  const handleSave = async () => {
    if (!form.title.trim()) { setError('Title is required'); return }
    setSaving(true); setError(null)
    try {
      const payload = {
        title:        form.title.trim(),
        description:  form.description.trim() || undefined,
        thumbnailUrl: form.thumbnailUrl.trim() || undefined,
        status:       form.status,
        courses:      form.courses.map((c, i) => ({
          courseId:       c.courseId,
          order:          i + 1,
          isPrerequisite: c.isPrerequisite,
        })),
      }
      if (initial) await update.mutateAsync({ id: initial.id, ...payload })
      else         await create.mutateAsync(payload)
      onClose()
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  /* A press outside the box must not lose a sequence somebody built. */
  const leave = async () => { if (JSON.stringify(form) === JSON.stringify(start) || await ask('Leave without saving? Your changes to this path will be lost.', 'Leave', 'Keep editing')) onClose() }

  return (
    <KDialog open={open} onClose={() => void leave()} title={initial ? 'Edit learning path' : 'New learning path'}
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={saving} onClick={() => void handleSave()}>{saving ? 'Saving' : 'Save path'}</KButton></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <KField label="Title"><KInput value={form.title} onChange={e => set({ title: e.target.value })} placeholder="For example, Full-Stack Developer Path" /></KField>
        <KField label="Description" hint="Optional">
          <textarea value={form.description} onChange={e => set({ description: e.target.value })} rows={2} className="w-full rounded-[10px] border border-k-line bg-k-card px-3 py-2.5 text-sm text-k-ink" />
        </KField>
        <div className="grid gap-4 sm:grid-cols-2">
          <KField label="Thumbnail address"><KInput value={form.thumbnailUrl} onChange={e => set({ thumbnailUrl: e.target.value })} placeholder="https://" /></KField>
          <KField label="Status">
            <KSelect value={form.status} onChange={e => set({ status: e.target.value as FormState['status'] })}>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
            </KSelect>
          </KField>
        </div>

        <section className="grid grid-cols-[minmax(0,1fr)] gap-2.5" aria-label="Courses in order">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-bold">Courses in order</h3>
            <span className="text-[13px] text-k-mute">{form.courses.length} {form.courses.length === 1 ? 'course' : 'courses'}</span>
          </div>
          <CoursePicker selectedIds={form.courses.map(c => c.courseId)} onAdd={addCourse} />
          {form.courses.length === 0
            ? <p className="rounded-[10px] border border-dashed border-k-line px-4 py-6 text-center text-k-mute">Search above to add courses to this path.</p>
            : <>
              <p className="text-[13px] text-k-mute">A prerequisite keeps the next course locked until it is completed.</p>
              <ul className="grid gap-1.5"><AnimatePresence mode="popLayout" initial={false}>
                {form.courses.map((item, i) => <CourseRow key={item.courseId} item={item} index={i} total={form.courses.length} onMove={dir => moveCourse(i, dir)} onTogglePrereq={() => togglePrereq(i)} onRemove={() => removeCourse(i)} />)}
              </AnimatePresence></ul>
            </>}
        </section>
        {error && <KNotice tone="red">{error}</KNotice>}
      </div>
    </KDialog>
  )
}

const teacherOf = (p: AdminLearningPath) => (typeof p.instructorId === 'object' && p.instructorId ? p.instructorId.name : '')

/* ─── Page ─────────────────────────────────────────────── */
export default function AdminLearningPathsPage() {
  /* `n` makes each opening a fresh form; the old one keeps its words while it leaves the screen. */
  const [form, setForm] = useState<{ n: number; open: boolean; path?: AdminLearningPath }>({ n: 0, open: false })
  const openForm = (path?: AdminLearningPath) => setForm(f => ({ n: f.n + 1, open: true, path }))
  const [deleting, setDeleting] = useState<string | null>(null)

  const server = useServerRows<AdminLearningPath>({ id: 'learning-paths', queryKey: ['admin', 'learning-paths'], read: readLearningPaths })
  const toast = useToast()
  const del = useDeleteLearningPath()

  const handleDelete = async (path: AdminLearningPath) => {
    if (!await ask(`Delete "${path.title}"? This cannot be undone.`, 'Delete')) return
    setDeleting(path.id)
    try {
      await del.mutateAsync(path.id)
    } catch (err: any) {
      toast.error('Delete failed', err?.response?.data?.error?.message)
    } finally {
      setDeleting(null)
    }
  }

  const columns = useMemo<GridColumn<AdminLearningPath>[]>(() => [
    { id: 'title', header: 'Title', main: true, width: 245, value: p => p.title, cell: p => <span className="flex min-w-0 items-center gap-2.5"><Thumb src={p.thumbnailUrl} /><span className="truncate">{p.title}</span></span> },
    { id: 'instructor', header: 'Instructor', width: 150, value: teacherOf },
    { id: 'courses', header: 'Courses', type: 'number', width: 110, value: p => p.courses.length },
    { id: 'prerequisites', header: 'Prerequisites', width: 140, value: p => (p.courses.some(c => c.isPrerequisite) ? 'Yes' : 'No') },
    { id: 'learners', header: 'Learners', type: 'number', width: 115, value: p => p.enrolledCount, text: p => p.enrolledCount.toLocaleString('en-US') },
    { id: 'status', header: 'Status', width: 125, value: p => (p.status === 'published' ? 'Published' : 'Draft'), cell: p => <KStatus tone={p.status === 'published' ? 'green' : 'grey'}>{p.status === 'published' ? 'Published' : 'Draft'}</KStatus> },
    {
      id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '',
      cell: p => (
        <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
          <KIconButton label={`Edit ${p.title}`} onClick={() => openForm(p)} className={TOUCH}><Pencil size={15} /></KIconButton>
          <KIconButton label={`Delete ${p.title}`} disabled={deleting === p.id} onClick={() => void handleDelete(p)} className={cn('text-k-red', TOUCH)}><Trash2 size={15} /></KIconButton>
        </span>
      ),
    },
  ], [deleting]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Learning paths" note="Courses in a set order, with optional prerequisites.">
        <KButton tone="main" icon={<Plus size={16} />} onClick={() => openForm()}>New path</KButton>
      </KPageHeader>
      <DataGrid id="learning-paths" label="Learning paths" server={server} columns={columns} rowId={p => p.id} onOpen={openForm}
        exportName="learning-paths" empty={<KEmpty title="No learning paths yet" body="Create one to get started." />} />
      <PathForm key={form.n} open={form.open} initial={form.path} onClose={() => setForm(f => ({ ...f, open: false }))} />
    </div>
  )
}
