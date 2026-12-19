import { useEffect, useState } from 'react'
import { Animated, Easing, Pressable, RefreshControl, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { streakWeek, type Achievement } from '@shared'
import { useAchievements, useActivity, useSetWeeklyGoal, useStreak } from '@/lib/api/engage'
import { errorText } from '@/lib/errors'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { Glyph, ProgressBar, ScrollIn } from '@/components/ui'
import { Chunky } from '@/components/game'
import { Failed, Loading } from '@/components/states'
import { useToast } from '@/components/toast'
import { useTheme } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

/* My progress — the website's Streaks and Achievements pages on one screen:
   the learning streak and this week's days, the weekly goal (lessons a week,
   adjustable), this week's numbers, and every badge earned or under way. */
export default function Progress() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const streak = useStreak()
  const ach = useAchievements()
  const activity = useActivity(1)
  const [refreshing, setRefreshing] = useState(false)
  const refresh = async () => {
    setRefreshing(true)
    try { await Promise.all([streak.refetch(), ach.refetch(), activity.refetch()]) } finally { setRefreshing(false) }
  }
  let n = 0

  return (
    <RevealScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}>
      {streak.isLoading ? <ScrollIn index={n++}><Loading cards={1} /></ScrollIn>
        : streak.error ? <ScrollIn index={n++}><Failed error={streak.error} onRetry={() => void streak.refetch()} /></ScrollIn>
        : streak.data && [
          <ScrollIn key="hero" index={n++}><StreakHero s={streak.data} week={activity.data?.week} /></ScrollIn>,
          <ScrollIn key="goal" index={n++}><GoalCard s={streak.data} /></ScrollIn>,
        ]}
      {ach.isLoading ? <ScrollIn index={n++}><Loading cards={2} /></ScrollIn>
        : ach.error ? <ScrollIn index={n++}><Failed error={ach.error} onRetry={() => void ach.refetch()} /></ScrollIn>
        : ach.data && <ScrollIn index={n++}><AchievementList items={ach.data.items} earned={ach.data.earnedCount} total={ach.data.total} /></ScrollIn>}
      <ScrollIn index={n++}>
        <Text style={{ textAlign: 'center', fontFamily: fonts.medium, color: colors.textMuted, fontSize: 12 }}>{t('progress.footnote')}</Text>
      </ScrollIn>
    </RevealScrollView>
  )
}

type StreakData = NonNullable<ReturnType<typeof useStreak>['data']>

/** The amber card on top: a flickering flame medal, the streak, this week's
    days and the numbers. */
function StreakHero({ s, week }: { s: StreakData; week?: { lessonsCompleted: number; minutesWatched: number } }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [flick] = useState(() => new Animated.Value(0))
  const lit = s.currentStreak > 0
  useEffect(() => {
    if (reduce || !lit) return
    const go = (to: number, ms: number) => Animated.timing(flick, { toValue: to, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    const a = Animated.loop(Animated.sequence([go(1, 700), go(0, 700)]))
    a.start()
    return () => a.stop()
  }, [flick, reduce, lit])
  const days = streakWeek(s)
  const active = days.filter(d => d.active).length
  const face = '#D97706', lip = '#92400E'
  const cell = (icon: React.ComponentProps<typeof Glyph>['name'], tint: string, value: string, label: string) => (
    <View style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.14)' }}
      accessible accessibilityLabel={`${label}: ${value}`}>
      <Glyph name={icon} size={18} color={tint} />
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.display, fontSize: 18, lineHeight: 22, color: '#fff', fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.semibold, fontSize: 11, color: '#FDE7C2' }}>{label}</Text>
    </View>
  )
  return (
    <Chunky face={face} lip={lip} radius={28} style={{ padding: 18, gap: 16, overflow: 'hidden' }}>
      <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: -50, width: 180, height: 180, borderRadius: 90, borderWidth: 22, borderColor: 'rgba(255,255,255,0.08)' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Animated.View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)',
          transform: [
            { rotate: flick.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '-2deg'] }) },
            { scale: flick.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) },
          ] }}>
          <Glyph name={lit ? 'flame' : 'flame-outline'} size={32} color={lit ? '#EA580C' : '#9CA3AF'} />
        </Animated.View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: '#FDE7C2' }}>{t('progress.currentStreak')}</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 32, lineHeight: 38, color: '#fff' }}>{t('progress.days', { count: s.currentStreak })}</Text>
        </View>
      </View>

      <View accessible accessibilityLabel={t('progress.weekA11y', { n: active })} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {days.map(d => {
          const on = d.active
          return (
            <View key={d.date} style={{ alignItems: 'center', gap: 6 }}>
              <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
                backgroundColor: on ? '#fff' : 'rgba(255,255,255,0.16)',
                borderBottomWidth: on ? 3 : 0, borderBottomColor: 'rgba(0,0,0,0.15)',
                borderWidth: d.isToday && !on ? 2 : 0, borderColor: '#fff' }}>
                {on && <Glyph name="flame" size={17} color="#EA580C" />}
              </View>
              <Text style={{ fontFamily: d.isToday ? fonts.bold : fonts.semibold, fontSize: 12, color: d.isToday ? '#fff' : '#FDE7C2' }}>{d.label}</Text>
            </View>
          )
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {cell('trophy', '#FCD34D', t('progress.days', { count: s.longestStreak }), t('progress.longest'))}
        {cell('calendar', '#fff', String(s.totalDaysActive), t('progress.activeDays'))}
        {week && cell('time', '#FFE4B5', String(Math.round(week.minutesWatched)), t('progress.minutesWeek'))}
      </View>
    </Chunky>
  )
}

/** The weekly goal: lessons this week against the target, with − and +. */
function GoalCard({ s }: { s: StreakData }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const setGoal = useSetWeeklyGoal()
  const change = (d: number) => {
    const g = Math.max(1, Math.min(50, s.weeklyGoal + d))
    if (g === s.weeklyGoal) return
    haptic.select()
    setGoal.mutate(g, { onError: e => toast(errorText(e), 'danger') })
  }
  const step = (icon: 'remove' | 'add', label: string, d: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={() => change(d)}
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        backgroundColor: '#0057B8', borderBottomWidth: pressed ? 0 : 4, borderBottomColor: '#003D80', marginTop: pressed ? 4 : 0 })}>
      <Glyph name={icon} size={22} color="#fff" />
    </Pressable>
  )
  const done = s.weeklyGoal > 0 && s.weekProgress >= s.weeklyGoal
  return (
    <Chunky face={colors.bgSurface} lip={colors.border} radius={22} style={{ padding: 16, gap: 14, borderWidth: 2, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
          backgroundColor: done ? '#059669' : '#0057B8', borderBottomWidth: 3, borderBottomColor: done ? '#065F46' : '#003D80' }}>
          <Glyph name={done ? 'checkmark-done' : 'flag'} size={22} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 19, color: colors.heading }}>{t('progress.weeklyGoal')}</Text>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textMuted }}>
            {t('progress.goalOf', { done: s.weekProgress, goal: s.weeklyGoal })}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 44 }}>
          {step('remove', t('progress.goalDown'), -1)}
          <Text accessibilityLiveRegion="polite" style={{ minWidth: 30, textAlign: 'center', fontFamily: fonts.display, fontSize: 22, color: colors.heading, fontVariant: ['tabular-nums'] }}>{s.weeklyGoal}</Text>
          {step('add', t('progress.goalUp'), 1)}
        </View>
      </View>
      <ProgressBar percent={s.weeklyGoal ? (s.weekProgress / s.weeklyGoal) * 100 : 0} height={12} />
    </Chunky>
  )
}

const ICON: Record<string, React.ComponentProps<typeof Glyph>['name']> = {
  rocket: 'rocket', flame: 'flame', trophy: 'trophy', star: 'star', medal: 'medal', crown: 'diamond', heart: 'heart', graduation: 'school',
}

/* Each badge's colour, from the app's palette, by its icon. */
const HUE: Record<string, { face: string; lip: string }> = {
  rocket: { face: '#0057B8', lip: '#003D80' }, flame: { face: '#D97706', lip: '#92400E' }, trophy: { face: '#D97706', lip: '#92400E' },
  star: { face: '#7C3AED', lip: '#5B21B6' }, medal: { face: '#0E7C8C', lip: '#095863' }, crown: { face: '#7C3AED', lip: '#5B21B6' },
  heart: { face: '#DB2777', lip: '#9D174D' }, graduation: { face: '#059669', lip: '#065F46' },
}

function AchievementList({ items, earned, total }: { items: Achievement[]; earned: number; total: number }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const done = items.filter(a => a.earned)
  const open = items.filter(a => !a.earned).sort((a, b) => b.progress / Math.max(1, b.target) - a.progress / Math.max(1, a.target))
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6, marginLeft: 4 }}>
        <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{t('progress.achievements')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: '#D977061F' }}>
          <Glyph name="trophy" size={14} color="#D97706" />
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#D97706' }}>{t('progress.earnedOf', { earned, total })}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {[...done, ...open].map(a => {
          const pct = Math.min(100, (a.progress / Math.max(1, a.target)) * 100)
          const hue = HUE[a.iconKey] ?? { face: '#7C3AED', lip: '#5B21B6' }
          const label = `${a.title}. ${a.description}. ${a.earned ? t('progress.earned') : `${a.progress} / ${a.target}`}`
          return (
            <View key={a.id} accessible accessibilityLabel={label} style={{ width: '48%', flexGrow: 1 }}>
              {a.earned ? (
                <Chunky face={hue.face} lip={hue.lip} radius={20} style={{ padding: 12, gap: 8, minHeight: 150, overflow: 'hidden' }}>
                  <View pointerEvents="none" style={{ position: 'absolute', right: -22, top: -22, width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(255,255,255,0.12)' }} />
                  <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff',
                    borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.15)', transform: [{ rotate: '-8deg' }] }}>
                    <Glyph name={ICON[a.iconKey] ?? 'star'} size={22} color={hue.face} />
                  </View>
                  <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 14, color: '#fff' }}>{a.title}</Text>
                  <Text numberOfLines={2} style={{ fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: 'rgba(255,255,255,0.85)' }}>{a.description}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 'auto' }}>
                    <Glyph name="checkmark-circle" size={14} color="#fff" />
                    <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: '#fff' }}>{t('progress.earned')}</Text>
                  </View>
                </Chunky>
              ) : (
                <Chunky face={colors.bgSurface} lip={colors.border} radius={20} style={{ padding: 12, gap: 8, minHeight: 150, borderWidth: 2, borderColor: colors.border }}>
                  <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgMuted }}>
                    <Glyph name={ICON[a.iconKey] ?? 'star'} size={22} color={colors.textMuted} />
                    <View style={{ position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: colors.bgSurface, borderWidth: 2, borderColor: colors.border }}>
                      <Glyph name="lock-closed" size={10} color={colors.textMuted} />
                    </View>
                  </View>
                  <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.textPrimary }}>{a.title}</Text>
                  <Text numberOfLines={2} style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 16, color: colors.textMuted }}>{a.description}</Text>
                  <View style={{ gap: 4, marginTop: 'auto' }}>
                    <ProgressBar percent={pct} tone="primary" />
                    <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: colors.textMuted, fontVariant: ['tabular-nums'] }}>{`${a.progress} / ${a.target}`}</Text>
                  </View>
                </Chunky>
              )}
            </View>
          )
        })}
      </View>
    </View>
  )
}
