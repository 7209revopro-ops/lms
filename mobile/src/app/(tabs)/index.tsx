import { useEffect, useMemo, useState } from 'react'
import { Animated, Platform, Pressable, RefreshControl, Text, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { appPathFor, needsFullRegistration, type Announcement } from '@shared'
import { useAuth } from '@/lib/auth'
import { useMyClasses } from '@/lib/myClasses'
import { useLiveClasses } from '@/lib/api/classes'
import { useMyEnrollments } from '@/lib/api/learning'
import { useMarkRead, useNotificationUnread } from '@/lib/api/notifications'
import { useAchievements, useAnnouncements, useMissed, usePendingRatings, useStreak, type MissedItem } from '@/lib/api/engage'
import { BadgeShelf, BookClassCard, Chunky, DailyQuests, ExploreTiles, XpBar } from '@/components/game'
import { Buddy } from '@/components/buddy'
import { buddyLookAt } from '@/lib/buddy'
import { CountUp, Pop, Shine } from '@/components/fx'
import { HEADER_BLUE, HeaderDecor, StatusStrip, useHeaderTop } from '@/components/pageHeader'
import type { Level } from '@/lib/gamify'
import { NextClassHero, SessionRow } from '@/components/missions'
import { ModuleJourney } from '@/components/continuity'
import { resendVerification } from '@/lib/api/account'
import { errorText } from '@/lib/errors'
import { bucketOfDayGreeting } from '@/lib/greeting'
import { useNow } from '@/hooks/useNow'
import { Button, Card, Glyph, IconButton, Notice, Reveal, ScrollIn, ScrollYContext, TabFade, dockInset, notificationIcon } from '@/components/ui'
import { trackDockScroll, useDockSpace } from '@/lib/dock'
import { haptic } from '@/lib/haptics'
import { Gradient, Img } from '@/components/media'
import { useCelebrate } from '@/components/celebrate'
import { useLevel, useLevelUpWatcher } from '@/lib/level'
import { SectionHeader, fmtWhen } from '@/components/classes'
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
  const { height: screenH, width: screenW } = useWindowDimensions()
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
  const dock = useDockSpace()
  const headerTop = useHeaderTop()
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

  /* What Dee has to say, most useful first after his hello. */
  const tips: Tip[] = [{ text: t('buddy.hello', { name: first }) }]
  if (next?.lc) tips.push({ text: t('buddy.nextClass', { title: next.lc.title, when: fmtWhen(next.lc.scheduledStart) }), action: t('buddy.go.class'), go: () => router.push(`/class/${next.lc!.id}`) })
  else if (!isLoading && !next) tips.push({ text: t('buddy.noClass'), action: t('buddy.go.schedule'), go: () => router.push('/schedule') })
  if (line) tips.push({ text: line, action: t('buddy.go.progress'), go: () => router.push('/profile/progress') })
  if (bell.data) tips.push({ text: t('buddy.updates', { count: bell.data }), action: t('buddy.go.updates'), go: () => router.push('/notifications') })
  if (toRate) tips.push({ text: t('rate.prompt', { count: toRate }), action: t('buddy.go.rate'), go: () => router.push('/profile/rate') })

  return (
    <TabFade name="index">
    {/* Dee looks toward wherever the page is touched. */}
    <View style={{ flex: 1, backgroundColor: colors.bgPage }} onTouchStart={e => buddyLookAt(e.nativeEvent.pageX, screenW - 92, screenW)}>
      <ScrollYContext.Provider value={scroll}>
      <Animated.ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 32 + (Platform.OS === 'ios' ? insets.bottom : 0) }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scroll.y } } }], { useNativeDriver: true, listener: trackDockScroll })} scrollEventThrottle={16} {...dockInset(dock)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#fff" progressViewOffset={headerTop} />}>
        <HomeHeader greeting={t(`home.greeting.${bucketOfDayGreeting(new Date())}`)} name={user.name.trim() ? first : user.name}
          unread={bell.data ?? 0} level={level} tips={tips} scrollY={scroll.y}
          streak={streak.data ? { days, onFire } : null}
          badges={achievements.data ? { earned: achievements.data.earnedCount, total: achievements.data.total } : null} />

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
      <StatusStrip />
    </View>
    </TabFade>
  )
}

type Tip = { text: string; action?: string; go?: () => void }

/** The top of Home, edge to edge and up behind the status bar: the greeting
    and the bell, Dee with what he has to say, then your level and XP. */
function HomeHeader({ greeting, name, unread, level, streak, badges, tips, scrollY }: {
  greeting: string; name: string; unread: number; level: Level | null
  streak: { days: number; onFire: boolean } | null; badges: { earned: number; total: number } | null
  tips: Tip[]; scrollY: Animated.Value
}) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const top = useHeaderTop()
  /* He says hello, then moves on to the first real tip by himself. */
  const [at, setAt] = useState(0)
  const many = tips.length > 1
  useEffect(() => {
    if (!many) return
    const id = setTimeout(() => setAt(v => (v === 0 ? 1 : v)), 4500)
    return () => clearTimeout(id)
  }, [many])
  const tip = tips[at % tips.length] ?? tips[0]!
  const chips: { icon: 'flame' | 'ribbon'; tint: string; text: string }[] = []
  if (streak) chips.push({ icon: 'flame', tint: streak.days ? '#FDBA74' : '#A9C2E6', text: t('game.streak', { count: streak.days }) })
  if (badges) chips.push({ icon: 'ribbon', tint: '#FCD34D', text: t('game.badges', badges) })
  const glass = { backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.24)' }
  return (
    <View style={{ marginHorizontal: -20, marginTop: -20 }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: -700, height: 720, backgroundColor: HEADER_BLUE[0] }} />
      <View style={{ backgroundColor: '#003D80', borderBottomLeftRadius: 36, borderBottomRightRadius: 36, paddingBottom: 6 }}>
        <Gradient vertical colors={HEADER_BLUE} style={{ paddingTop: top + 10, paddingHorizontal: 20, paddingBottom: 20,
          borderBottomLeftRadius: 34, borderBottomRightRadius: 34, overflow: 'hidden' }}>
          <HeaderDecor />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: 'rgba(255,255,255,0.82)' }}>{greeting}</Text>
              <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.display, fontSize: 32, lineHeight: 38, color: '#fff' }}>{name}</Text>
            </View>
            <Pressable onPress={() => { haptic.select(); router.push('/notifications') }} accessibilityRole="button" hitSlop={8}
              accessibilityLabel={`${t('notifications.open')}${unread ? `, ${t('notifications.unreadCount', { count: unread })}` : ''}`}
              style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }, glass, pressed && { backgroundColor: 'rgba(255,255,255,0.26)' }]}>
              <Glyph name="notifications" size={21} color="#fff" />
              {!!unread && (
                <View style={{ position: 'absolute', top: -5, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5,
                  backgroundColor: colors.danger, borderWidth: 2, borderColor: HEADER_BLUE[0], alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 10, color: '#fff' }}>{unread > 99 ? '99+' : unread}</Text>
                </View>
              )}
            </Pressable>
          </View>

          {/* Dee and his speech bubble; pulling the page down brings him closer. */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 6 }}>
            <Pop key={at % tips.length} style={{ flex: 1, marginBottom: 40, marginRight: -4 }}>
              <Pressable onPress={tip.go ? () => { haptic.select(); tip.go!() } : undefined} accessibilityRole={tip.go ? 'button' : 'text'}
                accessibilityLabel={tip.action ? `${tip.text} ${tip.action}` : tip.text}
                style={({ pressed }) => ({ backgroundColor: pressed && tip.go ? '#E8F1FE' : '#fff', borderRadius: 20, borderBottomRightRadius: 5,
                  paddingHorizontal: 14, paddingVertical: 12, gap: 6, borderBottomWidth: 4, borderBottomColor: 'rgba(0,20,70,0.22)' })}>
                <Text numberOfLines={3} style={{ fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19, color: colors.navy }}>{tip.text}</Text>
                {!!tip.action && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.primaryFill }}>{tip.action}</Text>
                    <Glyph name="arrow-forward" size={14} color={colors.primaryFill} />
                  </View>
                )}
              </Pressable>
            </Pop>
            <Animated.View style={{ marginRight: -12, marginTop: -8, transformOrigin: '50% 100%',
              transform: [{ scale: scrollY.interpolate({ inputRange: [-140, 0], outputRange: [1.18, 1], extrapolate: 'clamp' }) }] }}>
              <Buddy size={156} label={t('buddy.label')} onPress={() => setAt(v => v + 1)} />
            </Animated.View>
          </View>

          {level && (
            <Pressable onPress={() => { haptic.tap(); router.push('/profile/progress') }} accessibilityRole="button"
              accessibilityLabel={t('game.a11y', { level: level.level, title: level.title, xp: level.xp, toNext: level.toNext })}
              style={({ pressed }) => [{ borderRadius: 24, padding: 16, gap: 12, overflow: 'hidden', marginTop: 2 }, glass, pressed && { backgroundColor: 'rgba(255,255,255,0.22)' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pop delay={260}>
                  <Gradient colors={['#FDE68A', '#F59E0B']} style={{ width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center',
                    borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)' }}>
                    <Text style={{ fontFamily: fonts.display, fontSize: 22, color: '#7A4B00' }}>{level.level}</Text>
                  </Gradient>
                </Pop>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: '#CFE0F7' }}>{t('game.levelTitle', { level: level.level, title: level.title })}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Glyph name="flash" size={20} color="#FBBF24" />
                    <CountUp value={level.xp} format={n => t('game.xp', { xp: n.toLocaleString('en-US') })}
                      style={{ fontFamily: fonts.bold, fontSize: 27, lineHeight: 32, color: '#fff', fontVariant: ['tabular-nums'] }} />
                  </View>
                </View>
                <Text style={{ maxWidth: 104, textAlign: 'right', fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: '#CFE0F7' }}>{t('game.toNext', { xp: level.toNext, level: level.level + 1 })}</Text>
              </View>
              <XpBar percent={level.percent} />
              {chips.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {chips.map(c => (
                    <View key={c.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.13)' }}>
                      <Glyph name={c.icon} size={15} color={c.tint} />
                      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#fff' }}>{c.text}</Text>
                    </View>
                  ))}
                </View>
              )}
              <Shine every={5200} width={70} delay={1400} />
            </Pressable>
          )}
        </Gradient>
      </View>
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
