'use client'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useCurrentUser } from '@/lib/api/user'
import { keepViewsFor } from '@/lib/keptViews'
import { bringBackQuery, keepQuery } from '@/lib/useQueryState'

/** Puts a page's filters back when it is opened without any (lib/keptViews.ts). An address with its own — a link
    somebody sent, a dashboard shortcut — is left as it is. Layout effects: before the pages read the address. */
export function KeptFilters({ children }: { children: ReactNode }) {
  const { data: user } = useCurrentUser(), id = user?.id ?? '', pathname = usePathname(), search = useSearchParams().toString()
  const at = useRef(pathname)
  useLayoutEffect(() => {
    at.current = pathname
    if (!id) return
    keepViewsFor(id)
    bringBackQuery()
  }, [id, pathname, search])
  /* Back and Forward within a page step through its filters: what they land on, none included, is what is kept. */
  useLayoutEffect(() => {
    const back = () => { if (window.location.pathname === at.current) keepQuery() }
    window.addEventListener('popstate', back)
    /* Pressing this page's own menu item empties the address, and nothing here re-renders for it: useSearchParams never
       hears of filters written past Next (lib/useQueryState.ts commit). So the address itself is watched. In a
       microtask: clearing a filter forgets it first. */
    let on = true
    const look = () => queueMicrotask(() => { if (on && window.location.pathname === at.current) bringBackQuery() })
    const { pushState, replaceState } = window.history
    const push: History['pushState'] = function (this: History, ...a) { pushState.apply(this, a); look() }
    const swap: History['replaceState'] = function (this: History, ...a) { replaceState.apply(this, a); look() }
    window.history.pushState = push; window.history.replaceState = swap
    return () => {
      on = false
      window.removeEventListener('popstate', back)
      if (window.history.pushState === push) window.history.pushState = pushState
      if (window.history.replaceState === swap) window.history.replaceState = replaceState
    }
  }, [])
  return <>{children}</>
}
