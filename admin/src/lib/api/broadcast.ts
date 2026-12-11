'use client'
import { useQuery, useMutation } from '@tanstack/react-query'
import { api } from '@/lib/axios'

export type Audience = 'course' | 'session'
export interface SendableTemplate {
  name: string; label: string; body: string | null; params: string[]; defaults: string[]
  button: string | null; note: string | null
}
export interface BroadcastInput {
  audience: Audience; courseId?: string; liveClassId?: string; organizationId?: string; sectionId?: string
  whatsapp?: { template: string; values: string[] }
  email?: { subject: string; body: string; attachments?: MessageAttachment[] }
}
/** A file uploaded for the email (2026-12-07): sent with every student's email as a real attachment. */
export interface MessageAttachment { key: string; filename: string; contentType: string; size: number }
export const ATTACHMENT_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.html,.htm,.jpg,.jpeg,.png,.webp'
export const MAX_ATTACHMENTS = 10
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024        // one file
export const MAX_ATTACHMENTS_TOTAL_BYTES = 15 * 1024 * 1024 // all together (the server checks the same)

export async function uploadMessageAttachment(file: File): Promise<MessageAttachment> {
  const form = new FormData()
  form.append('file', file)
  return (await api.post<{ success: true; data: MessageAttachment }>('/admin/messages/attachments', form,
    { headers: { 'Content-Type': 'multipart/form-data' } })).data.data
}
export interface BroadcastPreview {
  total: number
  whatsapp: { willSend: number; noPhone: number } | null
  email: { willSend: number; noEmail: number; attachments?: Array<{ filename: string; size: number }> } | null
  sample: { name: string; whatsapp: { label: string; text?: string; values: Array<{ name: string; value: string }>; button?: string } | null; email: { subject: string; body: string } | null } | null
  names: string[]
  course: string; class: string | null
}

export function useSendableTemplates(audience: Audience) {
  return useQuery({
    queryKey: ['admin', 'messages', 'templates', audience],
    queryFn: async () => (await api.get<{ success: true; data: SendableTemplate[] }>('/admin/messages/templates', { params: { audience } })).data.data,
    staleTime: 5 * 60_000,
  })
}

export const previewBroadcast = async (input: BroadcastInput) =>
  (await api.post<{ success: true; data: BroadcastPreview }>('/admin/messages/preview', input)).data.data

export function useSendBroadcast() {
  return useMutation({
    mutationFn: async (input: BroadcastInput) =>
      (await api.post<{ success: true; data: { total: number; whatsapp: number; email: number } }>('/admin/messages/send', input)).data.data,
  })
}
