import { useEffect, useState, type ReactNode } from 'react'
import { Animated, Easing, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { useReduceMotion } from '@/lib/motion'

/* Small moving touches shared by the cards: things that pop in, float,
   count up, pulse, or catch the light. All stand still with Reduce Motion. */

/** Springs in from small, after a delay: for icons and medals in a row. */
export function Pop({ children, delay = 0, style, accessible, accessibilityLabel }: {
  children: ReactNode; delay?: number; style?: StyleProp<ViewStyle>; accessible?: boolean; accessibilityLabel?: string
}) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { v.setValue(1); return }
    const a = Animated.spring(v, { toValue: 1, delay, speed: 10, bounciness: 14, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [v, reduce, delay])
  return (
    <Animated.View accessible={accessible} accessibilityLabel={accessibilityLabel} style={[style, { opacity: v.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
      {children}
    </Animated.View>
  )
}

/** Drifts up and down for ever, a few points: for things that should feel alive. */
export function Float({ children, by = 4, ms = 1600, delay = 0, style }: {
  children?: ReactNode; by?: number; ms?: number; delay?: number; style?: StyleProp<ViewStyle>
}) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) return
    const a = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: ms, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [v, reduce, ms, delay])
  return <Animated.View style={[style, { transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -by] }) }] }]}>{children}</Animated.View>
}

/** A band of light that crosses its parent every few seconds. The parent
    must clip (overflow: 'hidden'). */
export function Shine({ every = 3200, width = 60, delay = 600 }: { every?: number; width?: number; delay?: number }) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  const [span, setSpan] = useState(0)
  useEffect(() => {
    if (reduce || !span) return
    const a = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.delay(every),
    ]))
    a.start()
    return () => a.stop()
  }, [v, reduce, span, every, delay])
  return (
    <View pointerEvents="none" onLayout={e => setSpan(e.nativeEvent.layout.width)} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      {!reduce && span > 0 && (
        <Animated.View style={{ position: 'absolute', top: -20, bottom: -20, left: 0, width, backgroundColor: 'rgba(255,255,255,0.28)',
          transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-width * 2, span + width] }) }, { rotate: '18deg' }] }} />
      )}
    </View>
  )
}

/** Rings that spread out and fade from behind an icon. */
export function Pulse({ size, color }: { size: number; color: string }) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) return
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1900, easing: Easing.out(Easing.quad), useNativeDriver: true }))
    a.start()
    return () => a.stop()
  }, [v, reduce])
  if (reduce) return null
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color,
      opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.7] }) }] }} />
  )
}

/** A number that counts up to its value when it appears or changes. */
export function CountUp({ value, format = n => n.toLocaleString('en-US'), style }: {
  value: number; format?: (n: number) => string; style?: StyleProp<TextStyle>
}) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (reduce) return
    const id = v.addListener(x => setShown(Math.round(x.value)))
    const a = Animated.timing(v, { toValue: value, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false })
    a.start()
    return () => { a.stop(); v.removeListener(id) }
  }, [v, value, reduce])
  return <Text style={style}>{format(reduce ? value : shown)}</Text>
}
