import { useEffect, useState } from 'react'
import { Animated, Easing, Image, StyleSheet, useWindowDimensions } from 'react-native'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'

const LOGO = require('../../assets/splash-icon.png') as number
const LOGO_ON_DARK = require('../../assets/splash-icon-dark.png') as number
/** As app.json draws the native splash, so the hand-over does not jump. */
const SIZE = 120
const BLUE = '#0057B8'
const DOTS = ['#1ED6E0', '#7EF0B5', '#FFD43B', '#FFFFFF', '#1ED6E0', '#7EF0B5', '#FFD43B', '#6EA8FE']

/** The app opening: it starts as the native splash left off, then the logo
    squashes and springs up, a ring and bright dots burst from it, Delta blue
    floods out from the middle and the whole cover fades to show the app.
    About a second, once per launch; only a quick fade with Reduce Motion. */
export function LaunchSplash({ ready }: { ready: boolean }) {
  const { scheme } = useTheme()
  const reduce = useReduceMotion()
  const { width, height } = useWindowDimensions()
  const [gone, setGone] = useState(false)
  const [pop] = useState(() => new Animated.Value(0))
  const [burst] = useState(() => new Animated.Value(0))
  const [fill] = useState(() => new Animated.Value(0))
  const [out] = useState(() => new Animated.Value(0))

  useEffect(() => {
    if (!ready) return
    if (reduce) {
      const a = Animated.timing(out, { toValue: 1, duration: 200, useNativeDriver: true })
      a.start(() => setGone(true))
      return () => a.stop()
    }
    const a = Animated.sequence([
      /* Squash, as if gathering itself… */
      Animated.timing(pop, { toValue: 1, duration: 150, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      /* …then spring up, burst, and flood the screen blue. */
      Animated.parallel([
        Animated.spring(pop, { toValue: 2, speed: 16, bounciness: 14, useNativeDriver: true }),
        Animated.timing(burst, { toValue: 1, duration: 560, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.sequence([
          Animated.delay(240),
          Animated.timing(fill, { toValue: 1, duration: 380, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        ]),
      ]),
      Animated.timing(out, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ])
    const tick = setTimeout(() => haptic.tap(), 150)
    a.start(() => setGone(true))
    return () => { a.stop(); clearTimeout(tick) }
  }, [ready, reduce, pop, burst, fill, out])

  if (gone) return null
  const cover = (Math.hypot(width, height) + 40) / 80
  const logoScale = Animated.multiply(
    pop.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 0.84, 1.2] }),
    out.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }),
  )
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { zIndex: 1000, alignItems: 'center', justifyContent: 'center',
        backgroundColor: scheme === 'dark' ? '#122B4F' : '#FFFFFF', opacity: out.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
      {/* Delta blue, growing from the middle until it covers the screen. */}
      <Animated.View style={{ position: 'absolute', width: 80, height: 80, borderRadius: 40, backgroundColor: BLUE, transform: [{ scale: fill.interpolate({ inputRange: [0, 1], outputRange: [0, cover] }) }] }} />
      {/* A ring that rushes out from the logo. */}
      <Animated.View style={{ position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 6, borderColor: '#1ED6E0',
        opacity: burst.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] }),
        transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.4, 2.6] }) }] }} />
      {/* Bright dots flung out in a circle. */}
      {DOTS.map((c, i) => {
        const a = (i / DOTS.length) * Math.PI * 2 - Math.PI / 2
        const far = 96 + (i % 2) * 26
        return (
          <Animated.View key={i} style={{ position: 'absolute', width: i % 2 ? 9 : 12, height: i % 2 ? 9 : 12, borderRadius: 6, backgroundColor: c,
            opacity: burst.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * far] }) },
              { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * far] }) },
              { scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
            ] }} />
        )
      })}
      {/* The logo; on the blue it turns to its white form. */}
      <Animated.View style={{ width: SIZE, height: SIZE, transform: [{ scale: logoScale }] }}>
        <Image source={scheme === 'dark' ? LOGO_ON_DARK : LOGO} style={{ width: SIZE, height: SIZE }} />
        <Animated.Image source={LOGO_ON_DARK} style={{ position: 'absolute', width: SIZE, height: SIZE, opacity: scheme === 'dark' ? 0 : fill }} />
      </Animated.View>
    </Animated.View>
  )
}
