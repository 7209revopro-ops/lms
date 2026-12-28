'use client'
/* How the kit moves. Quick, and only to show where a thing came from or what
   changed. KitRoot turns movement off for people who asked their device for less
   of it (fades stay). */
import { useSyncExternalStore, type ReactNode } from 'react'
import { motion } from 'framer-motion'

export const SPRING = { type: 'spring', stiffness: 480, damping: 38 } as const
/** For panels: arrives without swinging past its edge. */
export const GLIDE = { type: 'spring', stiffness: 380, damping: 40 } as const

/** Is the window narrower than this? False on the server: use it for things that open on a press, and CSS for the page itself. */
export function useNarrow(px: number): boolean {
  const q = `(max-width: ${px - 1}px)`
  return useSyncExternalStore(fn => { const m = window.matchMedia(q); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn) }, () => window.matchMedia(q).matches, () => false)
}

/** A block of the page that rises into place; `i` is its turn. */
export function KRise({ children, i = 0, className }: { children: ReactNode; i?: number; className?: string }) {
  return <motion.div className={className} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...GLIDE, delay: Math.min(i, 8) * 0.05 }}>{children}</motion.div>
}
