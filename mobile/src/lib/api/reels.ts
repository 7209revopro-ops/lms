import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { apiGet, apiPost, http } from '../http'

/* Reels: short videos students post to their academy (backend
   routes/reels.routes.ts). A new reel waits for an admin's approval; the
   feed is the academy's approved reels, newest first, ten at a time. */

export type ReelStatus = 'pending' | 'approved' | 'rejected' | 'removed'
export interface ReelAuthor { id: string; name: string; avatarUrl?: string }
export interface Reel {
  id: string
  caption: string
  status: ReelStatus
  rejectReason?: string
  videoUrl: string
  likeCount: number
  commentCount: number
  likedByMe: boolean
  mine: boolean
  author: ReelAuthor
  createdAt: string
}
export interface ReelComment { id: string; body: string; createdAt: string; mine: boolean; author: ReelAuthor }
type Page<T> = { items: T[]; next: string | null }

export const reelKeys = {
  all:      ['reels'] as const,
  feed:     ['reels', 'feed'] as const,
  mine:     ['reels', 'mine'] as const,
  comments: (id: string) => ['reels', 'comments', id] as const,
}

export function useReelFeed() {
  return useInfiniteQuery({
    queryKey: reelKeys.feed,
    queryFn: ({ pageParam }) => apiGet<Page<Reel>>('/reels/feed', pageParam ? { before: pageParam } : undefined),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.next,
    /* Signed video links last hours; refetching mid-scroll would reshuffle. */
    staleTime: 5 * 60_000,
  })
}

export function useMyReels() {
  return useQuery({ queryKey: reelKeys.mine, queryFn: async () => (await apiGet<{ items: Reel[] }>('/reels/mine')).items })
}

/** Change one reel wherever it is cached: the feed and "mine". */
function useEditReel() {
  const qc = useQueryClient()
  return (id: string, edit: (r: Reel) => Reel) => {
    qc.setQueryData<InfiniteData<Page<Reel>>>(reelKeys.feed, d => d && {
      ...d, pages: d.pages.map(p => ({ ...p, items: p.items.map(r => (r.id === id ? edit(r) : r)) })),
    })
    qc.setQueryData<Reel[]>(reelKeys.mine, d => d?.map(r => (r.id === id ? edit(r) : r)))
  }
}

/** Like / unlike at once on screen; the server's count wins when it answers,
    and the old state comes back if it refuses. */
export function useToggleLike() {
  const edit = useEditReel()
  return useMutation({
    mutationFn: async ({ id, like }: { id: string; like: boolean }) =>
      like
        ? apiPost<{ likeCount: number }>(`/reels/${id}/like`)
        : (await http.delete<{ data: { likeCount: number } }>(`/reels/${id}/like`)).data.data,
    onMutate: ({ id, like }) => edit(id, r => ({ ...r, likedByMe: like, likeCount: Math.max(0, r.likeCount + (like ? 1 : -1)) })),
    onSuccess: (res, { id }) => edit(id, r => ({ ...r, likeCount: res.likeCount })),
    onError: (_e, { id, like }) => edit(id, r => ({ ...r, likedByMe: !like, likeCount: Math.max(0, r.likeCount + (like ? -1 : 1)) })),
  })
}

export function useReelComments(id: string | null) {
  return useInfiniteQuery({
    queryKey: reelKeys.comments(id ?? ''),
    queryFn: ({ pageParam }) => apiGet<Page<ReelComment>>(`/reels/${id}/comments`, pageParam ? { before: pageParam } : undefined),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.next,
    enabled: !!id,
  })
}

export function useAddComment(id: string) {
  const qc = useQueryClient()
  const edit = useEditReel()
  return useMutation({
    mutationFn: (body: string) => apiPost<{ comment: ReelComment; commentCount: number }>(`/reels/${id}/comments`, { body }),
    onSuccess: res => {
      qc.setQueryData<InfiniteData<Page<ReelComment>>>(reelKeys.comments(id), d => d && {
        ...d, pages: d.pages.map((p, i) => (i === 0 ? { ...p, items: [res.comment, ...p.items] } : p)),
      })
      edit(id, r => ({ ...r, commentCount: res.commentCount }))
    },
  })
}

export function useDeleteComment(id: string) {
  const qc = useQueryClient()
  const edit = useEditReel()
  return useMutation({
    mutationFn: async (commentId: string) =>
      (await http.delete<{ data: { commentCount: number } }>(`/reels/${id}/comments/${commentId}`)).data.data,
    onSuccess: (res, commentId) => {
      qc.setQueryData<InfiniteData<Page<ReelComment>>>(reelKeys.comments(id), d => d && {
        ...d, pages: d.pages.map(p => ({ ...p, items: p.items.filter(c => c.id !== commentId) })),
      })
      edit(id, r => ({ ...r, commentCount: res.commentCount }))
    },
  })
}

export function useReportReel() {
  return useMutation({ mutationFn: (id: string) => apiPost(`/reels/${id}/report`, { reason: '' }) })
}

export function useDeleteReel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => http.delete(`/reels/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: reelKeys.all }),
  })
}

/** A video the student picked, before it is posted. */
export interface PickedVideo { uri: string; mimeType: string; name: string }
export const REEL_MAX_BYTES = 50 * 1024 * 1024

/* Up to 50 MB on a phone connection: far longer than the usual 15 s. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000

export function usePostReel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ video, caption, onProgress }: { video: PickedVideo; caption: string; onProgress?: (f: number) => void }) => {
      const form = new FormData()
      /* React Native's FormData streams a { uri, name, type } from disk. */
      form.append('video', { uri: video.uri, name: video.name, type: video.mimeType } as unknown as Blob)
      form.append('caption', caption)
      const res = await http.post<{ data: { reel: Reel } }>('/reels', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: UPLOAD_TIMEOUT_MS,
        onUploadProgress: e => { if (e.total) onProgress?.(e.loaded / e.total) },
      })
      return res.data.data.reel
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: reelKeys.mine }),
  })
}
