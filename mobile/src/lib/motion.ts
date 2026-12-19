import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/* Motion follows the phone's Reduce Motion setting: when it is on, every
   animation in the app jumps straight to its end state. Read once per hook
   and kept current while the app is open. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    let alive = true
    void AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setReduce(v) }).catch(() => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
    return () => { alive = false; sub.remove() }
  }, [])
  return reduce
}

/** The app's timings: quick enough to never hold a finger up. */
export const motion = {
  /** A block arriving on screen. */
  enter: 320,
  /** Between siblings arriving one after another; capped so a long list never lags. */
  stagger: 55,
  maxStagger: 6,
  /** A progress bar filling. */
  fill: 700,
  /** The press-in spring. */
  press: { speed: 40, bounciness: 0 },
  release: { speed: 24, bounciness: 6 },
} as const
