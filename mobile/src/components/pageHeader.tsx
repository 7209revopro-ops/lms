import { useEffect, useState, type ReactNode } from 'react'
import { Animated, Easing, Text, View } from 'react-native'
import { useCallback } from 'react'
import { useFocusEffect } from 'expo-router'
import { setStatusBarStyle } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Gradient } from './media'

/* The coloured top of a tab's first page: it runs edge to edge and up behind
   the status bar, in place of a navigation bar with a title. It scrolls away
   with the page; StatusStrip keeps the clock readable once it has. */

export const HEADER_BLUE: [string, string] = ['#0A66D4', '#0050AA']

/** Rings and dots that drift in a header's corner. */
export function HeaderDecor() {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) return
    const a = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 4200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 4200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [v, reduce])
  const drift = (x: number, y: number) => ({ transform: [
    { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, x] }) },
    { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, y] }) },
  ] })
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      <Animated.View style={[{ position: 'absolute', right: -70, top: -40, width: 250, height: 250, borderRadius: 125, borderWidth: 30, borderColor: 'rgba(255,255,255,0.06)' }, drift(-10, 12)]} />
      <Animated.View style={[{ position: 'absolute', left: -60, bottom: -90, width: 190, height: 190, borderRadius: 95, backgroundColor: 'rgba(255,255,255,0.05)' }, drift(14, -10)]} />
    </View>
  )
}

/** The room a header leaves for the status bar. */
export function useHeaderTop(): number {
  return useSafeAreaInsets().top
}

/** `bleed` is the padding of the list it sits in, which it reaches out over. */
export function PageHeader({ title, subtitle, tones = HEADER_BLUE, lip = '#003D80', right, children, bleed = 16 }: {
  title?: string; subtitle?: string; tones?: [string, string]; lip?: string
  right?: ReactNode; children?: ReactNode; bleed?: number
}) {
  const { fonts } = useTheme()
  const top = useHeaderTop()
  return (
    <View style={{ marginHorizontal: -bleed, marginTop: -bleed }}>
      {/* The same colour above, for when the page is pulled down. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: -700, height: 720, backgroundColor: tones[0] }} />
      <View style={{ backgroundColor: lip, borderBottomLeftRadius: 34, borderBottomRightRadius: 34, paddingBottom: 6 }}>
        <Gradient vertical colors={tones} style={{ paddingTop: top + 14, paddingHorizontal: 20, paddingBottom: 22, gap: 16,
          borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: 'hidden' }}>
          <HeaderDecor />
          {(!!title || !!right) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 4 }}>
                {!!title && <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 35, color: '#fff' }}>{title}</Text>}
                {!!subtitle && <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.86)' }}>{subtitle}</Text>}
              </View>
              {right}
            </View>
          )}
          {children}
        </Gradient>
      </View>
    </View>
  )
}

/** A strip of the header's colour behind the status bar, fixed over the page,
    with the clock in white while the page is the one on screen. */
export function StatusStrip({ color = HEADER_BLUE[0] }: { color?: string }) {
  const insets = useSafeAreaInsets()
  /* White clock on the coloured top. Said again shortly after: on a page's
     first load something puts it back to dark a moment after it opens. */
  useFocusEffect(useCallback(() => {
    setStatusBarStyle('light')
    const ids = [400, 1200, 2500].map(ms => setTimeout(() => setStatusBarStyle('light'), ms))
    return () => ids.forEach(clearTimeout)
  }, []))
  return <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top, backgroundColor: color }} />
}
