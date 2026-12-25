import { useSyncExternalStore } from 'react'
import * as SecureStore from 'expo-secure-store'

/* Dee, the app's character (docs/MOBILE_CHARACTER.md): where he is looking,
   what he is wearing and which move he was last asked for. One store, so
   every Dee in the app agrees. */

/* ---------- where he looks ---------- */

/** Head turns: 0 far left … 3 at you … 6 far right. */
export const TURNS = 7
const AHEAD = 3
let turn = AHEAD
let back: ReturnType<typeof setTimeout> | undefined
const turnSubs = new Set<() => void>()
const setTurn = (v: number) => { if (v !== turn) { turn = v; turnSubs.forEach(f => f()) } }

/** Look at a head turn (0–6) for a moment, then back at the student. */
export function buddyLook(to: number, holdMs = 1300): void {
  setTurn(Math.max(0, Math.min(TURNS - 1, Math.round(to))))
  if (back) clearTimeout(back)
  back = setTimeout(() => setTurn(AHEAD), holdMs)
}

/** Look toward a point on screen: `x` and where he stands, in points. */
export function buddyLookAt(x: number, own: number, width: number): void {
  buddyLook(AHEAD + ((x - own) / Math.max(1, width)) * 7)
}

export function useBuddyTurn(): number {
  return useSyncExternalStore(f => { turnSubs.add(f); return () => { turnSubs.delete(f) } }, () => turn)
}

/* ---------- what he wears ---------- */

export const HATS = ['none', 'headset', 'grad', 'explorer', 'fox', 'crown'] as const
export const OUTFITS = ['delta', 'explorer', 'sport', 'royal'] as const
export const SCENES = ['campus', 'sunset', 'forest', 'space'] as const
export type Hat = typeof HATS[number]
export type Outfit = typeof OUTFITS[number]
export type SceneName = typeof SCENES[number]
export type Look = { hat: Hat; outfit: Outfit; scene: SceneName }

const KEY = 'lms.buddy.look'
let look: Look = { hat: 'headset', outfit: 'delta', scene: 'campus' }
const lookSubs = new Set<() => void>()
const has = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v)

/* Read once, when the app starts; a look saved by an older version that
   names something no longer there falls back piece by piece. */
SecureStore.getItemAsync(KEY).then(raw => {
  if (!raw) return
  const v = JSON.parse(raw) as Partial<Look>
  look = { hat: has(HATS, v.hat) ? v.hat : look.hat, outfit: has(OUTFITS, v.outfit) ? v.outfit : look.outfit, scene: has(SCENES, v.scene) ? v.scene : look.scene }
  lookSubs.forEach(f => f())
}).catch(() => {})

export function setBuddyLook(change: Partial<Look>): void {
  look = { ...look, ...change }
  lookSubs.forEach(f => f())
  void SecureStore.setItemAsync(KEY, JSON.stringify(look)).catch(() => {})
}

export function useBuddyLook(): Look {
  return useSyncExternalStore(f => { lookSubs.add(f); return () => { lookSubs.delete(f) } }, () => look)
}

/* ---------- his moves ---------- */

export const MOVES = ['wave', 'jump', 'cheer', 'dance', 'around', 'nod'] as const
export type Move = typeof MOVES[number]

/* The last move asked for, and a count so the same one can be asked twice. */
let act: { move: Move; n: number } = { move: 'wave', n: 0 }
const actSubs = new Set<() => void>()

/** Ask every Dee on screen to do a move. */
export function buddyAct(move: Move): void {
  act = { move, n: act.n + 1 }
  actSubs.forEach(f => f())
}

export function useBuddyAct(): { move: Move; n: number } {
  return useSyncExternalStore(f => { actSubs.add(f); return () => { actSubs.delete(f) } }, () => act)
}
