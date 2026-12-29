'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft } from 'lucide-react'
import { api } from '@/lib/axios'
import { safeReturnPath } from '@/lib/returnPath'
import { backToLive, demoTab, leaveDemo } from '@/lib/demo'
import { KButton, KField, KInput } from '@/components/kit'
import { AUTH_BUTTON, AUTH_FIELD, AUTH_LINK, AuthError, AuthHeading } from './AuthShell'
import { PasswordInput } from './PasswordInput'

const schema = z.object({
  /* .trim() before .email(): a pasted address carries whitespace more often
     than a typed one, and without this it is refused as "invalid email"
     instead of quietly accepted the way the backend already accepts it
     (backend/src/routes/auth.routes.ts's loginSchema does the same). */
  email:    z.string().trim().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
})
type Values = z.infer<typeof schema>

function extractErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'response' in err) {
    const resp = (err as { response?: { data?: { error?: { message?: string; code?: string } } } }).response
    const code = resp?.data?.error?.code
    const msg  = resp?.data?.error?.message

    if (code === 'NOT_ADMIN' || code === 'FORBIDDEN') {
      return 'This account does not have admin or instructor access.'
    }
    if (code === 'INVALID_CREDENTIALS' || code === 'ACCOUNT_LOCKED') {
      return msg ?? 'Incorrect email or password.'
    }
    if (msg) return msg
  }
  return 'Unable to sign in. Please try again.'
}

export function AdminLoginForm() {
  const router   = useRouter()
  const searchParams = useSearchParams()
  const [error,  setError]  = useState<string | null>(null)
  /* 2FA challenge step — set when the backend answers with twoFactorRequired */
  const [challengeToken, setChallengeToken] = useState<string | null>(null)
  const [code,           setCode]           = useState('')
  const [verifying,      setVerifying]      = useState(false)

  /* Arrived here from inside the demo: this form is the live one, so load it afresh (lib/demo.ts). */
  useEffect(() => { if (demoTab()) leaveDemo(window.location.search) }, [])

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
  })

  /* ── Post-login handling (shared by password + 2FA paths) ── */
  const completeLogin = () => {
    backToLive()
    /* Back to the page that sent them here (?from=, this site's own pages
       only — lib/returnPath), else the dashboard. */
    router.replace(safeReturnPath(searchParams.get('from')))
    router.refresh()
  }

  const onSubmit = async ({ email, password }: Values) => {
    setError(null)
    try {
      const res = await api.post<{
        success: true
        data: { user?: { role: string }; twoFactorRequired?: boolean; challengeToken?: string }
      }>('/admin/auth/login', { email, password })

      // 2FA accounts get a short-lived challenge instead of a session.
      const payload = res.data?.data
      if (payload?.twoFactorRequired) {
        if (!payload.challengeToken) {
          setError('Unable to start two-factor verification. Please try again.')
          return
        }
        setCode('')
        setChallengeToken(payload.challengeToken)
        return
      }

      completeLogin()
    } catch (err) {
      setError(extractErrorMessage(err))
    }
  }

  /* ── 2FA verification handler ── */
  const onVerify = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!challengeToken || verifying) return
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from your authenticator app.')
      return
    }
    setError(null)
    setVerifying(true)
    try {
      await api.post<{
        success: true
        data: { user?: { role: string } }
      }>('/admin/auth/login/2fa', { challengeToken, code })

      completeLogin()
    } catch (err) {
      setError(extractErrorMessage(err))
      setCode('')
    } finally {
      setVerifying(false)
    }
  }

  /* ── Back to the credentials step ── */
  const cancelChallenge = () => {
    setChallengeToken(null)
    setCode('')
    setError(null)
  }

  /* ── 2FA challenge step ── */
  if (challengeToken) {
    return (
      <>
        <AuthHeading title="Check it's you">Enter the 6-digit code from your authenticator app.</AuthHeading>
        <form onSubmit={onVerify} noValidate className="grid gap-4">
          <KField label="Code">
            <KInput
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
              className="h-14 text-center text-2xl font-semibold tabular-nums tracking-[0.35em]"
            />
          </KField>
          <AuthError>{error}</AuthError>
          <KButton type="submit" tone="main" busy={verifying} className={AUTH_BUTTON}>{verifying ? 'Checking…' : 'Continue'}</KButton>
        </form>
        <button type="button" onClick={cancelChallenge} className={`mt-3 ${AUTH_LINK}`}><ArrowLeft size={15} />Back to sign in</button>
      </>
    )
  }

  return (
    <>
      <AuthHeading title="Sign in">For Delta staff and instructors.</AuthHeading>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
        <KField label="Email address" error={errors.email?.message}>
          {/* "username", not "email": password managers pair the saved password
              with this field by that word. Without it Chrome and 1Password
              guess, and can fill in an old password. */}
          <KInput {...register('email')} type="email" autoComplete="username" autoCapitalize="none" className={AUTH_FIELD} />
        </KField>
        <KField label="Password" error={errors.password?.message}>
          <PasswordInput {...register('password')} autoComplete="current-password" />
        </KField>
        <AuthError>{error}</AuthError>
        <KButton type="submit" tone="main" busy={isSubmitting} className={AUTH_BUTTON}>{isSubmitting ? 'Signing in…' : 'Sign in'}</KButton>
      </form>
      <Link href="/forgot-password" className={`mt-3 ${AUTH_LINK}`}>Forgot your password?</Link>
    </>
  )
}
