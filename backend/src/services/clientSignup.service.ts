import { createHash } from 'node:crypto'
import { z } from 'zod'
import { OrganizationModel, UserModel } from '@/models/schema.ts'
import { AuthService } from '@/services/auth.service.ts'
import { uploadKycFile } from '@/services/r2.service.ts'
import { logger } from '@/utils/logger.ts'

/* ─────────────────────────────────────────────────────
   A sales CRM's verified client → their student account  (2026-12-29)
   ─────────────────────────────────────────────────────
   The client filled in the CRM's client details form, proved their email with a code and signed; staff there
   checked it against their ID and pressed Verify. That is the sign-up: the same fields as POST /auth/register, the
   ID in the private kyc/ store, the email verified.

     • No account on the email → one is made: a student, still pending. No course opens here — finance does that when
       the sale is approved, as before.
     • A student already → what the client gave replaces what was there, field by field, as signing up again with an
       emailed code does. Their status, academy and courses stay.
     • Staff, or a closed account → refused, saying so.

   Same `ref` again (the CRM retries, or verified a corrected form) → the same account; the welcome goes out once.
───────────────────────────────────────────────────── */

export const clientSignupSchema = z.object({
  ref:         z.string().trim().min(8).max(80),
  email:       z.string().trim().toLowerCase().email().max(200),
  name:        z.string().trim().min(2).max(120),
  phone:       z.string().trim().min(5).max(30),
  gender:      z.enum(['Male', 'Female', 'Prefer not to say']),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  nationality: z.string().trim().min(1).max(80),
  idType:      z.enum(['Emirates ID', 'Passport', 'Aadhaar Card', 'Other']),
})
export type ClientSignup = z.infer<typeof clientSignupSchema>

/** What an ID scan may be, by its first bytes — the CRM's form takes the iPhone's HEIC too. */
export function idScanExt(b: Buffer): { ext: string; type: string } | null {
  const text = (from: number, to: number) => b.toString('latin1', from, to)
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' }
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return { ext: 'png', type: 'image/png' }
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' }
  if (text(0, 5) === '%PDF-') return { ext: 'pdf', type: 'application/pdf' }
  if (text(4, 8) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)/.test(text(8, 12))) return { ext: 'heic', type: 'image/heic' }
  return null
}

const refuse = (message: string, status: number) => Object.assign(new Error(message), { status, statusCode: status })
type Found = { _id: unknown; role: string; isActive?: boolean; mergedInto?: unknown; crmSignup?: { ref?: string; made?: boolean } }

export async function signUpVerifiedClient(input: ClientSignup, scan: Buffer, remoteOrgId?: string): Promise<{ userId: string; created: boolean }> {
  if (!remoteOrgId || !/^[0-9a-f]{24}$/i.test(remoteOrgId)) throw refuse('Say which academy this is — set LMS_REMOTE_ORG_ID on the CRM', 400)
  const org = await OrganizationModel.findById(remoteOrgId).select('_id').lean()
  if (!org) throw refuse('No such academy on this server', 404)
  const kind = idScanExt(scan)
  if (!kind) throw refuse('The ID must be a JPG, PNG, WebP, HEIC or PDF', 422)

  const find = () => UserModel.findOne({ email: input.email }).select('role isActive mergedInto crmSignup').lean() as Promise<Found | null>
  const allowed = (u: Found | null) => {
    if (u && u.role !== 'student') throw refuse('This email belongs to a staff account', 409)
    if (u && (u.isActive === false || u.mergedInto)) throw refuse('The account on this email is closed', 409)
    return u
  }
  /* Refused before the scan is stored: nobody's ID is kept for an account that isn't theirs. */
  let existing = allowed(await find())

  /* Named by what it is, so a retry writes the same object and never a second copy. */
  const name = createHash('sha256').update(`${input.ref}|`).update(scan).digest('hex').slice(0, 40)
  const key = await uploadKycFile(scan, `kyc/crm-${name}.${kind.ext}`, kind.type)

  /* A passport is both documents, as the sign-up form has it. */
  const application: Record<string, unknown> = {
    phone: input.phone, gender: input.gender, dateOfBirth: input.dateOfBirth, nationality: input.nationality, idType: input.idType,
    idDocUrl: key, ...(input.idType === 'Passport' ? { passportUrl: key } : {}),
  }
  const now = new Date()

  if (!existing) {
    try {
      const made = await UserModel.create({
        name: input.name, email: input.email, role: 'student', isActive: true, isVerified: true,
        organizationId: org._id, enrollmentStatus: 'pending', categories: [], signupType: 'full',
        fullRegistrationSubmittedAt: now, enrollmentApplication: application,
        crmSignup: { ref: input.ref, at: now, made: true, academyOpen: true },
      })
      logger.info({ userId: String(made._id) }, 'Student account made for a sales CRM\'s verified client')
      existing = { _id: made._id, role: 'student', crmSignup: { ref: input.ref, made: true } }
    } catch (err) {
      /* Two at once: the other made it. */
      if ((err as { code?: number }).code !== 11000) throw err
      existing = allowed(await find())
      if (!existing) throw err
    }
  }

  const mine = existing.crmSignup?.ref === input.ref && existing.crmSignup.made === true
  const set: Record<string, unknown> = { name: input.name, isVerified: true, 'crmSignup.ref': input.ref, 'crmSignup.at': now }
  for (const [k, v] of Object.entries(application)) set[`enrollmentApplication.${k}`] = v
  await UserModel.updateOne({ _id: existing._id }, { $set: set, ...(mine ? {} : { $unset: { 'crmSignup.made': '' } }) })

  if (mine) {
    /* Once, whoever retries. Given back if it could not be handed over, so the next try sends it. */
    const claimed = await UserModel.updateOne({ _id: existing._id, 'crmSignup.welcomedAt': { $exists: false } }, { $set: { 'crmSignup.welcomedAt': now } })
    if (claimed.modifiedCount) {
      try {
        await new AuthService().welcomeVerifiedClient({ id: String(existing._id), email: input.email, name: input.name })
      } catch (err) {
        await UserModel.updateOne({ _id: existing._id }, { $unset: { 'crmSignup.welcomedAt': '' } })
        logger.error({ err, userId: String(existing._id) }, 'welcome for a verified client not sent')
        throw refuse('The account is made, but the welcome email could not be sent', 502)
      }
    }
  }
  return { userId: String(existing._id), created: mine }
}
