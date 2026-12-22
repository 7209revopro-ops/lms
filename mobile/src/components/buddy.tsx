import { useCallback, useEffect, useState } from 'react'
import { Animated, Easing, Image, Pressable } from 'react-native'
import { useIsFocused } from 'expo-router/react-navigation'
import { buddyLook, useBuddyTurn } from '@/lib/buddy'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'

/* Dee, the app's helper: a fox cub in a Delta hoodie and a support headset,
   rendered in 3D (scripts/render-buddy.mjs) as layers that share one camera.
   The app stacks them and moves each on its own: he breathes, blinks, turns
   his head to where you touch, waves hello, and hops when tapped. */

const BODY = require('../../assets/buddy/body.png')
const ARM = require('../../assets/buddy/arm.png')
const HAPPY = require('../../assets/buddy/happy.png')
const HEAD = [
  require('../../assets/buddy/head0.png'), require('../../assets/buddy/head1.png'), require('../../assets/buddy/head2.png'),
  require('../../assets/buddy/head3.png'), require('../../assets/buddy/head4.png'),
]
const BLINK = [
  require('../../assets/buddy/blink0.png'), require('../../assets/buddy/blink1.png'), require('../../assets/buddy/blink2.png'),
  require('../../assets/buddy/blink3.png'), require('../../assets/buddy/blink4.png'),
]

type Face = 'open' | 'blink' | 'happy'
/* Where the waving arm meets the body, and the neck, in the picture. */
const SHOULDER = '34.8% 70.4%', NECK = '50% 58%'

type Props = {
  size?: number; onPress?: () => void; label?: string
  /** Wave hello when he first appears. */
  greet?: boolean
  /** Change it to make him hop and wave again. */
  cheer?: number
}

/** Dee on a page of the app: he rests while the page is not the one in front. */
export function Buddy(props: Props) {
  return <BuddyAlways {...props} focused={useIsFocused()} />
}

/** Dee anywhere, also outside the app's pages (the intro). */
export function BuddyAlways({ size = 150, onPress, label, greet = true, cheer = 0, focused = true }: Props & { focused?: boolean }) {
  const reduce = useReduceMotion()
  const target = useBuddyTurn()
  const [turn, setTurn] = useState(2)
  const [face, setFace] = useState<Face>('open')
  const [breath] = useState(() => new Animated.Value(0))
  const [raise] = useState(() => new Animated.Value(0))
  const [swing] = useState(() => new Animated.Value(0))
  const [hop] = useState(() => new Animated.Value(0))
  const live = focused && !reduce

  /* The head turns one picture at a time toward where he is looking. */
  const want = live ? target : 2
  useEffect(() => {
    if (turn === want) return
    const id = setTimeout(() => setTurn(v => v + Math.sign(want - v)), 55)
    return () => clearTimeout(id)
  }, [turn, want])

  /* Breathing, for as long as he is on screen. */
  useEffect(() => {
    if (!live) return
    const a = Animated.loop(Animated.sequence([
      Animated.timing(breath, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(breath, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [breath, live])

  /* He blinks every few seconds, and now and then glances aside. */
  useEffect(() => {
    if (!live) return
    let alive = true
    let next: ReturnType<typeof setTimeout>, open: ReturnType<typeof setTimeout>
    const loop = () => {
      next = setTimeout(() => {
        if (!alive) return
        setFace(f => (f === 'open' ? 'blink' : f))
        open = setTimeout(() => { if (alive) setFace(f => (f === 'blink' ? 'open' : f)) }, 130)
        if (Math.random() < 0.28) buddyLook([0, 1, 1, 3, 3, 4][Math.floor(Math.random() * 6)] ?? 1, 1000)
        loop()
      }, 2200 + Math.random() * 2800)
    }
    loop()
    return () => { alive = false; clearTimeout(next); clearTimeout(open) }
  }, [live])

  const wave = useCallback(() => {
    const to = (v: Animated.Value, value: number, ms: number) =>
      Animated.timing(v, { toValue: value, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    Animated.sequence([
      Animated.spring(raise, { toValue: 1, speed: 14, bounciness: 9, useNativeDriver: true }),
      to(swing, 1, 150), to(swing, -1, 240), to(swing, 1, 240), to(swing, -1, 240), to(swing, 0, 150),
      to(raise, 0, 320),
    ]).start()
  }, [raise, swing])

  useEffect(() => {
    if (!greet || !live) return
    const id = setTimeout(wave, 700)
    return () => clearTimeout(id)
  }, [greet, live, wave])

  /* Tapped: a happy face, a hop and a wave. */
  useEffect(() => {
    if (face !== 'happy') return
    const id = setTimeout(() => setFace('open'), 1600)
    return () => clearTimeout(id)
  }, [face])
  const jump = useCallback(() => {
    setFace('happy')
    if (!reduce) {
      hop.setValue(0)
      Animated.sequence([
        Animated.timing(hop, { toValue: 1, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(hop, { toValue: 0, speed: 16, bounciness: 14, useNativeDriver: true }),
      ]).start()
      wave()
    }
  }, [hop, reduce, wave])
  const tap = () => { haptic.tap(); jump(); onPress?.() }
  useEffect(() => {
    if (!cheer) return
    const id = setTimeout(jump, 120)
    return () => clearTimeout(id)
  }, [cheer, jump])

  const fill = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size }
  const up = hop.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.13] })
  const shown = face === 'happy' ? -1 : turn
  return (
    <Pressable onPress={tap} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={{ width: size, height: size }}>
      {/* His shadow on the ground: it shrinks as he leaves it. */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: size * 0.27, top: size * 0.925, width: size * 0.46, height: size * 0.07,
        borderRadius: size * 0.04, backgroundColor: 'rgba(0,18,60,0.28)',
        transform: [{ scaleX: hop.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) }] }} />
      <Animated.View pointerEvents="none" style={[fill, { transform: [{ translateY: up }] }]}>
        <Animated.Image source={BODY} fadeDuration={0} style={[fill, { transformOrigin: '50% 96%',
          transform: [{ scaleY: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.022] }) }] }]} />
        <Animated.View style={[fill, { transformOrigin: SHOULDER,
          transform: [{ rotate: raise.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '104deg'] }) }] }]}>
          <Animated.Image source={ARM} fadeDuration={0} style={[fill, { transformOrigin: SHOULDER,
            transform: [{ rotate: swing.interpolate({ inputRange: [-1, 1], outputRange: ['-17deg', '17deg'] }) }] }]} />
        </Animated.View>
        <Animated.View style={[fill, { transformOrigin: NECK, transform: [
          { translateY: breath.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.022] }) },
          { rotate: hop.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-5deg'] }) },
        ] }]}>
          {/* Every head stays mounted, so a turn or a blink never flickers. */}
          {HEAD.map((src, i) => <Image key={`h${i}`} source={src} fadeDuration={0} style={[fill, { opacity: shown === i && face === 'open' ? 1 : 0 }]} />)}
          {BLINK.map((src, i) => <Image key={`b${i}`} source={src} fadeDuration={0} style={[fill, { opacity: shown === i && face === 'blink' ? 1 : 0 }]} />)}
          <Image source={HAPPY} fadeDuration={0} style={[fill, { opacity: face === 'happy' ? 1 : 0 }]} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  )
}
