import { useEffect, useState, type ComponentProps } from 'react'
import { Alert, Animated, Easing, Pressable, RefreshControl, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { levelHeld, unlockRequest, type JourneyLevel, type LevelState } from '@shared'
import { useJourney } from '@/lib/api/engage'
import { useCreateTicket } from '@/lib/api/support'
import { errorText } from '@/lib/errors'
import { Badge, Button, Card, Glyph, ProgressBar } from '@/components/ui'
import { Img } from '@/components/media'
import { Empty, Failed, Loading } from '@/components/states'
import { useToast } from '@/components/toast'
import { Hero } from '@/components/hero'
import { courseHue, courseIcon } from '@/components/emblem'
import { useReduceMotion } from '@/lib/motion'
import { useTheme, type Accent } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

type Icon = ComponentProps<typeof Glyph>['name']

/* Your journey — the website's Class Schedule journey (2026-10-21): each
   programme's courses as levels. A level you hold opens its classes; one you
   do not explains why it is closed and lets you ask your advisor to open it
   (a support request, as on the website). The app never sells — no Buy. */
export default function JourneyScreen() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const j = useJourney()
  const [open, setOpen] = useState<{ level: JourneyLevel; programme: string } | null>(null)

  if (j.isLoading) return <View style={{ padding: 16 }}><Loading cards={3} /></View>
  if (j.error && !j.data) return <Failed error={j.error} onRetry={() => void j.refetch()} />
  const programmes = (j.data?.programmes ?? []).filter(p => p.levels.length)
  const all = programmes.flatMap(p => p.levels)
  const count = (s: LevelState) => all.filter(l => l.state === s).length

  const stat = (icon: Icon, tint: string, value: number, label: string) => (
    <View style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)' }}
      accessible accessibilityLabel={`${label}: ${value}`}>
      <Glyph name={icon} size={18} color={tint} />
      <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: '#fff', fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 11, color: '#CFEFF2' }}>{label}</Text>
    </View>
  )

  return (
    <RevealScrollView style={{ backgroundColor: colors.bgPage }} contentContainerStyle={{ padding: 16, gap: 22, flexGrow: 1, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={j.isRefetching} onRefresh={() => void j.refetch()} tintColor={colors.primary} />}>
      <Hero icon="trail-sign" face="#0E7C8C" lip="#095863" title={t('journey.title')} body={t('journey.entryBody')}>
        {all.length > 0 && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {stat('checkmark-circle', '#5EE0B0', count('completed'), t('journey.state.completed'))}
            {stat('play-circle', '#FCD34D', count('current'), t('journey.state.current'))}
            {stat('lock-closed', '#CFEFF2', count('locked'), t('journey.state.locked'))}
          </View>
        )}
      </Hero>
      {!programmes.length && <Empty icon="trail-sign-outline" title={t('journey.none')} body={t('journey.noneBody')} />}
      {programmes.map(p => {
        const hue = courseHue(p.program)
        const done = p.levels.filter(l => l.state === 'completed').length
        return (
          <View key={p.program} style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: hue.face, alignItems: 'center', justifyContent: 'center',
                borderBottomWidth: 3, borderBottomColor: hue.lip }}>
                <Glyph name={courseIcon(p.label)} size={20} color="#fff" />
              </View>
              <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{p.label}</Text>
              <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: colors.bgMuted }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.textSecondary, fontVariant: ['tabular-nums'] }}>{`${done}/${p.levels.length}`}</Text>
              </View>
            </View>
            {p.levels.map((l, i) => (
              <LevelRow key={l.courseId} level={l} hue={hue} last={i === p.levels.length - 1}
                onPress={() => (levelHeld(l)
                  ? router.push({ pathname: '/schedule/[courseId]', params: { courseId: l.courseId } })
                  : setOpen(open?.level.courseId === l.courseId ? null : { level: l, programme: p.label }))} />
            ))}
            {open && p.levels.some(l => l.courseId === open.level.courseId) && (
              <UnlockCard level={open.level} programme={open.programme} advisor={j.data?.advisor?.name} onClose={() => setOpen(null)} />
            )}
          </View>
        )
      })}
    </RevealScrollView>
  )
}

const STATE_ICON = { completed: 'checkmark', current: 'play', next: 'arrow-forward', locked: 'lock-closed' } as const

/** The node on the path: green once done, the programme's colour while under
    way (with a soft ring that breathes), amber for what comes next. */
function Node({ state, hue }: { state: LevelState; hue: Accent }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const [ring] = useState(() => new Animated.Value(0))
  const live = state === 'current'
  useEffect(() => {
    if (!live || reduce) { ring.setValue(0); return }
    const a = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1600, easing: Easing.out(Easing.cubic), useNativeDriver: true }))
    a.start()
    return () => a.stop()
  }, [live, reduce, ring])
  const face = state === 'completed' ? '#059669' : state === 'current' ? hue.face : state === 'next' ? '#D97706' : colors.bgMuted
  const lip = state === 'completed' ? '#065F46' : state === 'current' ? hue.lip : state === 'next' ? '#92400E' : colors.border
  return (
    <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      {live && !reduce && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', width: 40, height: 40, borderRadius: 20, backgroundColor: hue.face,
          opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
          transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }] }} />
      )}
      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: face,
        borderBottomWidth: 4, borderBottomColor: lip }}>
        <Glyph name={STATE_ICON[state]} size={18} color={state === 'locked' ? colors.textMuted : '#fff'} />
      </View>
    </View>
  )
}

function LevelRow({ level: l, hue, last, onPress }: { level: JourneyLevel; hue: Accent; last: boolean; onPress: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const held = levelHeld(l)
  const locked = l.state === 'locked'
  const tile = courseHue(l.courseId, locked)
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center', width: 40 }}>
        <Node state={l.state} hue={hue} />
        {!last && <View style={{ flex: 1, width: 5, marginTop: 4, borderRadius: 3, backgroundColor: l.state === 'completed' ? '#059669' : colors.border }} />}
      </View>
      <Card onPress={onPress} accessibilityLabel={`${t('journey.level', { n: l.level })}: ${l.title}. ${t(`journey.state.${l.state}`)}`}
        style={{ flex: 1, marginBottom: last ? 0 : 8, flexDirection: 'row', gap: 12, padding: 12, opacity: locked ? 0.85 : 1,
          borderColor: l.state === 'current' ? hue.face : colors.border }}>
        <View style={{ width: 62, height: 62, borderRadius: 16, overflow: 'hidden', backgroundColor: tile.face, alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 4, borderBottomColor: tile.lip }}>
          {l.thumbnailUrl
            ? <Img uri={l.thumbnailUrl} style={{ width: 62, height: 58 }} />
            : <Glyph name={courseIcon(l.title)} size={28} color="#fff" />}
          <View style={{ position: 'absolute', left: 4, bottom: 4, minWidth: 22, height: 22, paddingHorizontal: 5, borderRadius: 11,
            backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: tile.lip }}>{l.level}</Text>
          </View>
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.8, color: colors.textMuted }}>{t('journey.level', { n: l.level }).toUpperCase()}</Text>
            <Badge label={t(`journey.state.${l.state}`)} tone={l.state === 'completed' ? 'success' : l.state === 'current' ? 'primary' : l.state === 'next' ? 'warning' : 'muted'} />
          </View>
          <Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 16, lineHeight: 21, color: colors.textPrimary }}>{l.title}</Text>
          {held ? (
            <>
              <ProgressBar percent={l.progressPercent} height={10} />
              <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary }}>
                {t('journey.heldMeta', { pct: Math.round(l.progressPercent), open: l.modulesOpen, total: l.modulesTotal, count: l.classesAttended })}
              </Text>
            </>
          ) : (
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{t('journey.modules', { count: l.modulesTotal })}</Text>
          )}
        </View>
        <View style={{ alignSelf: 'center', width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgMuted }}>
          <Glyph name={held ? 'chevron-forward' : 'information'} size={17} color={held ? colors.primary : colors.textMuted} />
        </View>
      </Card>
    </View>
  )
}

function UnlockCard({ level: l, programme, advisor, onClose }: { level: JourneyLevel; programme: string; advisor?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const ask = useCreateTicket()
  const [sent, setSent] = useState(false)
  const send = () => Alert.alert(t('journey.askTitle'), t('journey.askBody', { title: l.title }), [
    { text: t('common.back'), style: 'cancel' },
    { text: t('journey.ask'), onPress: () => ask.mutate(unlockRequest(l, programme), {
      onSuccess: () => { setSent(true); toast(t('journey.asked')) },
      onError: e => toast(errorText(e), 'danger'),
    }) },
  ])
  const payment = l.lockReason === 'payment'
  return (
    <Card style={{ gap: 12, borderColor: '#D97706' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: '#D97706', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 3, borderBottomColor: '#92400E' }}>
          <Glyph name={payment ? 'card' : 'lock-open'} size={20} color="#fff" />
        </View>
        <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 18, lineHeight: 23, color: colors.heading }}>{l.title}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('home.dismiss')} hitSlop={10}
          style={({ pressed }) => ({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.border : colors.bgMuted })}>
          <Glyph name="close" size={18} color={colors.textMuted} />
        </Pressable>
      </View>
      {!!l.description && <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{l.description}</Text>}
      <View style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: 16, backgroundColor: 'rgba(217,119,6,0.12)' }}>
        <Glyph name="information-circle" size={18} color="#D97706" />
        <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>
          {l.state === 'next' ? t('journey.nextBody') : payment ? t('journey.lockedPayment') : t('journey.lockedBody')}
        </Text>
      </View>
      {!!advisor && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Glyph name="person-circle" size={18} color={colors.primary} />
          <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 13, color: colors.textPrimary }}>{t('journey.advisor', { name: advisor })}</Text>
        </View>
      )}
      {sent
        ? <Badge label={t('journey.asked')} tone="success" icon="checkmark-circle" />
        : <Button title={t('journey.ask')} icon="paper-plane" loading={ask.isPending} onPress={send} />}
      {!!l.slug && <Button variant="ghost" title={t('journey.seeCourse')} onPress={() => router.push({ pathname: '/learning/[slug]', params: { slug: l.slug! } }, { withAnchor: true })} />}
    </Card>
  )
}
