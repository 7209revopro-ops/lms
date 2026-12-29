'use client'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useQueries, useQuery, useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { api } from '@/lib/axios'
import type { TetraCs } from '@/lib/api/tetraCs'
import type { FinanceRequestFilter, SalesStatus } from '@/lib/api/salesStatus'

export type EnrollmentRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type ProgramCategory = '4x-trading' | 'digital-marketing' | 'ai' | 'jura' | 'cma'

export interface EnrollmentApplication {
  phone?:              string
  emergencyContact?:   string
  gender?:             string
  dateOfBirth?:        string
  nationality?:        string
  homeCountry?:        string
  occupation?:         string
  idType?:             string
  idNumber?:           string
  emiratesId?:         string
  countryAttendance?:  string
  villa?:              string
  city?:               string
  addressCountry?:     string
  passportUrl?:        string
  idDocUrl?:           string
  photoUrl?:           string
  learningMode?:       string
  experienceLevel?:    string
  preferredStartDate?: string
  hearAboutUs?:        string
  referralName?:       string
  programs?:           string[]
  paymentMethod?:      string
}

export interface EnrollmentRequest {
  id:                string
  name:              string
  email:             string
  /** Legacy single category */
  category?:         ProgramCategory
  /** Multi-category (new) */
  categories:        ProgramCategory[]
  enrollmentStatus:  EnrollmentRequestStatus
  rejectionReason?:  string
  enrollmentCancellationReason?: string
  /* Approval metadata */
  approvedBy?:       string
  approvedByEmail?:  string
  approvedByName?:   string
  approvedByRole?:   string
  approvedAt?:       string
  /* Rejection metadata */
  rejectedByEmail?:  string
  rejectedByName?:   string
  rejectedByRole?:   string
  rejectedAt?:       string
  isActive:               boolean
  createdAt:              string
  enrollmentApplication?: EnrollmentApplication
  /** Their CS and CS team in CS Portal, where it has said. */
  tetraCs?:               TetraCs | null
}

const KEYS = {
  list: (status: string, category?: string, finance?: string) =>
    ['admin', 'enrollment-requests', status, category ?? 'all', finance ?? 'any'] as const,
}

export function useEnrollmentRequests(
  status: EnrollmentRequestStatus | 'all' = 'pending',
  category?: ProgramCategory,
  /** Where the enrolment stands in finance (2026-10-13) — the backend asks finance. */
  finance?: FinanceRequestFilter,
  enabled = true,
) {
  return useQuery({
    enabled,
    queryKey: KEYS.list(status, category, finance),
    queryFn: async () => {
      /* The newest 100, and meta.total_count: for the menu's count and the
         Dashboard. The Requests page itself reads page after page. */
      const params: Record<string, string> = { status, per_page: '100' }
      if (category) params['category'] = category
      if (finance) params['finance'] = finance
      const res = await api.get<{ success: true; data: EnrollmentRequest[]; meta: { total_count: number; total_pages: number; page: number; has_next: boolean; has_prev: boolean } }>(
        '/admin/enrollment-requests',
        { params },
      )
      return res.data
    },
    staleTime: 30_000,
  })
}

/** How many there are of a status: the numbers over the table. */
export function useEnrollmentRequestCount(status: EnrollmentRequestStatus | 'all') {
  return useQuery({
    queryKey: ['admin', 'enrollment-requests', 'count', status],
    queryFn: async () => (await api.get<{ success: true; meta: { total_count: number } }>('/admin/enrollment-requests', { params: { status, per_page: 1 } })).data.meta.total_count,
    staleTime: 30_000,
  })
}

/* Where each student stands in sales, 100 to an ask (the route's limit). Every ask goes on to the sales CRMs and
   finance, so up to 300 rows are asked about at once and can be filtered by the answers, while more are asked about only
   as they come on screen: each of those calls `need`. */
const SALES_BATCH = 100
export const SALES_WHOLE = 300
export type SalesAnswer = SalesStatus | 'unasked' | 'checking' | 'failed' | 'none'
export function useSalesStatuses(ids: string[]) {
  const whole = ids.length <= SALES_WHOLE
  const [seen, setSeen] = useState<string[][]>([])
  const asked = useRef(new Set<string>()), waiting = useRef<string[]>([]), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const need = useCallback((id: string) => {
    if (whole || asked.current.has(id)) return
    asked.current.add(id); waiting.current.push(id)
    timer.current ??= setTimeout(() => {
      timer.current = undefined
      const all = waiting.current; waiting.current = []
      setSeen(s => [...s, ...batchesOf(all)])
    }, 200)
  }, [whole])

  const batches = useMemo(() => whole ? batchesOf([...ids].sort()) : seen, [whole, ids, seen])
  const combine = useCallback((results: UseQueryResult<Record<string, SalesStatus>>[]) => {
    const answers = new Map<string, SalesAnswer>()
    results.forEach((r, i) => batches[i]?.forEach(id => answers.set(id, r.data ? r.data[id] ?? 'none' : r.isError ? 'failed' : 'checking')))
    return answers
  }, [batches])
  const answers = useQueries({
    /* Not under 'enrollment-requests': approving one student would ask the CRMs about all of them again. */
    queries: batches.map(b => ({
      queryKey: ['admin', 'sales-status', b],
      queryFn: async () => (await api.post<{ success: true; data: Record<string, SalesStatus> }>('/admin/enrollment-requests/sales-status', { ids: b })).data.data,
      staleTime: 60_000, retry: false, refetchOnWindowFocus: false,
    })),
    combine,
  })
  return { need, answerOf: useCallback((id: string): SalesAnswer => answers.get(id) ?? 'unasked', [answers]) }
}
const batchesOf = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / SALES_BATCH) }, (_, i) => ids.slice(i * SALES_BATCH, (i + 1) * SALES_BATCH))

/* What finance says about a student. Approving is refused unless finance has a
   customer with their email; this lets the Approve dialog say so before anybody
   clicks. Only a preview — approving asks finance again. */
export interface FinanceCheck {
  /** False while the finance check is switched off: finance was not asked
      (`exists` is null) and approving won't ask it. Absent from an older
      server, which always asks. */
  enforced?:     boolean
  exists:        boolean | null
  organizations: string[]
}

/* The finance check's switch — whether approving asks finance at all. Off by
   default; any admin sees it, only a super admin flips it. Its own key, not
   under 'enrollment-requests', so approving (which invalidates that) never
   refetches it. */
export interface FinanceCheckSetting {
  enabled:       boolean
  updatedAt:     string | null
  updatedByName: string | null
}

const FINANCE_SWITCH_KEY = ['admin', 'settings', 'finance-check'] as const

export function useFinanceCheckSetting() {
  return useQuery({
    queryKey: FINANCE_SWITCH_KEY,
    queryFn: async () => {
      const res = await api.get<{ success: true; data: FinanceCheckSetting }>('/admin/settings/finance-check')
      return res.data.data
    },
    retry:     false,
    staleTime: 20_000,
  })
}

export function useSetFinanceCheck() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await api.patch<{ success: true; data: FinanceCheckSetting }>('/admin/settings/finance-check', { enabled })
      return res.data.data
    },
    onSuccess: (data) => {
      // Straight into the cache, so the switch doesn't flick back while refetching.
      qc.setQueryData(FINANCE_SWITCH_KEY, data)
      qc.invalidateQueries({ queryKey: ['admin', 'enrollment-requests', 'finance-check'] })
    },
  })
}

export function useFinanceCheck(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['admin', 'enrollment-requests', 'finance-check', userId],
    queryFn: async () => {
      const res = await api.get<{ success: true; data: FinanceCheck }>(`/admin/enrollment-requests/${userId}/finance-check`)
      return res.data.data
    },
    enabled:   !!userId,
    retry:     false,
    staleTime: 0,
  })
}

export function useApproveEnrollment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, categories }: { userId: string; categories?: ProgramCategory[] }) => {
      const res = await api.patch<{ success: true; data: { id: string; enrollmentStatus: string; categories: string[] } }>(
        `/admin/enrollment-requests/${userId}/approve`,
        categories ? { categories } : {},
      )
      return res.data.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'enrollment-requests'] })
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

export function useRejectEnrollment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason: string }) => {
      const res = await api.patch<{ success: true; data: { id: string; enrollmentStatus: string } }>(
        `/admin/enrollment-requests/${userId}/reject`,
        { reason },
      )
      return res.data.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'enrollment-requests'] })
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

export function useRemoveEnrollmentCategory() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, category }: { userId: string; category: ProgramCategory }) => {
      const res = await api.patch<{ success: true; data: { id: string; enrollmentStatus: string; categories: string[] } }>(
        `/admin/enrollment-requests/${userId}/remove-category`,
        { category },
      )
      return res.data.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'enrollment-requests'] })
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

export function useToggleBlock() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, isActive }: { userId: string; isActive: boolean }) => {
      const res = await api.patch<{ success: true; data: { id: string; isActive: boolean } }>(
        `/admin/users/${userId}`,
        { isActive },
      )
      return res.data.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'enrollment-requests'] })
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

export function useRevokeToViewer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId }: { userId: string }) => {
      const res = await api.patch<{ success: true; data: { id: string; enrollmentStatus: string } }>(
        `/admin/enrollment-requests/${userId}/revoke-to-viewer`,
        {},
      )
      return res.data.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'enrollment-requests'] })
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

/** Backward compat alias */
export const useCancelEnrollment = useRejectEnrollment
