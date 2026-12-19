import { useMemo, useState } from 'react'
import { Animated, Platform, Pressable, RefreshControl, Text, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { appPathFor, needsFullRegistration, type Announcement } from '@shared'
import { useAuth } from '@/lib/auth'
import { useMyClasses } from '@/lib/myClasses'
import { useLiveClasses } from '@/lib/api/classes'
import { useMyEnrollments } from '@/lib/api/learning'
import { useMarkRead, useNotificationUnread } from '@/lib/api/notifications'
import { useAchievements, useAnnouncements, useMissed, usePendingRatings, useStreak, type MissedItem } from '@/lib/api/engage'
import { BadgeShelf, BookClassCard, Chunky, DailyQuests, ExploreTiles, PlayerCard } from '@/components/game'
import { NextClassHero, SessionRow } from '@/components/missions'
import { ModuleJourney } from '@/components/continuity'
import { resendVerification } from '@/lib/api/account'
import { errorText } from '@/lib/errors'
import { bucketOfDayGreeting } from '@/lib/greeting'
import { useNow } from '@/hooks/useNow'
import { Button, Card, Glyph, IconButton, Notice, Reveal, ScrollIn, ScrollYContext, TabFade, notificationIcon } from '@/components/ui'
import { haptic } from '@/lib/haptics'
import { Img } from '@/components/media'
import { useCelebrate } from '@/components/celebrate'
import { useLevel, useLevelUpWatcher } from '@/lib/level'
import { SectionHeader } from '@/components/classes'
import { Failed, Loading } from '@/components/states'
import { useToast } from '@/components/toast'
import { useTheme } from '@/theme'

/* Dismissed for this run of the app — the website keeps them in
   sessionStorage, so they come back next session the same way. */
const dismissedAnnouncements = new Set<string>()
let verifyBannerHidden = false

export default function Home() {
  const { t } = useTranslation()
  const { state } = useAuth()
  const { colors, fonts } = useTheme()
  /* Clear of iOS's floating tab bar at the end of the scroll. */
  const insets = useSafeAreaInsets()
  /* The scroll position, for the cards that come up as they scroll in. */
  const { height: screenH } = useWindowDimensions()
  const [scrollY] = useState(() => new Animated.Value(0))
  const scroll = useMemo(() => ({ y: scrollY, height: screenH }), [scrollY, screenH])
  /* The clock ticks fast only near a booked class's join window. */
  const classes = useLiveClasses()
  const now = useNow(classes.data?.filter(c => c.isBooked))
  const { upcoming, bookingMap, isLoading, error, refreshing, refresh: refreshClasses } = useMyClasses(now)
  const enrollments = useMyEnrollments()
  const bell = useNotificationUnread(true)
  const announcements = useAnnouncements()
  const streak = useStreak()
  const ratings = usePendingRatings()
  const achievements = useAchievements()
  const { level } = useLevel()
  /* A level reached since this phone last looked gets its Level up card. */
  const celebrate = useCelebrate()
  useLevelUpWatcher(level, l => celebrate({ levelUp: { level: l.level, title: l.title } }))
  const [, rerender] = useState(0)
  const refresh = () => {
    refreshClasses()
    void enrollments.refetch(); void bell.refetch(); void announcements.refetch(); void streak.refetch(); void ratings.refetch(); void achievements.refetch()
  }
  if (state.status !== 'signedIn') return null
  const { user } = state
  const first = user.name.trim().split(/\s+/)[0] ?? user.name
  const [next, ...rest] = upcoming
  const news = (announcements.data ?? []).filter(a => !dismissedAnnouncements.has(a.id))
  const toRate = ratings.data?.length ?? 0
  /* The line under the player card: where the streak stands today. */
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const days = streak.data?.currentStreak ?? 0
  const onFire = days > 0 && (streak.data?.lastActiveDate ?? '').slice(0, 10) === today
  const line = !streak.data ? null
    : onFire ? t('home.motivate.onFire', { count: days })
    : days > 0 ? t('home.motivate.keepAlive', { count: days })
    : t('home.motivate.start')

  return (
    <TabFade>
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bgPage }}>
      <ScrollYContext.Provider value={scroll}>
      <Animated.ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 32 + (Platform.OS === 'ios' ? insets.bottom : 0) }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scroll.y } } }], { useNativeDriver: true })} scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
        <Reveal index={0} style={{ gap: 14 }}>
          <TopRow greeting={t(`home.greeting.${bucketOfDayGreeting(new Date())}`)} unread={bell.data ?? 0} />
          <PlayerCard name={user.name.trim() ? first : user.name} avatarUrl={(user as { avatarUrl?: string | null }).avatarUrl}
            level={level} streak={streak.data} line={line} onFire={onFire}
            badges={achievements.data ? { earned: achievements.data.earnedCount, total: achievements.data.total } : null} />
        </Reveal>

        {user.enrollmentStatus === 'pending' && <Notice tone="info">{t('home.pending')}</Notice>}
        {(user.enrollmentStatus === 'rejected' || user.enrollmentStatus === 'cancelled') && <Notice>{t('home.rejected')}</Notice>}
        {user.isVerified === false && !verifyBannerHidden && (
          <VerifyBanner email={user.email} onHide={() => { verifyBannerHidden = true; rerender(n => n + 1) }} />
        )}
        {needsFullRegistration(user) && (
          <Card onPress={() => router.push('/profile/complete')} accessibilityLabel={t('account.completeRegistration')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.primaryLight, borderColor: colors.primary }}>
            <Glyph name="document-attach-outline" size={22} color={colors.primary} />
            <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: colors.primary }}>{t('account.completeRegistration')}</Text>
            <Glyph name="chevron-forward" size={18} color={colors.primary} />
          </Card>
        )}

        <Reveal index={2}><DailyQuests streak={streak.data} booked={!!next} /></Reveal>

        <ScrollIn index={0}>
        <Reveal index={3} style={{ gap: 12 }}>
        <SectionHeader title={t('bookings.nextClass')} action={{ label: t('bookings.all'), onPress: () => router.push('/bookings') }} />
        {isLoading ? <Loading cards={1} />
          : error && !next ? <Failed error={error} onRetry={refresh} />
          : !next ? <BookClassCard />
          : next.lc ? (
            <NextClassHero lc={next.lc} booking={next.booking} now={now} onPress={() => router.push(`/class/${next.lc!.id}`)} />
          ) : (
            <Text style={{ fontFamily: fonts.body, color: colors.textSecondary }}>{next.booking.liveClassId.title}</Text>
          )}
        </Reveal>
        </ScrollIn>

        <ScrollIn index={1}><ModuleJourney now={now} startIndex={4} /></ScrollIn>

        {!!achievements.data?.items.length && <ScrollIn index={2}><Reveal index={5}><BadgeShelf items={achievements.data.items} /></Reveal></ScrollIn>}

        {/* Then what happened while away, then the academy's news. */}
        <Missed />

        {news.map(a => (
          <AnnouncementCard key={a.id} a={a} onDismiss={() => { dismissedAnnouncements.add(a.id); rerender(n => n + 1) }} />
        ))}

        {rest.length > 0 && <SectionHeader title={t('bookings.comingUp')} />}
        {rest.length > 0 && (
          <View style={{ gap: 8 }}>
            {rest.slice(0, 4).map(x => x.lc && (
              <SessionRow key={x.booking.id} lc={x.lc} booking={bookingMap.get(x.lc.id)} hasOther={false} now={now}
                onPress={() => router.push(`/class/${x.lc!.id}`)} />
            ))}
          </View>
        )}

        {toRate > 0 && (
          <Chunky face="#F59E0B" lip="#B45309" radius={20} onPress={() => router.push('/profile/rate')} accessibilityLabel={t('rate.prompt', { count: toRate })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 }}>
            <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' }}>
              <Glyph name="star" size={26} color="#fff" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#fff' }}>{t('rate.prompt', { count: toRate })}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: 'rgba(255,255,255,0.9)' }}>{t('rate.promptBody')}</Text>
            </View>
            <Glyph name="chevron-forward" size={18} color="#fff" />
          </Chunky>
        )}

        <ScrollIn index={3} style={{ gap: 12 }}>
          <SectionHeader title={t('home.quick')} />
          <ExploreTiles />
        </ScrollIn>
      </Animated.ScrollView>
      </ScrollYContext.Provider>
    </SafeAreaView>
    </TabFade>
  )
}

/** The greeting and the bell, above the player card. */
function TopRow({ greeting, unread }: { greeting: string; unread: number }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 17, color: colors.textSecondary }}>{greeting}</Text>
      <Pressable onPress={() => { haptic.select(); router.push('/notifications') }} accessibilityRole="button" hitSlop={8}
        accessibilityLabel={`${t('notifications.open')}${unread ? `, ${t('notifications.unreadCount', { count: unread })}` : ''}`}
        style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
          borderWidth: 2, borderColor: colors.border, backgroundColor: pressed ? colors.bgMuted : colors.bgSurface })}>
        <Glyph name="notifications" size={21} color={colors.heading} />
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

function AnnouncementCard({ a, onDismiss }: { a: Announcement; onDismiss: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  return (
    <Card padded={false} style={{ borderColor: colors.primary }}>
      {!!a.mediaUrl && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(a.mediaUrl) && (
        <Img cover uri={a.mediaUrl} style={{ width: '100%', aspectRatio: 2 }} placeholderColor={colors.primaryLight} />
      )}
      <View style={{ padding: 14, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Glyph name="megaphone-outline" size={18} color={colors.primary} />
          <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{a.title}</Text>
          <IconButton icon="close" size={18} color={colors.textMuted} label={t('home.dismiss')} onPress={onDismiss} />
        </View>
        <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{a.description}</Text>
      </View>
    </Card>
  )
}

function VerifyBanner({ email, onHide }: { email: string; onHide: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const resend = async () => {
    setBusy(true)
    try { await resendVerification(); toast(t('verify.sent')) } catch (e) { toast(errorText(e), 'danger') } finally { setBusy(false) }
  }
  return (
    <Card style={{ gap: 8, backgroundColor: 'rgba(245,158,11,0.10)', borderColor: colors.warning }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Glyph name="mail-unread-outline" size={20} color={colors.warning} />
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{t('verify.title')}</Text>
      </View>
      <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>{t('verify.body', { email })}</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Button title={t('verify.resend')} loading={busy} onPress={() => void resend()} /></View>
        <View style={{ flex: 1 }}><Button variant="ghost" title={t('verify.later')} onPress={onHide} /></View>
      </View>
    </Card>
  )
}

/** "What you missed" — the website's once-a-day sheet, as a quiet section:
 *  the newest unread notices, new classes first; tapping one opens it. */
function Missed() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const missed = useMissed()
  const markRead = useMarkRead()
  const items = (missed.data ?? []).slice(0, 3)
  if (!items.length) return null
  const open = (m: MissedItem) => {
    markRead.mutate(m.id, { onSettled: () => void missed.refetch() })
    const path = m.link ? appPathFor(m.link) : null
    router.push((path ?? '/notifications') as never, { withAnchor: true })
  }
  return (
    <View style={{ gap: 8 }}>
      <SectionHeader title={t('missed.title')} action={{ label: t('missed.seeAll'), onPress: () => router.push('/notifications') }} />
      <Card padded={false}>
        {items.map((m, i) => (
          <Pressable key={m.id} onPress={() => open(m)} accessibilityRole="button" accessibilityLabel={m.body ? `${m.title}. ${m.body}` : m.title}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14,
              backgroundColor: pressed ? colors.bgMuted : 'transparent', borderTopWidth: i ? 1 : 0, borderTopColor: colors.border })}>
            <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight }}>
              <Glyph name={notificationIcon(m.kind)} size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.textPrimary }}>{m.title}</Text>
              {!!m.body && <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 12, color: colors.textMuted }}>{m.body}</Text>}
            </View>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />
          </Pressable>
        ))}
      </Card>
    </View>
  )
}
