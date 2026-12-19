import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Animated, Dimensions, Easing, Modal, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Button, Glyph } from './ui'
import { Gradient } from './media'

/* The reward moments: "+10 XP" rising with a sparkle, confetti for a bigger
   win, and a Level up card with its fanfare. One provider, one call:

     const celebrate = useCelebrate()
     celebrate({ xp: 10 })                                  // a lesson
     celebrate({ xp: 110, confetti: true })                 // a course
     celebrate({ levelUp: { level: 4, title: 'Achiever' } })

   With Reduce Motion on, nothing flies: the pill and the card simply appear. */

type Celebration = {
  xp?: number; confetti?: boolean; levelUp?: { level: number; title: string }
  /** The results page after a lesson: what was earned, then Continue. */
  complete?: { xp: number; streak: number; percent: number; courseDone: boolean; onContinue: () => void }
}
const Ctx = createContext<(c: Celebration) => void>(() => {})
export const useCelebrate = () => useContext(Ctx)

export function CelebrateProvider({ children }: { children: ReactNode }) {
  const [xp, setXp] = useState<{ n: number; key: number } | null>(null)
  const [burst, setBurst] = useState(0)
  const [level, setLevel] = useState<Celebration['levelUp'] | null>(null)
  const [complete, setComplete] = useState<Celebration['complete'] | null>(null)
  const clearXp = useCallback(() => setXp(null), [])
  const celebrate = useCallback((c: Celebration) => {
    if (c.complete) {
      setComplete(c.complete)
      setBurst(b => b + 1)
      haptic.xp()
      return
    }
    if (c.levelUp) {
      setLevel(c.levelUp)
      setBurst(b => b + 1)
      haptic.levelUp()
      return
    }
    if (c.confetti) setBurst(b => b + 1)
    if (c.xp) { setXp({ n: c.xp, key: Date.now() }); haptic.xp() }
  }, [])
  return (
    <Ctx.Provider value={celebrate}>
      {children}
      {burst > 0 && <Confetti key={burst} seed={burst} />}
      {xp && <XpPill key={xp.key} amount={xp.n} onDone={clearXp} />}
      <LevelUp value={level ?? null} onClose={() => setLevel(null)} />
      <Results value={complete ?? null} onClose={() => { const go = complete?.onContinue; setComplete(null); go?.() }} />
    </Ctx.Provider>
  )
}

const CONFETTI_COLORS = ['#3EC4D6', '#8ED0A8', '#0057B8', '#F59E0B', '#EC4899', '#FFFFFF']

/** A small seeded generator (mulberry32): each burst is scattered
    differently, but drawing it twice draws the same thing. */
function seeded(seed: number) {
  let a = seed * 2654435761 >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Forty pieces thrown up from the top and falling with a sway and spin. */
function Confetti({ seed }: { seed: number }) {
  const reduce = useReduceMotion()
  const { width, height } = Dimensions.get('window')
  const [values] = useState(() => Array.from({ length: 40 }, () => new Animated.Value(0)))
  const pieces = useMemo(() => {
    const r = seeded(seed)
    return values.map((v, i) => ({
      x: r() * width,
      drift: (r() - 0.5) * 160,
      size: 6 + r() * 6,
      round: r() > 0.6,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
      spin: (r() > 0.5 ? 1 : -1) * (360 + r() * 540),
      delay: r() * 220,
      duration: 1500 + r() * 900,
      v,
    }))
  }, [seed, width, values])
  useEffect(() => {
    if (reduce) return
    const anims = pieces.map(p => Animated.timing(p.v, { toValue: 1, duration: p.duration, delay: p.delay, easing: Easing.in(Easing.quad), useNativeDriver: true }))
    Animated.parallel(anims).start()
    return () => anims.forEach(a => a.stop())
  }, [pieces, reduce])
  if (reduce) return null
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      {pieces.map((p, i) => (
        <Animated.View key={i} style={{
          position: 'absolute', left: p.x, top: -20, width: p.size, height: p.round ? p.size : p.size * 1.8,
          borderRadius: p.round ? p.size / 2 : 2, backgroundColor: p.color,
          opacity: p.v.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] }),
          transform: [
            { translateY: p.v.interpolate({ inputRange: [0, 1], outputRange: [0, height * 0.95] }) },
            { translateX: p.v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, p.drift, p.drift * 0.4] }) },
            { rotate: p.v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] }) },
          ],
        }} />
      ))}
    </View>
  )
}

/** "+10 XP": pops in under the status bar, floats up and fades. */
function XpPill({ amount, onDone }: { amount: number; onDone: () => void }) {
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const a = reduce
      ? Animated.sequence([Animated.timing(v, { toValue: 0.5, duration: 0, useNativeDriver: true }), Animated.delay(1400)])
      : Animated.sequence([
          Animated.spring(v, { toValue: 0.5, useNativeDriver: true, speed: 14, bounciness: 12 }),
          Animated.delay(900),
          Animated.timing(v, { toValue: 1, duration: 380, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        ])
    a.start(({ finished }) => { if (finished) onDone() })
    return () => a.stop()
  }, [v, reduce, onDone])
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 64, left: 0, right: 0, alignItems: 'center' }}>
      <Animated.View accessibilityLiveRegion="polite" accessibilityLabel={`+${amount} XP`} style={{
        flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999,
        backgroundColor: colors.navy, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8,
        opacity: v.interpolate({ inputRange: [0, 0.15, 0.5, 0.85, 1], outputRange: [0, 1, 1, 1, 0] }),
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [-24, 0, -40] }) },
          { scale: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.6, 1, 0.95] }) },
        ],
      }}>
        <Glyph name="sparkles" size={18} color={colors.accentTo} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: '#fff', fontVariant: ['tabular-nums'] }}>{`+${amount} XP`}</Text>
      </Animated.View>
    </View>
  )
}

/** The Level up card: the new level in the logo's gradient ring, and its title. */
function LevelUp({ value, onClose }: { value: Celebration['levelUp'] | null; onClose: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!value) { v.setValue(0); return }
    if (reduce) { v.setValue(1); return }
    Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 10, bounciness: 14 }).start()
  }, [value, reduce, v])
  return (
    <Modal visible={!!value} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(7,11,20,0.55)', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <Animated.View style={{ width: '100%', maxWidth: 340, borderRadius: radius.xl, backgroundColor: colors.bgSurface, padding: 28, gap: 14, alignItems: 'center',
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }], opacity: v }}>
          <Gradient colors={[colors.accentFrom, colors.accentTo]} style={{ width: 112, height: 112, borderRadius: 56, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 94, height: 94, borderRadius: 47, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: '#A9C2E6' }}>{t('game.level')}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: '#fff' }}>{value?.level}</Text>
            </View>
          </Gradient>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, color: colors.heading }}>{t('game.levelUp')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 16, color: colors.textSecondary, textAlign: 'center' }}>
            {t('game.levelUpBody', { title: value?.title ?? '' })}
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: 6 }}><Button title={t('game.keepGoing')} onPress={onClose} /></View>
        </Animated.View>
      </View>
    </Modal>
  )
}

/** "Lesson complete!": a trophy that bounces in and three tiles that count
    up to what was earned, then one big Continue. */
function Results({ value, onClose }: { value: Celebration['complete'] | null; onClose: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!value) { pop.setValue(0); return }
    if (reduce) { pop.setValue(1); return }
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 8, bounciness: 16 }).start()
  }, [value, reduce, pop])
  const tiles = value ? [
    { label: t('results.xp'), value: value.xp, suffix: '', prefix: '+', color: '#F59E0B', icon: 'flash' as const },
    { label: t('results.streak'), value: value.streak, suffix: '', prefix: '', color: '#EA580C', icon: 'flame' as const },
    { label: t('results.course'), value: value.percent, suffix: '%', prefix: '', color: colors.primaryFill, icon: 'book' as const },
  ] : []
  return (
    <Modal visible={!!value} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: colors.bgPage, paddingHorizontal: 24, paddingTop: 96, paddingBottom: 48, justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', gap: 18 }}>
          <Animated.View style={{ transform: [
            { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
            { rotate: pop.interpolate({ inputRange: [0, 0.6, 1], outputRange: ['-14deg', '8deg', '0deg'] }) },
          ] }}>
            <Gradient colors={['#FCD34D', '#F59E0B']} style={{ width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center' }}>
              <Glyph name={value?.courseDone ? 'ribbon' : 'trophy'} size={64} color="#fff" />
            </Gradient>
          </Animated.View>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 32, color: colors.heading, textAlign: 'center' }}>
            {value?.courseDone ? t('results.courseTitle') : t('results.title')}
          </Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 16, color: colors.textSecondary, textAlign: 'center' }}>{t('results.body')}</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10, alignSelf: 'stretch' }}>
            {tiles.map((x, i) => <Tile key={x.label} {...x} delay={300 + i * 180} run={!!value} />)}
          </View>
        </View>
        <Button title={t('results.continue')} onPress={onClose} />
      </View>
    </Modal>
  )
}

/** A stat tile: a coloured band with its name over a number that counts up. */
function Tile({ label, value, prefix, suffix, color, icon, delay, run }: {
  label: string; value: number; prefix: string; suffix: string; color: string; icon: 'flash' | 'flame' | 'book'; delay: number; run: boolean
}) {
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (!run) return
    if (reduce) { const id = setTimeout(() => setShown(value), 0); return () => clearTimeout(id) }
    let frame = 0
    const frames = 18
    let tick: ReturnType<typeof setInterval> | undefined
    const start = setTimeout(() => {
      tick = setInterval(() => {
        frame++
        setShown(Math.round((value * frame) / frames))
        if (frame >= frames && tick) clearInterval(tick)
      }, 28)
    }, delay)
    return () => { clearTimeout(start); if (tick) clearInterval(tick) }
  }, [run, value, delay, reduce])
  return (
    <View accessible accessibilityLabel={`${label}: ${prefix}${value}${suffix}`}
      style={{ flex: 1, borderRadius: 16, borderWidth: 2, borderColor: color, overflow: 'hidden', backgroundColor: colors.bgSurface }}>
      <View style={{ backgroundColor: color, paddingVertical: 6, alignItems: 'center' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.8, color: '#fff' }}>{label.toUpperCase()}</Text>
      </View>
      <View style={{ paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Glyph name={icon} size={18} color={color} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 22, color: colors.heading, fontVariant: ['tabular-nums'] }}>{`${prefix}${shown}${suffix}`}</Text>
      </View>
    </View>
  )
}
