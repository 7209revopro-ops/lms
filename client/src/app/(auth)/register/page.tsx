import { redirect } from 'next/navigation'
import { AuthPage } from '@/components/auth/AuthPage'
import { SIGNUP_OPEN } from '@/lib/signup'

/* Full Registration only — the Express Account option is hidden for everyone
   (the user, 2026-10-22). It used to be hidden only on `/register?flow=full`,
   the link staff hand out; that link still works, it is simply what every
   sign-up now is. Everything past the form is unchanged: full registration →
   pending → admin approval. (Buying on /explore needs no sign-up at all: the
   account is made when the course is paid for.)

   Closed for now (lib/signup.ts, 2026-12-30): Sign in instead, keeping `?from` so a
   link back to a course still lands there after signing in. */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!SIGNUP_OPEN) {
    const from = (await searchParams)['from']
    redirect(typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? `/login?from=${encodeURIComponent(from)}` : '/login')
  }
  return <AuthPage initialMode="register" lockFull />
}
