import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Animated, FlatList, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useTranslation } from 'react-i18next'
import { CHAT_MAX_CHARS, dayKey, isSeen, type ChatMessage } from '@shared'
import { useChatThread } from '@/lib/api/chat'
import { useAuth } from '@/lib/auth'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { fmtTime } from '@/components/classes'
import { Avatar, Notice } from '@/components/ui'
import { Failed, Loading } from '@/components/states'
import { useTheme } from '@/theme'

/* One conversation with a mentor: newest at the bottom, older pages on
   demand, optimistic sends with ✓ / ✓✓, and failed sends that say whether a
   retry can help. Plain text only (plan.md §11.2 C6).
   Messages that arrive while the chat is open pop in; ones already there
   when it opened are simply drawn. Runs of messages from one side group
   together, with the time under the last of each run. */

const GROUP_MS = 5 * 60_000
const keyOf = (m: ChatMessage) => m.clientMsgId ?? m.id

export default function Thread() {
  const { instructorId, name, headline, avatar, c } = useLocalSearchParams<{ instructorId: string; name?: string; headline?: string; avatar?: string; c?: string }>()
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const { state } = useAuth()
  const headerHeight = useHeaderHeight()
  /* No tab bar here, so the composer clears the system navigation bar
     itself — except while the keyboard is up and already lifts it. */
  const insets = useSafeAreaInsets()
  const [keyboardUp, setKeyboardUp] = useState(false)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  const thread = useChatThread(c || null, instructorId!)
  const [draft, setDraft] = useState('')
  const [olderBusy, setOlderBusy] = useState(false)
  const approved = state.status === 'signedIn' && state.user.enrollmentStatus === 'approved'
  const mentor = name ?? ''

  /* What was on screen when the chat finished opening: those are drawn as
     they are, anything later pops in. */
  const [atOpen, setAtOpen] = useState<Set<string> | null>(null)
  if (atOpen === null && !thread.loading) setAtOpen(new Set(thread.messages.map(keyOf)))

  /* A reply from the mentor while the chat is open: a soft chime. */
  const theirs = thread.messages.filter(m => m.senderRole === 'instructor').length
  const lastTheirs = useRef<number | null>(null)
  useEffect(() => {
    if (lastTheirs.current !== null && theirs > lastTheirs.current && atOpen) haptic.select()
    lastTheirs.current = theirs
  }, [theirs, atOpen])

  /* Inverted list: newest first in data, drawn at the bottom. Each message
     knows whether a day label goes above it, and whether it starts or ends
     a run from the same side. */
  const rows = useMemo(() => {
    const asc = thread.messages
    const out = asc.map((m, i) => {
      const prev = asc[i - 1], next = asc[i + 1]
      const t0 = new Date(m.createdAt).getTime()
      const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt)
      const joinsPrev = !!prev && !newDay && prev.senderRole === m.senderRole && t0 - new Date(prev.createdAt).getTime() < GROUP_MS
      const joinsNext = !!next && dayKey(next.createdAt) === dayKey(m.createdAt) && next.senderRole === m.senderRole && new Date(next.createdAt).getTime() - t0 < GROUP_MS
      return { m, dayLabel: newDay, first: !joinsPrev, last: !joinsNext }
    })
    return out.reverse()
  }, [thread.messages])

  const sendText = (text: string) => {
    const body = text.trim()
    if (!body || body.length > CHAT_MAX_CHARS) return
    haptic.tap()
    setDraft('')
    void thread.send(body)
  }

  const loadOlder = async () => {
    if (!thread.hasMore || olderBusy) return
    setOlderBusy(true)
    try { await thread.loadOlder() } catch { /* the button stays for another try */ } finally { setOlderBusy(false) }
  }

  const tooLong = draft.trim().length > CHAT_MAX_CHARS
  const canSend = !!draft.trim() && !tooLong

  return (
    <>
      <Stack.Screen options={{ title: mentor, headerTitle: () => <HeaderTitle name={mentor} headline={headline} avatar={avatar} /> }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
        {thread.loading ? <Loading />
          : thread.loadError && thread.messages.length === 0 ? <Failed error={thread.loadError} onRetry={() => void thread.retryOpen()} />
          : (
            <FlatList
              inverted
              data={rows}
              keyExtractor={r => keyOf(r.m)}
              contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 12, flexGrow: 1 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              ListFooterComponent={thread.hasMore ? (
                <Pressable onPress={() => void loadOlder()} accessibilityRole="button" style={{ alignSelf: 'center', padding: 12 }}>
                  {olderBusy ? <ActivityIndicator color={colors.primary} />
                    : <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.primary }}>{t('messages.earlier')}</Text>}
                </Pressable>
              ) : <ChatStart name={mentor} headline={headline} avatar={avatar} />}
              renderItem={({ item }) => (
                <View style={{ marginTop: item.first ? 10 : 3 }}>
                  {item.dayLabel && <DayLabel iso={item.m.createdAt} />}
                  <Bubble m={item.m} first={item.first} last={item.last}
                    pop={!!atOpen && !atOpen.has(keyOf(item.m))}
                    seen={isSeen(item.m, thread.peerLastReadAt)}
                    onRetry={item.m.failed && !item.m.fatal ? () => void thread.send(item.m.body, item.m) : undefined} />
                </View>
              )}
            />
          )}

        {approved ? (
          <View style={{ paddingTop: 8, paddingBottom: 10 + (keyboardUp ? 0 : insets.bottom), gap: 8, backgroundColor: colors.bgPage }}>
            {thread.messages.length === 0 && !thread.loading && <QuickReplies onPick={sendText} />}
            {tooLong && <Text style={{ marginHorizontal: 16, fontFamily: fonts.medium, fontSize: 12, color: colors.danger }}>{t('messages.tooLong', { max: CHAT_MAX_CHARS })}</Text>}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12 }}>
              <TextInput
                value={draft} onChangeText={setDraft} multiline placeholder={t('messages.placeholder')}
                placeholderTextColor={colors.textMuted} accessibilityLabel={t('messages.placeholder')}
                style={{
                  flex: 1, maxHeight: 120, minHeight: 48, fontFamily: fonts.body, fontSize: 16, color: colors.textPrimary,
                  backgroundColor: colors.bgSurface, borderRadius: 24, borderWidth: 2, borderColor: draft ? colors.primary : colors.border,
                  paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12,
                }} />
              <SendButton enabled={canSend} onPress={() => sendText(draft)} label={t('messages.send')} />
            </View>
          </View>
        ) : (
          <View style={{ padding: 12, paddingBottom: 12 + insets.bottom }}><Notice tone="info">{t('messages.pending')}</Notice></View>
        )}
      </KeyboardAvoidingView>
    </>
  )
}

/** The mentor's face, name and line in the top bar. */
function HeaderTitle({ name, headline, avatar }: { name: string; headline?: string; avatar?: string }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 260 }} accessible accessibilityRole="header" accessibilityLabel={name}>
      <Avatar name={name || '?'} uri={avatar || null} size={34} />
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 16, color: colors.textPrimary }}>{name}</Text>
        {!!headline && <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 12, color: colors.textMuted }}>{headline}</Text>}
      </View>
    </View>
  )
}

/** The top of the conversation: who this is, like a profile card. */
function ChatStart({ name, headline, avatar }: { name: string; headline?: string; avatar?: string }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  return (
    <View style={{ alignItems: 'center', paddingTop: 18, paddingBottom: 10, gap: 6 }}>
      <View style={{ padding: 4, borderRadius: 50, borderWidth: 3, borderColor: colors.primary }}>
        <Avatar name={name || '?'} uri={avatar || null} size={76} />
      </View>
      <Text style={{ marginTop: 4, fontFamily: fonts.display, fontSize: 22, color: colors.heading }}>{name}</Text>
      {!!headline && <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.textSecondary, textAlign: 'center' }}>{headline}</Text>}
      <View style={{ marginTop: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: colors.primaryLight }}>
        <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.primary, textAlign: 'center' }}>{t('messages.startOf', { name })}</Text>
      </View>
    </View>
  )
}

/** One-tap first lines for an empty chat. */
function QuickReplies({ onPick }: { onPick: (text: string) => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const keys = ['hi', 'question', 'homework', 'thanks'] as const
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}>
      {keys.map(k => {
        const text = t(`messages.quick.${k}`)
        return (
          <Pressable key={k} onPress={() => onPick(text)} accessibilityRole="button"
            style={({ pressed }) => ({ paddingHorizontal: 14, height: 38, justifyContent: 'center', borderRadius: 19,
              backgroundColor: pressed ? colors.primaryLight : colors.bgSurface, borderWidth: 2, borderColor: colors.border, borderBottomWidth: 4 })}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.primary }}>{text}</Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

/** A round chunky button that springs up when there is something to send. */
function SendButton({ enabled, onPress, label }: { enabled: boolean; onPress: () => void; label: string }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const [on] = useState(() => new Animated.Value(enabled ? 1 : 0))
  const [down] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { on.setValue(enabled ? 1 : 0); return }
    Animated.spring(on, { toValue: enabled ? 1 : 0, useNativeDriver: true, speed: 18, bounciness: 12 }).start()
  }, [enabled, on, reduce])
  const press = (to: number) => Animated.spring(down, { toValue: to, useNativeDriver: true, speed: 60, bounciness: to ? 0 : 8 }).start()
  return (
    <Pressable onPress={onPress} disabled={!enabled} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }} onPressIn={() => press(1)} onPressOut={() => press(0)}>
      <Animated.View style={{ width: 48, height: 52, transform: [{ scale: on.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }] }}>
        <View style={{ position: 'absolute', top: 4, left: 0, width: 48, height: 48, borderRadius: 24, backgroundColor: enabled ? colors.primaryPressed : colors.borderStrong }} />
        <Animated.View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
          backgroundColor: enabled ? colors.primaryFill : colors.border,
          transform: [{ translateY: down.interpolate({ inputRange: [0, 1], outputRange: [0, 4] }) },
            { rotate: on.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '0deg'] }) }] }}>
          <Ionicons name="send" size={20} color={enabled ? colors.onPrimary : colors.textMuted} style={{ marginLeft: 3 }} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  )
}

function DayLabel({ iso }: { iso: string }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const label = dayKey(iso) === dayKey(today.toISOString()) ? t('messages.today')
    : dayKey(iso) === dayKey(yesterday.toISOString()) ? t('messages.yesterday')
    : d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <View style={{ alignSelf: 'center', marginTop: 8, marginBottom: 10, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: colors.bgMuted }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.textMuted }}>{label}</Text>
    </View>
  )
}

/** A message: yours in brand blue on a deeper lip, theirs white on a grey
    one. Corners tuck in where a run continues. */
function Bubble({ m, seen, onRetry, first, last, pop }: {
  m: ChatMessage; seen: boolean; onRetry?: () => void; first: boolean; last: boolean; pop: boolean
}) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const mine = m.senderRole === 'student'
  const [v] = useState(() => new Animated.Value(pop && !reduce ? 0 : 1))
  useEffect(() => {
    if (!pop || reduce) return
    Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 11 }).start()
  }, [pop, reduce, v])
  const state = m.failed ? (m.fatal ? t('messages.notSent') : t('messages.retry'))
    : m.pending ? t('messages.sending') : mine ? (seen ? t('messages.seen') : t('messages.sent')) : null
  const big = 20, small = 6
  return (
    <Animated.View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '80%', opacity: v,
      transform: [
        { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
        { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
      ] }}>
      <Pressable disabled={!onRetry} onPress={onRetry} accessibilityRole={onRetry ? 'button' : undefined}
        accessibilityLabel={[m.body, fmtTime(m.createdAt), state].filter(Boolean).join('. ')}
        style={{ gap: 4 }}>
        <View style={{
          paddingHorizontal: 15, paddingVertical: 10,
          borderTopLeftRadius: mine || first ? big : small, borderBottomLeftRadius: mine || last ? big : small,
          borderTopRightRadius: !mine || first ? big : small, borderBottomRightRadius: !mine || last ? big : small,
          backgroundColor: m.failed ? colors.dangerLight : mine ? colors.primaryFill : colors.bgSurface,
          borderWidth: mine && !m.failed ? 0 : 2, borderColor: m.failed ? colors.danger : colors.border,
          borderBottomWidth: 4, borderBottomColor: m.failed ? colors.danger : mine ? colors.primaryPressed : colors.border,
          opacity: m.pending ? 0.7 : 1,
        }}>
          <Text selectable style={{ fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 21, color: m.failed ? colors.textPrimary : mine ? colors.onPrimary : colors.textPrimary }}>{m.body}</Text>
        </View>
        {(last || m.failed || m.pending) && (
          <View style={{ flexDirection: 'row', alignSelf: mine ? 'flex-end' : 'flex-start', alignItems: 'center', gap: 4, marginHorizontal: 6 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: colors.textMuted }}>{fmtTime(m.createdAt)}</Text>
            {mine && !m.failed && !m.pending && <Ionicons name={seen ? 'checkmark-done' : 'checkmark'} size={14} color={seen ? colors.primary : colors.textMuted} />}
            {(m.failed || m.pending) && state && (
              <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: m.failed ? colors.danger : colors.textMuted }}>{state}</Text>
            )}
          </View>
        )}
      </Pressable>
    </Animated.View>
  )
}
