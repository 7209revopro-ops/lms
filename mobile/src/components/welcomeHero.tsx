import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Animated, Easing, Image, Text, View } from 'react-native'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Chunky } from './game'
import { Glyph } from './ui'

type Icon = ComponentProps<typeof Glyph>['name']

const FACE = '#0057B8'
const LIP = '#003D80'
const GOLD = '#FFD43B'

/** The sign-in page's welcome, alive: the card drops in, the badge lands and
    keeps floating over a pulsing halo, the title arrives letter by letter with
    a waving hand, the perks pop in and take turns hopping, game pieces bob in
    the corner, stars twinkle and a shine crosses the card now and then.
    With Reduce Motion on, everything is simply drawn in place. */
export function WelcomeHero({ title, tag, perks }: { title: string; tag: string; perks: { icon: Icon; label: string }[] }) {
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [drop] = useState(() => new Animated.Value(0))
  const [tagIn] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { drop.setValue(1); tagIn.setValue(1); return }
    const a = Animated.parallel([
      Animated.spring(drop, { toValue: 1, speed: 7, bounciness: 10, useNativeDriver: true }),
      Animated.timing(tagIn, { toValue: 1, duration: 420, delay: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ])
    a.start()
    return () => a.stop()
  }, [drop, tagIn, reduce])

  return (
    <Animated.View style={{ marginTop: 12, opacity: drop.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
      transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] }) },
        { scale: drop.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}>
      <Chunky face={FACE} lip={LIP} radius={28} style={{ padding: 20, gap: 16, overflow: 'hidden' }}>
        <Backdrop />
        <Floater icon="trophy" top={14} right={18} size={22} delay={500} />
        <Floater icon="flame" top={66} right={66} size={18} delay={680} />
        <Floater icon="star" top={108} right={14} size={16} delay={860} />
        <Floater icon="rocket" top={12} right={104} size={15} delay={1040} />

        <Logo />

        <View style={{ gap: 4 }}>
          <View accessible accessibilityRole="header" accessibilityLabel={title} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 }}>
            <Letters text={title} style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: '#fff' }} />
            <Wave />
          </View>
          <Animated.Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.88)',
            opacity: tagIn, transform: [{ translateY: tagIn.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>{tag}</Animated.Text>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {perks.map((p, i) => (
            <Perk key={p.label} index={i} count={perks.length}>
              <Glyph name={p.icon} size={15} color="#fff" />
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#fff' }}>{p.label}</Text>
            </Perk>
          ))}
        </View>
      </Chunky>
    </Animated.View>
  )
}

/** A value that swings 0 → 1 → 0 for ever. */
function useSwing(duration: number, delay = 0) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) return
    const a = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [v, duration, delay, reduce])
  return v
}

/** Behind everything: a ring that turns slowly, a blob that breathes, a few
    twinkling stars and the shine that sweeps across. */
function Backdrop() {
  const reduce = useReduceMotion()
  const [turn] = useState(() => new Animated.Value(0))
  const [shine] = useState(() => new Animated.Value(0))
  const breathe = useSwing(2600)
  useEffect(() => {
    if (reduce) return
    const a = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 24000, easing: Easing.linear, useNativeDriver: true }))
    const b = Animated.loop(Animated.sequence([
      Animated.delay(1400),
      Animated.timing(shine, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(shine, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.delay(3200),
    ]))
    a.start(); b.start()
    return () => { a.stop(); b.stop() }
  }, [turn, shine, reduce])
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      {/* The ring carries two beads, so its turning shows. */}
      <Animated.View style={{ position: 'absolute', right: -70, top: -70, width: 220, height: 220,
        transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
        <View style={{ position: 'absolute', left: 0, top: 0, width: 220, height: 220, borderRadius: 110, borderWidth: 24, borderColor: 'rgba(255,255,255,0.07)' }} />
        <View style={{ position: 'absolute', left: 104, bottom: 6, width: 12, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.35)' }} />
        <View style={{ position: 'absolute', left: 8, top: 104, width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.28)' }} />
      </Animated.View>
      <Animated.View style={{ position: 'absolute', left: -50, bottom: -80, width: 160, height: 160, borderRadius: 80, backgroundColor: 'rgba(255,255,255,0.06)',
        transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }] }} />
      <Twinkle left="46%" top={22} size={10} delay={0} />
      <Twinkle left="58%" top={150} size={8} delay={900} />
      <Twinkle left="30%" top={96} size={7} delay={1700} />
      <Twinkle left="86%" top={176} size={9} delay={400} />
      {!reduce && (
        <Animated.View style={{ position: 'absolute', top: -60, bottom: -60, left: 0, width: 70, backgroundColor: 'rgba(255,255,255,0.13)',
          transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-160, 520] }) }, { rotate: '18deg' }] }} />
      )}
    </View>
  )
}

function Twinkle({ left, top, size, delay }: { left: `${number}%`; top: number; size: number; delay: number }) {
  const v = useSwing(900, delay)
  return (
    <Animated.View style={{ position: 'absolute', left, top, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.9] }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.15] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) }] }}>
      <Glyph name="sparkles" size={size} color="#fff" />
    </Animated.View>
  )
}

/** The app's badge: springs in tilted, then floats, over a halo that pulses out. */
function Logo() {
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(0))
  const [halo] = useState(() => new Animated.Value(0))
  const float = useSwing(1800, 900)
  useEffect(() => {
    if (reduce) { pop.setValue(1); return }
    const a = Animated.spring(pop, { toValue: 1, delay: 260, speed: 8, bounciness: 16, useNativeDriver: true })
    const b = Animated.loop(Animated.sequence([
      Animated.delay(900),
      Animated.timing(halo, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(halo, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]))
    a.start(); b.start()
    return () => { a.stop(); b.stop() }
  }, [pop, halo, reduce])
  return (
    <View style={{ width: 72, height: 72 }}>
      {!reduce && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 72, height: 72, borderRadius: 22, backgroundColor: '#fff',
          opacity: halo.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
          transform: [{ scale: halo.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }] }} />
      )}
      <Animated.View style={{ width: 72, height: 72, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 5, borderBottomColor: 'rgba(0,0,0,0.18)',
        transform: [
          { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) },
          { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
          { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['-40deg', '-6deg'] }) },
          { rotate: float.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '5deg'] }) },
        ] }}>
        <Image source={require('../../assets/icon.png')} style={{ width: 56, height: 56, borderRadius: 14 }} accessibilityIgnoresInvertColors />
      </Animated.View>
    </View>
  )
}

/** The title, each letter jumping up into place after the one before. Words
    stay whole, so a long title wraps between them. */
function Letters({ text, style }: { text: string; style: object }) {
  const reduce = useReduceMotion()
  const [vals] = useState(() => Array.from(text, () => new Animated.Value(0)))
  useEffect(() => {
    if (reduce) { vals.forEach(v => v.setValue(1)); return }
    const a = Animated.sequence([
      Animated.delay(380),
      Animated.stagger(38, vals.map(v => Animated.spring(v, { toValue: 1, speed: 14, bounciness: 14, useNativeDriver: true }))),
    ])
    a.start()
    return () => a.stop()
  }, [vals, reduce])
  const words = text.split(' ')
  /* Where each word's first letter sits in the whole title. */
  const starts = words.map((_, w) => words.slice(0, w).reduce((n, x) => n + x.length + 1, 0))
  return (
    <>
      {words.map((word, w) => {
        const start = starts[w] ?? 0
        return (
          <View key={w} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row' }}>
            {Array.from(word, (ch, i) => {
              const v = vals[start + i]
              return (
                <Animated.Text key={i} style={[style, v && { opacity: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
                  transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }] }]}>{ch}</Animated.Text>
              )
            })}
          </View>
        )
      })}
    </>
  )
}

/** A hand that pops in after the title and waves, then waves again every few seconds. */
function Wave() {
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(0))
  const [wave] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { pop.setValue(1); return }
    const swing = (to: number) => Animated.timing(wave, { toValue: to, duration: 130, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    const a = Animated.spring(pop, { toValue: 1, delay: 900, speed: 12, bounciness: 18, useNativeDriver: true })
    const b = Animated.loop(Animated.sequence([
      Animated.delay(1300), swing(1), swing(-1), swing(1), swing(-1), swing(0), Animated.delay(2600),
    ]))
    a.start(); b.start()
    return () => { a.stop(); b.stop() }
  }, [pop, wave, reduce])
  return (
    <Animated.Text accessibilityElementsHidden importantForAccessibility="no" style={{ fontSize: 26, lineHeight: 36,
      opacity: pop.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
      transform: [{ scale: pop }, { rotate: wave.interpolate({ inputRange: [-1, 1], outputRange: ['-16deg', '20deg'] }) }] }}>👋</Animated.Text>
  )
}

/** A perk pill: pops in after its neighbours, then the pills take turns to hop. */
function Perk({ children, index, count }: { children: ReactNode; index: number; count: number }) {
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(0))
  const [hop] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { pop.setValue(1); return }
    const a = Animated.spring(pop, { toValue: 1, delay: 1000 + index * 130, speed: 12, bounciness: 16, useNativeDriver: true })
    const b = Animated.loop(Animated.sequence([
      Animated.delay(2200 + index * 260),
      Animated.timing(hop, { toValue: 1, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(hop, { toValue: 0, speed: 16, bounciness: 14, useNativeDriver: true }),
      Animated.delay(2400 + (count - index) * 260),
    ]))
    a.start(); b.start()
    return () => { a.stop(); b.stop() }
  }, [pop, hop, index, count, reduce])
  return (
    <Animated.View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7,
      borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.16)', opacity: pop.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
      transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }, { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -7] }) }] }}>
      {children}
    </Animated.View>
  )
}

/** A gold game piece in the corner: pops in, then bobs and tilts. */
function Floater({ icon, top, right, size, delay }: { icon: Icon; top: number; right: number; size: number; delay: number }) {
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(0))
  const bob = useSwing(1500 + size * 20, delay)
  useEffect(() => {
    if (reduce) { pop.setValue(1); return }
    const a = Animated.spring(pop, { toValue: 1, delay, speed: 10, bounciness: 18, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [pop, delay, reduce])
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top, right, width: size + 18, height: size + 18, borderRadius: (size + 18) / 2,
        backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center',
        transform: [{ scale: pop }, { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -9] }) },
          { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ['-10deg', '10deg'] }) }] }}>
      <Glyph name={icon} size={size} color={GOLD} />
    </Animated.View>
  )
}
