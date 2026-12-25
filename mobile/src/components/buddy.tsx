import { useCallback, useEffect, useState } from 'react'
import { Animated, Easing, Image, Pressable } from 'react-native'
import { useIsFocused } from 'expo-router/react-navigation'
import { buddyLook, useBuddyAct, useBuddyLook, useBuddyTurn, type Look, type Move } from '@/lib/buddy'
import { ARM, ARM2, BLINK, BODY, HAPPY, HAT, HEAD } from '@/lib/buddyAssets'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'

/* Dee, the app's character: a chibi kid the student can dress up, rendered in
   3D (scripts/render-buddy.mjs) as layers that share one camera. The app
   stacks them and moves each on its own: he breathes, sways, blinks, turns
   his head to where you touch, and waves, jumps, cheers, dances, looks
   around and nods. See docs/MOBILE_CHARACTER.md. */

type Face = 'open' | 'blink' | 'happy'
/* Where each arm meets the body, and the neck, in the picture. */
const SHOULDER = '39.1% 69.4%', SHOULDER2 = '60.9% 69.4%', NECK = '50% 58%'
const AHEAD = 3

type Props = {
  size?: number; onPress?: () => void; label?: string
  /** Wave hello when he first appears. */
  greet?: boolean
  /** Change it to make him cheer again. */
  cheer?: number
  /** Wear this instead of what the student chose. */
  look?: Partial<Look>
}

/** Dee on a page of the app: he rests while the page is not the one in front. */
export function Buddy(props: Props) {
  return <BuddyAlways {...props} focused={useIsFocused()} />
}

/** Dee anywhere, also outside the app's pages (the intro). */
export function BuddyAlways({ size = 150, onPress, label, greet = true, cheer = 0, focused = true, look }: Props & { focused?: boolean }) {
  const reduce = useReduceMotion()
  const target = useBuddyTurn()
  const asked = useBuddyAct()
  const chosen = useBuddyLook()
  const { hat, outfit } = { ...chosen, ...look }
  const [turn, setTurn] = useState(AHEAD)
  const [face, setFace] = useState<Face>('open')
  const [breath] = useState(() => new Animated.Value(0))
  const [sway] = useState(() => new Animated.Value(0))
  const [armL] = useState(() => new Animated.Value(0)) // 0 down … 1 raised
  const [armR] = useState(() => new Animated.Value(0))
  const [swing] = useState(() => new Animated.Value(0)) // the wave itself, -1 … 1
  const [hop] = useState(() => new Animated.Value(0))
  const [rock] = useState(() => new Animated.Value(0)) // the whole of him leaning, -1 … 1
  const [nod] = useState(() => new Animated.Value(0))
  const live = focused && !reduce

  /* The head turns one picture at a time toward where he is looking. */
  const want = live ? target : AHEAD
  useEffect(() => {
    if (turn === want) return
    const id = setTimeout(() => setTurn(v => v + Math.sign(want - v)), 42)
    return () => clearTimeout(id)
  }, [turn, want])

  /* Breathing and a slow sway, for as long as he is on screen. */
  useEffect(() => {
    if (!live) return
    const loop = (v: Animated.Value, ms: number) => Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    const a = loop(breath, 1500), b = loop(sway, 2300)
    a.start(); b.start()
    return () => { a.stop(); b.stop() }
  }, [breath, sway, live])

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
        if (Math.random() < 0.28) buddyLook([0, 1, 2, 4, 5, 6][Math.floor(Math.random() * 6)] ?? 2, 1000)
        loop()
      }, 2200 + Math.random() * 2800)
    }
    loop()
    return () => { alive = false; clearTimeout(next); clearTimeout(open) }
  }, [live])

  const play = useCallback((move: Move) => {
    if (reduce) return
    const to = (v: Animated.Value, value: number, ms: number, ease = Easing.inOut(Easing.quad)) =>
      Animated.timing(v, { toValue: value, duration: ms, easing: ease, useNativeDriver: true })
    const up = (v: Animated.Value) => Animated.spring(v, { toValue: 1, speed: 14, bounciness: 9, useNativeDriver: true })
    const jump = (height = 1) => Animated.sequence([
      to(hop, height, 190, Easing.out(Easing.quad)),
      Animated.spring(hop, { toValue: 0, speed: 16, bounciness: 14, useNativeDriver: true }),
    ])
    const shake = () => Animated.sequence([to(swing, 1, 150), to(swing, -1, 230), to(swing, 1, 230), to(swing, -1, 230), to(swing, 0, 150)])
    if (move === 'wave') {
      Animated.sequence([up(armL), shake(), to(armL, 0, 320)]).start()
    } else if (move === 'jump') {
      setFace('happy')
      jump().start()
    } else if (move === 'cheer') {
      setFace('happy')
      Animated.sequence([
        Animated.parallel([up(armL), up(armR), jump()]),
        Animated.parallel([shake(), jump(0.6)]),
        Animated.parallel([to(armL, 0, 320), to(armR, 0, 320)]),
      ]).start()
    } else if (move === 'dance') {
      setFace('happy')
      const beat = (side: number) => Animated.parallel([
        to(rock, side, 260), to(side > 0 ? armL : armR, 1, 260), to(side > 0 ? armR : armL, 0.15, 260),
        Animated.sequence([to(hop, 0.35, 130, Easing.out(Easing.quad)), to(hop, 0, 130, Easing.in(Easing.quad))]),
      ])
      Animated.sequence([beat(1), beat(-1), beat(1), beat(-1), beat(1), beat(-1),
        Animated.parallel([to(rock, 0, 260), to(armL, 0, 300), to(armR, 0, 300)])]).start()
    } else if (move === 'around') {
      buddyLook(0, 620)
      setTimeout(() => buddyLook(6, 760), 640)
    } else {
      Animated.sequence([to(nod, 1, 150), to(nod, 0, 170), to(nod, 1, 150), to(nod, 0, 220)]).start()
    }
  }, [armL, armR, hop, nod, reduce, rock, swing])

  /* A happy face clears by itself. */
  useEffect(() => {
    if (face !== 'happy') return
    const id = setTimeout(() => setFace('open'), 1900)
    return () => clearTimeout(id)
  }, [face])

  useEffect(() => {
    if (!greet || !live) return
    const id = setTimeout(() => play('wave'), 700)
    return () => clearTimeout(id)
  }, [greet, live, play])

  /* Moves asked of every Dee (the studio's buttons), and this one's cheers. */
  useEffect(() => {
    if (!asked.n || !live) return
    const id = setTimeout(() => play(asked.move), 0)
    return () => clearTimeout(id)
  }, [asked, live, play])
  useEffect(() => {
    if (!cheer) return
    const id = setTimeout(() => play('cheer'), 120)
    return () => clearTimeout(id)
  }, [cheer, play])

  const tap = () => { haptic.tap(); play('cheer'); onPress?.() }

  const fill = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size }
  const shown = face === 'happy' ? -1 : turn
  const hatFrames = hat === 'none' ? null : HAT[hat]
  const rad = (v: Animated.AnimatedAddition) => v.interpolate({ inputRange: [-4, 4], outputRange: ['-4rad', '4rad'] })
  const raise = (v: Animated.Value, side: 1 | -1) => v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${side * 112}deg`] })
  return (
    <Pressable onPress={tap} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={{ width: size, height: size }}>
      {/* His shadow on the ground: it shrinks as he leaves it. */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: size * 0.31, top: size * 0.945, width: size * 0.38, height: size * 0.055,
        borderRadius: size * 0.03, backgroundColor: 'rgba(0,18,60,0.28)',
        transform: [{ scaleX: hop.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) }] }} />
      <Animated.View pointerEvents="none" style={[fill, { transformOrigin: '50% 97%', transform: [
        { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.14] }) },
        { rotate: rad(Animated.add(rock.interpolate({ inputRange: [-1, 1], outputRange: [-0.12, 0.12] }), sway.interpolate({ inputRange: [0, 1], outputRange: [-0.012, 0.012] }))) },
      ] }]}>
        <Animated.Image source={BODY[outfit]} fadeDuration={0} style={[fill, { transformOrigin: '50% 97%',
          transform: [{ scaleY: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.02] }) }] }]} />
        <Animated.View style={[fill, { transformOrigin: SHOULDER, transform: [{ rotate: raise(armL, 1) }] }]}>
          <Animated.Image source={ARM[outfit]} fadeDuration={0} style={[fill, { transformOrigin: SHOULDER,
            transform: [{ rotate: swing.interpolate({ inputRange: [-1, 1], outputRange: ['-17deg', '17deg'] }) }] }]} />
        </Animated.View>
        <Animated.View style={[fill, { transformOrigin: SHOULDER2, transform: [{ rotate: raise(armR, -1) }] }]}>
          <Animated.Image source={ARM2[outfit]} fadeDuration={0} style={[fill, { transformOrigin: SHOULDER2,
            transform: [{ rotate: swing.interpolate({ inputRange: [-1, 1], outputRange: ['17deg', '-17deg'] }) }] }]} />
        </Animated.View>
        <Animated.View style={[fill, { transformOrigin: NECK, transform: [
          { translateY: Animated.add(breath.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.016] }), nod.interpolate({ inputRange: [0, 1], outputRange: [0, size * 0.03] })) },
          { rotate: rad(Animated.add(hop.interpolate({ inputRange: [0, 1], outputRange: [0, -0.07] }),
            Animated.add(rock.interpolate({ inputRange: [-1, 1], outputRange: [0.09, -0.09] }), sway.interpolate({ inputRange: [0, 1], outputRange: [0.02, -0.02] })))) },
        ] }]}>
          {/* Every head stays mounted, so a turn or a blink never flickers. */}
          {HEAD.map((src, i) => <Image key={`h${i}`} source={src} fadeDuration={0} style={[fill, { opacity: shown === i && face === 'open' ? 1 : 0 }]} />)}
          {BLINK.map((src, i) => <Image key={`b${i}`} source={src} fadeDuration={0} style={[fill, { opacity: shown === i && face === 'blink' ? 1 : 0 }]} />)}
          <Image source={HAPPY} fadeDuration={0} style={[fill, { opacity: face === 'happy' ? 1 : 0 }]} />
          {hatFrames?.map((src, i) => <Image key={`${hat}${i}`} source={src} fadeDuration={0} style={[fill, { opacity: (face === 'happy' ? AHEAD : turn) === i ? 1 : 0 }]} />)}
        </Animated.View>
      </Animated.View>
    </Pressable>
  )
}
