import { useEffect, useState, type ComponentProps } from 'react'
import { Animated, FlatList, Keyboard, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReply, useTicket, type SupportCategory, type SupportStatus } from '@/lib/api/support'
import { errorText } from '@/lib/errors'
import { OWN_DOCK } from '@/lib/dock'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { fmtWhen } from '@/components/classes'
import { Glyph, Notice } from '@/components/ui'
import { Chunky } from '@/components/game'
import { Failed, Loading } from '@/components/states'
import { useTheme } from '@/theme'

type Icon = ComponentProps<typeof Glyph>['name']

/* The status's colour (the card on top, its pill) and the topic's icon. */
const STATUS_LOOK: Record<SupportStatus, { face: string; lip: string; icon: Icon }> = {
  open:     { face: '#0057B8', lip: '#003D80', icon: 'chatbubble-ellipses' },
  pending:  { face: '#D97706', lip: '#92400E', icon: 'hourglass' },
  resolved: { face: '#059669', lip: '#065F46', icon: 'checkmark-circle' },
  closed:   { face: '#64748B', lip: '#334155', icon: 'lock-closed' },
}
const TOPIC_ICON: Record<SupportCategory, Icon> = {
  account: 'person', course: 'school', technical: 'construct', billing: 'card', other: 'chatbubbles',
}

/* One support request: the conversation with the team, and a reply box
   while it is open. */
export default function Ticket() {
  const { id, subject } = useLocalSearchParams<{ id: string; subject?: string }>()
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const headerHeight = useHeaderHeight()
  const ticket = useTicket(id!)
  const reply = useReply(id!)
  const [draft, setDraft] = useState('')
  /* Our own dock steps aside here, so the reply box clears the home bar itself. */
  const insets = useSafeAreaInsets()
  const [keyboardUp, setKeyboardUp] = useState(false)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  const foot = OWN_DOCK && !keyboardUp ? insets.bottom : 0

  if (ticket.isLoading) return <Loading />
  if (ticket.error || !ticket.data) return <Failed error={ticket.error} onRetry={() => void ticket.refetch()} />
  const tk = ticket.data
  const closed = tk.status === 'closed'
  const canSend = !!draft.trim() && !reply.isPending

  const send = () => {
    const body = draft.trim()
    if (!body) return
    haptic.tap()
    reply.mutate(body, { onSuccess: () => setDraft('') })
  }

  return (
    <>
      <Stack.Screen options={{ title: subject ?? tk.subject }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
        <FlatList
          data={tk.messages}
          keyExtractor={(m, i) => m._id ?? String(i)}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          ListHeaderComponent={<TicketCard subject={tk.subject} status={tk.status} category={tk.category} started={tk.messages[0]?.createdAt} />}
          ListHeaderComponentStyle={{ marginBottom: 6 }}
          renderItem={({ item: m }) => {
            const mine = m.senderRole === 'student'
            return (
              <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%', gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: mine ? 'flex-end' : 'flex-start', marginHorizontal: 4 }}>
                  {!mine && (
                    <View style={{ width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#059669' }}>
                      <Glyph name="help-buoy" size={12} color="#fff" />
                    </View>
                  )}
                  <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: colors.textMuted }}>
                    {`${mine ? t('support.you') : t('support.team')} · ${fmtWhen(m.createdAt)}`}
                  </Text>
                </View>
                <View style={{
                  paddingHorizontal: 15, paddingVertical: 11, borderRadius: 20,
                  borderTopRightRadius: mine ? 6 : 20, borderTopLeftRadius: mine ? 20 : 6,
                  backgroundColor: mine ? colors.primaryFill : colors.bgSurface,
                  borderWidth: mine ? 0 : 2, borderColor: colors.border,
                  borderBottomWidth: 4, borderBottomColor: mine ? colors.primaryPressed : colors.border,
                }}>
                  <Text selectable style={{ fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 21, color: mine ? colors.onPrimary : colors.textPrimary }}>{m.body}</Text>
                </View>
              </View>
            )
          }}
        />
        {closed ? (
          <View style={{ padding: 12, paddingBottom: 12 + foot }}><Notice tone="info">{t('support.closed')}</Notice></View>
        ) : (
          <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10 + foot, gap: 8, backgroundColor: colors.bgPage }}>
            {reply.error && <Notice>{errorText(reply.error)}</Notice>}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
              <TextInput value={draft} onChangeText={setDraft} multiline maxLength={5000} placeholder={t('support.reply')}
                placeholderTextColor={colors.textMuted} accessibilityLabel={t('support.reply')}
                style={{ flex: 1, maxHeight: 120, minHeight: 48, fontFamily: fonts.body, fontSize: 16, color: colors.textPrimary,
                  backgroundColor: colors.bgSurface, borderRadius: 24, borderWidth: 2, borderColor: draft ? colors.primary : colors.border,
                  paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12 }} />
              <SendButton enabled={canSend} onPress={send} label={t('support.send')} />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </>
  )
}

/** The card on top, in the status's colour: the topic's medal, the subject,
    the status pill and when it started. */
function TicketCard({ subject, status, category, started }: { subject: string; status: SupportStatus; category: SupportCategory; started?: string }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const look = STATUS_LOOK[status]
  return (
    <Chunky face={look.face} lip={look.lip} radius={24} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, overflow: 'hidden' }}>
      <View pointerEvents="none" style={{ position: 'absolute', right: -40, top: -40, width: 140, height: 140, borderRadius: 70, borderWidth: 18, borderColor: 'rgba(255,255,255,0.07)' }} />
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)', transform: [{ rotate: '-8deg' }] }}>
        <Glyph name={TOPIC_ICON[category] ?? 'chatbubbles'} size={24} color={look.face} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text numberOfLines={3} style={{ fontFamily: fonts.display, fontSize: 18, lineHeight: 23, color: '#fff' }}>{subject}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 24, borderRadius: 12, backgroundColor: '#fff' }}>
            <Glyph name={look.icon} size={13} color={look.face} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: look.face }}>{t(`support.status.${status}`)}</Text>
          </View>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: 'rgba(255,255,255,0.88)' }}>{t(`support.categories.${category}`)}</Text>
        </View>
        {!!started && <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: 'rgba(255,255,255,0.78)' }}>{t('support.started', { when: fmtWhen(started) })}</Text>}
      </View>
    </Chunky>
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
  const press = (to: number) => {
    if (reduce) { down.setValue(to); return }
    Animated.spring(down, { toValue: to, useNativeDriver: true, speed: 60, bounciness: to ? 0 : 8 }).start()
  }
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
