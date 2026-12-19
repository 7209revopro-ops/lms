import { useEffect, useState } from 'react'
import { Animated, Easing, Pressable, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as SecureStore from 'expo-secure-store'
import { useTranslation } from 'react-i18next'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Button, Glyph } from './ui'
import { Gradient } from './media'

/* The first-run intro: three pages before sign-in, shown once per install.
   Swipe or tap Next; Skip goes straight to sign-in. */

const KEY = 'lms.intro.seen'

/** null while reading; then whether the intro has already been seen. */
export function useIntroSeen(): [boolean | null, () => void] {
  const [seen, setSeen] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    SecureStore.getItemAsync(KEY).then(v => { if (alive) setSeen(v === '1') }).catch(() => { if (alive) setSeen(true) })
    return () => { alive = false }
  }, [])
  const done = () => { setSeen(true); void SecureStore.setItemAsync(KEY, '1').catch(() => {}) }
  return [seen, done]
}

type Page = { icon: 'school' | 'calendar' | 'trophy'; title: string; body: string }

export function Intro({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const { width } = useWindowDimensions()
  const [index, setIndex] = useState(0)
  const [scroller, setScroller] = useState<{ scrollTo: (o: { x: number; animated: boolean }) => void } | null>(null)
  const [x] = useState(() => new Animated.Value(0))
  const pages: Page[] = [
    { icon: 'school', title: t('intro.p1Title'), body: t('intro.p1Body') },
    { icon: 'calendar', title: t('intro.p2Title'), body: t('intro.p2Body') },
    { icon: 'trophy', title: t('intro.p3Title'), body: t('intro.p3Body') },
  ]
  const last = index === pages.length - 1

  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
    useNativeDriver: false,
    listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const i = Math.round(e.nativeEvent.contentOffset.x / width)
      if (i !== index) { setIndex(i); haptic.select() }
    },
  })
  const next = () => {
    if (last) { haptic.success(); onDone(); return }
    /* Counted at once, not when the scroll lands, so a quick second tap
       goes on to the page after instead of the same one again. */
    const to = index + 1
    setIndex(to)
    scroller?.scrollTo({ x: to * width, animated: true })
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgPage }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 20, minHeight: 44 }}>
        {!last && (
          <Pressable onPress={() => { haptic.tap(); onDone() }} accessibilityRole="button" hitSlop={12} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.textSecondary }}>{t('intro.skip')}</Text>
          </Pressable>
        )}
      </View>

      <Animated.ScrollView ref={setScroller as never} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
        onScroll={onScroll} scrollEventThrottle={16} style={{ flex: 1 }}>
        {pages.map((p, i) => (
          <View key={p.icon} style={{ width, paddingHorizontal: 32, justifyContent: 'center', gap: 20 }}
            accessible accessibilityLabel={`${p.title}. ${p.body}`}>
            <Hero icon={p.icon} active={i === index} />
            <Text style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 40, color: colors.heading, textAlign: 'center' }}>{p.title}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 17, lineHeight: 25, color: colors.textSecondary, textAlign: 'center' }}>{p.body}</Text>
          </View>
        ))}
      </Animated.ScrollView>

      <View style={{ paddingHorizontal: 24, paddingBottom: 16, gap: 24 }}>
        {/* The page dots: the current one stretches into a pill. */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }} accessibilityLabel={t('intro.page', { n: index + 1, total: pages.length })}>
          {pages.map((_, i) => (
            <Animated.View key={i} style={{
              height: 8, borderRadius: 4,
              width: x.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [8, 28, 8], extrapolate: 'clamp' }),
              backgroundColor: x.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [colors.border, colors.primaryFill, colors.border], extrapolate: 'clamp' }),
            }} />
          ))}
        </View>
        <Button title={last ? t('intro.start') : t('intro.next')} onPress={next} />
      </View>
    </SafeAreaView>
  )
}

/** The picture of a page: the icon in the logo's gradient, with a soft
    halo that breathes and two small orbs that drift while it is on screen. */
function Hero({ icon, active }: { icon: Page['icon']; active: boolean }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!active || reduce) { v.setValue(0); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [active, reduce, v])
  return (
    <View style={{ height: 240, alignItems: 'center', justifyContent: 'center' }} importantForAccessibility="no-hide-descendants">
      <Animated.View style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: colors.primaryLight,
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.04] }) }] }} />
      <Animated.View style={{ position: 'absolute', top: 30, right: '22%', width: 22, height: 22, borderRadius: 11, backgroundColor: colors.accentTo,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) }] }} />
      <Animated.View style={{ position: 'absolute', bottom: 38, left: '20%', width: 14, height: 14, borderRadius: 7, backgroundColor: colors.accentFrom,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, 8] }) }] }} />
      <Gradient colors={[colors.navy, colors.primaryFill]} style={{ width: 132, height: 132, borderRadius: 40, alignItems: 'center', justifyContent: 'center' }}>
        <Glyph name={icon} size={60} color="#fff" />
      </Gradient>
    </View>
  )
}
