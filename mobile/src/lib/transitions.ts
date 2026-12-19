import { Platform } from 'react-native'
import { useReduceMotion } from './motion'

/* How screens move when you open one or go back, the same in every stack:
   iOS keeps its own push (with swipe-back, now from anywhere on the screen),
   Android slides the same way instead of its default zoom. With Reduce Motion
   on, screens cross-fade in place. Modals keep sliding up from the bottom. */
export function useStackTransitions() {
  const reduce = useReduceMotion()
  return {
    animation: reduce ? ('fade' as const) : Platform.OS === 'ios' ? ('default' as const) : ('ios_from_right' as const),
    gestureEnabled: true,
    fullScreenGestureEnabled: true,
    animationMatchesGesture: true,
  }
}
