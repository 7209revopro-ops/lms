'use client'
import './kit.css'
import { useSyncExternalStore, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/* Light or dark, kept per browser. Light to start with (redesign plan, 2026-12-22). */
export type KitTheme = 'light' | 'dark'
const KEY = 'lms-admin-theme'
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

/** Wraps anything redesigned. Dialogs and menus render inside it, so they keep its colours. */
export function KitRoot({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('kit bg-k-page', className)} data-theme={useKitTheme()}>{children}</div>
}
