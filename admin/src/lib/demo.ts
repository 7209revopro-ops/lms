import { PUBLIC_PATHS } from '@/lib/publicPaths'

/*
 * The demo (2026-12-23): somebody who came from Root's demo is signed in here as the Super Admin of a made-up LMS.
 * Same website; everything the tab asks then goes to the demo inside the server (backend/src/demo) instead of the live
 * one. The live API refuses a demo sign-in and the demo refuses a live one.
 *
 * Kept per tab, so a live tab and a demo tab can be open side by side. A new tab opens in the demo when this browser
 * has a demo sign-in: showing made-up data under a notice beats showing real data to somebody being shown the demo.
 * Signing in to the live LMS, or "Leave the demo", ends that.
 */
const LIVE = '/api/v1', TAB = 'lms-admin-demo', COOKIE = 'lms_demo_s'
export const DEMO_BASE = `${LIVE}/in-demo`
export const DEMO_SAYS = "This is a demo, so it doesn't call anyone or open other systems."

let here: boolean | null = null
function keep(demo: boolean): void {
  here = demo
  try { sessionStorage.setItem(TAB, demo ? '1' : '0') } catch { /* private mode: this page still knows */ }
}

/** Is this tab in the demo. The sign-in pages never are: they are the live LMS's. */
export function inDemo(): boolean {
  if (typeof window === 'undefined' || PUBLIC_PATHS.has(window.location.pathname)) return false
  if (here === null) {
    let was: string | null = null
    try { was = sessionStorage.getItem(TAB) } catch { /* as above */ }
    keep(was ? was === '1' : document.cookie.split('; ').includes(`${COOKIE}=1`))
  }
  return here!
}

/** Where this tab's calls go: the live API, or the demo. */
export const apiBase = (): string => (inDemo() ? DEMO_BASE : LIVE)

/** Nothing of a live tab may follow into the demo, nor back: whom it was viewing as, which academy it was on. */
function forget(): void {
  try { for (const k of ['lms-impersonation', 'lms-active-org']) sessionStorage.removeItem(k) } catch { /* as above */ }
}
export function enterDemo(): void { forget(); keep(true) }
/** The live sign-in worked: this tab, and new ones, are the live LMS again. */
export function backToLive(): void {
  document.cookie = `${COOKIE}=; path=/; max-age=0`
  if (here || demoTab()) forget()
  keep(false)
}
/** Out of the demo, to the live sign-in page. A full page load, so nothing made up stays in memory. */
export function leaveDemo(query = ''): void { backToLive(); window.location.replace(`/login${query}`) }
/** Was this tab in the demo until the page it is on now. */
export function demoTab(): boolean { try { return sessionStorage.getItem(TAB) === '1' } catch { return here === true } }

/** Is this address another system's: another site, a phone number, an email. The demo's own uploads are not. */
export function elsewhere(to: string): boolean {
  try {
    const u = new URL(to, window.location.href)
    return u.origin !== window.location.origin && !/^(blob|data|javascript):$/.test(u.protocol) && !u.pathname.startsWith(`${DEMO_BASE}/uploads/`)
  } catch { return false }
}
