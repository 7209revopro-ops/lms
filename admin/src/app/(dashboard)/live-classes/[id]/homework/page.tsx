'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { Plus, Trash2, ChevronDown, ChevronUp, FileText, Link2, Upload } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiGet, api } from '@/lib/axios'
import { datetimeLocalToISO } from '@/lib/timezone'
import Spinner from '@/components/ui/Spinner'
import { CsTag } from '@/components/ui/CsTag'
import type { TetraCs } from '@/lib/api/tetraCs'
import { BackLink } from '@/components/courses/LinkButton'
import { useToast } from '@/store/ui.store'
import { KButton, KDialog, KEmpty, KField, KIconButton, KInput, KNotice, KPageHeader, KStatus, ask } from '@/components/kit'

const AREA = 'w-full rounded-[10px] border border-k-line bg-k-card px-3 py-2'
const BOX = 'rounded-[14px] border border-k-line bg-k-card'

/* ── Types ────────────────────────────────────────────── */
interface Homework {
  id:          string
  liveClassId: string
  title:       string
  description: string
  dueDate?:    string
  assignedBy:  { id: string; name: string }
  createdAt:   string
}

interface Submission {
  id:             string
  homeworkId:     { id: string; title: string }
  userId:         { id: string; name: string; email: string; tetraCs?: TetraCs | null }
  submissionText?: string
  submissionUrl?:  string
  grade?:          number
  feedback?:       string
  gradedAt?:       string
  gradedBy?:       { id: string; name: string }
  status:          'submitted' | 'graded' | 'returned'
  createdAt:       string
}

/* ── Hooks ────────────────────────────────────────────── */
function useHomework(liveClassId: string) {
  return useQuery({
    queryKey: ['admin', 'homework', liveClassId],
    queryFn:  () => apiGet<Homework[]>(`/admin/live-classes/${liveClassId}/homework`),
    enabled:  !!liveClassId,
    staleTime: 30_000,
  })
}

function useSubmissions(liveClassId: string) {
  return useQuery({
    queryKey: ['admin', 'homework-submissions', liveClassId],
    queryFn:  () => apiGet<Submission[]>(`/admin/live-classes/${liveClassId}/homework/submissions`),
    enabled:  !!liveClassId,
    staleTime: 30_000,
  })
}

/* ── Page ─────────────────────────────────────────────── */
export default function HomeworkPage() {
  const { id } = useParams<{ id: string }>()
  const qc     = useQueryClient()
  const toast  = useToast()
  /* A refusal was silent: the page looked as if it had saved. */
  const failed = (what: string) => (err: any) => toast.error(what, err?.response?.data?.error?.message ?? 'Try again.')

  const homework    = useHomework(id)
  const submissions = useSubmissions(id)

  const [showCreate, setShowCreate] = useState(false)
  const [title,       setTitle]       = useState('')
  const [description, setDescription] = useState('')
  const [dueDate,     setDueDate]     = useState('')

  const [grades,    setGrades]    = useState<Record<string, { grade: string; feedback: string }>>({})
  const [expanded,  setExpanded]  = useState<string | null>(null)

  const createMutation = useMutation({
    mutationFn: (body: { title: string; description: string; dueDate?: string }) =>
      api.post(`/admin/live-classes/${id}/homework`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'homework', id] })
      setShowCreate(false)
      setTitle('')
      setDescription('')
      setDueDate('')
    },
    onError: failed('Could not create the homework'),
  })

  const deleteMutation = useMutation({
    mutationFn: (hwId: string) => api.delete(`/admin/homework/${hwId}`),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['admin', 'homework', id] }),
    onError:    failed('Could not delete the homework'),
  })

  const gradeMutation = useMutation({
    mutationFn: ({ subId, grade, feedback }: { subId: string; grade: number; feedback: string }) =>
      api.patch(`/admin/homework-submissions/${subId}/grade`, { grade: Number(grade), feedback }),
    onSuccess: () => { toast.success('Grade saved'); return qc.invalidateQueries({ queryKey: ['admin', 'homework-submissions', id] }) },
    onError: failed('Could not save the grade'),
  })

  const homeworkList    = Array.isArray(homework.data)    ? homework.data    : []
  const submissionList  = Array.isArray(submissions.data) ? submissions.data : []

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-1">
        <BackLink href="/live-classes">Back to live classes</BackLink>
        <KPageHeader title="After the class" note="Study materials and homework open for students when this class ends. A student who missed it gets them after opening the recording."><KButton tone="main" icon={<Plus size={16} />} onClick={() => setShowCreate(true)}>New homework</KButton></KPageHeader>
      </div>

      <Materials liveClassId={id} />

      <section className="grid gap-3">
        <h2 className="text-base font-bold">Assignments ({homeworkList.length})</h2>
        <p className="-mt-2 text-[13px] text-k-mute">With no due date, the work is due 3 days after the class ends.</p>
        {homework.isLoading ? <div className="flex justify-center py-6"><Spinner size={18} /></div>
          : homework.isError ? <KNotice tone="red" action={<KButton small onClick={() => void homework.refetch()}>Try again</KButton>}>The homework could not be loaded.</KNotice>
          : !homeworkList.length ? <KEmpty title="No homework assigned yet" /> : homeworkList.map(hw => (
          <article key={hw.id || (hw as any)._id} className={`flex items-start justify-between gap-3 p-4 ${BOX}`}>
            <div className="min-w-0">
              <b>{hw.title}</b>
              {hw.description && <p className="mt-1 whitespace-pre-wrap text-k-ink2">{hw.description}</p>}
              {hw.dueDate && <p className="mt-1 text-[13px] text-k-mute">Due {new Date(hw.dueDate).toLocaleString()}</p>}
            </div>
            <KIconButton label={`Delete ${hw.title}`} className="hover:text-k-red" onClick={async () => { if (await ask('Delete this homework?', 'Delete')) deleteMutation.mutate(hw.id) }}><Trash2 size={16} /></KIconButton>
          </article>
        ))}
      </section>

      <section className="grid gap-3">
        <h2 className="text-base font-bold">Submissions ({submissionList.length})</h2>
        {submissions.isLoading ? <div className="flex justify-center py-6"><Spinner size={18} /></div>
          : submissions.isError ? <KNotice tone="red" action={<KButton small onClick={() => void submissions.refetch()}>Try again</KButton>}>The submissions could not be loaded.</KNotice>
          : !submissionList.length ? <KEmpty title="No submissions yet" /> : submissionList.map(sub => {
          const isOpen = expanded === sub.id
          const g = grades[sub.id] ?? { grade: String(sub.grade ?? ''), feedback: sub.feedback ?? '' }
          const set = (change: Partial<typeof g>) => setGrades(prev => ({ ...prev, [sub.id]: { ...g, ...change } }))
          return (
            <article key={sub.id || (sub as any)._id} className={BOX}>
              <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : sub.id)} className="flex w-full items-center justify-between gap-3 rounded-[14px] p-4 text-left hover:bg-k-raise">
                <span className="min-w-0"><b className="block">{sub.userId.name}</b><span className="block break-all text-[13px] text-k-mute">{sub.userId.email}</span><CsTag cs={sub.userId.tetraCs} /></span>
                <span className="flex flex-none items-center gap-2">
                  <KStatus tone={sub.status === 'graded' ? 'green' : 'blue'}><span className="capitalize">{sub.status}{sub.grade !== undefined ? `, ${sub.grade}/100` : ''}</span></KStatus>
                  {isOpen ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
                </span>
              </button>
              {isOpen && (
                <div className="grid gap-3.5 border-t border-k-line p-4">
                  {sub.submissionText && <div><p className="mb-1 font-semibold">Submission</p><p className="whitespace-pre-wrap rounded-[10px] bg-k-raise p-3">{sub.submissionText}</p></div>}
                  {sub.submissionUrl && <a href={sub.submissionUrl} target="_blank" rel="noreferrer" className="w-fit font-semibold text-k-link hover:underline">View submission</a>}
                  <KField label="Grade, out of 100"><KInput type="number" min={0} max={100} className="w-28" value={g.grade} onChange={e => set({ grade: e.target.value })} /></KField>
                  <KField label="Feedback" hint="Optional"><textarea rows={2} className={AREA} value={g.feedback} onChange={e => set({ feedback: e.target.value })} /></KField>
                  <KButton tone="main" className="w-fit" busy={gradeMutation.isPending} disabled={!g.grade} onClick={() => gradeMutation.mutate({ subId: sub.id, grade: Number(g.grade), feedback: g.feedback })}>Save grade</KButton>
                </div>
              )}
            </article>
          )
        })}
      </section>

      <KDialog open={showCreate} onClose={() => setShowCreate(false)} title="New homework" small
        footer={<><KButton onClick={() => setShowCreate(false)}>Cancel</KButton>
          <KButton tone="main" busy={createMutation.isPending} disabled={!title.trim()}
                  /* datetimeLocalToISO, not `new Date(dueDate)`. A
                     datetime-local value is a naive wall-clock string, and
                     `new Date()` resolves it in the DEVICE zone — so a Dubai
                     deadline typed as 6:00 PM on an IST laptop was stored as
                     12:30 UTC. The list below renders through the patched
                     Intl, i.e. the academy zone, so the deadline you had just
                     typed came straight back as 4:30 PM. The helper reads the
                     digits as academy wall-clock instead, which is the same
                     clock the display uses, so the round-trip holds. */
            onClick={() => createMutation.mutate({ title, description, dueDate: dueDate ? datetimeLocalToISO(dueDate) : undefined })}>Create</KButton></>}>
        <div className="grid gap-3.5">
          <KField label="Title"><KInput data-first-focus value={title} onChange={e => setTitle(e.target.value)} /></KField>
          <KField label="Description" hint="Optional"><textarea rows={3} className={AREA} value={description} onChange={e => setDescription(e.target.value)} /></KField>
          <KField label="Due date" hint="Optional"><KInput type="datetime-local" value={dueDate} onChange={e => setDueDate(e.target.value)} /></KField>
        </div>
      </KDialog>
    </div>
  )
}

/* ── Study materials (2026-12-30): files and links that open for students when the class ends. ── */
interface Material { title: string; kind: 'notes' | 'slides' | 'file' | 'link'; url: string; name?: string; mimeType?: string; sizeBytes?: number }
const KINDS: [Material['kind'], string][] = [['notes', 'Class notes'], ['slides', 'Slides'], ['file', 'Other file'], ['link', 'Link']]
const kindName = (k: string) => KINDS.find(([v]) => v === k)?.[1] ?? 'File'

function Materials({ liveClassId }: { liveClassId: string }) {
  const qc = useQueryClient()
  const toast = useToast()
  const key = ['admin', 'class-materials', liveClassId]
  const list = useQuery({ queryKey: key, queryFn: () => apiGet<Material[]>(`/admin/live-classes/${liveClassId}/materials`), enabled: !!liveClassId, staleTime: 30_000 })
  const rows = Array.isArray(list.data) ? list.data : []

  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<Material['kind']>('notes')
  const [link, setLink] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const reset = () => { setOpen(false); setTitle(''); setKind('notes'); setLink(''); setFile(null) }

  const save = useMutation({
    mutationFn: (materials: Material[]) => api.put(`/admin/live-classes/${liveClassId}/materials`, {
      materials: materials.map(({ title, kind, url, name, mimeType, sizeBytes }) => ({ title, kind, url, name, mimeType, sizeBytes })),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: (err: any) => toast.error('Could not save the study materials', err?.response?.data?.error?.message ?? 'Try again.'),
  })

  async function add() {
    const name = title.trim()
    if (!name) return
    setBusy(true)
    try {
      let next: Material
      if (kind === 'link') next = { title: name, kind, url: link.trim() }
      else {
        if (!file) return
        const fd = new FormData(); fd.append('file', file)
        const r = await api.post<{ success: true; data: { url: string } }>('/uploads/document', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
        next = { title: name, kind, url: r.data.data.url, name: file.name, mimeType: file.type, sizeBytes: file.size }
      }
      await save.mutateAsync([...rows, next])
      toast.success('Study material added')
      reset()
    } catch (err: any) {
      if (!save.isError) toast.error('Could not upload the file', err?.response?.data?.error?.message ?? 'Use a PDF, JPG, PNG or WebP up to 10 MB.')
    } finally { setBusy(false) }
  }

  const ready = !!title.trim() && (kind === 'link' ? /^https:\/\/\S+$/i.test(link.trim()) : !!file)
  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">Study materials ({rows.length})</h2>
        <KButton small icon={<Plus size={15} />} onClick={() => setOpen(true)}>Add material</KButton>
      </div>
      {list.isLoading ? <div className="flex justify-center py-6"><Spinner size={18} /></div>
        : list.isError ? <KNotice tone="red" action={<KButton small onClick={() => void list.refetch()}>Try again</KButton>}>The study materials could not be loaded.</KNotice>
        : !rows.length ? <KEmpty title="No study materials yet" /> : rows.map((m, i) => (
          <article key={m.url + i} className={`flex items-center justify-between gap-3 p-4 ${BOX}`}>
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-k-raise text-k-ink2">{m.kind === 'link' ? <Link2 size={16} aria-hidden /> : <FileText size={16} aria-hidden />}</span>
              <div className="min-w-0">
                <a href={m.url} target="_blank" rel="noreferrer" className="block truncate font-semibold text-k-link hover:underline">{m.title}</a>
                <p className="truncate text-[13px] text-k-mute">{kindName(m.kind)}{m.name ? `, ${m.name}` : ''}</p>
              </div>
            </div>
            <KIconButton label={`Remove ${m.title}`} className="hover:text-k-red"
              onClick={async () => { if (await ask('Remove this study material?', 'Remove')) save.mutate(rows.filter((_, x) => x !== i)) }}><Trash2 size={16} /></KIconButton>
          </article>
        ))}

      <KDialog open={open} onClose={reset} title="Add study material" small
        footer={<><KButton onClick={reset}>Cancel</KButton><KButton tone="main" busy={busy} disabled={!ready} onClick={() => void add()}>Add</KButton></>}>
        <div className="grid gap-3.5">
          <KField label="Title"><KInput data-first-focus value={title} onChange={e => setTitle(e.target.value)} placeholder="Class notes: market structure" /></KField>
          <KField label="What it is">
            <select className={AREA} value={kind} onChange={e => setKind(e.target.value as Material['kind'])}>
              {KINDS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
            </select>
          </KField>
          {kind === 'link'
            ? <KField label="Link" hint="Starts with https://"><KInput type="url" value={link} onChange={e => setLink(e.target.value)} placeholder="https://" /></KField>
            : <KField label="File" hint="PDF, JPG, PNG or WebP, up to 10 MB">
                <label className={`flex cursor-pointer items-center gap-2.5 ${AREA}`}>
                  <Upload size={16} aria-hidden /><span className="min-w-0 truncate">{file ? file.name : 'Choose a file'}</span>
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only"
                    onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title.trim()) setTitle(f.name.replace(/\.[^.]+$/, '')) }} />
                </label>
              </KField>}
        </div>
      </KDialog>
    </section>
  )
}
