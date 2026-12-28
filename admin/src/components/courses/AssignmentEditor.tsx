'use client'

import { useState } from 'react'
import { Save } from 'lucide-react'
import { useAdminAssignment, useUpsertAssignment } from '@/lib/api/outline'
import Spinner from '@/components/ui/Spinner'
import { useToast } from '@/store/ui.store'

interface Props {
  lessonId: string
  onClose:  () => void
}

export function AssignmentEditor({ lessonId, onClose }: Props) {
  const { data: existing, isLoading } = useAdminAssignment(lessonId)
  const upsert = useUpsertAssignment(lessonId)
  const toast  = useToast()

  const [title,        setTitle]        = useState(() => existing?.title ?? '')
  const [instructions, setInstructions] = useState(() => existing?.instructions ?? '')
  const [dueDate,      setDueDate]      = useState(() => existing?.dueDate ? existing.dueDate.split('T')[0] : '')
  const [maxScore,     setMaxScore]     = useState(() => existing?.maxScore ?? 100)

  const [synced, setSynced] = useState(false)
  if (!isLoading && !synced && existing) {
    setTitle(existing.title)
    setInstructions(existing.instructions)
    setDueDate(existing.dueDate ? existing.dueDate.split('T')[0] ?? '' : '')
    setMaxScore(existing.maxScore)
    setSynced(true)
  }

  async function handleSave() {
    if (!title.trim()) { toast.error('Title required', 'Enter an assignment title'); return }
    if (!instructions.trim()) { toast.error('Instructions required', 'Enter assignment instructions'); return }
    try {
      await upsert.mutateAsync({
        title: title.trim(),
        instructions: instructions.trim(),
        dueDate: dueDate || undefined,
        maxScore,
      })
      toast.success('Assignment saved')
      onClose()
    } catch (err: any) {
      toast.error('Save failed', err?.response?.data?.error?.message)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm" style={{ color: 'var(--k-mute)' }}>
        <Spinner size={14} />Loading…
      </div>
    )
  }

  return (
    <div className="space-y-3 rounded-2xl p-4" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-k-ink">Assignment Editor</h3>
        <div className="flex items-center gap-2">
          <button onClick={onClose}
            className="rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-mute)', border: '1px solid var(--k-line)' }}>
            Cancel
          </button>
          <button onClick={handleSave} disabled={upsert.isPending}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            style={{ background: 'var(--k-blue)' }}>
            {upsert.isPending ? <Spinner size={12} /> : <Save size={12} />}
            Save
          </button>
        </div>
      </div>

      <label className="block space-y-1">
        <span className="text-[13px] font-semibold" style={{ color: 'var(--k-ink2)' }}>Title</span>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Assignment title…"
          className="w-full rounded-xl px-3 py-2 text-sm text-k-ink outline-none"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[13px] font-semibold" style={{ color: 'var(--k-ink2)' }}>Instructions</span>
        <textarea rows={5} value={instructions} onChange={e => setInstructions(e.target.value)}
          placeholder="Describe what the student should submit…"
          className="w-full resize-none rounded-xl px-3 py-2 text-sm text-k-ink outline-none"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-[13px] font-semibold" style={{ color: 'var(--k-ink2)' }}>Due date (optional)</span>
          <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)}
            className="w-full rounded-xl px-3 py-2 text-sm text-k-ink outline-none"
            style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', colorScheme: 'inherit' }}
          />
        </label>
        <label className="space-y-1">
          <span className="text-[13px] font-semibold" style={{ color: 'var(--k-ink2)' }}>Max score</span>
          <input type="number" min={1} value={maxScore} onChange={e => setMaxScore(Number(e.target.value))}
            className="w-full rounded-xl px-3 py-2 text-sm text-k-ink outline-none"
            style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
          />
        </label>
      </div>
    </div>
  )
}
