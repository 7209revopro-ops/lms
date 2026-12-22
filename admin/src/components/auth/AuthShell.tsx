'use client'

import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { AlertCircle, CheckCircle2, Moon, Sun } from 'lucide-react'
import { GLIDE, KIconButton, KLogo, KNotice, KRise, KitRoot, setKitTheme, useKitTheme } from '@/components/kit'

/* What every signed-out screen shares (sign in, forgot, reset, arriving from the
   portal). */
export function AuthShell({ children }: { children: ReactNode }) {
  const theme = useKitTheme()
  return (
    <KitRoot className="relative grid min-h-dvh grid-rows-[1fr_auto] px-4 py-6">
      <KIconButton label={theme === 'dark' ? 'Switch to light' : 'Switch to dark'} onClick={() => setKitTheme(theme === 'dark' ? 'light' : 'dark')} className="absolute right-4 top-4">
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </KIconButton>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={GLIDE} className="m-auto w-full max-w-[420px]">
        <div className="mb-7 flex justify-center"><KLogo full className="h-[72px]" /></div>
        <div className="rounded-[16px] border border-k-line bg-k-card p-5 sm:p-8">{children}</div>
      </motion.div>
      <p className="pt-6 text-center text-[13px] text-k-mute">© {new Date().getFullYear()} Delta Institutions</p>
    </KitRoot>
  )
}

export function AuthHeading({ title, children, done }: { title: string; children?: ReactNode; done?: boolean }) {
  return (
    <KRise className="mb-6">
      {done && <CheckCircle2 size={32} aria-hidden className="mb-3 text-k-green" />}
      <h1 className="text-2xl font-bold leading-tight">{title}</h1>
      {children && <p className="mt-1 text-k-mute">{children}</p>}
    </KRise>
  )
}

export function AuthError({ children }: { children: string | null }) {
  return children ? <KNotice tone="red"><span className="flex items-start gap-2"><AlertCircle size={16} aria-hidden className="mt-0.5 flex-none" />{children}</span></KNotice> : null
}

/** 16px text, so a phone does not zoom in, and tall enough for a thumb. */
export const AUTH_FIELD = 'h-12 text-base sm:text-sm'
export const AUTH_BUTTON = 'min-h-12 w-full'
export const AUTH_LINK = 'inline-flex min-h-10 items-center gap-1.5 font-semibold text-k-link hover:underline'
