'use client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/axios'
import type { TetraCs } from '@/lib/api/tetraCs'

export interface AdminReview {
  id:        string
  rating:    number
  comment?:  string
  createdAt: string
  userId:    string | { id: string; name: string; avatarUrl?: string; email?: string; tetraCs?: TetraCs | null }
  courseId:  string | { id: string; title: string; slug: string; thumbnailUrl?: string }
}

export function useDeleteReview() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => { await api.delete(`/admin/reviews/${id}`) },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'reviews'] })
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] })
    },
  })
}
