'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/axios'

export type EmailLogStatus = 'pending' | 'sent' | 'failed'

export interface EmailLog {
  id:            string
  to:            string
  subject:       string
  /** Files sent with it (Send message, 2026-12-07). */
  attachments?:  Array<{ filename: string; size: number }>
  text?:         string
  status:        EmailLogStatus
  attempts:      number
  nextAttemptAt: string
  lastError?:    string
  sentVia?:      string
  sentAt?:       string
  createdAt:     string
  /** 20 = sign-in code / verify / forgot password, 10 = other urgent (welcome, registration); sent first. */
  priority?:     number
}

/** The full rendered HTML body, fetched only when an email is opened. */
export function useEmailLogHtml(id: string | undefined) {
  return useQuery({
    enabled: !!id,
    queryKey: ['admin', 'email-log-html', id],
    queryFn: async () => (await api.get<{ success: true; data: { html: string } }>(`/email-logs/${id}/html`)).data.data.html,
    staleTime: Infinity, retry: false,
  })
}

/** Sent / failed / pending — today and the last 7 days. */
export function useEmailLogSummary() {
  return useQuery({
    queryKey: ['admin', 'email-logs', 'summary'],
    queryFn: async () => (await api.get<{ success: true; data: import('@/components/logs/LogSummary').LogSummaryData }>('/email-logs/summary')).data.data,
    staleTime: 30_000, retry: false,
  })
}

/** Send this email now — past the queue (POST /email-logs/:id/send-now). */
export function useSendEmailNow() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await api.post<{ success: true; data: { status: string } }>(`/email-logs/${id}/send-now`)).data.data,
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin', 'email-logs'] }),
  })
}
