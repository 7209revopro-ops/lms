import { useSyncExternalStore } from 'react'

/* Where Dee (the helper character) is looking: one of five head turns,
   0 far left … 2 at you … 4 far right. Pages point him at things (a touch,
   a swipe); he looks back at you by himself. */

let turn = 2
let back: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()
const set = (v: number) => { if (v !== turn) { turn = v; subs.forEach(f => f()) } }

/** Look at a head turn (0–4) for a moment, then back at the student. */
export function buddyLook(to: number, holdMs = 1300): void {
  set(Math.max(0, Math.min(4, Math.round(to))))
  if (back) clearTimeout(back)
  back = setTimeout(() => set(2), holdMs)
}

/** Look toward a point on screen: `x` and where he stands, in points. */
export function buddyLookAt(x: number, own: number, width: number): void {
  buddyLook(2 + ((x - own) / Math.max(1, width)) * 5)
}

export function useBuddyTurn(): number {
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => turn)
}
