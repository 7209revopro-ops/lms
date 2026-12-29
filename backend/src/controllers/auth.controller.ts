import type { Request, Response, NextFunction } from 'express'
import { AuthService, AuthError } from '@/services/auth.service.ts'
import { sendSuccess } from '@/utils/response.ts'
import { verifyAccessToken, signAccessToken, toSeconds } from '@/utils/jwt.ts'
import {
  setAuthCookies,
  clearAuthCookies,
  REFRESH_COOKIE,
  ACCESS_COOKIE,
  setAdminAuthCookies,
  clearAdminAuthCookies,
  ADMIN_REFRESH_COOKIE,
  ADMIN_ACCESS_COOKIE,
  ADMIN_SESSION_COOKIE,
  SESSION_COOKIE,
  setImpersonationCookie,
  clearImpersonationCookie,
  resolveDeviceId,
} from '@/utils/authCookies.ts'
import { currentSessionToken, issueSession, isMobileClient, mobileDeviceId, presentedRefreshToken, wantsBearer } from '@/utils/mobileClient.ts'
import { refreshTtl } from '@/utils/refreshTtl.ts'
import { isDemoChild } from '@/demo/child.ts'
import { demoRefresh, demoSignIn } from '@/demo/session.ts'

/* ─────────────────────────────────────────────────────
   AuthController
   ─────────────────────────────────────────────────────
   Thin HTTP layer — no business logic here.
   Tokens are issued as httpOnly cookies, never returned
   in the JSON body (browsers attach them automatically).
───────────────────────────────────────────────────── */
function sessionMeta(
  req: Request,
  res?: Response,
): { userAgent?: string; ip?: string; deviceId?: string } {
  const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
  /* Express resolves req.ip via `trust proxy = 1`, so it handles X-Forwarded-For. */
  const ip = req.ip
  /* Reading/minting the device cookie is done here so it is set on the response
     even when the sign-in is then blocked (a pending device keeps its identity
     for an admin to approve). Only the student sign-in paths pass `res`; admin
     paths omit it, since staff are exempt from the device whitelist. */
  /* The app must say which device it is: without it, every sign-in would look
     like a new phone and land in the admin's approval queue (plan.md §13.4 B2). */
  if (res && isMobileClient(req) && !mobileDeviceId(req)) {
    throw new AuthError('DEVICE_ID_REQUIRED', 'The app did not identify this device. Update the app and try again.', 400)
  }
  const deviceId = res ? resolveDeviceId(req, res) : undefined
  return { userAgent, ip, deviceId }
}

/* ─────────────────────────────────────────────────────
   Is this refresh failure proof the session is gone?
   ─────────────────────────────────────────────────────
   When it is, the caller CLEARS the cookies. That matters far more than it
   looks, because both Next middlewares gate on cookie PRESENCE while the API
   gates on validity. A dead-but-present cookie makes those two disagree
   forever: /login sees a cookie and bounces to the dashboard, the dashboard
   401s and bounces back to /login, and since each hop is a middleware
   redirect the browser reloads endlessly with no way to reach the sign-in
   form. Clearing on a definitive rejection is what keeps presence and
   validity telling the same story.

   Deliberately narrow. Only an AuthError carrying 401 counts — that is the
   service saying "this refresh token is invalid, expired, revoked or
   reused". A 429 from a limiter, a Mongo timeout, or any unexpected throw
   must NOT sign anybody out: those are transient, and logging out every
   admin over a blip would be a worse failure than the one being fixed. */
function isDeadSession(err: unknown): boolean {
  return err instanceof AuthError && err.statusCode === 401
}

/* Only clear when the caller actually presented one of our cookies.

   Without this guard the "no refresh token" branches would answer every
   anonymous POST with a cookie-deleting Set-Cookie — and since the cookies
   are SameSite=Lax with no CSRF layer, a cross-site POST carries NO cookies
   and would therefore hit exactly that branch. Any third-party page could
   then sign a logged-in user out at will. SameSite governs whether a cookie
   is SENT, not whether a Set-Cookie in the response is APPLIED, so the
   deletion would land.

   Requiring an access cookie to be present removes the vector completely: a
   cross-site request has none, so nothing is emitted. The case that matters
   — a stale access cookie whose refresh token is gone, which is precisely
   the present-but-dead state that loops — still gets cleaned up. */
function hasStaleCookie(req: Request, name: string): boolean {
  return typeof req.cookies?.[name] === 'string' && req.cookies[name].length > 0
}

export class AuthController {
  private readonly service = new AuthService()

  /* ── POST /auth/register ────────────────────────── */
  requestSignupCode = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const out = await this.service.requestSignupCode(String(req.body.email))
      sendSuccess(res, out, 'If the address can receive mail, a code is on its way.')
    } catch (err) { next(err) }
  }

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.register(req.body, sessionMeta(req, res))

      /* Verification-first mode (M-05): no session, and deliberately the same
         answer a taken address gets — that identity is the whole point. */
      if ('verificationRequired' in result) {
        sendSuccess(
          res,
          { verificationRequired: true },
          'Check your inbox to finish setting up your account.',
          201,
        )
        return
      }

      sendSuccess(res, { user: result.user, ...issueSession(req, res, result.tokens) }, 'Account created successfully', 201)
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/login ─────────────────────────────
     An account with 2FA enabled gets a challenge instead
     of cookies; every other account gets exactly the
     response shape it always got. */
  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.login(req.body, sessionMeta(req, res))
      if ('twoFactorRequired' in result) {
        sendSuccess(
          res,
          { twoFactorRequired: true, challengeToken: result.challengeToken },
          'Enter the code from your authenticator app to finish signing in',
        )
        return
      }
      /* Same boolean the service just used to pick the refresh JWT's own exp
         claim (refreshTtl(), auth.service.ts#issueTokens) — read here too so
         the cookie's Max-Age agrees with it instead of always defaulting to
         the full 30 days regardless of what the student chose. */
      sendSuccess(res, { user: result.user, ...issueSession(req, res, result.tokens, refreshTtl(req.body.remember)) }, 'Signed in successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/otp/request ───────────────────────
     Passwordless login step 1. Since 2026-10-29 it says when there is no
     account (404) or a disabled one (403) — see the service. */
  requestLoginOtp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { devCode } = await this.service.requestLoginOtp(String(req.body.email))
      sendSuccess(res, { ok: true, ...(devCode ? { devCode } : {}) }, 'A sign-in code is on its way.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/otp/verify ────────────────────────
     Passwordless login step 2 — exchanges the code for the same session
     cookies a password login would set. */
  verifyLoginOtp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, code } = req.body as { email: string; code: string }
      const result = await this.service.verifyLoginOtp(email, code, sessionMeta(req, res))
      sendSuccess(res, { user: result.user, ...issueSession(req, res, result.tokens) }, 'Signed in successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/login-link/redeem ─────────────────
     One-click invite/login link → the same session cookies a password login
     sets. The client page then forwards to its `next` target (the course). */
  redeemLoginLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.redeemLoginLink(String(req.body.token), sessionMeta(req, res))
      sendSuccess(res, { user: result.user, ...issueSession(req, res, result.tokens) }, 'Signed in successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/signin-link/redeem ────────────────
     A sign-in link from a WhatsApp message. Sets the session cookies only when
     it signed the student in; always answers the page to open. */
  redeemSigninLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const signedIn = req.user && req.user.role === 'student' ? req.user.id : undefined
      const result = await this.service.redeemSigninLink(String(req.body.token), signedIn ?? (req.user ? `staff:${req.user.id}` : undefined), sessionMeta(req, res))
      const session = result.tokens ? issueSession(req, res, result.tokens) : {}
      sendSuccess(res, { next: result.next, signedIn: !!result.tokens, ...session })
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/join-link/redeem ──────────────────
     A class join link from a reminder. Sets the session cookies only when it
     signed the student in; always answers the class to open. */
  redeemJoinLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const signedIn = req.user && req.user.role === 'student' ? req.user.id : undefined
      const result = await this.service.redeemJoinLink(String(req.body.token), signedIn ?? (req.user ? `staff:${req.user.id}` : undefined), sessionMeta(req, res))
      const session = result.tokens ? issueSession(req, res, result.tokens) : {}
      sendSuccess(res, { liveClassId: result.liveClassId, inApp: result.inApp, signedIn: !!result.tokens, ...session })
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/join-link/fallback — the /j page went straight to the meeting; record the join ── */
  joinLinkFallback = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      sendSuccess(res, await this.service.recordJoinLinkFallback(String(req.body.token)))
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/login/2fa ───────────────────────── */
  loginTwoFactor = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challengeToken, code } = req.body as { challengeToken: string; code: string }
      const { user, tokens } = await this.service.loginTwoFactor(challengeToken, code, sessionMeta(req, res))
      sendSuccess(res, { user, ...issueSession(req, res, tokens) }, 'Signed in successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/refresh ─────────────────────────── */
  refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      /* The app presents its refresh token in the body (plan.md §13.4 B1). */
      const rawToken = presentedRefreshToken(req, REFRESH_COOKIE)

      if (!rawToken) {
        /* No refresh cookie means the session cannot be recovered, so drop
           the access cookie with it — see isDeadSession above for why a
           dead-but-present cookie is the thing that loops. Guarded so an
           anonymous cross-site POST cannot use this as a logout. */
        if (hasStaleCookie(req, ACCESS_COOKIE) || hasStaleCookie(req, SESSION_COOKIE)) clearAuthCookies(res)
        res.status(401).json({
          success: false,
          error: { code: 'MISSING_REFRESH_TOKEN', message: 'Refresh session not found' },
        })
        return
      }

      const tokens = await this.service.refresh(rawToken, sessionMeta(req, res))
      const session = issueSession(req, res, tokens)
      sendSuccess(res, isMobileClient(req) || wantsBearer(req) ? session : null, 'Session refreshed')
    } catch (err) {
      if (isDeadSession(err)) clearAuthCookies(res)
      next(err)
    }
  }

  /* ── POST /auth/logout ──────────────────────────── */
  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawToken = presentedRefreshToken(req, REFRESH_COOKIE)
      if (rawToken) await this.service.logout(rawToken)
      if (!isMobileClient(req)) clearAuthCookies(res)
      sendSuccess(res, null, 'Signed out successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /admin/auth/login ─────────────────────────
     Admin-portal login — sets lms_admin_at / lms_admin_rt
     cookies only. Client lms_at is left completely untouched
     so both portals can maintain independent sessions.
  ──────────────────────────────────────────────────── */
  adminLogin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.login(req.body, sessionMeta(req), 'admin')
      if ('twoFactorRequired' in result) {
        sendSuccess(
          res,
          { twoFactorRequired: true, challengeToken: result.challengeToken },
          'Enter the code from your authenticator app to finish signing in',
        )
        return
      }
      if (result.user.role === 'student') {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'This portal is for admins and instructors only.' },
        })
        return
      }
      const bearer = wantsBearer(req)
      setAdminAuthCookies(res, result.tokens, { bearer })
      sendSuccess(res, { user: result.user, ...(bearer ? { access_token: result.tokens.access_token } : {}) }, 'Signed in successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /admin/auth/sso-login ─────────────────────
     Somebody arriving from the Root portal, which is where this estate signs
     people in once and sends them on. It ends in the lms_admin_* cookies and
     applies the same refusal as a password sign-in here: a student has an
     account, but not one for this portal, and being vouched for elsewhere
     does not change which portal they belong in. */
  adminSsoLogin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (isDemoChild()) {
        const demo = await demoSignIn(String(req.body.token ?? ''))
        if (!demo) throw new AuthError('INVALID_SSO_TOKEN', 'This demo link has been used or has expired. Open the LMS again from Root.', 401)
        setAdminAuthCookies(res, demo.tokens, { bearer: true })
        sendSuccess(res, { user: demo.user, access_token: demo.tokens.access_token }, 'Signed in successfully')
        return
      }
      const result = await this.service.ssoLogin(String(req.body.token ?? ''), sessionMeta(req), 'admin')
      if (result.user.role === 'student') {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'This portal is for admins and instructors only.' },
        })
        return
      }

      /* ARRIVING FROM THE PORTAL REPLACES WHO THIS BROWSER IS.

         Writing the admin cookies was not enough, and in one case was not even
         effective. Identity here resolves impersonation cookie first, then
         bearer, then admin, then client — so a browser still carrying a stale
         `lms_imp_at` kept being the impersonated account no matter whose
         session had just been handed to it. The sign-in reported success, the
         cookies were written, and every request afterwards was somebody else.
         That is the worst shape a bug can take: silent, and about identity.

         So everything the previous occupant left is taken down first, and the
         sessions behind those cookies are revoked rather than merely dropped —
         a cookie cleared is out of reach, but a refresh token somebody copied
         still works until it expires. Only the tokens this request arrived
         with are revoked; other devices are none of this arrival's business.

         Order matters: clear, then set. The client cookies go too, because an
         SSO arrival means this browser is now this person, and leaving a
         student session underneath is the same trap one layer down. */
      await this.service.displacePriorSessions([
        req.cookies?.[ADMIN_REFRESH_COOKIE],
        req.cookies?.[REFRESH_COOKIE],
      ])
      clearImpersonationCookie(res)
      clearAuthCookies(res)
      clearAdminAuthCookies(res)

      const bearer = wantsBearer(req)
      setAdminAuthCookies(res, result.tokens, { bearer })
      sendSuccess(res, { user: result.user, ...(bearer ? { access_token: result.tokens.access_token } : {}) }, 'Signed in successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /admin/auth/login/2fa ─────────────────────
     Second factor for the admin portal — same challenge,
     but it ends in the lms_admin_* cookies. */
  adminLoginTwoFactor = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challengeToken, code } = req.body as { challengeToken: string; code: string }
      const { user, tokens } = await this.service.loginTwoFactor(challengeToken, code, sessionMeta(req), 'admin')
      if (user.role === 'student') {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'This portal is for admins and instructors only.' },
        })
        return
      }
      const bearer = wantsBearer(req)
      setAdminAuthCookies(res, tokens, { bearer })
      sendSuccess(res, { user, ...(bearer ? { access_token: tokens.access_token } : {}) }, 'Signed in successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /admin/auth/refresh ───────────────────── */
  adminRefresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawToken = req.cookies?.[ADMIN_REFRESH_COOKIE]
      if (!rawToken) {
        if (hasStaleCookie(req, ADMIN_ACCESS_COOKIE) || hasStaleCookie(req, ADMIN_SESSION_COOKIE)) clearAdminAuthCookies(res)
        res.status(401).json({ success: false, error: { code: 'NO_REFRESH_TOKEN', message: 'No refresh token' } })
        return
      }
      const tokens = isDemoChild() ? await demoRefresh(rawToken) : await this.service.refresh(rawToken, sessionMeta(req), 'admin')
      if (!tokens) {
        clearAdminAuthCookies(res)
        res.status(401).json({ success: false, error: { code: 'INVALID_REFRESH_TOKEN', message: 'The demo has closed. Open it again from Root.' } })
        return
      }
      const { role } = await verifyAccessToken(tokens.access_token)
      if (role === 'student') {
        /* The refresh already rotated the stored token, so the cookies still
           in the browser are now stale. Leaving them would park this account
           in the same present-but-dead state, and no future refresh could
           ever succeed here. */
        clearAdminAuthCookies(res)
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'This portal is for admins and instructors only.' },
        })
        return
      }
      const bearer = wantsBearer(req)
      setAdminAuthCookies(res, tokens, { bearer })
      sendSuccess(res, bearer ? { access_token: tokens.access_token } : null, 'Session refreshed')
    } catch (err) {
      if (isDeadSession(err)) clearAdminAuthCookies(res)
      next(err)
    }
  }

  /* ── POST /admin/auth/logout ─────────────────────── */
  adminLogout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawToken = req.cookies?.[ADMIN_REFRESH_COOKIE]
      if (rawToken) await this.service.logout(rawToken)
      clearAdminAuthCookies(res)
      sendSuccess(res, null, 'Signed out successfully')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/logout-all ──────────────────────── */
  logoutAll = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.logoutAll(req.user!.id)
      clearAuthCookies(res)
      sendSuccess(res, null, 'All sessions revoked')
    } catch (err) {
      next(err)
    }
  }

  /* ── GET /auth/me ───────────────────────────────── */
  me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.service.getMe(req.user!.id)

      /* The impersonation cookie is httpOnly, so the client cannot see for
         itself that it is inside someone else's account. Reporting it here is
         what lets the banner exist at all — and the banner is the only thing
         stopping an admin forgetting whose screen they are looking at.
         Absent for ordinary sessions, so nothing changes for students. */
      const impersonation = req.user!.impersonationId
        ? {
            actorEmail: req.user!.impersonatorEmail,
            /* false only for a session started read & write (auth.middleware.ts denyImpersonatedWrite) */
            readOnly:   req.user!.impersonationMode !== 'write',
            mode:       req.user!.impersonationMode ?? 'read',
          }
        : undefined

      /* A custom role's page permissions (2026-10-17) — the admin sidebar hides the pages it may not read. Only
         for a staff account that has one (a super admin and anyone without one see their role's pages as before). */
      let permissions: Array<Record<string, unknown>> | undefined
      if (req.user!.customRoleId && req.user!.role !== 'super_admin') {
        const { RoleModel } = await import('@/models/schema.ts')
        const role = await RoleModel.findById(req.user!.customRoleId).select('permissions').lean()
        permissions = ((role as { permissions?: Array<Record<string, unknown>> } | null)?.permissions ?? [])
          .map(p => ({ resource: p['resource'], read: p['read'] === true, list: p['list'] === true, create: p['create'] === true, update: p['update'] === true, delete: p['delete'] === true }))
      }

      sendSuccess(res, { user, ...(impersonation && { impersonation }), ...(permissions && { permissions }) })
    } catch (err) {
      next(err)
    }
  }

  /* ── PATCH /auth/me ─────────────────────────────── */
  updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.service.updateMe(req.user!.id, req.body)
      sendSuccess(res, { user }, 'Profile updated')
    } catch (err) {
      next(err)
    }
  }

  /* ── PATCH /auth/me/enrollment-docs ────────────── */
  updateEnrollmentDocs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.service.updateEnrollmentDocs(req.user!.id, req.body)
      sendSuccess(res, { user }, 'Documents updated')
    } catch (err) {
      next(err)
    }
  }

  /* ── PATCH /auth/me/complete-registration ──────── */
  completeRegistration = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.service.completeRegistration(req.user!.id, req.body)
      sendSuccess(res, { user }, 'Registration submitted. Pending admin approval.')
    } catch (err) {
      next(err)
    }
  }

  /* ── PATCH /auth/me/password ────────────────────── */
  changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string }
      const tokens = await this.service.changePassword(req.user!.id, currentPassword, newPassword, sessionMeta(req))
      /* Every session is revoked — this one too — and a fresh one issued: as
         cookies for the browser, in the body for the app (which would
         otherwise be signed out by its own password change). */
      const session = issueSession(req, res, tokens)
      sendSuccess(res, isMobileClient(req) || wantsBearer(req) ? session : null, 'Password changed successfully. Other devices have been signed out.')
    } catch (err) {
      next(err)
    }
  }

  /* ── PATCH /auth/me/email ─────────────────────────
     Asks for the change. Nothing moves until the link in the new mailbox is
     clicked — the response says what is now pending, not what has happened. */
  requestEmailChange = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { newEmail, currentPassword } = req.body as { newEmail: string; currentPassword: string }
      const out = await this.service.requestEmailChange(req.user!.id, newEmail, currentPassword)
      sendSuccess(res, out, `Confirmation sent to ${out.pendingEmail}. Your current address keeps working until you confirm.`)
    } catch (err) {
      next(err)
    }
  }

  /* ── DELETE /auth/me/email ──────────────────────── */
  cancelEmailChange = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.cancelEmailChange(req.user!.id)
      sendSuccess(res, null, 'Email change cancelled.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/confirm-email-change ──────────────
     Unauthenticated on purpose: the link is opened from a mailbox, which may
     well be on a different device or browser from the signed-in session. The
     single-use token is the credential. */
  confirmEmailChange = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { token } = req.body as { token: string }
      const out = await this.service.confirmEmailChange(token)
      sendSuccess(res, out, 'Your email address has been changed. Use it to sign in from now on.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/forgot-password ───────────────────
     Always returns 200 to prevent account enumeration. */
  forgotPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email } = req.body as { email: string }
      await this.service.forgotPassword(email)
      sendSuccess(res, null, 'If an account exists with that email, a reset link has been sent.')
    } catch (err) {
      next(err)
    }
  }

  /* ── PATCH /admin/auth/me/email-preferences ───────
     Every admin-side role (including sub_admin and support) manages its own
     notification preferences, so this is guarded by the admin portal session
     alone — no extra role gate. */
  updateMyEmailPrefs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const prefs = await this.service.updateEmailPrefs(req.user!.id, req.body ?? {})
      sendSuccess(res, prefs, 'Notification preferences updated.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /admin/auth/forgot-password ─────────────
     Same enumeration-safe behavior as the client flow, but the emailed reset
     link points at the admin portal and only staff accounts are served. The
     reset step itself (resetPassword) is shared — the token is portal-agnostic. */
  adminForgotPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email } = req.body as { email: string }
      await this.service.forgotPassword(email, 'admin')
      sendSuccess(res, null, 'If a staff account exists with that email, a reset link has been sent.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/reset-password ──────────────────── */
  resetPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { token, password } = req.body as { token: string; password: string }
      await this.service.resetPassword(token, password)
      sendSuccess(res, null, 'Password reset successfully. You can sign in now.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/verify-email ────────────────────── */
  verifyEmail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { token } = req.body as { token: string }
      await this.service.verifyEmail(token)
      sendSuccess(res, null, 'Email verified.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/resend-verification ─────────────── */
  resendVerification = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.resendVerification(req.user!.id)
      sendSuccess(res, null, 'Verification email sent.')
    } catch (err) {
      next(err)
    }
  }

  /* ── GET /auth/sessions ─────────────────────────── */
  listSessions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const currentRefreshToken = currentSessionToken(req, REFRESH_COOKIE)
      const sessions = await this.service.listSessions(req.user!.id, currentRefreshToken)
      sendSuccess(res, sessions)
    } catch (err) {
      next(err)
    }
  }

  /* ── DELETE /auth/sessions/:id ──────────────────── */
  revokeSession = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const currentRefreshToken = currentSessionToken(req, REFRESH_COOKIE)
      const { revokedCurrent } = await this.service.revokeSession(
        req.user!.id,
        String(req.params['id'] ?? ''),
        currentRefreshToken,
      )
      if (revokedCurrent && !isMobileClient(req)) clearAuthCookies(res)
      sendSuccess(res, { revokedCurrent }, 'Session revoked.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/deactivate ──────────────────────── */
  deactivateAccount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { password } = req.body as { password: string }
      await this.service.deactivateAccount(req.user!.id, password)
      clearAuthCookies(res)
      sendSuccess(res, null, 'Account deactivated. You have been signed out.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/account/delete-code ─────────────── */
  requestAccountDeleteCode = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { devCode } = await this.service.requestAccountDeleteCode(req.user!.id)
      sendSuccess(res, devCode ? { sent: true, devCode } : { sent: true }, 'We emailed you a confirmation code.')
    } catch (err) {
      next(err)
    }
  }

  /* ── DELETE /auth/account ───────────────────────── */
  deleteAccount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { password, code } = req.body as { password?: string; code?: string }
      await this.service.deleteAccount(req.user!.id, { password, code })
      if (!isMobileClient(req)) clearAuthCookies(res)
      sendSuccess(res, null, 'Account permanently deleted.')
    } catch (err) {
      next(err)
    }
  }

  /* ── POST /auth/impersonation/redeem ─────────────────────────────────
     Runs on the CLIENT origin, which is the whole point: only this origin can
     set the client's host-only cookie. Unauthenticated by design — the code IS
     the credential, and the caller is a super admin who has no client session
     yet (and may never have had one).
  ─────────────────────────────────────────────────────────────────────── */
  redeemImpersonation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { code } = req.body as { code?: string }
      if (typeof code !== 'string' || code.length !== 64) {
        sendSuccess(res, null, 'This link is not valid.', 400)
        return
      }

      const { createHash } = await import('node:crypto')
      const codeHash = createHash('sha256').update(code).digest('hex')

      const { ImpersonationHandoffModel, ImpersonationSessionModel, UserModel } =
        await import('@/models/schema.ts')

      /* Single use, enforced atomically: the same filter that finds the row
         marks it spent, so two simultaneous redemptions cannot both win. A
         findOne-then-update would leave exactly that race. */
      const handoff = await ImpersonationHandoffModel.findOneAndUpdate(
        { codeHash, usedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
        { $set: { usedAt: new Date() } },
        { new: true },
      ).lean()

      if (!handoff) {
        sendSuccess(res, null, 'This link has expired or has already been used.', 410)
        return
      }

      const session = await ImpersonationSessionModel.findById(handoff.sessionId)
        .select('targetId actorId actorEmail expiresAt revokedAt').lean()

      if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
        sendSuccess(res, null, 'This impersonation session is no longer active.', 410)
        return
      }

      const target = await UserModel.findById(session.targetId)
        .select('email role isActive').lean()
      if (!target || target.isActive === false) {
        sendSuccess(res, null, 'This account is no longer available.', 410)
        return
      }

      /* Minted here, not at handoff time — so no token granting student access
         ever sits in the database. Audience 'client' is what lets it pass
         authenticate(); the admin-side token is 'admin' and is rejected there. */
      const remainingMs = session.expiresAt.getTime() - Date.now()
      const token = await signAccessToken(
        { id: String(session.targetId), email: target.email, role: target.role },
        `${Math.max(1, Math.floor(remainingMs / 1000))}s`,
        'client',
        {
          actorId:    String(session.actorId),
          actorEmail: session.actorEmail,
          sessionId:  String(handoff.sessionId),
        },
      )

      setImpersonationCookie(res, token, remainingMs)
      sendSuccess(res, {
        expiresAt: session.expiresAt,
        actorEmail: session.actorEmail,
      }, 'Impersonation session started')
    } catch (err) { next(err) }
  }

  /* ── POST /auth/impersonation/exit ───────────────────────────────────
     Unauthenticated on purpose: clearing your own cookie needs no authority,
     and requiring auth here would mean a revoked or expired session could not
     be cleared — leaving a dead cookie that shadows the real one on every
     subsequent request.
  ─────────────────────────────────────────────────────────────────────── */
  exitImpersonation = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      clearImpersonationCookie(res)
      sendSuccess(res, null, 'Impersonation ended')
    } catch (err) { next(err) }
  }
}
