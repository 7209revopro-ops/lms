import { useEffect, useState } from 'react'
import { Animated, Easing, Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { LessonOutline } from '@shared'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Glyph, Reveal } from './ui'

/* A course as a path to walk: each module a banner, each lesson a round
   button stepping left and right down the screen. Done lessons are filled,
   the one to do next bounces with a "Start" bubble, locked ones are grey.
   The same lessons and the same rules as the list; only drawn as a game. */

export type NodeState = 'done' | 'current' | 'open' | 'locked'

export interface PathModule {
  id: string
  title: string
  lessons: { lesson: LessonOutline; state: NodeState }[]
}

const TYPE_ICON = { video: 'play', article: 'document-text', quiz: 'help' } as const
/* How far each node steps from the centre line, repeating: a gentle S. */
const SWAY = [0, 56, 84, 56, 0, -56, -84, -56]
const NODE = 72
const LIP = 6

export function LessonPath({ modules, onOpen }: { modules: PathModule[]; onOpen: (l: LessonOutline) => void }) {
  let n = 0
  return (
    <View style={{ gap: 8 }}>
      {modules.map((m, mi) => (
        <View key={m.id || `_${mi}`} style={{ gap: 18 }}>
          <Reveal index={0}><Banner index={mi} module={m} /></Reveal>
          <View style={{ alignItems: 'center', gap: 22, paddingVertical: 8 }}>
            {m.lessons.map(({ lesson, state }) => {
              const i = n++
              return (
                <Reveal key={lesson.id} index={Math.min(i % 8, 6)} style={{ transform: [{ translateX: SWAY[i % SWAY.length]! }] }}>
                  <Node lesson={lesson} state={state} onPress={() => onOpen(lesson)} />
                </Reveal>
              )
            })}
          </View>
        </View>
      ))}
    </View>
  )
}

/* Each module wears its own colour, from the brand. */
const BANNERS = [
  { face: '#122B4F', lip: '#0A1A33' },
  { face: '#0057B8', lip: '#003D80' },
  { face: '#0E7C8C', lip: '#095863' },
  { face: '#B45309', lip: '#7C3A06' },
]

function Banner({ index, module: m }: { index: number; module: PathModule }) {
  const { t } = useTranslation()
  const { fonts, radius } = useTheme()
  const c = BANNERS[index % BANNERS.length]!
  const done = m.lessons.filter(l => l.state === 'done').length
  const pct = m.lessons.length ? done / m.lessons.length : 0
  return (
    <View accessibilityRole="header" accessibilityLabel={`${t('path.section', { n: index + 1 })}: ${m.title}, ${done}/${m.lessons.length}`}
      style={{ paddingBottom: LIP }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: LIP, bottom: 0, borderRadius: radius.lg, backgroundColor: c.lip }} />
      <View style={{ borderRadius: radius.lg, backgroundColor: c.face, padding: 16, gap: 8 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.2, color: 'rgba(255,255,255,0.75)' }}>
          {t('path.section', { n: index + 1 }).toUpperCase()}
        </Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 20, color: '#fff' }}>{m.title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' }}>
            <View style={{ width: `${Math.round(pct * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: '#8ED0A8' }} />
          </View>
          <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#fff', fontVariant: ['tabular-nums'] }}>{`${done}/${m.lessons.length}`}</Text>
        </View>
      </View>
    </View>
  )
}

function Node({ lesson, state, onPress }: { lesson: LessonOutline; state: NodeState; onPress: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [down] = useState(() => new Animated.Value(0))
  const [beat] = useState(() => new Animated.Value(0))
  const current = state === 'current'

  /* The current lesson breathes, and its bubble bobs, until it is opened. */
  useEffect(() => {
    if (!current || reduce) { beat.setValue(0); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(beat, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(beat, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [current, reduce, beat])

  const look = {
    done:    { face: '#0ECC8E', lip: '#059669', ink: '#fff', icon: 'checkmark' as const, ring: false },
    current: { face: colors.primaryFill, lip: colors.primaryPressed, ink: '#fff', icon: 'star' as const, ring: true },
    open:    { face: colors.bgSurface, lip: colors.borderStrong, ink: colors.primary, icon: (TYPE_ICON[lesson.type] ?? 'ellipse') as 'play', ring: false },
    locked:  { face: colors.bgMuted, lip: colors.borderStrong, ink: colors.textMuted, icon: 'lock-closed' as const, ring: false },
  }[state]
  const press = (to: number) => {
    if (reduce) { down.setValue(to); return }
    Animated.spring(down, { toValue: to, useNativeDriver: true, speed: 60, bounciness: to ? 0 : 10 }).start()
  }
  const label = `${lesson.title}, ${t(`path.state.${state}`)}`

  return (
    <View style={{ alignItems: 'center' }}>
      {current && (
        <Animated.View pointerEvents="none" style={{ marginBottom: 10, alignItems: 'center',
          transform: [{ translateY: beat.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) }] }}>
          <View style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.bgSurface, borderWidth: 2, borderColor: colors.border }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, letterSpacing: 0.6, color: colors.primary }}>{t('path.start').toUpperCase()}</Text>
          </View>
          {/* The bubble's tail, pointing at the node. */}
          <View style={{ width: 14, height: 14, marginTop: -8, backgroundColor: colors.bgSurface, borderRightWidth: 2, borderBottomWidth: 2,
            borderColor: colors.border, transform: [{ rotate: '45deg' }] }} />
        </Animated.View>
      )}
      <View style={{ width: NODE + 20, height: NODE + 20 + LIP, alignItems: 'center', justifyContent: 'center' }}>
        {look.ring && (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, width: NODE + 20, height: NODE + 20, borderRadius: (NODE + 20) / 2,
            borderWidth: 6, borderColor: colors.primaryLight,
            transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.06] }) }] }} />
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6}
          onPress={() => { haptic.tap(); onPress() }} onPressIn={() => press(1)} onPressOut={() => press(0)}
          style={{ width: NODE, height: NODE + LIP }}>
          <View style={{ position: 'absolute', left: 0, right: 0, top: LIP, height: NODE, borderRadius: NODE / 2, backgroundColor: look.lip }} />
          <Animated.View style={{ width: NODE, height: NODE, borderRadius: NODE / 2, backgroundColor: look.face,
            borderWidth: state === 'open' ? 2 : 0, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
            transform: [{ translateY: down.interpolate({ inputRange: [0, 1], outputRange: [0, LIP] }) }] }}>
            <Glyph name={look.icon} size={30} color={look.ink} />
          </Animated.View>
        </Pressable>
      </View>
      <Text numberOfLines={2} style={{ maxWidth: 160, marginTop: 4, textAlign: 'center', fontFamily: current ? fonts.bold : fonts.medium, fontSize: 13,
        color: state === 'locked' ? colors.textMuted : colors.textPrimary }}>{lesson.title}</Text>
    </View>
  )
}
