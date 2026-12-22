'use client'
import './kit.css'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'
import { cn } from '@/lib/utils'
import { THEME_KEY as KEY } from './theme-script'

/* Light or dark, kept per browser. Light to start with (redesign plan, 2026-12-22). */
export type KitTheme = 'light' | 'dark'
const listeners = new Set<() => void>()
let memory: KitTheme | null = null

function read(): KitTheme {
  if (memory) return memory
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light' } catch { return 'light' }
}
function subscribe(fn: () => void) {
  const other = (e: StorageEvent) => { if (e.key === KEY) { memory = null; fn() } }
  listeners.add(fn); window.addEventListener('storage', other)
  return () => { listeners.delete(fn); window.removeEventListener('storage', other) }
}
export function setKitTheme(t: KitTheme) {
  memory = t
  try { localStorage.setItem(KEY, t) } catch { /* private mode: lasts for this tab */ }
  listeners.forEach(fn => fn())
}
export const useKitTheme = () => useSyncExternalStore<KitTheme>(subscribe, read, () => 'light')

/** Once, round the whole app. The colours sit on <body class="kit">, so pop-ups drawn outside the page have them too. */
export function KitProvider({ children }: { children: ReactNode }) {
  const theme = useKitTheme()
  useEffect(() => { document.body.dataset.theme = theme }, [theme])
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}

/** A page or a bar of the frame, on the page's background. */
export function KitRoot({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('bg-k-page', className)}>{children}</div>
}
