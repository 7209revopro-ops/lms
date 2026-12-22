import { useEffect, useState } from 'react'
import * as SecureStore from 'expo-secure-store'
import type { AudioPlayer } from 'expo-audio'

/* Short interface sounds: a tap, a tab tick, success, XP, level up, error.
   Made by scripts/make-sounds.py. They follow the phone's silent switch,
   mix under whatever the student is listening to, and can be turned off in
   Profile. expo-audio is loaded lazily so a build without the native module
   (or a test) simply stays quiet. */

export type Sound = 'tap' | 'select' | 'success' | 'xp' | 'levelup' | 'error'

const FILES: Record<Sound, number> = {
  tap: require('../../assets/sounds/tap.wav'),
  select: require('../../assets/sounds/select.wav'),
  success: require('../../assets/sounds/success.wav'),
  xp: require('../../assets/sounds/xp.wav'),
  levelup: require('../../assets/sounds/levelup.wav'),
  error: require('../../assets/sounds/error.wav'),
}
/* Quieter for the frequent ones, so they stay in the background. */
const VOLUME: Record<Sound, number> = { tap: 0.5, select: 0.42, success: 0.7, xp: 0.7, levelup: 0.8, error: 0.6 }

const KEY = 'lms.pref.sounds'
const listeners = new Set<(on: boolean) => void>()
let enabled = true
let audio: typeof import('expo-audio') | null | undefined
const players = new Map<Sound, AudioPlayer>()

function load(): typeof import('expo-audio') | null {
  if (audio !== undefined) return audio
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional native module
    audio = require('expo-audio') as typeof import('expo-audio')
    /* The silent switch silences these; other apps' audio keeps playing. */
    void audio.setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }).catch(() => {})
  } catch {
    audio = null
  }
  return audio
}

function player(s: Sound): AudioPlayer | null {
  const a = load()
  if (!a) return null
  let p = players.get(s)
  if (!p) {
    try { p = a.createAudioPlayer(FILES[s]); p.volume = VOLUME[s]; players.set(s, p) } catch { return null }
  }
  return p
}

/** Plays a sound from the start; does nothing when sounds are off. */
export function play(s: Sound): void {
  if (!enabled) return
  const p = player(s)
  if (!p) return
  try { void p.seekTo(0).catch(() => {}); p.play() } catch { /* never let a sound break a tap */ }
}

/** At launch: the saved choice, then the players for the sounds used most. */
export async function restoreSoundPref(): Promise<void> {
  try { enabled = (await SecureStore.getItemAsync(KEY)) !== 'off' } catch { /* default on */ }
  if (enabled) (['tap', 'select', 'success'] as const).forEach(player)
}

export async function setSoundsOn(on: boolean): Promise<void> {
  enabled = on
  listeners.forEach(l => l(on))
  if (on) play('select')
  try { await SecureStore.setItemAsync(KEY, on ? 'on' : 'off') } catch { /* applied for this session anyway */ }
}

export function useSoundsOn(): boolean {
  const [on, setOn] = useState(enabled)
  useEffect(() => {
    listeners.add(setOn)
    return () => { listeners.delete(setOn) }
  }, [])
  return on
}
