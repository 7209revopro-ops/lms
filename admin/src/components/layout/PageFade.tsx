'use client'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { animate } from 'framer-motion'

/** Fades a page in when the address changes. Only opacity, and cleared at the end: a
    leftover transform would trap the older pages' own `fixed` pop-ups inside it. */
export function PageFade({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), pathname = usePathname()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const clear = () => { el.style.opacity = ''; el.style.willChange = '' }
    const run = animate(el, { opacity: [0, 1] }, { duration: 0.22, ease: 'easeOut' })
    void run.then(clear)
    return () => { run.stop(); clear() }
  }, [pathname])
  return <div ref={ref}>{children}</div>
}
