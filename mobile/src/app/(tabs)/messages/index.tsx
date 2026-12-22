import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, RefreshControl, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { programName, sortInstructors, type ChatInstructor } from '@shared'
import { useChatInstructors } from '@/lib/api/chat'
import { useAuth } from '@/lib/auth'
import { useReduceMotion } from '@/lib/motion'
import { fmtShort } from '@/components/classes'
import { Avatar, Glyph, Notice, ScrollIn, SkeletonCards } from '@/components/ui'
import { Chunky } from '@/components/game'
import { Buddy } from '@/components/buddy'
import { PageHeader, StatusStrip, useHeaderTop } from '@/components/pageHeader'
import { courseHue } from '@/components/emblem'
import { Empty, Failed } from '@/components/states'
import { RevealScrollView } from '@/components/reveal'
import { useTheme } from '@/theme'

/* The mentors of the student's programme: a hero with who they can ask and
   how many replies are new, then the chats (newest first) and the mentors
   they have not written to yet. `?c=<conversation>` (from a notification or
   a link) opens that conversation directly. */
export default function MessagesList() {
  const { t } = useTranslation()
  const headerTop = useHeaderTop()
  const { state } = useAuth()
  const { c } = useLocalSearchParams<{ c?: string }>()
  const list = useChatInstructors()
  const [refreshing, setRefreshing] = useState(false)
  const rows = useMemo(() => sortInstructors(list.data ?? []), [list.data])
  const chats = rows.filter(i => i.conversation)
  const fresh = rows.filter(i => !i.conversation)
  const unread = rows.reduce((n, i) => n + (i.conversation?.unread ?? 0), 0)
  const pending = state.status === 'signedIn' && state.user.enrollmentStatus !== 'approved'

  /* A link to one conversation: open it once the list says whose it is.
     Pushed over the list (not replacing it), so Back reaches the other
     mentors; `opened` stops the list re-opening it on the way back. */
  const opened = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!c || !list.data || opened.current === c) return
    const who = list.data.find(i => i.conversation?.id === c)
    if (who) { opened.current = c; openThread(who) }
  }, [c, list.data])

  const refresh = async () => {
    setRefreshing(true)
    try { await list.refetch() } finally { setRefreshing(false) }
  }

  if (list.isLoading) return <View style={{ flex: 1, padding: 16, gap: 16 }}><Hero mentors={[]} unread={0} /><SkeletonCards count={4} /><StatusStrip /></View>
  if (list.error && !list.data) return <View style={{ flex: 1, padding: 16, gap: 16 }}><Hero mentors={[]} unread={0} /><Failed error={list.error} onRetry={() => void refresh()} /><StatusStrip /></View>

  let n = 0
  return (
    <>
    <RevealScrollView contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ padding: 16, paddingBottom: 120, gap: 16 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor="#fff" progressViewOffset={headerTop} />}>
      <ScrollIn index={n++}><Hero mentors={rows} unread={unread} /></ScrollIn>
      {pending && <ScrollIn index={n++}><Notice tone="info">{t('messages.pending')}</Notice></ScrollIn>}
      {rows.length === 0 ? (
        <Empty icon="chatbubbles-outline" title={t('messages.none')} body={t('messages.noneBody')} />
      ) : (
        /* One block of the page, so the rows keep their own spacing here. */
        <View style={{ gap: 16 }}>
          {chats.length > 0 && <ScrollIn index={n++}><Heading text={t('messages.chats')} /></ScrollIn>}
          {chats.map(i => <ScrollIn key={i.id} index={n++}><ChatRow i={i} /></ScrollIn>)}
          {fresh.length > 0 && <ScrollIn index={n++}><Heading text={t('messages.others')} /></ScrollIn>}
          {fresh.map(i => <ScrollIn key={i.id} index={n++}><ChatRow i={i} /></ScrollIn>)}
        </View>
      )}
    </RevealScrollView>
    <StatusStrip />
    </>
  )
}

function openThread(i: ChatInstructor) {
  router.push({
    pathname: '/messages/[instructorId]',
    params: { instructorId: i.id, name: i.name, headline: i.headline ?? '', avatar: i.avatarUrl ?? '', c: i.conversation?.id ?? '' },
  })
}

/** A mentor's ring: the colour of the first programme they teach you. */
const ringOf = (i: ChatInstructor) => courseHue(i.programs[0] ?? i.name)

function Heading({ text }: { text: string }) {
  const { colors, fonts } = useTheme()
  return (
    <Text accessibilityRole="header" style={{ marginTop: 8, marginLeft: 4, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{text}</Text>
  )
}

/** The top of the page: who you can ask, their faces, what is new, and Dee
    in his headset, ready to help. */
function Hero({ mentors, unread }: { mentors: ChatInstructor[]; unread: number }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const faces = mentors.slice(0, 4)
  return (
    <PageHeader title={t('messages.heroTitle')}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: -8 }}>
        <View style={{ flex: 1, gap: 14, paddingBottom: 4 }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.88)' }}>{t('messages.heroBody')}</Text>
          {(faces.length > 0 || unread > 0) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flexDirection: 'row' }}>
                {faces.map((m, k) => (
                  <View key={m.id} style={{ marginLeft: k ? -12 : 0, borderRadius: 22, borderWidth: 3, borderColor: '#0A66D4' }}>
                    <Avatar name={m.name} uri={m.avatarUrl} size={38} />
                  </View>
                ))}
              </View>
              {unread > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 30, borderRadius: 15, backgroundColor: '#FCD34D' }}>
                  <Glyph name="mail-unread" size={15} color="#7A4B00" />
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#7A4B00' }}>{t('messages.newCount', { count: unread })}</Text>
                </View>
              )}
            </View>
          )}
        </View>
        <View style={{ marginRight: -12, marginBottom: -14, marginTop: -34 }}><Buddy size={128} label={t('buddy.label')} /></View>
      </View>
    </PageHeader>
  )
}

/** One mentor: a white card standing on its lip, their programme's colour
    round the face, the last line, and a bouncing count of unread replies. */
function ChatRow({ i }: { i: ChatInstructor }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const conv = i.conversation
  const unread = conv?.unread ?? 0
  const hue = ringOf(i)
  const preview = conv ? (conv.lastSenderRole === 'student' ? t('messages.you', { text: conv.lastMessagePreview }) : conv.lastMessagePreview) : t('messages.start')
  return (
    <Chunky face={colors.bgSurface} lip={unread ? hue.face : colors.border} radius={22} onPress={() => openThread(i)}
      accessibilityLabel={`${i.name}, ${preview}${unread ? `, ${t('messages.unreadCount', { count: unread })}` : ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 13, padding: 14, borderWidth: 2, borderColor: unread ? hue.face : colors.border }}>
      <View style={{ padding: 3, borderRadius: 30, borderWidth: 3, borderColor: hue.face }}>
        <Avatar name={i.name} uri={i.avatarUrl} size={46} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: colors.textPrimary }}>{i.name}</Text>
          {conv && <Text style={{ fontFamily: unread ? fonts.bold : fonts.medium, fontSize: 12, color: unread ? hue.face : colors.textMuted }}>{fmtShort(conv.lastMessageAt)}</Text>}
        </View>
        {conv ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontFamily: unread ? fonts.semibold : fonts.body, fontSize: 14, color: unread ? colors.textPrimary : colors.textMuted }}>{preview}</Text>
            {unread > 0 && <UnreadDot count={unread} color={hue.face} />}
          </View>
        ) : (
          <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 13, color: colors.textMuted }}>{i.headline || t('messages.mentor')}</Text>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 3 }}>
          {i.programs.slice(0, 2).map(p => (
            <View key={p} style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: `${courseHue(p).face}1A` }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: courseHue(p).face }}>{programName(p)}</Text>
            </View>
          ))}
          {!conv && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' }}>
              <Glyph name="hand-left" size={14} color={colors.primary} />
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.primary }}>{t('messages.sayHello')}</Text>
            </View>
          )}
        </View>
      </View>
    </Chunky>
  )
}

/** The unread count, which pops in and then gently pulses. */
function UnreadDot({ count, color }: { count: number; color: string }) {
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [s] = useState(() => new Animated.Value(reduce ? 1 : 0))
  useEffect(() => {
    if (reduce) return
    const a = Animated.sequence([
      Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 14 }),
      Animated.loop(Animated.sequence([
        Animated.timing(s, { toValue: 1.15, duration: 520, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(s, { toValue: 1, duration: 520, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.delay(1400),
      ])),
    ])
    a.start()
    return () => a.stop()
  }, [s, reduce, count])
  return (
    <Animated.View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, backgroundColor: color, alignItems: 'center', justifyContent: 'center', transform: [{ scale: s }] }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{count > 99 ? '99+' : count}</Text>
    </Animated.View>
  )
}
