import { useEffect, useState, type ComponentProps } from 'react'
import { Animated, Easing, Pressable, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as SecureStore from 'expo-secure-store'
import { useTranslation } from 'react-i18next'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Button, Glyph } from './ui'
import { Gradient } from './media'
import { BuddyAlways } from './buddy'
import { Float } from './fx'
import { HEADER_BLUE, HeaderDecor } from './pageHeader'
import { buddyLook, buddyLookAt } from '@/lib/buddy'

/* The first-run intro: three pages before sign-in, shown once per install.
   Dee stands on a blue stage and cheers each page in; its tiles fly in around
   him and the words slide. Swipe or tap Next; Skip goes straight to sign-in. */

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

type Chip = { icon: ComponentProps<typeof Glyph>['name']; color: string }
type Page = { key: string; title: string; body: string; chips: [Chip, Chip, Chip] }
/* Where the three floating tiles of a page sit around Dee, and how far each
   travels as its page comes and goes. */
const SPOTS = [
  { left: '7%', top: '34%', tilt: '-10deg', travel: 70, size: 62 },
  { left: '74%', top: '25%', tilt: '9deg', travel: -90, size: 68 },
  { left: '78%', top: '63%', tilt: '-6deg', travel: 110, size: 54 },
] as const

export function Intro({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const reduce = useReduceMotion()
  const [index, setIndex] = useState(0)
  const [scroller, setScroller] = useState<{ scrollTo: (o: { x: number; animated: boolean }) => void } | null>(null)
  const [x] = useState(() => new Animated.Value(0))
  const [enter] = useState(() => new Animated.Value(0))
  const pages: Page[] = [
    { key: 'learn', title: t('intro.p1Title'), body: t('intro.p1Body'),
      chips: [{ icon: 'school', color: '#0056B8' }, { icon: 'videocam', color: '#7C3AED' }, { icon: 'chatbubbles', color: '#0E8A96' }] },
    { key: 'classes', title: t('intro.p2Title'), body: t('intro.p2Body'),
      chips: [{ icon: 'calendar', color: '#0E8A96' }, { icon: 'notifications', color: '#D97706' }, { icon: 'ticket', color: '#DB2777' }] },
    { key: 'levels', title: t('intro.p3Title'), body: t('intro.p3Body'),
      chips: [{ icon: 'trophy', color: '#D97706' }, { icon: 'flame', color: '#EA580C' }, { icon: 'flash', color: '#0056B8' }] },
  ]
  const last = index === pages.length - 1
  const heroH = Math.round(height * 0.55)
  const dee = Math.min(width * 0.66, heroH - insets.top - 96, 290)

  /* Everything arrives in turn: the blue stage drops in, Dee springs up,
     the words and the button rise. */
  useEffect(() => {
    if (reduce) { enter.setValue(1); return }
    Animated.timing(enter, { toValue: 1, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start()
  }, [enter, reduce])
  const part = (from: number, to: number) => enter.interpolate({ inputRange: [from, to], outputRange: [0, 1], extrapolate: 'clamp' })

  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
    useNativeDriver: false,
    listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const i = Math.round(e.nativeEvent.contentOffset.x / width)
      if (i !== index) { setIndex(i); haptic.select(); buddyLook(i > index ? 4 : 0, 500) }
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
  const around = (i: number) => [(i - 1) * width, i * width, (i + 1) * width]

  return (
    <View style={{ flex: 1, backgroundColor: colors.bgPage }} onTouchStart={e => buddyLookAt(e.nativeEvent.pageX, width / 2, width)}>
      {/* The stage: the app's blue, with Dee on it and each page's tiles around him. */}
      <Animated.View importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: heroH,
        opacity: part(0, 0.35), transform: [{ translateY: part(0, 0.45).interpolate({ inputRange: [0, 1], outputRange: [-heroH * 0.35, 0] }) }] }}>
        <View style={{ flex: 1, backgroundColor: '#003D80', borderBottomLeftRadius: 44, borderBottomRightRadius: 44 }}>
          <Gradient vertical colors={HEADER_BLUE} style={{ flex: 1, marginBottom: 7, borderBottomLeftRadius: 44, borderBottomRightRadius: 44, overflow: 'hidden' }}>
            <HeaderDecor />
            {/* A soft spotlight under him, sliding a little against the swipe. */}
            <Animated.View style={{ position: 'absolute', alignSelf: 'center', bottom: 18, width: dee * 1.25, height: dee * 1.25, borderRadius: dee,
              backgroundColor: 'rgba(255,255,255,0.09)',
              transform: [{ translateX: x.interpolate({ inputRange: [0, width * 2], outputRange: [26, -26] }) }] }} />
            {pages.map((p, i) => p.chips.map((c, k) => {
              const spot = SPOTS[k]!
              const near = x.interpolate({ inputRange: around(i), outputRange: [0, 1, 0], extrapolate: 'clamp' })
              return (
                <Animated.View key={`${p.key}${k}`} style={{ position: 'absolute', left: spot.left, top: spot.top, opacity: Animated.multiply(near, part(0.45 + k * 0.12, 0.8 + k * 0.08)),
                  transform: [
                    { translateX: x.interpolate({ inputRange: around(i), outputRange: [spot.travel, 0, -spot.travel], extrapolate: 'clamp' }) },
                    { scale: near.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
                    { rotate: spot.tilt },
                  ] }}>
                  <Float by={6} ms={1500 + k * 260} delay={k * 180}>
                    <View style={{ width: spot.size, height: spot.size, borderRadius: spot.size * 0.3, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
                      borderBottomWidth: 5, borderBottomColor: 'rgba(0,30,90,0.22)' }}>
                      <Glyph name={c.icon} size={spot.size * 0.5} color={c.color} />
                    </View>
                  </Float>
                </Animated.View>
              )
            }))}
            <Animated.View style={{ position: 'absolute', alignSelf: 'center', bottom: 26,
              transform: [{ scale: part(0.25, 0.75).interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.4, 1.08, 1] }) }] }}>
              <BuddyAlways size={dee} cheer={index} label={t('buddy.label')} />
            </Animated.View>
          </Gradient>
        </View>
      </Animated.View>

      {/* The words, one page each; the whole screen swipes. The title leads
          and the body follows, so they part as the page turns. */}
      <Animated.ScrollView ref={setScroller as never} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
        onScroll={onScroll} scrollEventThrottle={16} style={{ flex: 1, opacity: part(0.55, 1) }}>
        {pages.map((p, i) => (
          <View key={p.key} style={{ width, paddingTop: heroH + 26, paddingHorizontal: 30, gap: 12 }}
            accessible accessibilityLabel={`${p.title}. ${p.body}`}>
            <Animated.Text style={{ fontFamily: fonts.display, fontSize: 32, lineHeight: 38, color: colors.heading, textAlign: 'center',
              opacity: x.interpolate({ inputRange: around(i), outputRange: [0, 1, 0], extrapolate: 'clamp' }),
              transform: [{ translateX: x.interpolate({ inputRange: around(i), outputRange: [-width * 0.22, 0, width * 0.22], extrapolate: 'clamp' }) }] }}>{p.title}</Animated.Text>
            <Animated.Text style={{ fontFamily: fonts.body, fontSize: 17, lineHeight: 25, color: colors.textSecondary, textAlign: 'center',
              opacity: x.interpolate({ inputRange: around(i), outputRange: [0, 1, 0], extrapolate: 'clamp' }),
              transform: [{ translateX: x.interpolate({ inputRange: around(i), outputRange: [width * 0.3, 0, -width * 0.3], extrapolate: 'clamp' }) }] }}>{p.body}</Animated.Text>
          </View>
        ))}
      </Animated.ScrollView>

      {!last && (
        <Pressable onPress={() => { haptic.tap(); onDone() }} accessibilityRole="button" hitSlop={12}
          style={{ position: 'absolute', right: 18, top: insets.top + 4, minHeight: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center',
            backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.26)' }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: '#fff' }}>{t('intro.skip')}</Text>
        </Pressable>
      )}

      <Animated.View style={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 16, gap: 22, opacity: part(0.6, 1),
        transform: [{ translateY: part(0.6, 1).interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) }] }}>
        {/* The page dots: the current one stretches into a pill. */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }} accessibilityLabel={t('intro.page', { n: index + 1, total: pages.length })}>
          {pages.map((_, i) => (
            <Animated.View key={i} style={{
              height: 8, borderRadius: 4,
              width: x.interpolate({ inputRange: around(i), outputRange: [8, 28, 8], extrapolate: 'clamp' }),
              backgroundColor: x.interpolate({ inputRange: around(i), outputRange: [colors.border, colors.primaryFill, colors.border], extrapolate: 'clamp' }),
            }} />
          ))}
        </View>
        <Button title={last ? t('intro.start') : t('intro.next')} onPress={next} icon={last ? 'rocket' : 'arrow-forward'} />
      </Animated.View>
    </View>
  )
}
