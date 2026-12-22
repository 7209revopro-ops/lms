import { createContext, useContext, useSyncExternalStore } from 'react'
import { Platform, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'

/* The floating dock on iPhones older than iOS 26. From iOS 26 the system draws
   its own (NativeTabs); before that its bar is a plain full-width strip, so the
   app draws one of its own in the same shape: components/dock.tsx. */
export const OWN_DOCK = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) < 26

export const DOCK_HEIGHT = 62

/** How far the dock floats above the bottom edge: Apple's own distance, and a
    little less on phones with a home button. */
export const dockBottom = (insetBottom: number) => (insetBottom > 0 ? 21 : 12)

/** The room at the bottom of a tab's page that our dock covers. 0 where the
    system draws the bar, which makes its own room. */
export const DockSpaceContext = createContext(0)
export const useDockSpace = () => useContext(DockSpaceContext)

/* Small while the page scrolls down, whole again on the way up. */
let small = false
let lastY = 0
let travel = 0
const listeners = new Set<() => void>()

export function setDockSmall(v: boolean): void {
  travel = 0
  if (small === v) return
  small = v
  listeners.forEach(l => l())
}

export function useDockSmall(): boolean {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => small)
}

/** Every page's scrolling passes through here (RevealScrollView and friends). */
export function trackDockScroll(e: NativeSyntheticEvent<NativeScrollEvent>): void {
  if (!OWN_DOCK) return
  const { contentOffset: { y }, contentSize, layoutMeasurement } = e.nativeEvent
  const step = y - lastY
  lastY = y
  if (y <= 8) { setDockSmall(false); return }
  /* The bounce at the end of a page is not the finger going back up; a jump is
     another page reporting, not a scroll. */
  if (y + layoutMeasurement.height >= contentSize.height || Math.abs(step) > 400) return
  travel = Math.sign(step) === Math.sign(travel) ? travel + step : step
  if (travel > 24) setDockSmall(true)
  else if (travel < -24) setDockSmall(false)
}
