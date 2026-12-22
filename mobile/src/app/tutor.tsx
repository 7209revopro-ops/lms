import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Animated, FlatList, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useTranslation } from 'react-i18next'
import { problemOf, type AiTurn } from '@shared'
import { askTutor } from '@/lib/api/engage'
import { errorText } from '@/lib/errors'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { Glyph } from '@/components/ui'
import { useTheme } from '@/theme'

/* The AI tutor — the website's AI chat panel. It knows which course and
   lesson the student came from (both sent with each question), keeps the
   conversation on the phone, and answers in one go (no streaming). The
   server allows 100 questions a day and says so when the day is used up. */

type Msg = AiTurn & { id: number; failed?: boolean }
type Icon = ComponentProps<typeof Glyph>['name']

/* The tutor's own colour: a bright face on a deeper lip. */
const TUTOR = { face: '#7C3AED', lip: '#5B21B6' }

export default function Tutor() {
  const { courseSlug, lessonId, title } = useLocalSearchParams<{ courseSlug?: string; lessonId?: string; title?: string }>()
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const headerHeight = useHeaderHeight()
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const list = useRef<FlatList<Msg>>(null)

  const send = async (text = draft, base: Msg[] = msgs) => {
    const q = text.trim()
    if (!q || busy) return
    haptic.tap()
    const history: AiTurn[] = base.filter(m => !m.failed).map(({ role, content }) => ({ role, content }))
    setMsgs(m => [...m, { id: ++seq.current, role: 'user', content: q }])
    setDraft('')
    setBusy(true)
    try {
      const reply = await askTutor(q, history, { courseSlug, lessonId })
      setMsgs(m => [...m, { id: ++seq.current, role: 'assistant', content: reply }])
    } catch (e) {
      const p = problemOf(e)
      const text = p.kind === 'refused' && p.code === 'AI_DAILY_LIMIT' ? t('ai.limit') : errorText(e)
      setMsgs(m => [...m, { id: ++seq.current, role: 'assistant', content: text, failed: true }])
    } finally {
      setBusy(false)
      requestAnimationFrame(() => list.current?.scrollToEnd({ animated: true }))
    }
  }

  /** Ask the last question again, dropping it and its failed answer first. */
  const retry = () => {
    const lastQ = [...msgs].reverse().find(m => m.role === 'user')
    if (!lastQ) return
    const base = msgs.filter(x => x.id < lastQ.id)
    setMsgs(base)
    void send(lastQ.content, base)
  }

  const suggestions: { text: string; icon: Icon; tint: string }[] = [
    { text: t('ai.suggest1'), icon: 'bulb', tint: '#D97706' },
    { text: t('ai.suggest2'), icon: 'globe', tint: '#0E7C8C' },
    { text: t('ai.suggest3'), icon: 'help-circle', tint: '#DB2777' },
  ]
  const canSend = !!draft.trim() && !busy

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bgPage }} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen options={{ title: t('ai.tutor') }} />
      <FlatList
        ref={list}
        data={msgs}
        keyExtractor={m => String(m.id)}
        contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 16, gap: 10, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 24 }}>
            <TutorMedal />
            <Text accessibilityRole="header" style={{ marginTop: 6, fontFamily: fonts.display, fontSize: 22, lineHeight: 27, color: colors.heading, textAlign: 'center' }}>
              {t('ai.hello')}
            </Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.textSecondary, textAlign: 'center', paddingHorizontal: 8 }}>
              {title ? t('ai.contextLesson', { title }) : t('ai.contextGeneral')}
            </Text>
            <View style={{ gap: 10, alignSelf: 'stretch', marginTop: 14 }}>
              {suggestions.map(s => (
                <Pressable key={s.text} onPress={() => void send(s.text)} accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18,
                    borderWidth: 2, borderColor: colors.border, borderBottomWidth: pressed ? 2 : 4, marginTop: pressed ? 2 : 0,
                    backgroundColor: pressed ? colors.bgMuted : colors.bgSurface })}>
                  <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: s.tint, alignItems: 'center', justifyContent: 'center',
                    borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.18)' }}>
                    <Glyph name={s.icon} size={18} color="#fff" />
                  </View>
                  <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{s.text}</Text>
                  <Glyph name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          </View>
        }
        renderItem={({ item: m }) => (
          <Bubble m={m} onRetry={m.failed && m.id === msgs[msgs.length - 1]?.id && !busy ? retry : undefined} />
        )}
        ListFooterComponent={busy ? <Thinking /> : undefined}
      />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10,
        backgroundColor: colors.bgPage }}>
        <TextInput value={draft} onChangeText={setDraft} placeholder={t('ai.placeholder')} placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('ai.placeholder')} multiline maxLength={4000}
          style={{ flex: 1, maxHeight: 120, minHeight: 48, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12, borderRadius: 24,
            backgroundColor: colors.bgSurface, borderWidth: 2, borderColor: draft ? colors.primary : colors.border,
            fontFamily: fonts.body, fontSize: 16, color: colors.textPrimary }} />
        <SendButton enabled={canSend} onPress={() => void send()} label={t('ai.send')} />
      </View>
    </KeyboardAvoidingView>
  )
}

/** The tutor's medal: soft rings round a purple coin with sparkles. */
function TutorMedal() {
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { pop.setValue(1); return }
    const a = Animated.spring(pop, { toValue: 1, delay: 120, speed: 9, bounciness: 14, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [pop, reduce])
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ width: 128, height: 128, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: 128, height: 128, borderRadius: 64, backgroundColor: `${TUTOR.face}1A` }} />
      <View style={{ position: 'absolute', width: 100, height: 100, borderRadius: 50, backgroundColor: `${TUTOR.face}26` }} />
      <Animated.View style={{ width: 74, height: 74, borderRadius: 37, backgroundColor: TUTOR.face, alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 5, borderBottomColor: TUTOR.lip,
        transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
          { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '-8deg'] }) }] }}>
        <Glyph name="sparkles" size={34} color="#fff" />
      </Animated.View>
      <View style={{ position: 'absolute', right: 14, top: 18, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FCD34D' }} />
      <View style={{ position: 'absolute', left: 16, bottom: 22, width: 7, height: 7, borderRadius: 4, backgroundColor: '#3EC4D6' }} />
    </View>
  )
}

/** The tutor's little face beside its answers. */
function TutorFace() {
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: TUTOR.face,
      alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: TUTOR.lip }}>
      <Glyph name="sparkles" size={15} color="#fff" />
    </View>
  )
}

/** A message on its lip: yours in brand blue, the tutor's white, a failed
    answer red with its retry. Each one pops in as it arrives. */
function Bubble({ m, onRetry }: { m: Msg; onRetry?: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const mine = m.role === 'user'
  const [v] = useState(() => new Animated.Value(reduce ? 1 : 0))
  useEffect(() => {
    if (reduce) { v.setValue(1); return }
    Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 11 }).start()
  }, [reduce, v])
  return (
    <Animated.View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: mine ? '84%' : '92%',
      opacity: v, transform: [
        { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
        { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) },
      ] }}>
      {!mine && <TutorFace />}
      <View style={{ flexShrink: 1, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 20,
        borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6,
        backgroundColor: m.failed ? colors.dangerLight : mine ? colors.primaryFill : colors.bgSurface,
        borderWidth: mine && !m.failed ? 0 : 2, borderColor: m.failed ? colors.danger : colors.border,
        borderBottomWidth: 4, borderBottomColor: m.failed ? colors.danger : mine ? colors.primaryPressed : colors.border }}>
        <Text selectable style={{ fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 22, color: mine && !m.failed ? colors.onPrimary : colors.textPrimary }}>
          {m.content}
        </Text>
        {onRetry && (
          <Pressable onPress={onRetry} accessibilityRole="button" hitSlop={8}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 10,
              paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.bgSurface,
              borderWidth: 2, borderColor: colors.danger, borderBottomWidth: pressed ? 2 : 4 })}>
            <Glyph name="refresh" size={15} color={colors.danger} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.danger }}>{t('common.tryAgain')}</Text>
          </Pressable>
        )}
      </View>
    </Animated.View>
  )
}

/** The tutor is writing: three dots that hop in turn (still with Reduce Motion). */
function Thinking() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [hop] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { hop.setValue(0); return }
    const loop = Animated.loop(Animated.timing(hop, { toValue: 3, duration: 1200, useNativeDriver: true }))
    loop.start()
    return () => { loop.stop(); hop.setValue(0) }
  }, [hop, reduce])
  return (
    <View accessible accessibilityLabel={t('ai.thinking')} accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 10 }}>
      <TutorFace />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 15, paddingVertical: 12, borderRadius: 20, borderBottomLeftRadius: 6,
        backgroundColor: colors.bgSurface, borderWidth: 2, borderColor: colors.border, borderBottomWidth: 4 }}>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          {[0, 1, 2].map(i => (
            <Animated.View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: TUTOR.face,
              transform: [{ translateY: hop.interpolate({ inputRange: [i, i + 0.5, i + 1], outputRange: [0, -5, 0], extrapolate: 'clamp' }) }] }} />
          ))}
        </View>
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.textMuted }}>{t('ai.thinking')}</Text>
      </View>
    </View>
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
          <Ionicons name="arrow-up" size={24} color={enabled ? colors.onPrimary : colors.textMuted} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  )
}
