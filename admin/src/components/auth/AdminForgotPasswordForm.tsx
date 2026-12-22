'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft } from 'lucide-react'
import { api } from '@/lib/axios'
import { KButton, KField, KInput } from '@/components/kit'
import { AUTH_BUTTON, AUTH_FIELD, AUTH_LINK, AuthError, AuthHeading } from './AuthShell'

const schema = z.object({ email: z.string().trim().email('Enter a valid email') })
type Values = z.infer<typeof schema>

export function AdminForgotPasswordForm() {
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
  })

  const onSubmit = async ({ email }: Values) => {
    setError(null)
    try {
      /* Always 200 (enumeration-safe) — show the confirmation regardless. */
      await api.post('/admin/auth/forgot-password', { email })
      setSentTo(email)
    } catch {
      setError('Unable to send the reset link right now. Please try again.')
    }
  }

  const back = <Link href="/login" className={`mt-3 ${AUTH_LINK}`}><ArrowLeft size={15} />Back to sign in</Link>

  if (sentTo) {
    return (
      <div role="status">
        <AuthHeading done title="Check your email">If <b className="break-words text-k-ink">{sentTo}</b> has a staff account, a link to set a new password is on its way. It works for 60 minutes.</AuthHeading>
        <p className="text-k-mute">Not there? Look in your spam folder.</p>
        {back}
      </div>
    )
  }

  return (
    <>
      <AuthHeading title="Forgot your password?">We&apos;ll email you a link to set a new one.</AuthHeading>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
        <KField label="Email address" error={errors.email?.message}>
          <KInput {...register('email')} type="email" autoComplete="username" autoCapitalize="none" autoFocus className={AUTH_FIELD} />
        </KField>
        <AuthError>{error}</AuthError>
        <KButton type="submit" tone="main" busy={isSubmitting} className={AUTH_BUTTON}>{isSubmitting ? 'Sending…' : 'Send link'}</KButton>
      </form>
      {back}
    </>
  )
}
