'use client'
import { useEffect, useState } from 'react'
import { logout } from '@/lib/api/user'
import { DEMO_SAYS, elsewhere, inDemo } from '@/lib/demo'
import { useUIStore } from '@/store/ui.store'

/** Shown on every page of the demo (lib/demo.ts), so made-up figures are never taken for real ones. */
export function DemoNotice() {
  const [demo, setDemo] = useState(false)
  useEffect(() => {
    if (!inDemo()) return
    setDemo(true)
    // Meet, Drive, the phone, email and the other portals are real: the demo's links and buttons to them say so and stop.
    const say = () => useUIStore.getState().pushToast({ kind: 'info', title: DEMO_SAYS })
    const onClick = (e: MouseEvent) => {
      const href = (e.target as Element | null)?.closest?.('a[href]')?.getAttribute('href')
      if (href && elsewhere(href)) { e.preventDefault(); e.stopPropagation(); say() }
    }
    const open = window.open
    window.open = (url, ...rest) => { if (url && elsewhere(String(url))) { say(); return null } return open.call(window, url, ...rest) }
    for (const kind of ['click', 'auxclick'] as const) document.addEventListener(kind, onClick, true)
    return () => { window.open = open; for (const kind of ['click', 'auxclick'] as const) document.removeEventListener(kind, onClick, true) }
  }, [])
  if (!demo) return null
  return (
    <div role="status" className="sticky top-[60px] z-20 px-4 py-1.5 text-center text-xs font-medium"
      style={{ background: '#2A2008', borderBottom: '1px solid rgba(245,158,11,0.35)', color: '#FCD34D' }}>
      Demo: everything here is made up. Change anything you like; it starts afresh each day.{' '}
      <button onClick={() => void logout()} className="font-semibold underline underline-offset-2">Leave the demo</button>
    </div>
  )
}
