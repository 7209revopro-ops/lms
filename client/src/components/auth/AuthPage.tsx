'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, UserPlus } from 'lucide-react'
import { WelcomeHero } from './WelcomeHero'
import { LoginForm } from './LoginForm'
import { SignupQuestions } from './SignupQuestions'
import { SIGNUP_OPEN } from '@/lib/signup'

type AuthMode = 'login' | 'register'

interface AuthPageProps {
  initialMode: AuthMode
  /** Offer Full Registration only — both app/(auth)/register/page.tsx and
      app/(auth)/login/page.tsx pass it. */
  lockFull?: boolean
}

/* The mobile app's sign-in and sign-up. A phone shows them as the app does:
   the welcome card above the form on sign-in, sign-up on its own. From `lg`
   it is a split screen: the welcome card fills the left half, top to bottom,
   and the form sits in the middle of the right half. */
export function AuthPage({ initialMode, lockFull = false }: AuthPageProps) {
  /* Sign-up closed (lib/signup.ts): only Sign in is offered. */
  const [mode, setMode] = useState<AuthMode>(SIGNUP_OPEN ? initialMode : 'login')
  const login = mode === 'login'

  const switchMode = (next: AuthMode) => {
    setMode(next)
    /* Carry the lock, and only the lock. `?flow=full` has to survive a hop
       to Sign in and back, or a reload after it lands on a plain URL and the
       Express tab this link exists to hide is back. Nothing else is carried:
       `?from`, `?method=email` and `?session=expired` were always dropped
       on a hop, and LoginForm / middleware read them from the live URL, so
       carrying them would change what a hop does for everyone else.
       Except `?from` (2026-10-18): a buyer sent here from /explore's Buy now must land back on that
       course's checkout whichever tab they finish on; it changes nothing for anyone who arrived without it. */
    const q = new URLSearchParams()
    if (lockFull) q.set('flow', 'full')
    const from = new URLSearchParams(window.location.search).get('from')
    if (from) q.set('from', from)
    window.history.replaceState(null, '', (next === 'login' ? '/login' : '/register') + (q.toString() ? `?${q}` : ''))
  }

  /* The phone keyboard covers the lower half of the screen, and this page is exactly one screen tall, so a
     field under the keyboard had nowhere to go (the code boxes, 2026-12-30). While the keyboard is up, the
     page gets that much room at the bottom and the field being typed in is brought to the middle of what
     is left. */
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const vv = window.visualViewport, box = scroller.current
    if (!vv || !box) return
    const settle = () => {
      const hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      box.style.paddingBottom = hidden > 80 ? `${hidden}px` : ''
      const at = document.activeElement
      if (hidden > 80 && at instanceof HTMLElement && box.contains(at) && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) {
        (at.closest('label') ?? at).scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
    }
    const onFocus = () => setTimeout(settle, 250)
    vv.addEventListener('resize', settle)
    box.addEventListener('focusin', onFocus)
    return () => { vv.removeEventListener('resize', settle); box.removeEventListener('focusin', onFocus) }
  }, [mode])

  return (
    <div ref={scroller} className="h-dvh w-full overflow-y-auto" key={mode}>
      <div className="mx-auto flex min-h-full w-full max-w-[1120px] flex-col gap-5 px-5 pt-[calc(20px+env(safe-area-inset-top,0px))] sm:px-8 lg:grid lg:max-w-[1760px] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-0 lg:p-4">
        <WelcomeHero
          className={`lg:sticky lg:top-4 lg:block lg:h-[calc(100dvh-32px)] lg:max-w-none lg:self-start ${login ? 'mx-auto w-full max-w-[480px]' : 'hidden'}`}
          title={login ? 'Welcome back' : 'New to Delta?'}
          tag={login ? 'Pick up where you left off: classes, recordings and your streak.' : 'Create your account and start learning with us.'} />

        <div className={`mx-auto flex w-full flex-1 flex-col gap-5 lg:px-2 ${login ? 'max-w-[480px] lg:justify-center lg:py-8' : 'max-w-[560px]'}`}>
          {login
            ? <>
                {/* A phone has the welcome card right above the form; here the form needs its own title. */}
                <div className="auth-in hidden lg:block">
                  <h2 className="text-[32px] leading-10">Sign in</h2>
                  <p className="mt-1.5 text-base font-medium text-[var(--color-text-secondary)]">Enter your email and we will send you a code.</p>
                </div>
                <LoginForm onSwitch={SIGNUP_OPEN ? () => switchMode('register') : undefined} />
                <div className="flex-1 lg:hidden" />
                {SIGNUP_OPEN && <NewHere onClick={() => switchMode('register')} />}
                <p className="pb-5 text-center text-xs text-[var(--color-text-muted)] lg:pb-0">
                  © {new Date().getFullYear()} Delta Institutions ·{' '}
                  <Link href="/privacy" className="hover:underline">Privacy</Link> · <Link href="/terms" className="hover:underline">Terms</Link>
                </p>
              </>
            : <SignupQuestions onSwitch={() => switchMode('login')} />}
        </div>
      </div>
    </div>
  )
}

/** The way in for someone without an account yet. */
function NewHere({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="New here? Create an account"
      className="card-lip auth-in flex w-full items-center gap-3.5 p-4 text-left" style={{ animationDelay: '.35s' }}>
      <span className="nh-badge flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-[#E6F7EC] text-[#1E9E4A]"><UserPlus size={22} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold" style={{ color: 'var(--color-heading)' }}>New to Delta?</span>
        <span className="block text-[13px] font-medium text-[var(--color-text-secondary)]">Create your account in a few minutes.</span>
      </span>
      <ChevronRight size={20} className="nh-arrow shrink-0 text-[var(--color-text-muted)]" />
    </button>
  )
}
