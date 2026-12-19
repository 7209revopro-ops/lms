'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/axios'

export type ReelStatus = 'pending' | 'approved' | 'rejected' | 'removed'

export interface AdminReel {
  id:           string
  caption:      string
  status:       ReelStatus
  rejectReason?: string
  videoUrl:     string
  likeCount:    number
  commentCount: number
  reportCount:  number
  author:       { id: string; name: string; avatarUrl?: string }
  createdAt:    string
}

export const reelKeys = {
  list: (status: ReelStatus) => ['admin', 'reels', status] as const,
}

/** One status's reels in the admin's academy, with every status's count. */
export function useAdminReels(status: ReelStatus) {
  return useQuery({
    queryKey: reelKeys.list(status),
    queryFn: async () => {
      const res = await api.get<{ success: true; data: { items: AdminReel[]; counts: Partial<Record<ReelStatus, number>> } }>(
        '/admin/reels', { params: { status } },
      )
      return res.data.data
    },
    staleTime: 15_000,
  })
}

/** Approve, reject or remove a reel (a reason is shown to its author). */
export function useReviewReel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, action, reason }: { id: string; action: 'approve' | 'reject' | 'remove'; reason?: string }) => {
      await api.post(`/admin/reels/${id}/${action}`, reason ? { reason } : {})
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'reels'] }) },
  })
}
