/* ─────────────────────────────────────────────────────────────
   Second verification  (2026-12-30)

   Most students were enrolled through a sales CRM and never filled the full
   registration form, so the LMS has no photo or ID for them. An approved student
   missing either is asked for it: a banner and, once per visit, a pop-up on the
   website and the app. Nothing is held back while it is outstanding (the user's
   choice: banner only, no block), and it clears itself as soon as both are in.

   Worked out from what the account holds, never stored: uploading them through
   POST /auth/complete-registration is what clears it.
───────────────────────────────────────────────────────────── */

export type SecondVerificationItem = 'photo' | 'id'
export interface SecondVerification { due: boolean; missing: SecondVerificationItem[] }

const has = (v: unknown) => typeof v === 'string' && v.trim() !== ''

export function secondVerificationOf(user: {
  role?: unknown; enrollmentStatus?: unknown; registrationDue?: unknown
  enrollmentApplication?: { photoUrl?: unknown; idDocUrl?: unknown; passportUrl?: unknown } | null
}): SecondVerification {
  /* Only approved students: a pending or checkout account is still on the full form. */
  if (user.role !== 'student' || user.enrollmentStatus !== 'approved' || user.registrationDue === true) {
    return { due: false, missing: [] }
  }
  const app = user.enrollmentApplication ?? {}
  const missing: SecondVerificationItem[] = []
  if (!has(app.photoUrl)) missing.push('photo')
  /* A passport is an ID too, as the sign-up form has it. */
  if (!has(app.idDocUrl) && !has(app.passportUrl)) missing.push('id')
  return { due: missing.length > 0, missing }
}
