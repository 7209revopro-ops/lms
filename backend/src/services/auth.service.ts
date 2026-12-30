import { createHash, randomBytes, randomInt } from 'crypto'
import { SignJWT, jwtVerify, type JWTPayload } from 'jose'
import { UserRepository, RefreshTokenRepository, AuthTokenRepository } from '@/repositories/user.repository.ts'
import { hashPassword, comparePassword } from '@/utils/hash.ts'
import { generateTokenPair, verifyRefreshToken, toSeconds, type TokenAudience } from '@/utils/jwt.ts'
import { refreshTtl } from '@/utils/refreshTtl.ts'
import { logger } from '@/utils/logger.ts'
import { sendPasswordReset, sendVerifyEmail, sendRegistrationAttempt, sendLoginCode, sendSignupCode, sendAccountDeleteCode, sendCourseInvite, sendVerifiedClientWelcome, sendDeviceApprovalRequest } from '@/services/email.service.ts'
import { wantsStaffEmail, isStaffEmailCategory, type EmailPrefs } from '@/utils/emailPrefs.ts'
import { TotpService } from '@/services/totp.service.ts'
import { resolveDeviceForLogin, isDeviceApproved, type DeviceOutcome } from '@/services/device.service.ts'
import { isDeviceLimitEnabled } from '@/services/settings.service.ts'
import { env } from '@/config/env.ts'
import type { RegisterDto, LoginDto, TokenPair, UserRole } from '@/types/index.ts'
import type { SafeUser } from '@/models/types.ts'
import { toSafeUser } from '@/models/types.ts'

/* How many times one join link (/j) or sign-in link (/s) may sign its student
   in, within its lifetime. More than once because the first tap often opens in
   an app's built-in browser (Gmail, WhatsApp) and the student then opens it in
   their real browser — or the first attempt failed. Still only ever its own
   student, refused over another student's session, and device-limited. */
export const LINK_MAX_SIGNINS = 3

/* ─── Domain error class ────────────────────────────
   Thrown by service, caught by controller → next(err)
   → mapped to HTTP response by errorMiddleware
───────────────────────────────────────────────────── */
/* Concurrent refresh calls (multi-tab, rapid retries) can legitimately
   present the same refresh token within milliseconds of each other. The
   loser of that race sees the token as already "rotated" — within this
   grace window we answer it with the pair that rotation already issued
   instead of treating it as a replay attack. A genuine race is bounded by
   a single round trip, so the window is kept tight to limit how long a
   rotated token stays replayable. */
const ROTATION_RACE_GRACE_MS = 2_000

/* How long after a rotation a client that never received the answer may
   still recover with the token it holds — but only while the pair it missed
   is unused (see refresh). Long enough for an app's timeout plus a retry,
   short enough that a stolen token is not a lasting key. */
const LOST_ANSWER_RECOVERY_MS = 60_000

/* How long the losing side of that race waits for the winner to publish the
   pair it is minting — only bridges the few milliseconds between the
   rotation becoming visible in the DB and the winner registering it. */
const SUCCESSOR_WAIT_MS = 250

/* Rotations of this process, keyed by the hash of the token that was rotated
   → the pair that rotation issues. In-memory only (never persisted, never
   logged) and dropped once the grace window closes, so a token presented
   twice is answered idempotently instead of minting a second session. */
const rotationSuccessors = new Map<string, { pending: Promise<TokenPair>; expiresAt: number }>()

/* Constant bcrypt hash (cost 12, random plaintext nobody holds) compared
   against when no account matches the supplied email, so the not-found path
   costs the same as a wrong-password attempt and login timing can't be used
   to enumerate accounts. */
const DUMMY_PASSWORD_HASH = '$2b$12$igY4YUQwInCkDWoEqB72TuoXocL9MWGytYJ5xKnd22gK/EZOt1Fzq'

/* ─── Pending two-factor login challenge ─────────────
   An account with twoFactorEnabled gets no session from the password step
   alone — it gets this short-lived handle, which records nothing but "the
   password for this user has just been verified". It is a jose JWT signed
   with the access secret, but its `type` claim is neither 'access' nor
   'refresh', so verifyAccessToken() / verifyRefreshToken() both reject it:
   it can never be presented as a session token. */
const TWO_FACTOR_TYPE             = '2fa-challenge'
const TWO_FACTOR_CHALLENGE_TTL_MS = 5 * 60 * 1000
const TWO_FACTOR_MAX_ATTEMPTS     = 5

const twoFactorKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET)

/* Per-challenge state keyed by the challenge's jti: how many codes have been
   tried against it, and whether it has already been redeemed (single use).
   In-memory only (never persisted, never logged) and swept once the challenge
   can no longer be valid. The durable rail against code guessing is the
   account lockout counter, which every wrong code increments. */
const twoFactorChallenges = new Map<string, { attempts: number; consumed: boolean; expiresAt: number }>()

/* Password accepted, but the account still owes a TOTP code. */
export interface TwoFactorPending {
  twoFactorRequired: true
  challengeToken:    string
}

/* ─── Verification-first signup  (M-05) ───────────────
   Registration auto-logs-in, so a new address returns a SESSION and a taken
   one returns an error — distinguishable no matter how the error is worded.
   The only way to make the two identical is to stop issuing a session at
   signup: both answers become "check your inbox", and the account is only
   usable after the emailed link is followed.

   That is a real product cost — a mail round trip before a new user can
   browse, and it depends on deliverability — so it ships OFF. Switch on with
   SIGNUP_REQUIRE_VERIFICATION=true. The client already handles both shapes:
   it looks for `verificationRequired` and shows the inbox message instead of
   redirecting, so flipping this needs no frontend change. */
const verificationFirst = (): boolean =>
  process.env['SIGNUP_REQUIRE_VERIFICATION'] === 'true'

/** Returned by register() in verification-first mode — deliberately carries
 *  nothing that distinguishes a new address from one already registered. */
export interface VerificationPending {
  verificationRequired: true
}

/* Forex sign-up never makes an account (2026-12-28): a Forex student's account comes from the
   finance-approved enrolment (POST /integrations/finance/enrolment) or a staff add in admin, so the
   full sign-up form with a Forex programme only completes an account that already exists. The
   programme ids are the form's (client/src/lib/programs.ts: forex-beginner / -intermediate / -advanced).
   The quick (express) form picks no programme, so it is left as it was. */
const wantsForex = (programs?: string[] | null) =>
  (programs ?? []).some(p => /^forex\b/i.test(String(p).trim()))
const NO_ACCOUNT_MESSAGE =
  "We couldn't find an account for this email. Your account is made when your enrolment is approved — please contact Delta or your salesperson."

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message)
    this.name = 'AuthError'
  }
}

/* Session metadata threaded from the controller into token issuance. `deviceId`
   is the browser's device-whitelist id (lms_device cookie); the controller
   mints it, and student sign-ins are gated on it. */
type SessionMeta = { userAgent?: string; ip?: string; deviceId?: string }

/* Only students are device-limited; staff sign in on any number of devices. */
function isDeviceLimited(role: UserRole): boolean {
  return role === 'student'
}

/* The machine code + message for a blocked device, mirroring the AI-academy
   side's DEVICE_PENDING / DEVICE_LIMIT / DEVICE_REVOKED. */
function deviceBlockError(reason: Exclude<DeviceOutcome, { ok: true }>['reason']): AuthError {
  switch (reason) {
    case 'pending':
      return new AuthError('DEVICE_PENDING', 'This is a new device. An admin needs to approve it before you can sign in — you will be able to sign in once they do.', 403)
    case 'limit':
      return new AuthError('DEVICE_LIMIT', 'You are already set up on two devices. Ask an admin to remove one before adding this device.', 403)
    case 'revoked':
      return new AuthError('DEVICE_REVOKED', 'This device\'s access was removed. Contact support if you think that is a mistake.', 403)
  }
}

/* ─────────────────────────────────────────────────────
   AuthService
   ─────────────────────────────────────────────────────
   No db param — Mongoose models are module singletons.
   Repositories are instantiated once as class fields.
───────────────────────────────────────────────────── */
export class AuthService {
  private readonly userRepo      = new UserRepository()
  private readonly tokenRepo     = new RefreshTokenRepository()
  private readonly authTokenRepo = new AuthTokenRepository()
  private readonly totpService   = new TotpService()

  /* ── Register ────────────────────────────────────── */
  async register(
    dto: RegisterDto,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<{ user: SafeUser; tokens: TokenPair } | VerificationPending> {
    /* The student app's sign-up (2026-10-23): no password — an emailed code proves the address. */
    if (dto.emailCode) return this.#registerWithCode(dto, meta, audience)
    if (!dto.password) throw new AuthError('CODE_REQUIRED', 'Verify your email with the code we sent you.', 400)
    /* 1. Hash FIRST, then check the email — deliberately in this order (M-05).
       Reversed, the taken-email path short-circuits before bcrypt and answers
       in ~6ms where a fresh email takes ~260ms. That 250ms gap is a clean
       enumeration oracle entirely independent of the status code: an attacker
       does not need to read the response at all, only time it. Paying the same
       bcrypt cost on both paths removes the signal. The hash is discarded when
       the address is taken; wasting it is the point. */
    const passwordHash = await hashPassword(dto.password)

    if (await this.userRepo.emailExists(dto.email)) {
      /* Tell the ACCOUNT HOLDER, not the caller. A probe against an address
         that already exists becomes something its owner can see, rather than
         a silent oracle — and if it was a genuine person who forgot they had
         signed up, it is the message they needed anyway. */
      void this.#notifyRegistrationAttempt(dto.email).catch(err =>
        logger.warn({ err }, 'registration-attempt notice failed'),
      )

      /* VERIFICATION-FIRST MODE closes the last of M-05. Both outcomes answer
         identically — "check your inbox" — so nothing in the response
         distinguishes a taken address from a new one. Only reachable when
         SIGNUP_REQUIRE_VERIFICATION is on; see the note below. */
      if (verificationFirst()) return { verificationRequired: true }

      /* DEFAULT MODE still confirms the address exists, and cannot avoid it:
         registration auto-logs-in, so a fresh email returns a SESSION and an
         attacker need only check whether they got one. No wording changes
         that. Turning it off is a product decision — it costs a mail round
         trip before a new user can browse — so the mechanism is built and the
         switch is left to you rather than flipped unilaterally. */
      throw new AuthError(
        'EMAIL_TAKEN',
        'An account with this email already exists. Please sign in.',
        409,
      )
    }

    /* 2. No account and a Forex programme picked (an older full form, with a password): no new account. */
    if (wantsForex(dto.enrollmentApplication?.programs)) throw new AuthError('NO_ACCOUNT', NO_ACCOUNT_MESSAGE, 404)

    /* 3. Determine signup type:
          - explicit flag from client takes priority
          - fallback: detect express if only homeCountry provided */
    const appFields = dto.enrollmentApplication ? Object.keys(dto.enrollmentApplication).filter(k => (dto.enrollmentApplication as Record<string, unknown>)[k] != null) : []
    const signupType: 'express' | 'full' = dto.signupType ?? (appFields.length <= 1 ? 'express' : 'full')

    /* 4. Determine organization — explicit selection (express signup) takes
       priority; fall back to the legacy homeCountry guess (India → Bangalore,
       else → Dubai) only for callers that don't send organizationSlug, e.g.
       the one-shot full-registration form. */
    const { OrganizationModel } = await import('@/models/schema.ts')
    const orgSlug = dto.organizationSlug
      ?? (dto.enrollmentApplication?.homeCountry === 'India' ? 'bangalore' : 'dubai')
    const orgDoc  = await OrganizationModel.findOne({ slug: orgSlug }).select('_id').lean()
    const organizationId = orgDoc?._id

    /* 5. Create user with pending enrollment status.

       `photoUrl` doubles as the avatar. The full signup form used to set it
       with a PATCH /auth/me straight after registering, which needed the
       session register hands back — the very thing verification-first mode
       withholds (M-05). Applying it here instead means the whole signup, files
       included, completes in this one request and works identically whether or
       not a session is issued at the end of it. */
    const photoUrl = dto.enrollmentApplication?.photoUrl?.trim()
    const user = await this.userRepo.createUser({
      name:                   dto.name.trim(),
      email:                  dto.email,
      passwordHash,
      role:                   'student',
      enrollmentStatus:       'pending',
      categories:             [],
      enrollmentApplication:  dto.enrollmentApplication,
      signupType,
      organizationId:         organizationId as any,
      ...(photoUrl ? { avatarUrl: photoUrl } : {}),
    })

    /* 6. Notify all admins of the new signup request */
    void this.#notifyAllAdmins(user.name, user.email).catch(err =>
      logger.warn({ err, userId: user.id }, 'admin notification failed'),
    )

    /* 7. Fire-and-forget verification email */
    void this.#sendVerificationEmail(user.id, user.email, user.name).catch(err =>
      logger.warn({ err, userId: user.id }, 'verification email failed'),
    )

    /* VERIFICATION-FIRST: no session at signup, and the SAME answer a taken
       address gets — which is what makes the two indistinguishable (M-05).
       The account exists and its enrolment data is saved; it simply cannot be
       used until the emailed link is followed. */
    if (verificationFirst()) {
      logger.info({ userId: user.id }, 'User registered — awaiting email verification')
      return { verificationRequired: true }
    }

    /* Default: issue tokens (student gets tokens but stays pending) */
    const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience)

    logger.info({ userId: user.id }, 'User registered')
    return { user: toSafeUser(user), tokens }
  }

  /* ── Sign-up with an email code (2026-10-23) ─────────
       requestSignupCode: a 6-digit code to ANY address — account or not, the answer is the same, so it
       cannot be used to find accounts. Rate-limited by route; a new code replaces the last.
       #registerWithCode: the code proves the address. No account → one is made (no password, email
       verified) and signed in. A STUDENT account already on it → its details are replaced with what was
       just entered and they are signed in — a rejected / cancelled application goes back to pending for
       the admins; an approved one stays approved. Staff and disabled accounts are refused. */
  async requestSignupCode(email: string): Promise<{ devCode?: string }> {
    const { SignupCodeModel } = await import('@/models/schema.ts')
    const addr = email.toLowerCase().trim()
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    await SignupCodeModel.updateMany({ email: addr, usedAt: { $exists: false } }, { $set: { usedAt: new Date() } })
    await SignupCodeModel.create({ email: addr, codeHash: this.#hashToken(`signup:${addr}:${code}`), expiresAt: new Date(Date.now() + 10 * 60_000) })
    await sendSignupCode(addr, code)
    logger.info('sign-up code sent')
    const echo = process.env.NODE_ENV !== 'production' && process.env.OTP_DEV_ECHO === '1'
    return echo ? { devCode: code } : {}
  }

  async #claimSignupCode(email: string, code: string): Promise<boolean> {
    const { SignupCodeModel } = await import('@/models/schema.ts')
    const addr = email.toLowerCase().trim()
    const row = await SignupCodeModel.findOne({ email: addr, usedAt: { $exists: false }, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 })
    if (!row) return false
    if (row.attempts >= 5) return false
    if (row.codeHash !== this.#hashToken(`signup:${addr}:${code.trim()}`)) {
      await SignupCodeModel.updateOne({ _id: row._id }, { $inc: { attempts: 1 } })
      return false
    }
    /* One use: only the request that flips usedAt wins. */
    const claimed = await SignupCodeModel.updateOne({ _id: row._id, usedAt: { $exists: false } }, { $set: { usedAt: new Date() } })
    return claimed.modifiedCount === 1
  }

  async #registerWithCode(dto: RegisterDto, meta?: SessionMeta, audience: TokenAudience = 'client') {
    if (!(await this.#claimSignupCode(dto.email, dto.emailCode!))) {
      throw new AuthError('INVALID_CODE', 'That code is invalid or has expired. Request a new one.', 400)
    }
    const { UserModel, OrganizationModel } = await import('@/models/schema.ts')
    const email = dto.email.toLowerCase().trim()
    const app = { ...dto.enrollmentApplication }
    const photoUrl = app.photoUrl?.trim()
    const existing = await UserModel.findOne({ email }).select('role isActive enrollmentStatus enrollmentApplication.homeCountry').lean() as { _id: unknown; role: string; isActive?: boolean; enrollmentStatus?: string; enrollmentApplication?: { homeCountry?: string } } | null
    if (!app.homeCountry && !existing?.enrollmentApplication?.homeCountry && dto.phoneCountry) app.homeCountry = dto.phoneCountry

    if (existing) {
      if (existing.role !== 'student') throw new AuthError('EMAIL_NOT_STUDENT', 'This email belongs to a staff account — please use another email.', 409)
      if (existing.isActive === false) throw new AuthError('ACCOUNT_DISABLED', 'This account is disabled. Please contact Delta support.', 403)
      /* What was entered replaces what was there, field by field; anything left blank is kept. */
      const set: Record<string, unknown> = { name: dto.name.trim(), isVerified: true, signupType: 'full' }
      for (const [k, v] of Object.entries(app)) if (v !== undefined && v !== null && v !== '') set[`enrollmentApplication.${k}`] = v
      if (photoUrl) set['avatarUrl'] = photoUrl
      const reopened = existing.enrollmentStatus === 'rejected' || existing.enrollmentStatus === 'cancelled'
      if (reopened) set['enrollmentStatus'] = 'pending'
      /* Sign-up is the full registration form, so a guest-checkout account that signs up has done it. */
      await UserModel.updateOne({ _id: existing._id }, {
        $set: set,
        $unset: { registrationDue: '', ...(reopened ? { rejectionReason: '', enrollmentCancellationReason: '' } : {}) },
      })
      const user = await this.userRepo.findById(String(existing._id))
      if (!user) throw new AuthError('NOT_FOUND', 'Account not found', 404)
      if (reopened) void this.#notifyAllAdmins(user.name, user.email).catch(err => logger.warn({ err }, 'admin notification failed'))
      const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience)
      logger.info({ userId: user.id, reopened }, 'Sign-up with a verified code: existing account updated')
      return { user: toSafeUser(user), tokens }
    }

    /* No account on this email and a Forex programme picked: sign-up does not create one (the code proved
       the address, so saying so tells only its owner). Other programmes still sign up as before. */
    if (wantsForex(app.programs)) throw new AuthError('NO_ACCOUNT', NO_ACCOUNT_MESSAGE, 404)

    const orgSlug = dto.organizationSlug ?? (app.homeCountry === 'India' ? 'bangalore' : 'dubai')
    const orgDoc = await OrganizationModel.findOne({ slug: orgSlug }).select('_id').lean()
    const created = await this.userRepo.createUser({
      name:                  dto.name.trim(),
      email,
      role:                  'student',
      enrollmentStatus:      'pending',
      categories:            [],
      enrollmentApplication: app,
      signupType:            dto.signupType ?? 'full',
      organizationId:        orgDoc?._id as any,
      ...(photoUrl ? { avatarUrl: photoUrl } : {}),
    })
    /* The code proved the address — no separate verification email. */
    await UserModel.updateOne({ _id: created.id }, { $set: { isVerified: true } })
    void this.#notifyAllAdmins(created.name, created.email).catch(err => logger.warn({ err, userId: created.id }, 'admin notification failed'))
    const user = (await this.userRepo.findById(created.id)) ?? created
    const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience)
    logger.info({ userId: user.id }, 'User registered with a verified email code')
    return { user: toSafeUser(user), tokens }
  }

  /* ── Login ───────────────────────────────────────── */
  async login(
    dto: LoginDto,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<{ user: SafeUser; tokens: TokenPair } | TwoFactorPending> {
    /* 1. Find user (includes passwordHash via select:+passwordHash) */
    const user = await this.userRepo.findByEmail(dto.email)
    if (!user) {
      /* Burn the same bcrypt cost as a real comparison before rejecting. */
      await comparePassword(dto.password, DUMMY_PASSWORD_HASH)
      throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401)
    }
    if (!user.isActive) {
      /* Same cost as the not-found path, so a blocked account can't be told
         apart from an unregistered one by response time either. */
      await comparePassword(dto.password, DUMMY_PASSWORD_HASH)
      throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401)
    }

    /* 2. Account-level lockout */
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000)
      throw new AuthError(
        'ACCOUNT_LOCKED',
        `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`,
        423,
      )
    }

    /* 3. An account that has no password yet.

       This used to answer "This account uses social login. Please sign in with
       Google." Both halves were wrong. There is no Google sign-in — no
       /auth/google route, no callback, and findByProvider() is never called
       from anywhere — so it pointed at a door that does not exist. And these
       are not social accounts: the two paths that create a user without a
       password are the bulk student import and external-purchase provisioning,
       neither of which involves a provider. Such a student is told to do the
       one thing that cannot work, and never told the thing that can.

       Forgot-password DOES work for them: it issues a reset token for any
       active account regardless of whether a hash exists, and resetPassword()
       simply writes one. So that is what the message names. */
    if (!user.passwordHash) {
      throw new AuthError(
        'NO_PASSWORD_SET',
        'This account does not have a password yet. Use "Forgot password?" below and ' +
        'we will email you a link to set one.',
        400,
      )
    }

    /* 4. Verify password */
    const valid = await comparePassword(dto.password, user.passwordHash)
    if (!valid) {
      const { lockedUntil } = await this.userRepo.incrementFailedLogin(user.id)
      if (lockedUntil) {
        throw new AuthError(
          'ACCOUNT_LOCKED',
          'Too many failed attempts. Account locked for 15 minutes.',
          423,
        )
      }
      throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401)
    }

    /* 5. Second factor — only for accounts that actually enabled it.
       The password step is not a session yet: hand back a challenge and
       leave lastLoginAt / the failed-attempt counter untouched until the
       code is verified. Accounts without 2FA fall straight through, so
       their response is byte-for-byte what it always was. */
    if (user.twoFactorEnabled) {
      const challengeToken = await this.#issueTwoFactorChallenge(user.id)
      logger.info({ userId: user.id }, 'password verified — awaiting 2FA code')
      return { twoFactorRequired: true, challengeToken }
    }

    /* 6. Successful login — reset counter + stamp time */
    void this.userRepo.touchLastLogin(user.id)

    /* 7. Issue tokens */
    const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience, dto.remember)

    logger.info({ userId: user.id }, 'User logged in')
    return { user: toSafeUser(user), tokens }
  }

  /* ── Login step 2 — verify the TOTP code ───────────
       Redeems a challenge from login() and, only then,
       issues the real pair. */
  async loginTwoFactor(
    challengeToken: string,
    code: string,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<{ user: SafeUser; tokens: TokenPair }> {
    /* 1. Verify the challenge itself — signature, expiry, type */
    let payload: JWTPayload
    try {
      ({ payload } = await jwtVerify(challengeToken, twoFactorKey, { algorithms: ['HS256'] }))
    } catch {
      throw new AuthError('INVALID_2FA_CHALLENGE', 'This sign-in request has expired. Please sign in again.', 401)
    }
    if (payload['type'] !== TWO_FACTOR_TYPE || !payload.sub || !payload.jti) {
      throw new AuthError('INVALID_2FA_CHALLENGE', 'This sign-in request is not valid. Please sign in again.', 401)
    }

    /* 2. Burn one attempt — caps guessing per challenge and rejects a
       handle that was already redeemed. */
    this.#claimTwoFactorAttempt(payload.jti, payload.exp)

    /* 3. Re-check the account — it may have been blocked, locked or had
       2FA turned off in the minutes since the password step. */
    const user = await this.userRepo.findById(payload.sub)
    if (!user || !user.isActive) {
      throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401)
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000)
      throw new AuthError(
        'ACCOUNT_LOCKED',
        `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`,
        423,
      )
    }
    if (!user.twoFactorEnabled) {
      throw new AuthError(
        'INVALID_2FA_CHALLENGE',
        'Two-factor authentication is no longer enabled on this account. Please sign in again.',
        401,
      )
    }

    /* 4. Verify the code — the secret never leaves TotpService */
    const ok = await this.totpService.verifyLoginCode(user.id, code)
    if (!ok) {
      /* Feed the same lockout counter a wrong password feeds, so guessing
         survives neither a fresh challenge nor a process restart. */
      const { lockedUntil } = await this.userRepo.incrementFailedLogin(user.id)
      if (lockedUntil) {
        throw new AuthError(
          'ACCOUNT_LOCKED',
          'Too many failed attempts. Account locked for 15 minutes.',
          423,
        )
      }
      throw new AuthError('INVALID_2FA_CODE', 'Verification code is incorrect or expired.', 401)
    }

    /* 5. Challenge redeemed — single use */
    this.#consumeTwoFactorChallenge(payload.jti)

    /* 6. Successful login — reset counter + stamp time */
    void this.userRepo.touchLastLogin(user.id)

    /* 7. Issue tokens */
    const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience)

    logger.info({ userId: user.id }, 'User logged in (2FA verified)')
    return { user: toSafeUser(user), tokens }
  }

  /* ── Refresh ─────────────────────────────────────── */
  async refresh(
    rawRefreshToken: string,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<TokenPair> {
    /* 1. Verify JWT */
    let payload
    try {
      payload = await verifyRefreshToken(rawRefreshToken, audience)
    } catch {
      throw new AuthError('INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.', 401)
    }

    /* 2. Look up the token in DB and reason about its state.
       - Not found at all              → invalid / unknown token, 401
       - Found, revoked by 'rotation'  → possible reuse attack OR a benign
                                          race between concurrent refresh
                                          calls (e.g. two browser tabs both
                                          refreshing near the same 15-min
                                          expiry). Only escalate to a full
                                          session wipe once the rotation is
                                          older than a short grace window —
                                          within the window we hand back the
                                          pair that rotation already issued,
                                          so no second session is created.
       - Found, revoked any other way  → device was kicked legitimately, 401
       - Found, not revoked            → all good, rotate */
    const tokenHash = this.#hashToken(rawRefreshToken)
    const stored    = await this.tokenRepo.findByHash(tokenHash)

    if (!stored) {
      throw new AuthError('INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.', 401)
    }
    if (stored.isRevoked) {
      /* A retired successor (see the lost-answer recovery below) was never
         delivered to anyone legitimate: whoever presents it intercepted it,
         or is the real client exposing a thief who recovered first. */
      if (stored.revokedReason === 'retired') {
        await this.tokenRepo.revokeAllForUser(payload.sub!, 'security')
        logger.warn({ userId: payload.sub }, 'Retired refresh token presented — all sessions revoked')
        throw new AuthError('TOKEN_REUSE', 'Security alert: session invalidated.', 401)
      }
      if (stored.revokedReason === 'rotation') {
        const rotatedAgoMs = Date.now() - stored.updatedAt.getTime()
        if (rotatedAgoMs > ROTATION_RACE_GRACE_MS) {
          /* A LOST ANSWER, not a replay: the rotation happened but its reply
             never reached the client (a phone in a lift, a 15-s timeout on a
             slow network, the app killed mid-request), so the client still
             holds this token and its successor has never been used. Retire
             that unused successor — atomically, so two recoveries cannot
             both mint — and issue a fresh pair. Once the successor HAS been
             used (rotated itself), this is a real reuse and falls through to
             the full wipe below, as before. */
          if (rotatedAgoMs <= LOST_ANSWER_RECOVERY_MS && stored.replacedBy) {
            if (await this.tokenRepo.retireIfActive(stored.replacedBy)) {
              const pending = this.#rotateTokens(payload.sub!, meta, audience)
              /* Published like any rotation, so a twin request recovering
                 the same lost answer at the same moment gets this pair. */
              this.#rememberRotation(tokenHash, pending)
              const fresh = await pending
              await this.tokenRepo.linkSuccessor(tokenHash, this.#hashToken(fresh.refresh_token))
              logger.info({ userId: payload.sub, rotatedAgoMs }, 'Refresh answer was lost — unused successor retired, fresh pair issued')
              return fresh
            }
            const twin = await this.#awaitRotationSuccessor(tokenHash)
            if (twin) return twin
          }
          await this.tokenRepo.revokeAllForUser(payload.sub!, 'security')
          logger.warn({ userId: payload.sub }, 'Refresh token reuse detected — all sessions revoked')
          throw new AuthError('TOKEN_REUSE', 'Security alert: session invalidated.', 401)
        }
        const successor = await this.#awaitRotationSuccessor(tokenHash)
        if (successor) {
          logger.debug({ userId: payload.sub }, 'Concurrent refresh race — replaying the pair that rotation already issued')
          return successor
        }
        /* Another instance performed that rotation, so its pair is not
           reachable from here (the map is per-process). Still a benign race —
           issue a fresh pair rather than signing a legitimate racer out. */
        logger.debug({ userId: payload.sub }, 'Concurrent refresh race — successor held by another instance, issuing a fresh pair')
        return this.#rotateTokens(payload.sub!, meta, audience)
      }
      /* User-revoked / logged-out / security-revoked — just reject this device. */
      throw new AuthError('INVALID_REFRESH_TOKEN', 'This session has been signed out.', 401)
    }
    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new AuthError('INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.', 401)
    }

    /* 3. Atomically claim this token for rotation. If another concurrent
       request already claimed it between our read above and now, treat
       this one as the losing side of the race too (see block above) —
       hand back the pair that request is issuing rather than minting a
       second session. */
    const claimed = await this.tokenRepo.claimForRotation(tokenHash)
    if (!claimed) {
      const successor = await this.#awaitRotationSuccessor(tokenHash)
      if (successor) {
        logger.debug({ userId: payload.sub }, 'Concurrent refresh race — replaying the pair that rotation already issued')
        return successor
      }
      /* Re-read before falling back: only a concurrent *rotation* is a benign
         race. A logout / logout-all / password change that landed in the same
         moment must still reject, or it could be outrun by a refresh. */
      const current = await this.tokenRepo.findByHash(tokenHash)
      if (current?.revokedReason !== 'rotation') {
        throw new AuthError('INVALID_REFRESH_TOKEN', 'This session has been signed out.', 401)
      }
      logger.debug({ userId: payload.sub }, 'Concurrent refresh race — successor held by another instance, issuing a fresh pair')
      return this.#rotateTokens(payload.sub!, meta, audience)
    }

    /* 4. Issue the new pair, publishing the in-flight work under the old
       token's hash first so a concurrent presentation of the same token
       is answered with this very pair. */
    const pending = this.#rotateTokens(payload.sub!, meta, audience)
    this.#rememberRotation(tokenHash, pending)
    const tokens = await pending
    await this.tokenRepo.linkSuccessor(tokenHash, this.#hashToken(tokens.refresh_token))
    logger.debug({ userId: payload.sub }, 'Tokens rotated')
    return tokens
  }

  /* ── Logout ──────────────────────────────────────── */
  async logout(rawRefreshToken: string): Promise<void> {
    await this.tokenRepo.revokeToken(this.#hashToken(rawRefreshToken), 'logout')
  }

  /* ── Logout all devices ──────────────────────────── */
  async logoutAll(userId: string): Promise<void> {
    await this.tokenRepo.revokeAllForUser(userId, 'logout')
    logger.info({ userId }, 'All sessions revoked')
  }

  /* ── End whatever session this browser was already holding ──
       Arriving from the portal replaces who this browser is, so the session it
       replaces should stop being a session rather than merely stop being
       reachable. Clearing the cookie only takes it out of reach of the person
       at the keyboard; anyone holding a copy of that refresh token keeps a
       working session until it expires on its own.

       Only the tokens this request actually arrived with, never every session
       the account has. Signing in through the portal on an office machine is
       not a reason to end somebody's session on their phone — the thing being
       displaced is this browser, and that is all that should be. */
  async displacePriorSessions(rawRefreshTokens: (string | undefined)[]): Promise<number> {
    let revoked = 0
    for (const raw of rawRefreshTokens) {
      if (!raw) continue
      try {
        await this.tokenRepo.revokeToken(this.#hashToken(raw), 'logout')
        revoked += 1
      } catch {
        /* A stale, forged or already-revoked cookie is not a session, and
           failing to end one that was never live must not stop the sign-in
           that is replacing it. */
      }
    }
    return revoked
  }

  /* ── List active sessions for the current user ─────
       Marks the session matching the supplied refresh token
       as `isCurrent: true` so the UI can label it. */
  async listSessions(userId: string, currentRefreshToken?: string) {
    const sessions = await this.tokenRepo.listActiveForUser(userId)
    const currentHash = currentRefreshToken ? this.#hashToken(currentRefreshToken) : null
    return sessions.map(s => ({
      id:         s.id,
      userAgent:  s.userAgent,
      ip:         s.ip,
      lastUsedAt: s.lastUsedAt,
      createdAt:  s.createdAt,
      expiresAt:  s.expiresAt,
      isCurrent:  currentHash !== null && s.tokenHash === currentHash,
    }))
  }

  /* ── Deactivate account (soft) ───────────────────────
       Sets isActive=false and revokes every session. The
       user record stays so an admin can reactivate. */
  async deactivateAccount(userId: string, currentPassword: string): Promise<void> {
    const user = await this.userRepo.findById(userId)
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }
    /* Re-auth: even logged in, require the current password */
    await this.#verifyCurrentPassword(userId, currentPassword)

    await this.userRepo.updateById(userId, { isActive: false })
    await this.tokenRepo.revokeAllForUser(userId, 'security')
    logger.info({ userId }, 'account deactivated')
  }

  /* ── Hard-delete account (GDPR) ───────────────────────
       Removes the user document, refresh tokens, auth
       tokens, and best-effort cascades to user-owned
       data. Enrollment + lesson progress are kept but
       repointed (orphaned) for analytics integrity —
       PII has been removed. */
  /* ── Account deletion: emailed confirmation code ───
       The re-auth for an account WITHOUT a password — a student who signs in
       by email code or link. Store rules (Apple 5.1.1(v)) need every account
       to be deletable in the app, and "confirm your password" is impossible
       for them. Same shape as the sign-in code: 6 digits, hashed and bound to
       the user, single use, 10 minutes, only the latest valid. */
  async requestAccountDeleteCode(userId: string): Promise<{ devCode?: string }> {
    const user = await this.userRepo.findById(userId)
    if (!user || !user.isActive) throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    await this.authTokenRepo.invalidateForUser(userId, 'account-delete')
    const code      = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const tokenHash = this.#hashToken(`${userId}:${code}`)
    await this.authTokenRepo.create_({ userId, tokenHash, purpose: 'account-delete', expiresAt: new Date(Date.now() + 10 * 60 * 1000) })
    await sendAccountDeleteCode(user.email, user.name, code)
    logger.info({ userId }, 'account-delete code sent')
    const echo = process.env.NODE_ENV !== 'production' && process.env.OTP_DEV_ECHO === '1'
    return echo ? { devCode: code } : {}
  }

  /* Re-auth: the current password, OR the emailed code above. An account
     that has a password may use either — the code proves control of the
     mailbox, which is what a password reset proves too. */
  async deleteAccount(userId: string, proof: { password?: string; code?: string }): Promise<void> {
    const user = await this.userRepo.findById(userId)
    if (!user) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }
    if (proof.code) {
      const claimed = await this.authTokenRepo.claim(this.#hashToken(`${userId}:${proof.code.trim()}`), 'account-delete')
      if (!claimed) throw new AuthError('INVALID_OTP', 'That code is invalid or has expired. Request a new one.', 400)
    } else {
      await this.#verifyCurrentPassword(userId, proof.password ?? '')
    }

    /* Cascade the user-attached personal records first. Shared with the ADMIN
       delete path, which used to do none of this and left every enrolment
       behind — see services/userCascade.ts. Imported lazily to avoid a
       circular import at module load. */
    const { cascadeUserDeletion } = await import('@/services/userCascade.ts')
    await Promise.all([
      this.tokenRepo.revokeAllForUser(userId, 'security'),
      cascadeUserDeletion(userId),
    ])
    await this.userRepo.hardDelete(userId)
    logger.info({ userId }, 'account hard-deleted')
  }

  /* Internal: verify the supplied current password matches.
     Used as a re-auth gate before destructive actions. */
  async #verifyCurrentPassword(userId: string, password: string): Promise<void> {
    /* findById doesn't return passwordHash (select:false); pull via email. */
    const user = await this.userRepo.findById(userId)
    if (!user) throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    const withHash = await this.userRepo.findByEmail(user.email)
    if (!withHash || !withHash.passwordHash) {
      throw new AuthError('PASSWORD_REQUIRED', 'Password confirmation is required.', 400)
    }
    const ok = await comparePassword(password, withHash.passwordHash)
    if (!ok) throw new AuthError('INVALID_PASSWORD', 'Password did not match.', 401)
  }

  /* ── Revoke a specific session (user action) ─────── */
  async revokeSession(userId: string, sessionId: string, currentRefreshToken?: string): Promise<{ revokedCurrent: boolean }> {
    if (!/^[a-fA-F0-9]{24}$/.test(sessionId)) {
      throw new AuthError('INVALID_SESSION_ID', 'Invalid session id', 400)
    }
    const session = await this.tokenRepo.findOwn(sessionId, userId)
    if (!session) {
      throw new AuthError('SESSION_NOT_FOUND', 'Session not found.', 404)
    }
    await this.tokenRepo.revokeById(sessionId, 'user')
    const currentHash = currentRefreshToken ? this.#hashToken(currentRefreshToken) : null
    const revokedCurrent = currentHash !== null && session.tokenHash === currentHash
    logger.info({ userId, sessionId, revokedCurrent }, 'session revoked by user')
    return { revokedCurrent }
  }

  /* ── Get authenticated user ──────────────────────── */
  async getMe(userId: string): Promise<SafeUser> {
    const user = await this.userRepo.findById(userId)
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }
    return toSafeUser(user)
  }

  /* ── Update own profile (whitelisted fields) ─────── */
  async updateMe(
    userId: string,
    input: Partial<{
      name:       string
      headline:   string
      bio:        string
      avatarUrl:  string
      websiteUrl: string
    }>,
  ): Promise<SafeUser> {
    const data: Record<string, unknown> = {}
    if (input.name       !== undefined) data['name']       = input.name.trim()
    if (input.headline   !== undefined) data['headline']   = input.headline
    if (input.bio        !== undefined) data['bio']        = input.bio
    if (input.avatarUrl  !== undefined) data['avatarUrl']  = input.avatarUrl
    if (input.websiteUrl !== undefined) data['websiteUrl'] = input.websiteUrl

    const updated = await this.userRepo.updateById(userId, data)
    if (!updated) throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    return toSafeUser(updated)
  }

  /* ── Update enrollment document URLs after upload ── */
  async updateEnrollmentDocs(
    userId: string,
    input: { passportUrl?: string; idDocUrl?: string; photoUrl?: string; idType?: string },
  ): Promise<SafeUser> {
    const { UserModel } = await import('@/models/schema.ts')
    const update: Record<string, unknown> = {}
    if (input.passportUrl !== undefined) update['enrollmentApplication.passportUrl'] = input.passportUrl
    if (input.idDocUrl    !== undefined) update['enrollmentApplication.idDocUrl']    = input.idDocUrl
    if (input.photoUrl    !== undefined) update['enrollmentApplication.photoUrl']    = input.photoUrl
    if (input.idType      !== undefined) update['enrollmentApplication.idType']      = input.idType
    if (!Object.keys(update).length) throw new AuthError('VALIDATION_ERROR', 'Send a photo or an ID document.', 400)
    /* The photo doubles as the avatar, as the sign-up form has it — only where there is none yet. */
    const before = await UserModel.findById(userId).select('avatarUrl isActive').lean()
    if (!before || before.isActive === false) throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    if (input.photoUrl && !before.avatarUrl) update['avatarUrl'] = input.photoUrl
    const updated = await UserModel.findByIdAndUpdate(userId, { $set: update }, { new: true }).exec()
    if (!updated) throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    return toSafeUser(updated)
  }

  /* ── Complete full registration (express → full) ─── */
  async completeRegistration(
    userId: string,
    input: Record<string, unknown>,
  ): Promise<SafeUser> {
    const { UserModel } = await import('@/models/schema.ts')

    const user = await UserModel.findById(userId)
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }

    const appFields = [
      'phone', 'emergencyContact', 'gender', 'dateOfBirth', 'nationality', 'homeCountry',
      'occupation', 'idType', 'idNumber', 'emiratesId', 'countryAttendance', 'villa', 'city',
      'addressCountry', 'passportUrl', 'idDocUrl', 'photoUrl', 'experienceLevel',
      'preferredStartDate', 'hearAboutUs', 'referralName', 'programs', 'paymentMethod',
    ]

    const $set: Record<string, unknown> = {
      fullRegistrationSubmittedAt: new Date(),
      signupType: 'full',
    }

    /* If user was previously rejected, reset to pending so admin queue picks them up */
    if (user.enrollmentStatus === 'rejected' || user.enrollmentStatus === 'cancelled') {
      $set['enrollmentStatus'] = 'pending'
    }

    for (const field of appFields) {
      if (input[field] !== undefined) $set[`enrollmentApplication.${field}`] = input[field]
    }

    /* organizationId is intentionally left untouched here — it was already
       fixed at signup (explicit selection, or the homeCountry fallback for
       one-shot full registrations) and must not silently change just because
       the student is filling in the rest of their profile. */

    if (input['avatarUrl'] !== undefined && input['avatarUrl'] !== '') {
      $set['avatarUrl'] = input['avatarUrl']
    }

    /* A guest-checkout account's outstanding registration is now done (guestCheckout.service). */
    const updated = await UserModel.findByIdAndUpdate(userId, { $set, $unset: { registrationDue: '' } }, { new: true }).exec()
    if (!updated) throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)

    /* If the user already has a paid order, auto-approve immediately (approved by payment).
       This handles the express-account flow: pay → register → auto-approved. */
    const { OrderModel, CourseModel } = await import('@/models/schema.ts')
    const paidOrder = await OrderModel.findOne({ userId, status: 'paid' }).lean()
    if (paidOrder) {
      const course    = await CourseModel.findById((paidOrder as any).courseId).select('program').lean()
      const newCat    = (course as any)?.program as string | undefined
      const existing: string[] = (updated as any).categories ?? ((updated as any).category ? [(updated as any).category] : [])
      const merged    = newCat ? [...new Set([...existing, newCat])] : existing
      await UserModel.findByIdAndUpdate(userId, {
        $set: {
          enrollmentStatus: 'approved',
          approvedByEmail:  'payment@system',
          approvedByName:   'Paid Enrollment',
          approvedByRole:   'system',
          approvedAt:       new Date(),
          ...(merged.length > 0 && { categories: merged, category: merged[0] }),
        },
        $unset: { rejectionReason: '', enrollmentCancellationReason: '' },
      })
      const approved = await UserModel.findById(userId).exec()
      if (approved) {
        logger.info({ userId }, '✅ Express user auto-approved after completing registration with existing paid order')
        return toSafeUser(approved)
      }
    }

    logger.info({ userId }, 'express user completed full registration')
    return toSafeUser(updated)
  }

  /* ── Change password (authenticated) ──────────────
       Returns a fresh pair for the calling device: every
       pre-existing session is revoked, so the caller needs
       new cookies to stay signed in here. */
  /* ─── Changing the address on an account ─────────────────────────────────
     Three steps, and the split is the whole design.

     An email change is the classic path from a stolen SESSION to a stolen
     ACCOUNT: move the address, then use forgot-password against it, and the
     real owner finds out when they can no longer sign in. So:

       · the current password is required — a borrowed cookie is not enough,
         and this is the same bar changePassword() already sets;
       · the new address is parked in `pendingEmail` and proven by a link sent
         to it, because being able to read mail there is the only thing that
         demonstrates it belongs to you. A typo therefore costs nothing: the
         old address keeps working and the request simply expires;
       · the old address is told immediately, while it is still the live one —
         that is the owner's only chance to react in time.

     One hour, not the 24 the signup verification uses. This link moves an
     existing account rather than activating a new one, so the window in which
     a leaked link is useful should be as short as is still practical. */
  async requestEmailChange(
    userId: string,
    newEmailRaw: string,
    currentPassword: string,
  ): Promise<{ pendingEmail: string }> {
    const { UserModel } = await import('@/models/schema.ts')

    const user = await UserModel.findById(userId).select('+passwordHash').exec()
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }
    if (!user.passwordHash) {
      throw new AuthError(
        'NO_PASSWORD_SET',
        'This account does not have a password yet, so there is nothing to confirm with. ' +
        'Use "Forgot password?" to set one first.',
        400,
      )
    }
    if (!(await comparePassword(currentPassword, user.passwordHash))) {
      throw new AuthError('WRONG_PASSWORD', 'Current password is incorrect.', 401)
    }

    const newEmail = newEmailRaw.trim().toLowerCase()
    if (newEmail === user.email.toLowerCase()) {
      throw new AuthError('SAME_EMAIL', 'That is already the address on your account.', 400)
    }

    /* Told plainly, rather than hidden behind a generic success.
       The caller is already signed in as this account, so the only thing a
       vague answer protects is whether OTHER addresses are registered — and it
       costs the student the one fact they need to fix their own mistake. The
       route rate-limits this endpoint, which is what actually bounds probing. */
    const taken = await UserModel.findOne({ email: newEmail }).select('_id').lean()
    if (taken) {
      throw new AuthError('EMAIL_TAKEN', 'That address is already used by another account.', 409)
    }

    user.pendingEmail = newEmail
    await user.save()

    const { raw } = await this.#issueAuthToken(userId, 'change-email', 60 * 60 * 1000)
    const url = `${env.CLIENT_URL}/confirm-email?token=${raw}`

    const { sendEmailChangeConfirm, sendEmailChangeNotice } =
      await import('@/services/email.service.ts')

    /* The confirmation is awaited: if it cannot be sent there is nothing for
       the student to click, and they should be told now rather than left
       waiting for a mail that never comes. The warning to the old address is
       fire-and-forget — it must never be able to fail the request, because a
       student whose old mailbox is dead still has to be able to move off it. */
    await sendEmailChangeConfirm(newEmail, user.name, url)
    void sendEmailChangeNotice(user.email, user.name, newEmail).catch(err =>
      logger.warn({ err, userId }, 'could not warn the old address about an email change'))

    return { pendingEmail: newEmail }
  }

  /** Drops an outstanding request. Any issued link stops working with it. */
  async cancelEmailChange(userId: string): Promise<void> {
    const { UserModel, AuthTokenModel } = await import('@/models/schema.ts')
    await UserModel.updateOne({ _id: userId }, { $unset: { pendingEmail: '' } })
    await AuthTokenModel.deleteMany({ userId, purpose: 'change-email' })
  }

  async confirmEmailChange(rawToken: string): Promise<{ email: string }> {
    const { UserModel } = await import('@/models/schema.ts')

    const tokenHash = this.#hashToken(rawToken)
    const claimed   = await this.authTokenRepo.claim(tokenHash, 'change-email')
    if (!claimed) {
      throw new AuthError('INVALID_TOKEN', 'That link is invalid or has expired.', 400)
    }

    const user = await UserModel.findById(claimed.userId).exec()
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }

    /* The request may have been cancelled, or superseded by a later one that
       parked a different address. The token is single-use and already spent,
       so there is nothing to roll back — just refuse. */
    const pending = user.pendingEmail
    if (!pending) {
      throw new AuthError('NO_PENDING_CHANGE', 'There is no email change waiting to be confirmed.', 400)
    }

    /* Checked AGAIN, because the gap between asking and confirming is up to an
       hour and somebody else can register the address inside it. The unique
       index is still the final arbiter below — this only turns the common case
       into a sentence a person can act on rather than a duplicate-key error. */
    const taken = await UserModel.findOne({ email: pending, _id: { $ne: user._id } }).select('_id').lean()
    if (taken) {
      user.pendingEmail = undefined
      await user.save()
      throw new AuthError('EMAIL_TAKEN', 'That address was registered by someone else while you were confirming.', 409)
    }

    user.email        = pending
    user.pendingEmail = undefined
    /* Confirmed by construction: the link was delivered to this address and
       came back. An account that was never verified becomes verified here. */
    user.isVerified   = true

    try {
      await user.save()
    } catch (err) {
      if (typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000) {
        throw new AuthError('EMAIL_TAKEN', 'That address was registered by someone else while you were confirming.', 409)
      }
      throw err
    }

    return { email: user.email }
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<TokenPair> {
    /* Must opt-in to passwordHash (select: false on schema) */
    const { UserModel } = await import('@/models/schema.ts')
    const user = await UserModel.findById(userId).select('+passwordHash').exec()
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }
    if (!user.passwordHash) {
      throw new AuthError(
        'NO_PASSWORD_SET',
        'This account does not have a password yet. Use "Forgot password?" to set one.',
        400,
      )
    }
    const valid = await comparePassword(currentPassword, user.passwordHash)
    if (!valid) {
      throw new AuthError('WRONG_PASSWORD', 'Current password is incorrect.', 401)
    }
    const newHash = await hashPassword(newPassword)
    await this.userRepo.updatePasswordHash(userId, newHash)
    /* Revoke every live session so a stolen refresh token dies with the
       old password, then re-issue for the device that made the change. */
    await this.tokenRepo.revokeAllForUser(userId, 'security')
    const tokens = await this.#issueTokens(user.id, user.email, user.role, meta, audience)
    logger.info({ userId }, 'password changed — all sessions revoked')
    return tokens
  }

  /* ── Forgot password ────────────────────────────── */
  /* ── Passwordless login — request an email code ────
       Always returns void without signalling whether the address exists, so
       this cannot be used to enumerate accounts. A 6-digit code is stored
       hashed and bound to the user; only the latest is valid. */
  async requestLoginOtp(email: string): Promise<{ devCode?: string }> {
    /* Says so when there is no account, or a disabled one, instead of
       pretending a code went out (the user, 2026-10-29: the page moved on to
       "enter your code" for an email that would never get one). This tells a
       visitor whether an email has an account — accepted; the route is rate
       limited, and password login still answers "Invalid email or password". */
    const user = await this.userRepo.findByEmailForSignIn(email)
    if (!user) {
      throw new AuthError('ACCOUNT_NOT_FOUND', 'No account found with this email. Check the spelling, or create an account.', 404)
    }
    if (!user.isActive) {
      throw new AuthError('ACCOUNT_DISABLED', 'This account is disabled. Please contact Delta support.', 403)
    }
    const code = await this.#issueLoginOtp(user.id)
    await sendLoginCode(user.email, user.name, code)
    logger.info({ userId: user.id }, 'login OTP sent')
    /* Local convenience only: return the code so the flow can be exercised
       without a mailbox. Two gates — never production, and opt-in per env. */
    const echo = process.env.NODE_ENV !== 'production' && process.env.OTP_DEV_ECHO === '1'
    return echo ? { devCode: code } : {}
  }

  /* ── Passwordless login — verify the code ──────────
       Same session-issuing outcome as password login. The code is single-use
       and expires in 10 minutes (claim() enforces both atomically). */
  async verifyLoginOtp(
    email: string,
    code: string,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<{ user: ReturnType<typeof toSafeUser>; tokens: TokenPair }> {
    const invalid = () => new AuthError('INVALID_OTP', 'That code is invalid or has expired. Request a new one.', 400)

    const user = await this.userRepo.findByEmailForSignIn(email)
    if (!user || !user.isActive) throw invalid()

    const tokenHash = this.#hashToken(`${user.id}:${code.trim()}`)
    const claimed   = await this.authTokenRepo.claim(tokenHash, 'otp-login')
    if (!claimed) throw invalid()

    void this.userRepo.touchLastLogin(user.id)
    const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience)
    logger.info({ userId: user.id }, 'User logged in via OTP')
    return { user: toSafeUser(user), tokens }
  }

  /* ── Invitation: email a one-click login link ──────
       Creates a passwordless account if none exists (name derived from the
       email when not given), issues a single-use link, and emails it. The
       link lands on the client's /auth/continue page, which signs the user in
       and forwards to `next` (e.g. the English course interface). */
  async inviteToCourse(
    email: string,
    opts: { next?: string; name?: string; courseName?: string } = {},
  ): Promise<{ link: string; created: boolean }> {
    const normalized = email.toLowerCase().trim()
    let user = await this.userRepo.findOne({ email: normalized })
    let created = false
    if (!user) {
      const { UserModel } = await import('@/models/schema.ts')
      user = await UserModel.create({
        name: opts.name?.trim() || normalized.split('@')[0],
        email: normalized,
        role: 'student',
      })
      created = true
    }
    if (!user.isActive) throw new AuthError('ACCOUNT_DISABLED', 'This account is disabled.', 403)

    const raw  = await this.#issueLoginLink(user.id)
    const next = opts.next && opts.next.startsWith('/') ? opts.next : '/class-bookings'
    const link = `${env.CLIENT_URL}/continue?token=${raw}&next=${encodeURIComponent(next)}`
    await sendCourseInvite(user.email, user.name, link, opts.courseName ?? 'Delta AI Academy')
    logger.info({ userId: user.id, created }, 'course invite / login link sent')
    return { link, created }
  }

  /* A sales CRM's verified client, whose account was just made (clientSignup.service.ts): their welcome, with a
     one-click sign-in link. */
  async welcomeVerifiedClient(user: { id: string; email: string; name: string }): Promise<void> {
    const raw = await this.#issueLoginLink(user.id)
    await sendVerifiedClientWelcome(user.email, user.name, `${env.CLIENT_URL}/continue?token=${raw}&next=${encodeURIComponent('/courses')}`)
  }

  /* ── Redeem a one-click login link → session ───────
       Single-use and time-limited (claim() enforces both). Same session
       outcome as a password login. */
  async redeemLoginLink(
    rawToken: string,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<{ user: ReturnType<typeof toSafeUser>; tokens: TokenPair }> {
    const invalid = () => new AuthError('INVALID_LOGIN_LINK', 'This sign-in link is invalid, used, or expired. Sign in with your email instead.', 400)
    const tokenHash = this.#hashToken(rawToken)
    const claimed   = await this.authTokenRepo.claim(tokenHash, 'login-link')
    if (!claimed) throw invalid()

    const user = await this.userRepo.findById(claimed.userId.toString())
    if (!user || !user.isActive) throw invalid()

    void this.userRepo.touchLastLogin(user.id)
    const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience)
    logger.info({ userId: user.id }, 'User logged in via login link')
    return { user: toSafeUser(user), tokens }
  }

  /* ── Redeem a sign-in link (/s/<code>) ──────────────
     services/signinLink.service.ts. Answers the page to open, and signs the
     student in when the browser has no session and the code has sign-ins
     left. Same shape as redeemJoinLink below. */
  async redeemSigninLink(
    rawCode: string,
    currentUserId: string | undefined,
    meta?: SessionMeta,
  ): Promise<{ next: string; user?: ReturnType<typeof toSafeUser>; tokens?: TokenPair }> {
    const { AuthTokenModel } = await import('@/models/schema.ts')
    const { hashSigninCode, safeNextPath } = await import('@/services/signinLink.service.ts')
    const expired = () => new AuthError('SIGNIN_LINK_EXPIRED',
      'This link has expired. Sign in with a code sent to your email instead.', 400)

    const doc = await AuthTokenModel.findOne({
      tokenHash: hashSigninCode(String(rawCode ?? '')), purpose: 'signin-link', expiresAt: { $gt: new Date() },
    }).lean() as { _id: unknown; userId: unknown; nextPath?: string; useCount?: number; maxUses?: number } | null
    if (!doc) throw expired()
    const owner = String(doc.userId), next = safeNextPath(doc.nextPath ?? '/my-bookings')
    const maxUses = doc.maxUses ?? LINK_MAX_SIGNINS     // an admin's login link: 1

    if (currentUserId) {
      if (currentUserId !== owner) {
        throw new AuthError('SIGNIN_LINK_OTHER_ACCOUNT', 'This link belongs to another student. Sign out first, or open your own link.', 403)
      }
      return { next }
    }
    const user = await this.userRepo.findById(owner)
    if (!user || !user.isActive) throw expired()
    /* Device gate BEFORE a use is spent — see redeemJoinLink. */
    if ((doc.useCount ?? 0) < maxUses) await this.#enforceDeviceForLogin(user.id, user.role, meta)

    const claimed = await AuthTokenModel.updateOne(
      { _id: doc._id, $or: [{ useCount: { $lt: maxUses } }, { useCount: { $exists: false } }] },
      { $inc: { useCount: 1 }, $set: { usedAt: new Date() } },
    )
    if (claimed.modifiedCount === 0) return { next }

    void this.userRepo.touchLastLogin(user.id)
    const tokens = await this.#issueTokens(user.id, user.email, user.role, meta, 'client')
    logger.info({ userId: user.id, next, maxUses }, 'Student signed in via sign-in link')
    return { next, user: toSafeUser(user), tokens }
  }

  /* ── Redeem a class join link (/j/<code>) ──────────
     services/joinLink.service.ts. Answers which class to open, and signs the
     student in when the browser has no session and the code has not signed
     anyone in yet. `currentUserId` is the browser's own session, if any.
       · unknown or past its 2 hours  → JOIN_LINK_EXPIRED
       · signed in as somebody else   → JOIN_LINK_OTHER_ACCOUNT
       · signed in as its student     → the class, nothing issued
       · no session, uses left        → the class, and a session (device-limited like every sign-in)
       · no session, all uses spent   → the class, nothing issued — the join call renews or asks to sign in */
  async redeemJoinLink(
    rawCode: string,
    currentUserId: string | undefined,
    meta?: SessionMeta,
  ): Promise<{ liveClassId: string; inApp: boolean; user?: ReturnType<typeof toSafeUser>; tokens?: TokenPair }> {
    const { AuthTokenModel, LiveClassModel } = await import('@/models/schema.ts')
    const { hashJoinCode } = await import('@/services/joinLink.service.ts')
    const expired = () => new AuthError('JOIN_LINK_EXPIRED',
      'This join link has expired. Sign in with a code sent to your email, then open the class from My Bookings.', 400)

    const doc = await AuthTokenModel.findOne({
      tokenHash: hashJoinCode(String(rawCode ?? '')), purpose: 'join-link', expiresAt: { $gt: new Date() },
    }).lean() as { _id: unknown; userId: unknown; liveClassId?: unknown; usedAt?: Date; useCount?: number } | null
    if (!doc?.liveClassId) throw expired()
    const owner = String(doc.userId), liveClassId = String(doc.liveClassId)
    /* An in-app class has no meeting link to hand over — the /j page sends
       the student to its watch page instead, which records their join. */
    const cls = await LiveClassModel.findById(liveClassId).select('type').lean() as { type?: string } | null
    const inApp = cls?.type === 'internal'

    if (currentUserId) {
      if (currentUserId !== owner) {
        throw new AuthError('JOIN_LINK_OTHER_ACCOUNT',
          'This join link belongs to another student. Sign out first, or open your own link.', 403)
      }
      return { liveClassId, inApp }
    }

    const user = await this.userRepo.findById(owner)
    if (!user || !user.isActive) throw expired()

    /* The device gate runs BEFORE a use is spent. It used to run after, so a
       student opening the link on a browser still waiting for an admin's
       device approval (every browser after the first, by default) spent a
       sign-in on the refusal — enough taps and the link was used up before
       the approval came, leaving a password many students do not have. Only
       when a use is left: a spent link issues nothing either way. */
    if ((doc.useCount ?? 0) < LINK_MAX_SIGNINS) await this.#enforceDeviceForLogin(user.id, user.role, meta)

    /* Claimed atomically, one use per sign-in, up to LINK_MAX_SIGNINS. */
    const claimed = await AuthTokenModel.updateOne(
      { _id: doc._id, $or: [{ useCount: { $lt: LINK_MAX_SIGNINS } }, { useCount: { $exists: false } }] },
      { $inc: { useCount: 1 }, $set: { usedAt: new Date() } },
    )
    if (claimed.modifiedCount === 0) return { liveClassId, inApp }

    void this.userRepo.touchLastLogin(user.id)
    const tokens = await this.#issueTokens(user.id, user.email, user.role, meta, 'client')
    logger.info({ userId: user.id, liveClassId }, 'Student signed in via class join link')
    return { liveClassId, inApp, user: toSafeUser(user), tokens }
  }

  /* ── A join link's way straight into the meeting (the user, 2026-10-09) ──
       Signing in and joining took more than 30 seconds, so the /j page is
       sending the student straight to the Google Meet code in their link —
       and tells this first, so the join is still recorded for attendance.
       The code names the student and the class; the ordinary join's checks
       (seat, enrolment, module, academy, account, the time window) run here
       too, so nothing is recorded that the Join button would have refused.
       Never an error the page has to handle: it has already left. */
  async recordJoinLinkFallback(rawCode: string): Promise<{ recorded: boolean }> {
    const { AuthTokenModel, UserModel } = await import('@/models/schema.ts')
    const { hashJoinCode } = await import('@/services/joinLink.service.ts')
    const { resolveMeetJoin } = await import('@/services/liveClassJoin.service.ts')
    const { meetingDisplayName } = await import('@/utils/meetingIdentity.ts')
    const doc = await AuthTokenModel.findOne({
      tokenHash: hashJoinCode(String(rawCode ?? '')), purpose: 'join-link', expiresAt: { $gt: new Date() },
    }).lean() as { userId: unknown; liveClassId?: unknown } | null
    if (!doc?.liveClassId) return { recorded: false }
    const me = await UserModel.findById(doc.userId)
      .select('name email role enrollmentStatus isActive organizationId').lean() as {
        _id: unknown; name?: string; email: string; role: string; enrollmentStatus?: string; isActive?: boolean; organizationId?: unknown
      } | null
    if (!me || me.isActive === false) return { recorded: false }
    try {
      await resolveMeetJoin(String(doc.liveClassId), {
        userId: String(me._id),
        name: meetingDisplayName({ name: me.name, email: me.email }, 'Student'),
        email: me.email,
        role: me.role,
        ...(me.organizationId ? { organizationId: String(me.organizationId) } : {}),
        ...(me.enrollmentStatus ? { enrollmentStatus: me.enrollmentStatus } : {}),
        isActive: true,
      })
      logger.info({ userId: String(me._id), liveClassId: String(doc.liveClassId) }, 'Join recorded from a join link that went straight to the meeting')
      return { recorded: true }
    } catch {
      return { recorded: false }
    }
  }

  /* ── Sign in somebody the Root portal vouches for ──
       The portal is the identity provider for this estate: a person signs in
       there once and opens each system from it. What arrives here is a
       single-use token this server cannot validate alone, so it asks the
       portal whether the token is good and who it belongs to.

       No account is ever created. The portal says who somebody is, not that
       they should exist here — and creating one on the strength of a token
       would turn a spoofed or compromised portal into an instant account with
       whatever address it named. An unknown email is refused, and somebody
       has to be given an account here deliberately first.

       Two-factor is not challenged, matching the login-link path above: the
       portal has already authenticated the person, and this is the same kind
       of handover. The account gates that do apply — deactivated, missing —
       apply exactly as they do everywhere else, because disabling somebody
       has to close every door and not merely the one with a password on it. */
  async ssoLogin(
    rawToken: string,
    meta?: SessionMeta,
    audience: TokenAudience = 'admin',
  ): Promise<{ user: ReturnType<typeof toSafeUser>; tokens: TokenPair }> {
    const rootApi = env.ROOT_ERP_API_URL
    if (!rootApi) {
      throw new AuthError('SSO_NOT_CONFIGURED', 'Signing in from the portal is not configured on this server.', 503)
    }

    /* The portal's own words are not passed through. It answers 401 for a
       token that is spent, expired or never existed, and which of those it
       was is not something a caller should be able to probe for. */
    const invalid = () => new AuthError('INVALID_SSO_TOKEN', 'This sign-in link is invalid, used, or expired. Sign in with your email instead.', 401)

    let email = ''
    try {
      const url = new URL('/api/auth/verify-sso-token', rootApi.replace(/\/+$/, ''))
      url.searchParams.set('token', rawToken)

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 8_000)
      let res: Response
      try {
        res = await fetch(url, { signal: controller.signal })
      } finally {
        clearTimeout(timer)
      }

      if (res.status === 401) throw invalid()
      if (!res.ok) {
        throw new AuthError('SSO_UNAVAILABLE', 'The portal could not be reached to confirm this sign-in.', 502)
      }
      const body = await res.json() as { data?: { email?: string } }
      email = String(body?.data?.email ?? '').toLowerCase().trim()
    } catch (err) {
      if (err instanceof AuthError) throw err
      throw new AuthError('SSO_UNAVAILABLE', 'The portal could not be reached to confirm this sign-in.', 502)
    }

    if (!email) throw invalid()

    const user = await this.userRepo.findByEmail(email)
    if (!user) {
      throw new AuthError(
        'NO_SSO_ACCOUNT',
        `There is no account here for ${email}. It has to be created before signing in from the portal.`,
        403,
      )
    }
    if (!user.isActive) throw invalid()

    void this.userRepo.touchLastLogin(user.id)
    const tokens = await this.#issueLoginTokens(user.id, user.email, user.role, meta, audience)
    logger.info({ userId: user.id }, 'User logged in via the Root portal')
    return { user: toSafeUser(user), tokens }
  }

  /* ── Generate a one-time login-link token ──────────
       Random 32-byte token (unlike the 6-digit OTP), 7-day single-use. Prior
       unused links are invalidated so only the latest works. */
  async #issueLoginLink(userId: string): Promise<string> {
    await this.authTokenRepo.invalidateForUser(userId, 'login-link')
    const raw       = randomBytes(32).toString('hex')
    const tokenHash = this.#hashToken(raw)
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    await this.authTokenRepo.create_({ userId, tokenHash, purpose: 'login-link', expiresAt })
    return raw
  }

  /* ── Generate a one-time 6-digit login code ────────
       Bound to the user (hash of `${userId}:${code}`) so a short code stays
       unique in the shared token collection and can't be replayed for another
       account. Prior unused codes are invalidated first. */
  async #issueLoginOtp(userId: string): Promise<string> {
    await this.authTokenRepo.invalidateForUser(userId, 'otp-login')
    const code      = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const tokenHash = this.#hashToken(`${userId}:${code}`)
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000)
    await this.authTokenRepo.create_({ userId, tokenHash, purpose: 'otp-login', expiresAt })
    return code
  }

  async forgotPassword(email: string, portal: 'client' | 'admin' = 'client'): Promise<void> {
    /* Always succeed visibly (don't leak account existence).
       Only do work when an active account is found. */
    const user = await this.userRepo.findByEmailForSignIn(email)
    if (!user || !user.isActive) {
      logger.debug({ email }, 'forgot-password: no active account, silently skipping')
      return
    }
    /* The admin-portal flow only serves staff. A student who requests it could
       never sign in to the admin app, so an admin-scoped link is useless — skip
       silently to stay enumeration-safe (they can still reset via the client). */
    if (portal === 'admin') {
      /* Admin resets are for staff only; a student who lands here could never
         sign in to the admin app. Skip silently to stay enumeration-safe. */
      const STAFF_ROLES = ['super_admin', 'admin', 'sub_admin', 'support', 'instructor']
      if (!STAFF_ROLES.includes(user.role)) {
        logger.debug({ userId: user.id, role: user.role }, 'admin forgot-password: non-staff account, skipping')
        return
      }
    }
    /* Per-account throttle (BOTH portals): at most one reset mail per
       RESET_THROTTLE_MS (60s default), keyed on the account. Both endpoints
       mint the same 'reset-password' token, so throttling only the admin path
       left a staff inbox floodable through the un-throttled client path — this
       caps it regardless of portal, email casing, or source IP. It is a full
       no-op within the window (the previously issued link stays valid) and
       returns the same neutral result, so it can never become an enumeration
       oracle. RESET_THROTTLE_MS=0 disables it. */
    const RESET_THROTTLE_MS = Number(process.env['RESET_THROTTLE_MS'] ?? 60_000)
    if (RESET_THROTTLE_MS > 0 && !(await this.userRepo.claimResetMailSlot(user.id, RESET_THROTTLE_MS))) {
      logger.debug({ userId: user.id }, 'forgot-password: throttled — a fresh link was issued recently')
      return
    }
    const { raw } = await this.#issueAuthToken(user.id, 'reset-password', 60 * 60 * 1000)
    const base = portal === 'admin' ? env.ADMIN_URL : env.CLIENT_URL
    const resetUrl = `${base}/reset-password?token=${raw}`
    /* The slot is claimed before the send, so if the mail cannot be dispatched
       we release it — otherwise a transient SMTP failure would lock the account
       out of retrying for the whole window with no mail delivered. */
    const onSendFail = (err: unknown): void => {
      logger.warn({ err, userId: user.id }, 'password-reset email failed to send')
      void this.userRepo.releaseResetMailSlot(user.id).catch(() => {})
    }
    if (portal === 'admin') {
      /* Fire-and-forget on the admin endpoint: because the STAFF_ROLES check
         fast-returns non-staff, awaiting the SMTP round trip would make the
         staff path measurably slower than the no-op paths, turning response
         latency into a staff-account enumeration oracle. Mirrors how register()
         dispatches its verification mail. */
      void sendPasswordReset(user.email, user.name, resetUrl).catch(onSendFail)
    } else {
      /* Client keeps its awaited send. Still release the slot and stay
         enumeration-safe (a neutral 200, not a 500) if the send fails. */
      try {
        await sendPasswordReset(user.email, user.name, resetUrl)
      } catch (err) {
        onSendFail(err)
        return
      }
    }
    logger.info({ userId: user.id, portal }, 'password-reset email sent')
  }

  /* ── Reset password (token-based) ────────────────── */
  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = this.#hashToken(rawToken)
    const claimed   = await this.authTokenRepo.claim(tokenHash, 'reset-password')
    if (!claimed) {
      throw new AuthError('INVALID_RESET_TOKEN', 'This reset link is invalid or has expired.', 400)
    }
    const passwordHash = await hashPassword(newPassword)
    await this.userRepo.updatePasswordHash(claimed.userId.toString(), passwordHash)
    /* Revoke all live sessions for safety. */
    await this.tokenRepo.revokeAllForUser(claimed.userId.toString(), 'security')
    logger.info({ userId: claimed.userId }, 'password reset')
  }

  /* ── Staff email-notification preferences ───────────
     Merge, never replace: only the keys the caller actually sent are written,
     as dotted $set paths, so toggling one category can't clobber the others
     (and never resurrects a category the user had switched off). */
  async updateEmailPrefs(userId: string, patch: EmailPrefs): Promise<EmailPrefs> {
    const { UserModel } = await import('@/models/schema.ts')
    const set: Record<string, boolean> = {}
    if (typeof patch.masterEnabled === 'boolean') set['emailPrefs.masterEnabled'] = patch.masterEnabled
    for (const [key, value] of Object.entries(patch.categories ?? {})) {
      if (isStaffEmailCategory(key) && typeof value === 'boolean') {
        set[`emailPrefs.categories.${key}`] = value
      }
    }
    const read = async () =>
      (await UserModel.findById(userId).select('emailPrefs').lean<{ emailPrefs?: EmailPrefs }>())?.emailPrefs ?? {}

    if (Object.keys(set).length === 0) return read()   // nothing recognised — no write

    const updated = await UserModel.findByIdAndUpdate(userId, { $set: set }, { new: true })
      .select('emailPrefs').lean<{ emailPrefs?: EmailPrefs }>()
    if (!updated) throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    logger.info({ userId, changed: Object.keys(set) }, 'email notification preferences updated')
    return updated.emailPrefs ?? {}
  }

  /* ── Verify email ────────────────────────────────── */
  async verifyEmail(rawToken: string): Promise<void> {
    const tokenHash = this.#hashToken(rawToken)
    const claimed   = await this.authTokenRepo.claim(tokenHash, 'verify-email')
    if (!claimed) {
      throw new AuthError('INVALID_VERIFY_TOKEN', 'This verification link is invalid or has expired.', 400)
    }
    await this.userRepo.setVerified(claimed.userId.toString())
    logger.info({ userId: claimed.userId }, 'email verified')
  }

  /* ── Resend verification email ───────────────────── */
  async resendVerification(userId: string): Promise<void> {
    const user = await this.userRepo.findById(userId)
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found.', 404)
    }
    if (user.isVerified) {
      throw new AuthError('ALREADY_VERIFIED', 'This account is already verified.', 400)
    }
    await this.#sendVerificationEmail(user.id, user.email, user.name)
  }

  /* ── Device whitelist gate for a sign-in ───────────
     Students are capped at two devices: the first browser is auto-approved as
     their main, a second is a pending request an admin approves, a third is
     refused. Staff are exempt. A block throws before any token is issued, so a
     blocked device never gets a session (its device row and cookie still exist,
     so an admin can approve it and the buyer can then sign in). */
  async #enforceDeviceForLogin(userId: string, role: UserRole, meta?: SessionMeta): Promise<void> {
    if (!isDeviceLimited(role)) return

    /* The whole feature can be switched off by a super admin, in which case a
       student signs in on any browser and no device row is written at all.

       Not writing the row is the deliberate part. Recording devices while the
       limit is off would fill the admin's approval queue with requests that
       were never actually blocked, and every one of them would start blocking
       the moment somebody switched the limit back on. Skipping entirely means
       "off" means off, and re-enabling resumes from the devices that were
       recorded while it was on. */
    if (!(await isDeviceLimitEnabled())) return

    const deviceId = meta?.deviceId
    if (!deviceId) return // no browser device context (non-cookie client) — nothing to gate on
    const outcome = await resolveDeviceForLogin(userId, deviceId, { userAgent: meta?.userAgent, ip: meta?.ip })
    if (!outcome.ok) {
      /* Tell admins the first time a browser is blocked, so the request doesn't
         sit unseen — but only once (created), not on every blocked retry. */
      if ((outcome.reason === 'pending' || outcome.reason === 'limit') && outcome.created) {
        void this.#notifyAdminsDeviceRequest(userId, outcome.label).catch(err =>
          logger.warn({ err, userId }, 'device approval notification failed'))
      }
      throw deviceBlockError(outcome.reason)
    }
  }

  /* Emails admins that a student is waiting on a second-device approval, with a
     link to the Devices page. Best-effort — never blocks the sign-in it
     describes. Mirrors #notifyAllAdmins. */
  async #notifyAdminsDeviceRequest(userId: string, deviceLabel: string): Promise<void> {
    const { UserModel } = await import('@/models/schema.ts')
    const student = await UserModel.findById(userId).select('email').lean<{ email?: string }>()
    if (!student?.email) return
    const admins = await UserModel.find({
      role: { $in: ['super_admin', 'admin', 'sub_admin', 'support'] },
      isActive: true,
    }).select('name email role emailPrefs').lean()
    const recipients = admins.filter(a => wantsStaffEmail(a as never, 'deviceApproval'))
    const reviewUrl = `${env.ADMIN_URL}/devices`
    await Promise.allSettled(
      recipients.map(a =>
        sendDeviceApprovalRequest(a['email'] as string, (a['name'] as string) ?? 'there', student.email!, deviceLabel, reviewUrl)
          .catch(() => undefined),
      ),
    )
    logger.info({ userId, adminCount: recipients.length }, 'Admin device-approval notifications sent')
  }

  /* Issue a session for a fresh sign-in — gated on the device whitelist first.
     Every login path funnels through here; token reissue for an already-open
     session (password change) and rotation call #issueTokens directly. */
  async #issueLoginTokens(
    userId: string,
    email: string,
    role: UserRole,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
    remember?: boolean,
  ): Promise<TokenPair> {
    await this.#enforceDeviceForLogin(userId, role, meta)
    return this.#issueTokens(userId, email, role, meta, audience, remember)
  }

  /* ── Issue + persist token pair ──────────────────── */
  async #issueTokens(
    userId: string,
    email: string,
    role: UserRole,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
    /* Only the plain email/password client login ever passes this — every
       other call site (register, 2FA, OTP, magic link, rotation) omits it,
       so refreshTtl(undefined) gives them the same full-length session this
       always issued. `remember` and the refresh JWT/cookie/DB-row expiry it
       controls are three reads of ONE value now — see refreshTtl.ts. */
    remember?: boolean,
  ): Promise<TokenPair> {
    const ttl = refreshTtl(remember)

    /* `audience` binds the pair to the portal that issued it (L-06). Defaults
       to 'client' so any caller that forgets to pass one produces the LESS
       privileged token rather than an admin one. */
    const pair = await generateTokenPair({ id: userId, email, role }, audience, ttl)

    const expiresAt = new Date(Date.now() + toSeconds(ttl) * 1000)

    await this.tokenRepo.saveToken({
      userId,
      tokenHash: this.#hashToken(pair.refresh_token),
      expiresAt,
      userAgent: meta?.userAgent?.slice(0, 500),
      ip:        meta?.ip,
    })

    return pair
  }

  /* ── Mint the successor pair for a claimed rotation ─ */
  async #rotateTokens(
    userId: string,
    meta?: SessionMeta,
    audience: TokenAudience = 'client',
  ): Promise<TokenPair> {
    const user = await this.userRepo.findById(userId)
    if (!user || !user.isActive) {
      throw new AuthError('USER_NOT_FOUND', 'Account not found or deactivated.', 401)
    }
    /* The session lives only while its browser stays an approved device: a
       student whose device an admin revokes loses the session on the next
       refresh, rather than waiting out the 30-day token. 401 so the controller
       clears the cookies as a dead session. Staff are exempt. */
    /* Same switch on the refresh path. Without it, turning the limit off
       would let a student sign in on a new browser and then lose the session
       fifteen minutes later on its first refresh — the worst of both
       behaviours. */
    if (isDeviceLimited(user.role)
      && (await isDeviceLimitEnabled())
      && !(await isDeviceApproved(user.id, meta?.deviceId ?? ''))) {
      throw new AuthError('DEVICE_REVOKED', 'This device is no longer approved. Sign in again.', 401)
    }
    /* A rotation must preserve the portal the session started in, or the
       first refresh would silently re-issue the pair as 'client' (L-06). */
    return this.#issueTokens(user.id, user.email, user.role, meta, audience)
  }

  /* ── Publish an in-flight rotation for racing callers ─ */
  #rememberRotation(tokenHash: string, pending: Promise<TokenPair>): void {
    const now = Date.now()
    for (const [hash, entry] of rotationSuccessors) {
      if (entry.expiresAt <= now) rotationSuccessors.delete(hash)
    }
    /* Keep a handler attached so a failed rotation neither surfaces as an
       unhandled rejection nor lingers in the map. */
    void pending.catch(() => rotationSuccessors.delete(tokenHash))
    rotationSuccessors.set(tokenHash, { pending, expiresAt: now + ROTATION_RACE_GRACE_MS })
  }

  /* ── Await the pair a concurrent rotation issued ────
       null when this process never rotated that token —
       another instance did, or the window already closed. */
  async #awaitRotationSuccessor(tokenHash: string): Promise<TokenPair | null> {
    const deadline = Date.now() + SUCCESSOR_WAIT_MS
    for (;;) {
      const entry = rotationSuccessors.get(tokenHash)
      if (entry && entry.expiresAt > Date.now()) {
        try {
          return await entry.pending
        } catch {
          return null
        }
      }
      if (Date.now() >= deadline) return null
      await new Promise(r => setTimeout(r, 20))
    }
  }

  /* ── Mint a pending-2FA challenge ──────────────────
       Carries only the user id + a jti; the attempt count
       and the single-use flag live in twoFactorChallenges. */
  async #issueTwoFactorChallenge(userId: string): Promise<string> {
    const now   = Date.now()
    const jti   = randomBytes(16).toString('hex')
    const token = await new SignJWT({ type: TWO_FACTOR_TYPE })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(Math.floor((now + TWO_FACTOR_CHALLENGE_TTL_MS) / 1000))
      .sign(twoFactorKey)

    this.#sweepTwoFactorChallenges(now)
    twoFactorChallenges.set(jti, {
      attempts:  0,
      consumed:  false,
      expiresAt: now + TWO_FACTOR_CHALLENGE_TTL_MS,
    })
    return token
  }

  /* ── Burn one attempt against a challenge ──────────
       An unknown jti was minted by another instance (or
       before a restart): it is tracked from here on rather
       than rejected, so a legitimate user is never stranded
       — every wrong code still increments the account's
       durable failed-login counter. */
  #claimTwoFactorAttempt(jti: string, expSeconds?: number): void {
    const now = Date.now()
    this.#sweepTwoFactorChallenges(now)

    let entry = twoFactorChallenges.get(jti)
    if (!entry) {
      entry = {
        attempts:  0,
        consumed:  false,
        expiresAt: expSeconds ? expSeconds * 1000 : now + TWO_FACTOR_CHALLENGE_TTL_MS,
      }
      twoFactorChallenges.set(jti, entry)
    }
    if (entry.consumed) {
      throw new AuthError(
        'INVALID_2FA_CHALLENGE',
        'This sign-in request has already been used. Please sign in again.',
        401,
      )
    }
    entry.attempts += 1
    if (entry.attempts > TWO_FACTOR_MAX_ATTEMPTS) {
      entry.consumed = true
      throw new AuthError('TOO_MANY_2FA_ATTEMPTS', 'Too many incorrect codes. Please sign in again.', 429)
    }
  }

  /* ── Mark a challenge as spent (single use) ──────── */
  #consumeTwoFactorChallenge(jti: string): void {
    const entry = twoFactorChallenges.get(jti)
    if (entry) entry.consumed = true
  }

  /* ── Drop challenges that can no longer be valid ─── */
  #sweepTwoFactorChallenges(now: number): void {
    for (const [id, entry] of twoFactorChallenges) {
      if (entry.expiresAt <= now) twoFactorChallenges.delete(id)
    }
  }

  /* ── SHA-256 hash a token string ─────────────────── */
  #hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex')
  }

  /* ── Generate a one-time auth token (reset / verify) ─
       Returns the raw token for emailing AND persists
       only the hash to the DB. */
  async #issueAuthToken(
    userId: string,
    purpose: 'reset-password' | 'verify-email' | 'change-email',
    ttlMs: number,
  ): Promise<{ raw: string }> {
    /* Invalidate any outstanding tokens for this purpose so the most
       recent email is always the only working link. */
    await this.authTokenRepo.invalidateForUser(userId, purpose)

    const raw       = randomBytes(32).toString('hex')
    const tokenHash = this.#hashToken(raw)
    const expiresAt = new Date(Date.now() + ttlMs)
    await this.authTokenRepo.create_({ userId, tokenHash, purpose, expiresAt })
    return { raw }
  }

  /* ── Tell an account holder that someone tried to reuse their address ──
       Looks the owner up by email so the notice goes to the registered
       account, never to the caller. Silent when no account matches — this is
       only reachable when one does, but the guard keeps it honest if the
       call site ever moves. */
  async #notifyRegistrationAttempt(email: string): Promise<void> {
    const existing = await this.userRepo.findOne({ email: email.toLowerCase().trim() })
    if (!existing || !existing.isActive) return
    await sendRegistrationAttempt(existing.email, existing.name, `${env.CLIENT_URL}/login`)
  }

  /* ── Send a verification email for a user ────────── */
  async #sendVerificationEmail(userId: string, email: string, name: string): Promise<void> {
    const { raw } = await this.#issueAuthToken(userId, 'verify-email', 24 * 60 * 60 * 1000)
    const url = `${env.CLIENT_URL}/verify-email?token=${raw}`
    await sendVerifyEmail(email, name, url)
  }

  /* ── Notify all admins of a new student signup ────── */
  async #notifyAllAdmins(studentName: string, studentEmail: string): Promise<void> {
    const { UserModel } = await import('@/models/schema.ts')
    const admins = await UserModel.find({
      role: { $in: ['super_admin', 'admin', 'sub_admin', 'support'] },
      isActive: true,
    }).select('name email role emailPrefs').lean()
    /* The preference gate lives HERE, on the staff notification loop — never
       inside sendVerifyEmail, which is dual-use: it also delivers a student's
       real email-verification link. Gating the sender would break signup. */
    const recipients = admins.filter(a => wantsStaffEmail(a as never, 'enrollmentRequest'))
    await Promise.allSettled(
      recipients.map(a =>
        sendVerifyEmail(
          a['email'] as string,
          a['name'] as string,
          `${env.CLIENT_URL}/admin/enrollment-requests`,
        ).catch(() => undefined),
      ),
    )
    logger.info({ studentEmail, adminCount: recipients.length }, 'Admin enrollment notifications sent')
  }
}
