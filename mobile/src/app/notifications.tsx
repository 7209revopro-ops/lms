import { useEffect, useMemo, useState } from 'react'
import { Animated, Easing, RefreshControl, Text, View } from 'react-native'
import { Stack, router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { appPathFor } from '@shared'
import { useMarkRead, useNotifications, type AppNotification } from '@/lib/api/notifications'
import { fmtShort } from '@/components/classes'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph, SkeletonCards, notificationIcon } from '@/components/ui'
import { Chunky } from '@/components/game'
import { useToast } from '@/components/toast'
import { errorText } from '@/lib/errors'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme, type Accent } from '@/theme'
import { RevealFlatList } from '@/components/reveal'

/* Notifications — newest first, paged, grouped into Today / Yesterday /
   Earlier. A card on top says how many are new (with Mark all read) or that
   everything is caught up. Each notification wears its kind's colour; unread
   ones stand on a coloured lip with a pulsing dot. Tapping one marks it read
   and opens its screen in the app when there is one. */

/* A colour per kind, from the app's course palette. */
const KIND: Record<string, Accent> = {
  'chat-message':                { face: '#0057B8', lip: '#003D80', bright: '#6EA8FE' },
  'enrollment':                  { face: '#0057B8', lip: '#003D80', bright: '#6EA8FE' },
  'class-reminder':              { face: '#D97706', lip: '#92400E', bright: '#FBBF5A' },
  'live-class-scheduled':        { face: '#0E7C8C', lip: '#095863', bright: '#5ED3E0' },
  'booking-confirmed':           { face: '#059669', lip: '#065F46', bright: '#5EE0B0' },
  'lesson-complete':             { face: '#059669', lip: '#065F46', bright: '#5EE0B0' },
  'course-complete':             { face: '#059669', lip: '#065F46', bright: '#5EE0B0' },
  'achievement':                 { face: '#7C3AED', lip: '#5B21B6', bright: '#B79CFF' },
  'review-posted':               { face: '#DB2777', lip: '#9D174D', bright: '#F79BC8' },
  'instructor-review-requested': { face: '#DB2777', lip: '#9D174D', bright: '#F79BC8' },
  'booking-cancelled':           { face: '#DC2626', lip: '#991B1B', bright: '#FCA5A5' },
  'mentor-no-show':              { face: '#DC2626', lip: '#991B1B', bright: '#FCA5A5' },
  'support-ticket-raised':       { face: '#7C3AED', lip: '#5B21B6', bright: '#B79CFF' },
}
const kindOf = (k: string): Accent => KIND[k] ?? { face: '#475569', lip: '#1E293B', bright: '#CBD5E1' }

type Bucket = 'today' | 'yesterday' | 'earlier'
type Item = { type: 'hero' } | { type: 'day'; bucket: Bucket } | { type: 'row'; n: AppNotification }

function bucketOf(iso: string): Bucket {
  const d = new Date(iso), now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (d.getTime() >= start) return 'today'
  if (d.getTime() >= start - 86_400_000) return 'yesterday'
  return 'earlier'
}

export default function Notifications() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const feed = useNotifications()
  const markRead = useMarkRead()
  const toast = useToast()
  const [refreshing, setRefreshing] = useState(false)
  const notes = useMemo(() => feed.data?.pages.flatMap(p => p.items) ?? [], [feed.data])
  /* The server's count of everything unread, the same number the bell on Home
     shows; the rows loaded so far are only the newest page. */
  const loadedUnread = notes.filter(n => !n.readAt).length
  const unread = Math.max(feed.data?.pages[0]?.unreadCount ?? 0, loadedUnread)

  /* The hero, then each day's heading before its first notification. */
  const items = useMemo(() => {
    const out: Item[] = [{ type: 'hero' }]
    let last: Bucket | null = null
    for (const n of notes) {
      const b = bucketOf(n.createdAt)
      if (b !== last) { out.push({ type: 'day', bucket: b }); last = b }
      out.push({ type: 'row', n })
    }
    return out
  }, [notes])

  const refresh = async () => {
    setRefreshing(true)
    try { await feed.refetch() } finally { setRefreshing(false) }
  }

  const open = (n: AppNotification) => {
    if (!n.readAt) markRead.mutate(n.id)
    const path = n.link ? appPathFor(n.link) : null
    /* withAnchor: a course or a conversation opens with its tab's list under
       it, not as that tab's only screen. */
    if (path) router.push(path as never, { withAnchor: true })
  }

  const markAll = () => {
    haptic.success()
    markRead.mutate('all', { onError: e => toast(errorText(e), 'danger') })
  }

  return (
    <>
      <Stack.Screen options={{ title: t('notifications.title') }} />
      {feed.isLoading ? <View style={{ padding: 16 }}><SkeletonCards count={5} /></View>
        : feed.error && notes.length === 0 ? <Failed error={feed.error} onRetry={() => void refresh()} />
        : notes.length === 0 ? <Empty icon="notifications-outline" title={t('notifications.none')} body={t('notifications.noneBody')} />
        : (
          <RevealFlatList
            data={items}
            keyExtractor={(it, i) => it.type === 'row' ? it.n.id : it.type === 'day' ? `day-${it.bucket}` : `hero-${i}`}
            contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
            onEndReached={() => { if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage() }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={feed.isFetchingNextPage ? <Loading /> : undefined}
            renderItem={({ item }) =>
              item.type === 'hero' ? <Hero unread={unread} busy={markRead.isPending} onMarkAll={markAll} />
              : item.type === 'day' ? <DayHeading text={t(`notifications.${item.bucket}`)} />
              : <Row n={item.n} onPress={() => open(item.n)} />}
          />
        )}
    </>
  )
}

/** The card on top: a ringing bell and how many are new, or a calm "caught up". */
function Hero({ unread, busy, onMarkAll }: { unread: number; busy: boolean; onMarkAll: () => void }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [ring] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce || !unread) return
    const swing = (to: number) => Animated.timing(ring, { toValue: to, duration: 90, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    const a = Animated.loop(Animated.sequence([
      swing(1), swing(-1), swing(0.7), swing(-0.7), swing(0.3), swing(0), Animated.delay(2200),
    ]))
    a.start()
    return () => a.stop()
  }, [ring, reduce, unread])
  const caught = unread === 0
  const face = caught ? '#059669' : '#0057B8', lip = caught ? '#065F46' : '#003D80'
  return (
    <View style={{ marginBottom: 6 }}>
      <Chunky face={face} lip={lip} radius={26} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 16, overflow: 'hidden' }}>
        <View pointerEvents="none" style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, borderWidth: 20, borderColor: 'rgba(255,255,255,0.07)' }} />
        <Animated.View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)',
          transform: [{ rotate: ring.interpolate({ inputRange: [-1, 1], outputRange: ['-18deg', '18deg'] }) }] }}>
          <Glyph name={caught ? 'checkmark-done' : 'notifications'} size={30} color={face} />
          {!caught && (
            <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6,
              backgroundColor: '#EF4444', borderWidth: 3, borderColor: face, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: '#fff' }}>{unread > 99 ? '99+' : unread}</Text>
            </View>
          )}
        </Animated.View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 21, lineHeight: 25, color: '#fff' }}>
            {caught ? t('notifications.caughtUp') : t('notifications.newTitle', { count: unread })}
          </Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.85)' }}>
            {caught ? t('notifications.caughtUpBody') : t('notifications.newBody')}
          </Text>
          {!caught && (
            <View style={{ alignSelf: 'flex-start', marginTop: 8, opacity: busy ? 0.6 : 1 }}>
              <Chunky face="#fff" lip="#B8CDEA" radius={16} onPress={busy ? undefined : onMarkAll} accessibilityLabel={t('notifications.markAll')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34 }}>
                <Glyph name="checkmark-done" size={16} color={face} />
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: face }}>{t('notifications.markAll')}</Text>
              </Chunky>
            </View>
          )}
        </View>
      </Chunky>
    </View>
  )
}

function DayHeading({ text }: { text: string }) {
  const { colors, fonts } = useTheme()
  return <Text accessibilityRole="header" style={{ marginTop: 14, marginBottom: 8, marginLeft: 4, fontFamily: fonts.display, fontSize: 19, color: colors.heading }}>{text}</Text>
}

/** One notification: its kind's colour on the icon; unread ones stand on a
    coloured lip, with a dot that pulses. */
function Row({ n, onPress }: { n: AppNotification; onPress: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const k = kindOf(n.kind)
  const unread = !n.readAt
  return (
    <View style={{ marginBottom: 10 }}>
      <Chunky face={colors.bgSurface} lip={unread ? k.face : colors.border} radius={20} onPress={onPress}
        accessibilityLabel={`${n.title}${n.body ? `. ${n.body}` : ''}${unread ? `, ${t('notifications.unread')}` : ''}`}
        style={{ flexDirection: 'row', gap: 13, padding: 14, borderWidth: 2, borderColor: unread ? k.face : colors.border }}>
        <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
          backgroundColor: unread ? k.face : `${k.face}1A`, borderBottomWidth: unread ? 3 : 0, borderBottomColor: k.lip }}>
          <Glyph name={notificationIcon(n.kind)} size={22} color={unread ? '#fff' : k.face} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Text style={{ flex: 1, fontFamily: unread ? fonts.bold : fonts.semibold, fontSize: 15, lineHeight: 20, color: colors.textPrimary }}>{n.title}</Text>
            <Text style={{ fontFamily: unread ? fonts.bold : fonts.medium, fontSize: 12, lineHeight: 20, color: unread ? k.face : colors.textMuted }}>{fmtShort(n.createdAt)}</Text>
          </View>
          {!!n.body && <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: unread ? colors.textSecondary : colors.textMuted }}>{n.body}</Text>}
          {unread && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <PulseDot color={k.face} />
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: k.face }}>{t('notifications.new')}</Text>
            </View>
          )}
        </View>
      </Chunky>
    </View>
  )
}

function PulseDot({ color }: { color: string }) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) return
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }))
    a.start()
    return () => a.stop()
  }, [v, reduce])
  return (
    <View style={{ width: 10, height: 10, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: color,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }} />
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
    </View>
  )
}
