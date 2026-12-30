'use client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiGet, api } from '@/lib/axios'

/* After a class (backend services/afterClass.service.ts): when a live class ends its assignment and study
   materials open for the students who held a seat. A student who missed it opens them with the recording. */
export type AfterClassState = 'upcoming' | 'unlocked' | 'needs_recording'

export interface ClassMaterial { id: string; title: string; kind: 'notes' | 'slides' | 'file' | 'link'; url: string; name?: string; mimeType?: string; sizeBytes?: number }
export interface AfterClassRow {
  id: string
  title: string
  scheduledStart: string
  endedAt: string | null
  course: { id: string; title: string } | null
  module: { id: string; title: string } | null
  state: AfterClassState
  attended: boolean
  hasRecording: boolean
  /** Played on our watch page; otherwise the recording is an outside link (Zoom, Meet, Drive). */
  recordingOnPage: boolean
  materialCount: number
  materials: ClassMaterial[]
  taskCount: number
  tasks: { id: string; title: string; description: string; dueAt: string | null }[]
  submission: { id: string; status: 'pending' | 'approved' | 'rejected'; reason?: string; submittedAt: string } | null
  dueAt: string | null
  late: boolean
}

export const afterClassKeys = { mine: ['after-class', 'me'] as const }

export function useAfterClass(enabled = true) {
  return useQuery({ queryKey: afterClassKeys.mine, queryFn: () => apiGet<AfterClassRow[]>('/live-classes/after-class/me'), staleTime: 60_000, enabled })
}

/** Opening a class's recording opens its assignment and materials for a student who missed it. */
export function useRecordingWatched() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (liveClassId: string) => api.post(`/live-classes/${liveClassId}/recording-watched`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: afterClassKeys.mine }),
  })
}

/** The same, from a plain link that opens an outside recording: nothing waits on the answer. */
export function noteRecordingOpened(liveClassId: string | undefined) {
  if (liveClassId) void api.post(`/live-classes/${liveClassId}/recording-watched`).catch(() => { /* no seat on it: nothing to open */ })
}

/** "Due today", "Due in 3 days", "2 days late". */
export function dueWords(dueAt: string | null, now = Date.now()): string {
  if (!dueAt) return ''
  const days = Math.round((new Date(dueAt).getTime() - now) / 86_400_000)
  if (days === 0) return new Date(dueAt).getTime() < now ? 'Due today, running late' : 'Due today'
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} late`
  return days === 1 ? 'Due tomorrow' : `Due in ${days} days`
}

/** The classes whose work is still to send: open, with a task, nothing handed in yet. Most urgent first. */
export function todo(rows: AfterClassRow[] | undefined): AfterClassRow[] {
  return (rows ?? []).filter(r => r.state === 'unlocked' && r.taskCount > 0 && !r.submission)
    .sort((a, b) => new Date(a.dueAt ?? 0).getTime() - new Date(b.dueAt ?? 0).getTime())
}
