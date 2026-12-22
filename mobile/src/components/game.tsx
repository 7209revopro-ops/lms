import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Animated, Easing, Pressable, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { Achievement } from '@shared'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import type { Level } from '@/lib/gamify'
import { useTheme } from '@/theme'
import { Button, Glyph, tabSwipeHold } from './ui'
import { Float, Pop, Pulse, Shine } from './fx'
import { Gradient, Img } from './media'

/* The game pieces of Home: the stats bar, the daily quests, the badge shelf
   and the explore tiles. Every number is the student's real one. */

type Icon = ComponentProps<typeof Glyph>['name']
type StreakLike = { currentStreak: number; weekProgress: number; weeklyGoal: number; lastActiveDate: string | null }

/** A surface standing on a lip, like the app's buttons; sinks when pressed. */
export function Chunky({ children, onPress, face, lip, radius = 20, style, accessibilityLabel }: {
  children: ReactNode; onPress?: () => void; face: string; lip: string; radius?: number
  style?: object; accessibilityLabel?: string
}) {
  const reduce = useReduceMotion()
  const [down] = useState(() => new Animated.Value(0))
  const press = (to: number) => {
    if (reduce) { down.setValue(to); return }
    Animated.spring(down, { toValue: to, useNativeDriver: true, speed: 60, bounciness: to ? 0 : 8 }).start()
  }
  const body = (
    <View style={{ paddingBottom: 5 }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 5, bottom: 0, borderRadius: radius, backgroundColor: lip }} />
      <Animated.View style={[{ borderRadius: radius, backgroundColor: face, transform: [{ translateY: down.interpolate({ inputRange: [0, 1], outputRange: [0, 5] }) }] }, style]}>
        {children}
      </Animated.View>
    </View>
  )
  if (!onPress) return body
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => { haptic.tap(); onPress() }}
      onPressIn={() => press(1)} onPressOut={() => press(0)}>
      {body}
    </Pressable>
  )
}

/** The bar across the top: level, streak, XP and badges, then the bell. */
export function StatsBar({ level, streak, badges, unread }: {
  level: Level | null; streak?: StreakLike; badges: number | null; unread: number
}) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const chip = (icon: Icon, tint: string, text: string, label: string) => (
    <Pressable key={icon} onPress={() => { haptic.select(); router.push('/profile/progress') }} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 36, borderRadius: 18,
        backgroundColor: pressed ? colors.bgMuted : colors.bgSurface, borderWidth: 2, borderColor: colors.border })}>
      <Glyph name={icon} size={18} color={tint} />
      <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: tint, fontVariant: ['tabular-nums'] }}>{text}</Text>
    </Pressable>
  )
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {level && (
        <Pressable onPress={() => { haptic.select(); router.push('/profile/progress') }} accessibilityRole="button"
          accessibilityLabel={t('game.levelTitle', { level: level.level, title: level.title })}>
          <Gradient colors={[colors.accentFrom, colors.accentTo]} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#fff' }}>{level.level}</Text>
            </View>
          </Gradient>
        </Pressable>
      )}
      <View style={{ flex: 1, flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {streak && chip('flame', streak.currentStreak ? '#EA580C' : colors.textMuted, String(streak.currentStreak), t('game.streak', { count: streak.currentStreak }))}
        {level && chip('flash', '#D97706', level.xp.toLocaleString('en-US'), t('game.xp', { xp: level.xp }))}
        {badges !== null && chip('ribbon', colors.primary, String(badges), t('game.badgesShort', { count: badges }))}
      </View>
      <Pressable onPress={() => { haptic.select(); router.push('/notifications') }} accessibilityRole="button" hitSlop={8}
        accessibilityLabel={`${t('notifications.open')}${unread ? `, ${t('notifications.unreadCount', { count: unread })}` : ''}`}
        style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
          borderWidth: 2, borderColor: colors.border, backgroundColor: pressed ? colors.bgMuted : colors.bgSurface })}>
        <Glyph name="notifications" size={20} color={colors.heading} />
        {!!unread && (
          <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
            backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.bgPage, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 9, color: '#fff' }}>{unread > 99 ? '99+' : unread}</Text>
          </View>
        )}
      </Pressable>
    </View>
  )
}

/** Today's date as YYYY-MM-DD in the phone's zone, as streaks are dated. */
const todayKey = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Three quests a day, each read from what has really happened. */
export function DailyQuests({ streak, booked }: { streak?: StreakLike; booked: boolean }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  if (!streak) return null
  const learnedToday = (streak.lastActiveDate ?? '').slice(0, 10) === todayKey()
  const quests = [
    { icon: 'book' as Icon, tint: '#0057B8', title: t('quests.learn'), done: learnedToday ? 1 : 0, of: 1, go: () => router.push('/profile/progress') },
    { icon: 'flag' as Icon, tint: '#0E7C8C', title: t('quests.goal', { goal: streak.weeklyGoal }), done: Math.min(streak.weekProgress, streak.weeklyGoal), of: Math.max(1, streak.weeklyGoal), go: () => router.push('/profile/progress') },
    { icon: 'videocam' as Icon, tint: '#7C3AED', title: t('quests.book'), done: booked ? 1 : 0, of: 1, go: () => router.push('/schedule') },
  ]
  const finished = quests.filter(q => q.done >= q.of).length
  return (
    <View style={{ borderRadius: radius.xl, backgroundColor: colors.bgSurface, borderBottomWidth: 6, borderBottomColor: colors.border, padding: 16, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{t('quests.title')}</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: finished === quests.length ? colors.successInk : colors.textMuted }}>
          {finished === quests.length ? t('quests.allDone') : t('quests.count', { done: finished, total: quests.length })}
        </Text>
      </View>
      {quests.map((q, i) => {
        const complete = q.done >= q.of
        return (
          <Pressable key={i} onPress={() => { haptic.select(); q.go() }} accessibilityRole="button"
            accessibilityLabel={`${q.title}, ${q.done}/${q.of}${complete ? `, ${t('quests.done')}` : ''}`}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.7 : 1 })}>
            <Pop delay={220 + i * 110} style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: complete ? 'rgba(14,204,142,0.15)' : `${q.tint}1F`, alignItems: 'center', justifyContent: 'center' }}>
              <Glyph name={complete ? 'checkmark-circle' : q.icon} size={24} color={complete ? colors.successInk : q.tint} />
            </Pop>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{q.title}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <QuestBar value={q.done / q.of} tint={complete ? '#0ECC8E' : q.tint} />
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.textMuted, fontVariant: ['tabular-nums'] }}>{`${q.done}/${q.of}`}</Text>
              </View>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

function QuestBar({ value, tint }: { value: number; tint: string }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const to = Math.max(0, Math.min(1, value))
    if (reduce) { v.setValue(to); return }
    Animated.timing(v, { toValue: to, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [value, reduce, v])
  return (
    <View style={{ flex: 1, height: 12, borderRadius: 6, backgroundColor: colors.bgMuted, overflow: 'hidden' }}>
      <Animated.View style={{ width: '100%', height: '100%', borderRadius: 6, backgroundColor: tint, transformOrigin: 'left', transform: [{ scaleX: v }] }} />
    </View>
  )
}

const BADGE_ICON: Record<string, Icon> = {
  rocket: 'rocket', flame: 'flame', trophy: 'trophy', star: 'star', medal: 'medal', crown: 'diamond', heart: 'heart', graduation: 'school',
}

/** The achievements as a shelf of medallions: earned ones in gold first. */
export function BadgeShelf({ items }: { items: Achievement[] }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  if (!items.length) return null
  const sorted = [...items].sort((a, b) => Number(b.earned) - Number(a.earned) || (b.progress / b.target) - (a.progress / a.target))
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{t('game.badgesTitle')}</Text>
        <Pressable onPress={() => router.push('/profile/progress')} accessibilityRole="link" hitSlop={12} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.primary }}>{t('game.seeAll')}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingRight: 8 }} {...tabSwipeHold}>
        {sorted.slice(0, 10).map((a, i) => (
          <Pop key={a.id} delay={i * 70} style={{ width: 76, alignItems: 'center', gap: 6 }} accessible
            accessibilityLabel={`${a.title}${a.earned ? '' : `, ${a.progress}/${a.target}`}`}>
            {a.earned
              ? <Gradient colors={['#FCD34D', '#F59E0B']} style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#FDE68A', overflow: 'hidden' }}>
                  <Glyph name={BADGE_ICON[a.iconKey] ?? 'star'} size={28} color="#fff" />
                  <Shine width={22} delay={900 + i * 350} every={4200} />
                </Gradient>
              : <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgMuted, borderWidth: 3, borderColor: colors.border }}>
                  <Glyph name={BADGE_ICON[a.iconKey] ?? 'star'} size={26} color={colors.textMuted} />
                </View>}
            <Text numberOfLines={2} style={{ textAlign: 'center', fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, color: a.earned ? colors.textPrimary : colors.textMuted }}>{a.title}</Text>
          </Pop>
        ))}
      </ScrollView>
    </View>
  )
}

/** Big, bright tiles for the places to go next. */
export function ExploreTiles() {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const tiles: { icon: Icon; label: string; face: string; lip: string; go: () => void }[] = [
    { icon: 'play-circle', label: t('reels.title'), face: '#0057B8', lip: '#003D80', go: () => router.push('/reels') },
    { icon: 'film', label: t('recordings.title'), face: '#0E7C8C', lip: '#095863', go: () => router.push('/recordings') },
    { icon: 'sparkles', label: t('ai.tutor'), face: '#7C3AED', lip: '#5B21B6', go: () => router.push('/tutor') },
  ]
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {tiles.map((x, i) => (
        <View key={x.icon} style={{ flex: 1 }}>
          <Chunky face={x.face} lip={x.lip} onPress={x.go} accessibilityLabel={x.label} style={{ paddingVertical: 16, alignItems: 'center', gap: 8, overflow: 'hidden' }}>
            <View pointerEvents="none" style={{ position: 'absolute', right: -22, top: -22, width: 70, height: 70, borderRadius: 35, backgroundColor: 'rgba(255,255,255,0.1)' }} />
            <Float by={4} ms={1300} delay={i * 260}><Glyph name={x.icon} size={30} color="#fff" /></Float>
            <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 13, color: '#fff' }}>{x.label}</Text>
          </Chunky>
        </View>
      ))}
    </View>
  )
}

/** The player card: who you are in the game. Your picture in a ring of the
    logo's colours with your level on it, your name and title, XP and the bar
    to the next level, then streak and badges. Opens your progress. */
export function PlayerCard({ name, avatarUrl, level, streak, badges, line, onFire }: {
  name: string; avatarUrl?: string | null; level: Level | null; streak?: StreakLike
  badges: { earned: number; total: number } | null; line: string | null; onFire: boolean
}) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const chips: { icon: Icon; tint: string; text: string }[] = []
  if (streak) chips.push({ icon: 'flame', tint: streak.currentStreak ? '#FB923C' : '#A9C2E6', text: t('game.streak', { count: streak.currentStreak }) })
  if (badges) chips.push({ icon: 'ribbon', tint: '#FCD34D', text: t('game.badges', badges) })
  return (
    <Chunky face={colors.primaryFill} lip={colors.primaryPressed} radius={radius.xl} onPress={() => router.push('/profile/progress')}
      accessibilityLabel={level ? t('game.a11y', { level: level.level, title: level.title, xp: level.xp, toNext: level.toNext }) : name}
      style={{ padding: 20, gap: 16, overflow: 'hidden' }}>
      {/* The logo's ring, large and faint, in the corner. */}
      <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: -50, width: 190, height: 190, borderRadius: 95, borderWidth: 24, borderColor: 'rgba(255,255,255,0.05)' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View>
          <Gradient colors={[colors.accentFrom, colors.accentTo]} style={{ width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 60, height: 60, borderRadius: 30, overflow: 'hidden', backgroundColor: colors.primaryPressed, alignItems: 'center', justifyContent: 'center' }}>
              <AvatarFace name={name} uri={avatarUrl} />
            </View>
          </Gradient>
          {level && (
            <View style={{ position: 'absolute', right: -4, bottom: -4, minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 6,
              backgroundColor: '#FCD34D', borderWidth: 3, borderColor: colors.primaryFill, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.navy }}>{level.level}</Text>
            </View>
          )}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 30, color: '#fff' }}>{name}</Text>
          {level && <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: '#CFE0F7' }}>{t('game.levelTitle', { level: level.level, title: level.title })}</Text>}
        </View>
      </View>

      {level && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Glyph name="flash" size={22} color="#FBBF24" />
              <Text style={{ fontFamily: fonts.bold, fontSize: 30, lineHeight: 34, color: '#fff', fontVariant: ['tabular-nums'] }}>{t('game.xp', { xp: level.xp.toLocaleString('en-US') })}</Text>
            </View>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: '#CFE0F7' }}>{t('game.toNext', { xp: level.toNext, level: level.level + 1 })}</Text>
          </View>
          <XpBar percent={level.percent} />
        </View>
      )}

      {(chips.length > 0 || line) && (
        <View style={{ gap: 10 }}>
          {chips.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {chips.map(c => (
                <View key={c.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.1)' }}>
                  <Glyph name={c.icon} size={15} color={c.tint} />
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#fff' }}>{c.text}</Text>
                </View>
              ))}
            </View>
          )}
          {!!line && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Glyph name={onFire ? 'flame' : 'flame-outline'} size={16} color={onFire ? '#FB923C' : '#A9C2E6'} />
              <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: '#E2E8F0' }}>{line}</Text>
            </View>
          )}
        </View>
      )}
    </Chunky>
  )
}

/** The student's picture, or their initials on the navy. */
function AvatarFace({ name, uri }: { name: string; uri?: string | null }) {
  const { fonts } = useTheme()
  const initials = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?'
  if (uri) return <Img uri={uri} style={{ width: 60, height: 60 }} cover />
  return <Text style={{ fontFamily: fonts.bold, fontSize: 22, color: '#fff' }}>{initials}</Text>
}

/** The XP bar on the dark card: fills from the left in the logo's colours. */
export function XpBar({ percent }: { percent: number }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const to = Math.max(0, Math.min(1, percent / 100))
    if (reduce) { v.setValue(to); return }
    Animated.timing(v, { toValue: to, duration: 800, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [percent, reduce, v])
  return (
    <View style={{ height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' }}
      accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}>
      <Animated.View style={{ width: '100%', height: '100%', borderRadius: 7, transformOrigin: 'left', transform: [{ scaleX: v }] }}>
        <Gradient colors={[colors.accentFrom, colors.accentTo]} style={{ width: '100%', height: '100%' }} />
      </Animated.View>
      <Shine width={26} every={2600} />
    </View>
  )
}

/** Nothing booked yet: an invitation, not an empty box. */
export function BookClassCard() {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  return (
    <View style={{ borderRadius: radius.xl, backgroundColor: colors.bgSurface, borderBottomWidth: 6, borderBottomColor: colors.border, padding: 16, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }}>
          <Pulse size={56} color="rgba(124,58,237,0.35)" />
          <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: '#EFE7FD', alignItems: 'center', justifyContent: 'center' }}>
            <Float by={3} ms={1100}><Glyph name="videocam" size={28} color="#7C3AED" /></Float>
          </View>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: colors.textPrimary }}>{t('home.bookTitle')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.textSecondary }}>{t('home.bookBody')}</Text>
        </View>
      </View>
      <Button title={t('bookings.browse')} icon="search" onPress={() => router.push('/schedule')} />
    </View>
  )
}

/** More courses under way: a row of cards to swipe through. */
export function CourseCarousel({ items }: { items: { id: string; title: string; slug: string; thumbnailUrl?: string | null; percent: number }[] }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }} {...tabSwipeHold}>
      {items.map(c => (
        <View key={c.id} style={{ width: 220 }}>
          <Chunky face={colors.bgSurface} lip={colors.borderStrong} radius={radius.lg}
            onPress={() => router.push({ pathname: '/learning/[slug]', params: { slug: c.slug } }, { withAnchor: true })}
            accessibilityLabel={`${c.title}, ${t('learning.percent', { percent: c.percent })}`}
            style={{ overflow: 'hidden', borderWidth: 2, borderColor: colors.border }}>
            <Img cover uri={c.thumbnailUrl ?? null} style={{ width: '100%', height: 104 }} placeholderColor={colors.primaryLight} />
            <View style={{ padding: 12, gap: 8 }}>
              <Text numberOfLines={2} style={{ minHeight: 40, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, color: colors.textPrimary }}>{c.title}</Text>
              <QuestBar value={c.percent / 100} tint="#0ECC8E" />
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.textSecondary }}>{t('learning.percent', { percent: c.percent })}</Text>
            </View>
          </Chunky>
        </View>
      ))}
    </ScrollView>
  )
}
