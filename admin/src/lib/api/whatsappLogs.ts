'use client'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/axios'
import type { LogSummaryData } from '@/components/logs/LogSummary'

export type WhatsAppLogStatus = 'pending' | 'sent' | 'failed'

export interface WhatsAppLog {
  id:           string
  to:           string
  templateName: string
  /** Friendly template name. */
  label:        string
  status:       WhatsAppLogStatus
  attempts:     number
  lastError?:   string
  sentAt?:      string
  createdAt:    string
  waMessageId?: string
  /** The message as the student read it, when the template's wording is known. */
  text?:        string
  values:       Array<{ name: string; value: string }>
  /** Where the button goes — for a one-tap button, its real link (see `login`). */
  button?:      string
  /** The button is a live one-tap login for the student: what kind, and where it stands. */
  login?: {
    kind:       'join' | 'signin'
    note:       string
    expiresAt?: string
    signIns:    number
    maxSignIns: number
    state:      'valid' | 'used_up' | 'expired'
  }
  person?:      { id: string; name?: string; email?: string; role?: string }
}

export function useWhatsAppLogSummary() {
  return useQuery({
    queryKey: ['admin', 'whatsapp-logs', 'summary'],
    queryFn: async () => (await api.get<{ success: true; data: LogSummaryData }>('/whatsapp-logs/summary')).data.data,
    staleTime: 30_000, retry: false,
  })
}

export function useWhatsAppTemplates() {
  return useQuery({
    queryKey: ['admin', 'whatsapp-logs', 'templates'],
    queryFn: async () => (await api.get<{ success: true; data: Array<{ name: string; label: string }> }>('/whatsapp-logs/templates')).data.data,
    staleTime: 5 * 60_000, retry: false,
  })
}
