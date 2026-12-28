'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft } from 'lucide-react'
import { api } from '@/lib/axios'
import { KButton, KField } from '@/components/kit'
import { AUTH_BUTTON, AUTH_LINK, AuthError, AuthHeading } from './AuthShell'
import { PasswordInput } from './PasswordInput'

/* Mirrors the backend adminResetSchema: min 8, one uppercase, one number. */
const schema = z.object({
  password: z.string()
    .min(8, 'At least 8 characters')
    .regex(/[A-Z]/, 'Add an uppercase letter')
    .regex(/[0-9]/, 'Add a number'),
  confirm: z.string(),
}).refine(v => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
type Values = z.infer<typeof schema>

function extractErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'response' in err) {
    const resp = (err as { response?: { data?: { error?: { message?: string; code?: string } } } }).response
    const code = resp?.data?.error?.code
    if (code === 'INVALID_RESET_TOKEN') return 'This reset link is invalid or has expired. Request a new one.'
    if (resp?.data?.error?.message) return resp.data.error.message
  }
  return 'Unable to reset your password right now. Please try again.'
}

export function AdminResetPasswordForm() {
  const router = useRouter()
  const sp = useSearchParams()
  /* Capture the token once, then strip it from the address bar so it does not
     linger in browser history or get picked up by Session Replay's URL capture. */
  const [token] = useState(() => sp.get('token') ?? '')
  useEffect(() => {
    if (token && typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [token])
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
  })

  const onSubmit = async ({ password }: Values) => {
    setError(null)
    try {
      await api.post('/admin/auth/reset-password', { token, password })
      setDone(true)
      setTimeout(() => { router.replace('/login') }, 2200)
    } catch (err) {
      setError(extractErrorMessage(err))
    }
  }

  if (!token) {
    return (
      <>
        <AuthHeading title="This link doesn't work">Part of it is missing. Ask for a new one and open it from the email.</AuthHeading>
        <Link href="/forgot-password" className={AUTH_LINK}>Send me a new link</Link>
      </>
    )
  }

  if (done) {
    return (
      <div role="status">
        <AuthHeading done title="Password changed">Taking you to sign in…</AuthHeading>
        <Link href="/login" className={AUTH_LINK}>Sign in now</Link>
      </div>
    )
  }

  return (
    <>
      <AuthHeading title="Choose a new password">At least 8 characters, with a capital letter and a number.</AuthHeading>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
        <KField label="New password" error={errors.password?.message}><PasswordInput {...register('password')} autoComplete="new-password" autoFocus /></KField>
        <KField label="Same password again" error={errors.confirm?.message}><PasswordInput {...register('confirm')} autoComplete="new-password" /></KField>
        <AuthError>{error}</AuthError>
        <KButton type="submit" tone="main" busy={isSubmitting} className={AUTH_BUTTON}>{isSubmitting ? 'Saving…' : 'Save password'}</KButton>
      </form>
      <Link href="/login" className={`mt-3 ${AUTH_LINK}`}><ArrowLeft size={15} />Back to sign in</Link>
    </>
  )
}
