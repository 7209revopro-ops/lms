'use client'

import { useState, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus, Edit2, Trash2, ChevronDown, ChevronUp,
  Video, FileText, HelpCircle, ClipboardList,
  Clock, Lock, Eye, X, Layers, Zap,
} from 'lucide-react'
import {
  useCourseOutline,
  useCreateSection, useUpdateSection, useDeleteSection, useReorderSections,
  useCreateLesson,  useUpdateLesson,  useDeleteLesson,  useReorderLessons,
  type AdminSection, type AdminLesson,
} from '@/lib/api/outline'
import { ask, KButton, KDialog, KField, KIconButton, KInput, KMenu, KSwitch } from '@/components/kit'
import { useToast } from '@/store/ui.store'
import { QuizEditor } from './QuizEditor'
import { AssignmentEditor } from './AssignmentEditor'
import { MediaUploadField } from '@/components/ui/MediaUploadField'
import { secondsToMinutes } from '@/lib/videoDuration'
import { TranscriptEditor } from './TranscriptEditor'

/* ── Lesson type config ───────────────────────────────────────── */
const TYPE_META: Record<AdminLesson['type'], {
  label: string; color: string; bg: string; border: string; Icon: React.ElementType
}> = {
  video:      { label: 'Video',      color: 'var(--k-link)', bg: 'var(--k-tint)',   border: 'var(--k-blue-line)',   Icon: Video        },
  article:    { label: 'Article',    color: 'var(--k-violet)', bg: 'var(--k-violet-bg)',  border: 'var(--k-violet-line)',  Icon: FileText     },
  quiz:       { label: 'Quiz',       color: 'var(--k-amber)', bg: 'var(--k-amber-bg)',   border: 'var(--k-amber-line)',   Icon: HelpCircle   },
  assignment: { label: 'Assignment', color: 'var(--k-violet)', bg: 'var(--k-violet-bg)',  border: 'var(--k-violet-line)',  Icon: ClipboardList },
}

function fmt(mins: number) {
  if (!mins) return '0m'
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h}h${m > 0 ? ` ${m}m` : ''}` : `${m}m`
}

/* ── Shared field / input helpers ─────────────────────────────── */
const fieldStyle = { background: 'var(--k-card)', border: '1px solid var(--k-line)' }
const fieldClass = 'w-full rounded-xl px-3 py-2 text-sm text-k-ink outline-none transition-all placeholder:text-k-mute'

function onFocusField(e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) {
  e.currentTarget.style.border = '1px solid var(--k-blue-line)'
  e.currentTarget.style.boxShadow = '0 0 0 3px var(--k-blue-line)'
}
function onBlurField(e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) {
  e.currentTarget.style.border = '1px solid var(--k-line)'
  e.currentTarget.style.boxShadow = 'none'
}

function FormField({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs" style={{ color: 'var(--k-mute)' }}>{hint}</p>}
    </div>
  )
}

/* ── Lesson type selector ─────────────────────────────────────── */
function TypeSelector({ value, onChange }: { value: AdminLesson['type']; onChange: (v: AdminLesson['type']) => void }) {
  return (
    <div className="flex gap-1.5 flex-wrap">
      {(['video', 'article', 'quiz', 'assignment'] as const).map(t => {
        const m = TYPE_META[t]
        const Icon = m.Icon
        const active = value === t
        return (
          <button key={t} type="button" onClick={() => onChange(t)}
            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
            style={{
              background:  active ? m.bg  : 'var(--k-raise)',
              color:       active ? m.color : 'var(--k-mute)',
              border:      active ? `1px solid ${m.border}` : '1px solid var(--k-line)',
              boxShadow:   active ? `0 0 0 2px color-mix(in srgb, ${m.color} 13%, transparent)` : 'none',
            }}>
            <Icon size={11} />{m.label}
          </button>
        )
      })}
    </div>
  )
}

/* ── Add Module Modal ─────────────────────────────────────────── */
function ModuleModal({
  open, onClose, initial, onSave, saving,
}: {
  open: boolean
  onClose: () => void
  initial?: { title: string; description: string }
  onSave: (title: string, description: string) => Promise<void>
  saving: boolean
}) {
  const [title, setTitle]       = useState(initial?.title       ?? '')
  const [description, setDesc]  = useState(initial?.description ?? '')

  const isEdit = !!initial

  // Sync when initial changes (e.g. opening edit for different module)
  const reset = () => { setTitle(initial?.title ?? ''); setDesc(initial?.description ?? '') }

  const handleClose = () => { onClose(); reset() }

  const handleSave = async () => {
    if (!title.trim()) return
    await onSave(title.trim(), description.trim())
    handleClose()
  }

  return (
    <KDialog open={open} onClose={handleClose} small title={isEdit ? 'Edit module' : 'Add a module'}
      footer={<><KButton onClick={handleClose}>Cancel</KButton><KButton tone="main" busy={saving} disabled={!title.trim()} onClick={handleSave}>{isEdit ? 'Save changes' : 'Add module'}</KButton></>}>
      <div className="grid gap-4">
        <KField label="Module title"><KInput data-first-focus value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void handleSave() }} placeholder="e.g. Introduction and setup" /></KField>
        <KField label="Description" hint="Optional. Shown on the module card.">
          <textarea value={description} onChange={e => setDesc(e.target.value)} rows={3} placeholder="What will students learn in this module?"
            className="w-full resize-none rounded-[10px] border border-k-line bg-k-card px-3 py-2 text-sm text-k-ink placeholder:text-k-mute" />
        </KField>
      </div>
    </KDialog>
  )
}

/* ── Add Lesson Form (inline) ─────────────────────────────────── */
function AddLessonForm({ courseId, sectionId, onClose }: { courseId: string; sectionId: string; onClose: () => void }) {
  const createLesson = useCreateLesson(courseId)
  const toast        = useToast()
  const [title,      setTitle]      = useState('')
  const [type,       setType]       = useState<AdminLesson['type']>('video')
  const [contentUrl, setContentUrl] = useState('')
  const [duration,   setDuration]   = useState<number>(0)
  const [isFree,     setIsFree]     = useState(false)

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    try {
      await createLesson.mutateAsync({
        sectionId, title: title.trim(), type,
        contentUrl: contentUrl.trim() || undefined,
        durationMins: duration || 0,
        isFree,
      })
      toast.success('Lesson added')
      onClose()
    } catch (err: any) {
      toast.error('Could not add lesson', err?.response?.data?.error?.message)
    }
  }

  return (
    <motion.form
      initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
      onSubmit={onSubmit}
      className="mt-2 overflow-hidden rounded-2xl"
      style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
      <div className="flex items-center justify-between px-4 py-3"
        style={{ borderBottom: '1px solid var(--k-line)' }}>
        <span className="text-xs font-bold" style={{ color: 'var(--k-link)' }}>New lesson</span>
        <KIconButton label="Close" onClick={onClose}><X size={16} /></KIconButton>
      </div>
      <div className="space-y-4 p-4">
        <FormField label="Lesson title">
          <input autoFocus required value={title} onChange={e => setTitle(e.target.value)}
            placeholder="e.g. Introduction to the Course"
            className={fieldClass} style={fieldStyle} onFocus={onFocusField} onBlur={onBlurField} />
        </FormField>
        <FormField label="Lesson type">
          <TypeSelector value={type} onChange={setType} />
        </FormField>
        {/* No duration field — it is read from the video's own metadata. */}
        {(type === 'video' || type === 'article') && (
          <FormField
            label={type === 'video' ? 'Video content' : 'Article / resource'}
            hint={type === 'video' && duration > 0 ? `Detected length: ${duration} min` : undefined}>
            {/* 'document', not 'image': an article's resource is as often a PDF
                handout as a picture, and the image endpoint refuses one. */}
            <MediaUploadField
              mode="compact"
              type={type === 'video' ? 'video' : 'document'}
              value={contentUrl} onChange={setContentUrl}
              onDurationDetected={secs => setDuration(secondsToMinutes(secs))}
              placeholder={type === 'video' ? 'Video URL or upload file' : 'PDF or image URL, or upload'} />
          </FormField>
        )}
        <div className="flex items-center justify-between rounded-xl px-4 py-3"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
          <div>
            <p className="text-xs font-semibold text-k-ink">Free preview</p>
            <p className="text-xs" style={{ color: 'var(--k-mute)' }}>Allow non-enrolled users to preview</p>
          </div>
          <KSwitch checked={isFree} onChange={setIsFree} label="Free preview" />
        </div>
        <div className="flex items-center justify-end gap-2 pt-1">
          <KButton onClick={onClose}>Cancel</KButton>
          <KButton type="submit" tone="main" busy={createLesson.isPending} disabled={!title.trim()}>Add lesson</KButton>
        </div>
      </div>
    </motion.form>
  )
}

/* ── Edit Lesson Form (inline) ────────────────────────────────── */
function LessonEditForm({
  lesson, onSave, onCancel, pending,
}: {
  lesson:   AdminLesson
  onSave:   (dto: Partial<Omit<AdminLesson, 'id' | 'sectionId' | 'courseId' | 'createdAt' | 'updatedAt' | 'order'>>) => Promise<void>
  onCancel: () => void
  pending:  boolean
}) {
  const [title,      setTitle]      = useState(lesson.title)
  const [type,       setType]       = useState(lesson.type)
  const [contentUrl, setContentUrl] = useState(lesson.contentUrl ?? '')
  const [duration,   setDuration]   = useState(lesson.durationMins)
  const [isFree,     setIsFree]     = useState(lesson.isFree)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    await onSave({ title: title.trim(), type, contentUrl: contentUrl.trim(), durationMins: duration, isFree })
  }

  return (
    <motion.form
      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
      onSubmit={submit}
      className="overflow-hidden rounded-2xl"
      style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
      <div className="flex items-center justify-between px-4 py-3"
        style={{ borderBottom: '1px solid var(--k-line)' }}>
        <span className="text-xs font-bold" style={{ color: 'var(--k-link)' }}>Edit lesson</span>
        <KIconButton label="Close" onClick={onCancel}><X size={16} /></KIconButton>
      </div>
      <div className="space-y-4 p-4">
        <FormField label="Lesson title">
          <input required value={title} onChange={e => setTitle(e.target.value)}
            className={fieldClass} style={fieldStyle} onFocus={onFocusField} onBlur={onBlurField} />
        </FormField>
        <FormField label="Lesson type">
          <TypeSelector value={type} onChange={setType} />
        </FormField>
        {/* No duration field — read from the video's own metadata. */}
        {(type === 'video' || type === 'article') && (
          <FormField
            label={type === 'video' ? 'Video content' : 'Article / resource'}
            hint={type === 'video' && duration > 0 ? `Detected length: ${duration} min` : undefined}>
            {/* 'document', not 'image': an article's resource is as often a PDF
                handout as a picture, and the image endpoint refuses one. */}
            <MediaUploadField mode="compact" type={type === 'video' ? 'video' : 'document'}
              value={contentUrl} onChange={setContentUrl}
              onDurationDetected={secs => setDuration(secondsToMinutes(secs))}
              placeholder={type === 'video' ? 'Video URL or upload file' : 'PDF or image URL, or upload'} />
          </FormField>
        )}
        {(type === 'video' || type === 'article') && (
          <FormField label="Transcript">
            <TranscriptEditor lessonId={lesson.id} initialText={lesson.transcript} />
          </FormField>
        )}
        <div className="flex items-center justify-between rounded-xl px-4 py-3"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
          <div>
            <p className="text-xs font-semibold text-k-ink">Free preview</p>
            <p className="text-xs" style={{ color: 'var(--k-mute)' }}>Allow non-enrolled users to preview</p>
          </div>
          <KSwitch checked={isFree} onChange={setIsFree} label="Free preview" />
        </div>
        <div className="flex items-center justify-end gap-2 pt-1">
          <KButton onClick={onCancel}>Cancel</KButton>
          <KButton type="submit" tone="main" busy={pending} disabled={pending}>Save changes</KButton>
        </div>
      </div>
    </motion.form>
  )
}

/* ── Lesson Row ───────────────────────────────────────────────── */
function LessonRow({
  courseId, lesson, index, total, onMoveUp, onMoveDown,
}: {
  courseId: string; lesson: AdminLesson; index: number; total: number
  onMoveUp: () => void; onMoveDown: () => void
}) {
  const updateLesson = useUpdateLesson(courseId)
  const deleteLesson = useDeleteLesson(courseId)
  const toast        = useToast()
  const [editing,        setEditing]        = useState(false)
  const [editingContent, setEditingContent] = useState(false)
  const meta = TYPE_META[lesson.type]
  const Icon = meta.Icon

  const onDelete = async () => {
    if (!await ask(`Delete the lesson "${lesson.title}"? This cannot be undone.`, 'Delete')) return
    try {
      await deleteLesson.mutateAsync(lesson.id)
      toast.success('Lesson deleted')
    } catch (err: any) {
      toast.error('Could not delete', err?.response?.data?.error?.message)
    }
  }

  if (editingContent && lesson.type === 'quiz') return <QuizEditor lessonId={lesson.id} onClose={() => setEditingContent(false)} />
  if (editingContent && lesson.type === 'assignment') return <AssignmentEditor lessonId={lesson.id} onClose={() => setEditingContent(false)} />
  if (editing) {
    return (
      <LessonEditForm
        lesson={lesson} pending={updateLesson.isPending}
        onCancel={() => setEditing(false)}
        onSave={async (dto) => {
          try {
            await updateLesson.mutateAsync({ id: lesson.id, ...dto })
            setEditing(false)
            toast.success('Lesson updated')
          } catch (err: any) {
            toast.error('Could not save', err?.response?.data?.error?.message)
          }
        }}
      />
    )
  }

  return (
    <motion.div layout initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}
      className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all"
      style={{ background: 'var(--k-card)' }}
      onMouseEnter={e => { e.currentTarget.style.background = 'var(--k-raise)' }}
      onMouseLeave={e => { e.currentTarget.style.background = 'var(--k-card)' }}>

      {/* Reorder */}
      <div className="flex shrink-0 max-md:hidden">
        <KIconButton label={`Move ${lesson.title} up`} disabled={index === 0} onClick={onMoveUp}><ChevronUp size={15} /></KIconButton>
        <KIconButton label={`Move ${lesson.title} down`} disabled={index >= total - 1} onClick={onMoveDown}><ChevronDown size={15} /></KIconButton>
      </div>

      {/* Type icon */}
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
        style={{ background: meta.bg, border: `1px solid ${meta.border}` }}>
        <Icon size={13} style={{ color: meta.color }} />
      </div>

      {/* Info */}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-k-ink">{lesson.title}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold rounded-md px-1.5 py-0.5"
            style={{ background: meta.bg, color: meta.color }}>{meta.label}</span>
          {lesson.durationMins > 0 && (
            <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--k-mute)' }}>
              <Clock size={13} />{fmt(lesson.durationMins)}
            </span>
          )}
          {lesson.isFree ? (
            <span className="flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--k-green)' }}>
              <Eye size={13} />Free preview
            </span>
          ) : (
            <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--k-mute)' }}>
              <Lock size={13} />Members only
            </span>
          )}
        </div>
      </div>

      {/* Actions: always drawn, a phone has no hover to reveal them */}
      <div className="flex shrink-0 items-center gap-1">
        {(lesson.type === 'quiz' || lesson.type === 'assignment') && <KButton small onClick={() => setEditingContent(true)} className="max-md:hidden">Edit {lesson.type}</KButton>}
        <KIconButton label={`Edit ${lesson.title}`} onClick={() => setEditing(true)}><Edit2 size={15} /></KIconButton>
        <KMenu label={`More actions for ${lesson.title}`} items={[
          (lesson.type === 'quiz' || lesson.type === 'assignment') && { label: `Edit ${lesson.type}`, icon: <Edit2 size={16} />, onSelect: () => setEditingContent(true) },
          { label: 'Move up', icon: <ChevronUp size={16} />, disabled: index === 0, onSelect: onMoveUp },
          { label: 'Move down', icon: <ChevronDown size={16} />, disabled: index >= total - 1, onSelect: onMoveDown },
          { label: 'Delete', icon: <Trash2 size={16} />, danger: true, disabled: deleteLesson.isPending, onSelect: () => void onDelete() },
        ]} />
      </div>
    </motion.div>
  )
}

/* ── Module Card ──────────────────────────────────────────────── */
function ModuleCard({
  courseId, section, lessons, index, total,
  onMoveUp, onMoveDown, onEdit,
}: {
  courseId:    string
  section:     AdminSection
  lessons:     AdminLesson[]
  index:       number
  total:       number
  onMoveUp:    () => void
  onMoveDown:  () => void
  onEdit:      () => void
}) {
  const deleteSection  = useDeleteSection(courseId)
  const reorderLessons = useReorderLessons(courseId)
  const toast          = useToast()
  const [expanded,      setExpanded]      = useState(false)
  const [addingLesson,  setAddingLesson]  = useState(false)

  const totalDuration = lessons.reduce((acc, l) => acc + (l.durationMins ?? 0), 0)

  const onDelete = async () => {
    if (!await ask(`Delete the module "${section.title}"? This cannot be undone.`, 'Delete')) return
    try {
      await deleteSection.mutateAsync(section.id)
      toast.success('Module deleted')
    } catch (err: any) {
      toast.error('Could not delete', err?.response?.data?.error?.message)
    }
  }

  const moveLesson = async (i: number, dir: -1 | 1) => {
    const t = i + dir
    if (t < 0 || t >= lessons.length) return
    const next = [...lessons]
    const [moved] = next.splice(i, 1)
    if (moved) next.splice(t, 0, moved)
    try {
      await reorderLessons.mutateAsync({ sectionId: section.id, ids: next.map(l => l.id) })
    } catch (err: any) {
      toast.error('Could not reorder', err?.response?.data?.error?.message)
    }
  }

  const numBadge = String(index + 1).padStart(2, '0')

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6, scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28 }}
      className="overflow-hidden rounded-2xl"
      style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>

      {/* ── Card top ── */}
      <div className="flex items-start gap-2 p-3 sm:gap-4 sm:p-5">

        {/* Reorder column */}
        <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
          <KIconButton label={`Move ${section.title} up`} disabled={index === 0} onClick={onMoveUp}><ChevronUp size={16} /></KIconButton>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl text-xs font-bold"
            style={{ background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }}>
            {numBadge}
          </span>
          <KIconButton label={`Move ${section.title} down`} disabled={index >= total - 1} onClick={onMoveDown}><ChevronDown size={16} /></KIconButton>
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold text-k-ink leading-tight">{section.title}</p>
          {section.description ? (
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--k-mute)' }}>
              {section.description}
            </p>
          ) : (
            <p className="mt-1 text-xs italic" style={{ color: 'var(--k-mute)' }}>No description</p>
          )}

          {/* Stats row */}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold"
              style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
              <Zap size={13} />
              {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'}
            </span>
            {totalDuration > 0 && (
              <span className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold"
                style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
                <Clock size={13} />{fmt(totalDuration)}
              </span>
            )}

            {/* Manage Lessons button */}
            <KButton small aria-expanded={expanded} onClick={() => { setExpanded(v => !v); setAddingLesson(false) }}>
              {expanded ? 'Hide lessons' : 'Manage lessons'}<ChevronDown size={14} className={expanded ? 'rotate-180' : undefined} />
            </KButton>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex shrink-0 items-center gap-1">
          <KIconButton label={`Edit ${section.title}`} onClick={onEdit}><Edit2 size={15} /></KIconButton>
          <KIconButton label={`Delete ${section.title}`} disabled={deleteSection.isPending} onClick={() => void onDelete()}><Trash2 size={15} className="text-k-red" /></KIconButton>
        </div>
      </div>

      {/* ── Lessons panel (accordion) ── */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeInOut' }}
            className="overflow-hidden">
            <div className="p-4 pt-0 space-y-1.5"
              style={{ borderTop: '1px solid var(--k-line)' }}>

              {/* Lessons list */}
              {lessons.length === 0 && !addingLesson && (
                <div className="flex flex-col items-center justify-center py-6 rounded-xl mt-3"
                  style={{ background: 'var(--k-card)', border: '1px dashed var(--k-line)' }}>
                  <p className="mb-1 text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
                    No lessons in this module yet
                  </p>
                  <button onClick={() => setAddingLesson(true)}
                    className="mt-2 flex items-center gap-1.5 text-xs font-semibold transition-opacity hover:opacity-70"
                    style={{ color: 'var(--k-link)' }}>
                    <Plus size={11} />Add first lesson
                  </button>
                </div>
              )}

              {lessons.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {lessons.map((l, i) => (
                    <LessonRow key={l.id} courseId={courseId} lesson={l}
                      index={i} total={lessons.length}
                      onMoveUp={() => moveLesson(i, -1)}
                      onMoveDown={() => moveLesson(i, +1)} />
                  ))}
                </div>
              )}

              {/* Add lesson form or button */}
              <AnimatePresence>
                {addingLesson ? (
                  <AddLessonForm
                    key="add-form"
                    courseId={courseId}
                    sectionId={section.id}
                    onClose={() => setAddingLesson(false)}
                  />
                ) : (
                  <motion.button key="add-btn"
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                    whileHover={{ x: 2 }}
                    onClick={() => setAddingLesson(true)}
                    className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors w-full mt-2"
                    style={{ color: 'var(--k-link)', background: 'var(--k-tint)', border: '1px dashed var(--k-blue-line)' }}>
                    <Plus size={12} />Add lesson
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

/* ── Main: ModulesSection ─────────────────────────────────────── */
export function ModulesSection({ courseId }: { courseId: string }) {
  const { data: outline, isLoading } = useCourseOutline(courseId)
  const createSection   = useCreateSection(courseId)
  const updateSection   = useUpdateSection(courseId)
  const reorderSections = useReorderSections(courseId)
  const toast           = useToast()

  const [showModal,   setShowModal]   = useState(false)
  const [editTarget,  setEditTarget]  = useState<AdminSection | null>(null)
  const [saving,      setSaving]      = useState(false)

  const grouped = useMemo(() => {
    if (!outline) return []
    return outline.sections
      .slice()
      .sort((a, b) => a.order - b.order)
      .map(s => ({
        section: s,
        lessons: outline.lessons.filter(l => l.sectionId === s.id).sort((a, b) => a.order - b.order),
      }))
  }, [outline])

  const totalLessons  = outline?.lessons.length ?? 0
  const totalDuration = (outline?.lessons ?? []).reduce((acc, l) => acc + (l.durationMins ?? 0), 0)

  const handleAdd = async (title: string, description: string) => {
    setSaving(true)
    try {
      await createSection.mutateAsync({ title, description })
      toast.success('Module added')
    } catch (err: any) {
      toast.error('Could not add module', err?.response?.data?.error?.message)
    } finally {
      setSaving(false)
    }
  }

  const handleEdit = async (title: string, description: string) => {
    if (!editTarget) return
    setSaving(true)
    try {
      await updateSection.mutateAsync({ id: editTarget.id, title, description })
      toast.success('Module updated')
      setEditTarget(null)
    } catch (err: any) {
      toast.error('Could not update module', err?.response?.data?.error?.message)
    } finally {
      setSaving(false)
    }
  }

  const moveSection = async (index: number, dir: -1 | 1) => {
    if (!outline) return
    const ordered = [...outline.sections].sort((a, b) => a.order - b.order)
    const target  = index + dir
    if (target < 0 || target >= ordered.length) return
    const reordered = [...ordered]
    const [moved] = reordered.splice(index, 1)
    if (moved) reordered.splice(target, 0, moved)
    try {
      await reorderSections.mutateAsync(reordered.map(s => s.id))
    } catch (err: any) {
      toast.error('Could not reorder', err?.response?.data?.error?.message)
    }
  }

  return (
    <>
      {/* Add/Edit Module Modal */}
      {/* Keyed: the fields are filled when it mounts, so each module needs its own. */}
      <ModuleModal
        key={editTarget?.id ?? 'new'}
        open={showModal || !!editTarget}
        onClose={() => { setShowModal(false); setEditTarget(null) }}
        initial={editTarget ? { title: editTarget.title, description: editTarget.description ?? '' } : undefined}
        onSave={editTarget ? handleEdit : handleAdd}
        saving={saving}
      />

      <div className="mt-8 overflow-hidden rounded-[14px]"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>

        {/* ── Header ── */}
        <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6"
          style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
              <Layers size={16} style={{ color: 'var(--k-link)' }} />
            </div>
            <div>
              <h2 className="text-base font-bold text-k-ink" style={{ }}>
                Modules
              </h2>
              <p className="text-xs" style={{ color: 'var(--k-mute)' }}>
                Build your course structure
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* Stats */}
            <div className="hidden items-center gap-2 sm:flex">
              <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
                <Layers size={13} />{grouped.length} {grouped.length === 1 ? 'module' : 'modules'}
              </span>
              <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
                <Zap size={13} />{totalLessons} lessons
              </span>
              {totalDuration > 0 && (
                <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                  style={{ background: 'var(--k-raise)', color: 'var(--k-mute)' }}>
                  <Clock size={13} />{fmt(totalDuration)}
                </span>
              )}
            </div>

            <KButton tone="main" icon={<Plus size={16} />} onClick={() => setShowModal(true)}>Add module</KButton>
          </div>
        </div>

        {/* ── Content ── */}
        <div className="p-3 sm:p-5">
          {isLoading ? (
            /* Skeleton */
            <div className="space-y-4">
              {[1, 2].map(i => (
                <div key={i} className="animate-pulse rounded-2xl p-5"
                  style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                  <div className="flex gap-4">
                    <div className="flex flex-col items-center gap-1">
                      <div className="h-6 w-6 rounded-lg" style={{ background: 'var(--k-raise)' }} />
                      <div className="h-8 w-8 rounded-xl" style={{ background: 'var(--k-raise)' }} />
                      <div className="h-6 w-6 rounded-lg" style={{ background: 'var(--k-raise)' }} />
                    </div>
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-48 rounded-lg" style={{ background: 'var(--k-raise)' }} />
                      <div className="h-3 w-72 rounded-lg" style={{ background: 'var(--k-raise)' }} />
                      <div className="mt-3 flex gap-2">
                        <div className="h-6 w-20 rounded-lg" style={{ background: 'var(--k-raise)' }} />
                        <div className="h-6 w-28 rounded-lg" style={{ background: 'var(--k-raise)' }} />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : grouped.length === 0 ? (
            /* Empty state */
            <div className="flex flex-col items-center justify-center py-16">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl"
                style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
                <Layers size={26} style={{ color: 'var(--k-link)' }} />
              </div>
              <p className="mb-1 text-sm font-semibold text-k-ink">No modules yet</p>
              <p className="mb-5 text-xs text-center" style={{ color: 'var(--k-mute)' }}>
                Add your first module to start building<br />your course curriculum
              </p>
              <motion.button
                whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
                onClick={() => setShowModal(true)}
                className="flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white"
                style={{ background: 'var(--k-blue)', boxShadow: 'none' }}>
                <Plus size={14} />Add first module
              </motion.button>
            </div>
          ) : (
            /* Module cards */
            <div className="space-y-4">
              <AnimatePresence initial={false}>
                {grouped.map((g, i) => (
                  <ModuleCard
                    key={g.section.id}
                    courseId={courseId}
                    section={g.section}
                    lessons={g.lessons}
                    index={i}
                    total={grouped.length}
                    onMoveUp={() => moveSection(i, -1)}
                    onMoveDown={() => moveSection(i, +1)}
                    onEdit={() => setEditTarget(g.section)}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
