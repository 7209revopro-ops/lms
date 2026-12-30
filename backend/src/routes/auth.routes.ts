import { Router } from 'express'
import { z } from 'zod'
import { AuthController } from '@/controllers/auth.controller.ts'
import { validate } from '@/middleware/validate.middleware.ts'
import { authenticate, optionalAuthenticate } from '@/middleware/auth.middleware.ts'
import { authRateLimit, impersonationRateLimit } from '@/middleware/rateLimit.middleware.ts'
import { documentRef, requiredDocumentRef } from '@/utils/documentRef.ts'
import totpRoutes from './totp.routes.ts'

const router = Router()
const auth   = new AuthController()

/* ─── Zod schemas ────────────────────────────────── */
const enrollmentAppSchema = z.object({
  phone:              z.string().max(30).optional(),
  emergencyContact:   z.string().max(30).optional(),
  gender:             z.enum(['Male', 'Female', 'Prefer not to say']).optional(),
  dateOfBirth:        z.string().optional(),
  nationality:        z.string().max(80).optional(),
  homeCountry:        z.string().max(80).optional(),
  occupation:         z.string().max(120).optional(),
  idType:             z.string().max(40).optional(),
  idNumber:           z.string().max(40).optional(),
  emiratesId:         z.string().max(20).optional(),
  countryAttendance:  z.string().max(80).optional(),
  villa:              z.string().max(120).optional(),
  city:               z.string().max(80).optional(),
  addressCountry:     z.string().max(80).optional(),
  passportUrl:        documentRef,
  idDocUrl:           documentRef,
  photoUrl:           documentRef,
  learningMode:       z.enum(['In person', 'Online', 'Both']).optional(),
  experienceLevel:    z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
  preferredStartDate: z.string().optional(),
  hearAboutUs:        z.string().max(80).optional(),
  referralName:       z.string().max(120).optional(),
  programs:           z.array(z.string().max(120)).optional(),
  paymentMethod:      z.string().max(50).optional(),
}).optional()

const registerSchema = z.object({
  name:       z.string().min(2).max(120).trim(),
  email:      z.string().trim().email().toLowerCase(),
  password:   z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Must contain an uppercase letter')
    .regex(/[0-9]/, 'Must contain a number')
    .optional(),
  /* The sign-up form's email code (2026-10-23) — sign-up has no password any more. */
  emailCode:  z.string().regex(/^\d{6}$/, 'Enter the six-digit code from your email').optional(),
  signupType:       z.enum(['express', 'full']).optional(),
  organizationSlug: z.enum(['dubai', 'bangalore']).optional(),
  /* The country of their phone number. The short sign-up form does not ask where they live (2026-12-29), and
     the home country chooses the payment provider: this stands in where the account has none. */
  phoneCountry: z.string().trim().max(80).optional(),
  enrollmentApplication: enrollmentAppSchema,
}).refine(d => !!d.emailCode || !!d.password, { message: 'Verify your email with the code we sent you', path: ['emailCode'] })

const loginSchema = z.object({
  /* .trim() BEFORE .email(): people paste their address out of the mail or
     message that gave it to them, and that carries whitespace. Without the
     trim it is refused as "Invalid email" -- which points at the address
     rather than at the space, and reads to the person as "my account is
     broken". Lowercasing already happens; trimming only makes the form agree
     with how the address is stored and looked up. */
  email:    z.string().trim().email().toLowerCase(),
  password: z.string().min(1, 'Password is required'),
  remember: z.boolean().optional(),
})

/* ─── Passwordless (email → OTP) login ────────────── */
const otpRequestSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
})
const otpVerifySchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  code:  z.string().regex(/^\d{6}$/, 'Enter the six-digit code from your email'),
})
const loginLinkSchema = z.object({
  token: z.string().min(16, 'Invalid link'),
})

/* Second login step for accounts with 2FA enabled — the challenge handed
   back by /login plus the 6-digit code from the authenticator app. */
const loginTwoFactorSchema = z.object({
  challengeToken: z.string().min(20, 'Challenge token is required'),
  code:           z.string().trim().length(6, 'Code must be 6 digits').regex(/^\d+$/, 'Code must be 6 digits'),
})

/* ─── Reset / verify schemas ─────────────────────── */
const forgotSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
})
const resetSchema = z.object({
  token:    z.string().min(32),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Must contain an uppercase letter')
    .regex(/[0-9]/, 'Must contain a number'),
})
const verifySchema = z.object({
  token: z.string().min(32),
})

/* ─── Routes ─────────────────────────────────────── */

// Public
router.post('/register',         authRateLimit, validate(registerSchema), auth.register)
/* The sign-up form's "Send code" — to any address, account or not (nothing tells which). */
router.post('/register/code',    authRateLimit, validate(otpRequestSchema), auth.requestSignupCode)
router.post('/login',            authRateLimit, validate(loginSchema),    auth.login)
router.post('/login/2fa',        authRateLimit, validate(loginTwoFactorSchema), auth.loginTwoFactor)
/* Passwordless login: request an email code, then exchange it for a session. */
router.post('/otp/request',      authRateLimit, validate(otpRequestSchema), auth.requestLoginOtp)
router.post('/otp/verify',       authRateLimit, validate(otpVerifySchema),  auth.verifyLoginOtp)
/* One-click invite/login link → session (redeemed by the client's /auth/continue). */
router.post('/login-link/redeem', authRateLimit, validate(loginLinkSchema), auth.redeemLoginLink)
/* A class join link (/j/<code>): sign in if needed, answer which class to open. */
/* A sign-in link (/s/<code>) from a WhatsApp message: sign in if needed, answer the page to open. */
router.post('/signin-link/redeem', authRateLimit, optionalAuthenticate, validate(z.object({ token: z.string().min(10).max(100) })), auth.redeemSigninLink)
router.post('/join-link/redeem',  authRateLimit, optionalAuthenticate, validate(z.object({ token: z.string().min(10).max(100) })), auth.redeemJoinLink)
/* The /j page, slow to sign in and join, went straight to the Meet code in the link: record the join from the code. */
router.post('/join-link/fallback', authRateLimit, validate(z.object({ token: z.string().min(10).max(100) })), auth.joinLinkFallback)
/* The admin portal's second factor lives beside its own login, at
   /api/v1/admin/auth/login/2fa (see admin.routes.ts). */
router.post('/refresh',          auth.refresh)   // no limit since 2026-11-27: see routes/index.ts
router.post('/logout',           authRateLimit, auth.logout)
router.post('/forgot-password',  authRateLimit, validate(forgotSchema),   auth.forgotPassword)
router.post('/reset-password',   authRateLimit, validate(resetSchema),    auth.resetPassword)
router.post('/verify-email',     authRateLimit, validate(verifySchema),   auth.verifyEmail)

/* ── Client-portal impersonation handoff ──────────────────────────────
   Both unauthenticated by design — see the controller. On their OWN limiter,
   not the auth one: sharing it let a few impersonations exhaust the login
   budget for a whole office IP, and put EXIT behind the same cap, which meant
   the punishment for going too fast was being stuck inside a student account.
   See impersonationRateLimit. */
router.post('/impersonation/redeem', impersonationRateLimit, auth.redeemImpersonation)
router.post('/impersonation/exit',   impersonationRateLimit, auth.exitImpersonation)

/* ─── Profile update DTO ─────────────────────────── */
const updateMeSchema = z.object({
  name:       z.string().min(2).max(120).trim().optional(),
  headline:   z.string().max(255).optional(),
  bio:        z.string().max(2000).optional(),
  avatarUrl:  z.string().url().or(z.literal('')).optional(),
  websiteUrl: z.string().url().or(z.literal('')).optional(),
})

/* Enrollment docs update — identity scans arrive as a `kyc/` key (H-11), the
   profile photo as a URL on our own storage. See utils/documentRef.ts. */
const enrollmentDocsSchema = z.object({
  passportUrl: documentRef,
  idDocUrl:    documentRef,
  photoUrl:    documentRef,
  /* Second verification (utils/secondVerification.ts) says which ID the scan is. */
  idType:      z.enum(['Emirates ID', 'Passport', 'Aadhaar Card', 'Other']).optional(),
})

/* Complete registration — express users upgrading to full enrollment */
/* Every field the form marks with a * is required HERE too.

   Eight of these were declared `z.string().max(n)` with no minimum, which
   accepts the empty string. The form already refused a blank nationality,
   home country, occupation, ID number, country of attendance, address
   country, referral source or payment method -- but the server did not, so a
   request that skipped the form (or a form change that dropped a check) could
   file a registration with those blank and get a 200. The admin then reviews
   an application with empty KYC fields and nothing to say why.

   `.min(1)` with a sentence, not a bare minimum: the message is what the
   student is shown when the field list is surfaced. */
const required = (max: number, what: string) =>
  z.string().trim().min(1, `${what} is required`).max(max)

const completeRegistrationSchema = z.object({
  phone:              z.string().trim().min(5, 'Phone number is required').max(30),
  emergencyContact:   z.string().max(30).optional().or(z.literal('')),
  gender:             z.enum(['Male', 'Female', 'Prefer not to say']),
  dateOfBirth:        z.string().min(1, 'Date of birth is required'),
  nationality:        required(80,  'Nationality'),
  homeCountry:        required(80,  'Home country'),
  occupation:         required(120, 'Occupation'),
  idType:             z.enum(['Emirates ID', 'Passport', 'Residence ID', 'Aadhaar Card', 'Other']),
  idNumber:           required(40,  'ID number'),
  countryAttendance:  required(80,  'Country of attendance'),
  villa:              z.string().max(120).optional().or(z.literal('')),
  city:               required(80,  'City'),
  addressCountry:     required(80,  'Address country'),
  passportUrl:        requiredDocumentRef,
  idDocUrl:           requiredDocumentRef,
  photoUrl:           documentRef,
  experienceLevel:    z.enum(['Beginner', 'Intermediate', 'Advanced']),
  preferredStartDate: z.string().min(1, 'Preferred start date is required'),
  hearAboutUs:        required(80,  'How you heard about us'),
  referralName:       z.string().max(120).optional().or(z.literal('')),
  programs:           z.array(z.string().max(120)).min(1, 'Select at least one program'),
  paymentMethod:      required(50,  'Payment method'),
  avatarUrl:          z.string().url().optional().or(z.literal('')),
})

/* Re-auth schema used by deactivate + delete */
const reauthSchema = z.object({
  password: z.string().min(1, 'Password is required'),
})

/* Deleting the account: the password, or — for an account without one —
   the code from POST /auth/account/delete-code (plan.md §13.4 B6). */
const deleteAccountSchema = z.object({
  password: z.string().min(1).optional(),
  code:     z.string().trim().regex(/^\d{6}$/, 'Enter the six-digit code from your email').optional(),
}).refine(b => !!b.password || !!b.code, { message: 'Confirm with your password or the emailed code', path: ['password'] })

/* The same shape the signup form validates against, so an address accepted
   here cannot be one that could never have registered in the first place. */
const emailChangeSchema = z.object({
  newEmail:        z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  currentPassword: z.string().min(1, 'Your current password is required'),
})

const confirmEmailChangeSchema = z.object({
  token: z.string().min(1),
})

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Must contain an uppercase letter')
    .regex(/[0-9]/, 'Must contain a number'),
})

// Protected
/* ── 2FA sub-router ── */
router.use('/2fa', totpRoutes)

router.post  ('/logout-all',          authenticate, auth.logoutAll)
router.get   ('/me',                  authenticate, auth.me)
router.patch ('/me',                       authenticate, validate(updateMeSchema), auth.updateMe)
router.patch ('/me/enrollment-docs',       authenticate, validate(enrollmentDocsSchema), auth.updateEnrollmentDocs)
router.patch ('/me/complete-registration', authenticate, validate(completeRegistrationSchema), auth.completeRegistration)
router.patch ('/me/password',         authRateLimit, authenticate, validate(changePasswordSchema), auth.changePassword)

/* ── Changing the address on an account ───────────────
   All three carry authRateLimit. The request endpoint reports whether an
   address is already registered — useful to the student, but a probe if left
   unbounded, and the limiter is what bounds it. Confirm is limited for the
   ordinary reason: it takes a single-use token and must not be brute-forced. */
router.patch ('/me/email',            authRateLimit, authenticate, validate(emailChangeSchema), auth.requestEmailChange)
router.delete('/me/email',            authRateLimit, authenticate, auth.cancelEmailChange)
router.post  ('/confirm-email-change', authRateLimit, validate(confirmEmailChangeSchema), auth.confirmEmailChange)
router.post  ('/resend-verification', authRateLimit, authenticate, auth.resendVerification)
router.get   ('/sessions',            authenticate, auth.listSessions)
router.delete('/sessions/:id',        authenticate, auth.revokeSession)
router.post  ('/deactivate',          authRateLimit, authenticate, validate(reauthSchema), auth.deactivateAccount)
router.post  ('/account/delete-code', authRateLimit, authenticate, auth.requestAccountDeleteCode)
router.delete('/account',             authRateLimit, authenticate, validate(deleteAccountSchema), auth.deleteAccount)

export default router
