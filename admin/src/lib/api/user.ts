'use client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiGet, api, clearAccessToken } from '@/lib/axios'
import { inDemo, leaveDemo } from '@/lib/demo'

/* ── Staff email-notification preferences ───────────────
   Opt-out model: a key that is absent means "send". The one exception is
   role-aware — sub_admin and support opt IN to the two admin alerts (they were
   never recipients before), which `effectiveEmailPref` below mirrors from the
   backend helper in backend/src/utils/emailPrefs.ts. */
export const STAFF_EMAIL_CATEGORIES = [
  'enrollmentRequest', 'deviceApproval', 'classScheduled', 'classReminder', 'assignmentSubmitted',
  'dailySchedule',
] as const
export type StaffEmailCategory = typeof STAFF_EMAIL_CATEGORIES[number]

export interface EmailPrefs {
  masterEnabled?: boolean
  categories?: Partial<Record<StaffEmailCategory, boolean>>
}

const ADMIN_ALERT_CATEGORIES = new Set<string>(['enrollmentRequest', 'deviceApproval'])
const OPT_IN_ROLES           = new Set<string>(['sub_admin', 'support'])

/** The category's own on/off value, ignoring the master switch (which the UI
    renders separately as a disabled state rather than flipping every row). */
export function effectiveEmailPref(
  user: { role?: string; emailPrefs?: EmailPrefs } | undefined,
  category: StaffEmailCategory,
): boolean {
  const explicit = user?.emailPrefs?.categories?.[category]
  if (typeof explicit === 'boolean') return explicit
  return !(ADMIN_ALERT_CATEGORIES.has(category) && OPT_IN_ROLES.has(user?.role ?? ''))
}

export interface CurrentAdmin {
  id:              string
  name:            string
  email:           string
  avatarUrl?:      string
  role:            'student' | 'instructor' | 'admin' | 'sub_admin' | 'support' | 'super_admin'
  organizationId?: string
  program?:        'ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma'
  /** A sub admin who also teaches classes — see lib/teaching.ts. */
  alsoTeaches?:    boolean
  headline?:       string
  bio?:            string
  isVerified:      boolean
  isActive:        boolean
  emailPrefs?:     EmailPrefs
  createdAt:       string
  updatedAt:       string
  /** A custom role's page permissions (absent without one — the base role decides). The sidebar hides pages it can't read. */
  permissions?:    { resource: string; read: boolean; list: boolean; create: boolean; update: boolean; delete: boolean }[]
}

export const userKeys = {
  me: ['auth', 'me'] as const,
}

/* `enabled` defaults to true for every existing caller (a signed-in admin
   asking who they are), and is set to false only on public/auth pages —
   see TimezoneScope in app/providers.tsx. A page nobody is signed into yet
   has no "current user" to ask for, and firing this anyway produced a 401
   that the axios interceptor used to treat as a dead session and act on. */
/* Retried only when the server did not really answer: no response at all (a
   network blip, the backend mid-restart, a timeout), a 5xx, or a 429. One
   such failure used to drop a signed-in admin on "Could not verify your
   session" and then the sign-in form (AdminGuard). 1 s, 2 s, 4 s — about the
   length of a backend restart. A real verdict (401, 403) is never retried. */
const ME_RETRIES = 3
export function retryMe(failureCount: number, err: unknown): boolean {
  if (failureCount >= ME_RETRIES) return false
  const status = (err as { response?: { status?: number } })?.response?.status
  return status === undefined || status >= 500 || status === 429
}
export const retryMeDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 4000)

export function useCurrentUser(enabled = true) {
  return useQuery({
    queryKey: userKeys.me,
    queryFn:  async () => {
      const data = await apiGet<{ user: CurrentAdmin; permissions?: CurrentAdmin['permissions'] }>('/admin/auth/me')
      return data.permissions ? { ...data.user, permissions: data.permissions } : data.user
    },
    enabled,
    retry: retryMe,
    retryDelay: retryMeDelay,
    staleTime: 60_000,
  })
}

/** Patch only the keys you want to change — the server merges, so toggling one
    category never clobbers the others. */
export function useUpdateEmailPrefs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (patch: EmailPrefs) => {
      const res = await api.patch<{ data: EmailPrefs }>('/admin/auth/me/email-preferences', patch)
      return res.data?.data
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: userKeys.me }) },
  })
}

export function logout(): Promise<void> {
  /* The Bearer token goes with the session, whatever the server answered (lib/axios.ts). */
  return api.post('/admin/auth/logout').then(() => {/* no-op */}).catch(() => {/* best-effort */}).finally(clearAccessToken)
    /* Out of the demo is a full page load to the sign-in page; whoever asked has nothing left to do. */
    .then(() => { if (inDemo()) { leaveDemo(); return new Promise<void>(() => {}) } })
}
