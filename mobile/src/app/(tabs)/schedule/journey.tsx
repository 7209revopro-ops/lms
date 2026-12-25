import { useState, type ComponentProps } from 'react'
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { levelHeld, unlockRequest, type JourneyLevel, type LevelState } from '@shared'
import { useJourney } from '@/lib/api/engage'
import { useCreateTicket } from '@/lib/api/support'
import { errorText } from '@/lib/errors'
import { Badge, Button, Card, Glyph, ProgressBar } from '@/components/ui'
import { Img } from '@/components/media'
import { useDockSpace } from '@/lib/dock'
import { Empty, Failed, Loading } from '@/components/states'
import { useToast } from '@/components/toast'
import { StatusStrip } from '@/components/pageHeader'
import { GLASS, Land, MapBar, THEMES, type MapStop } from '@/components/map'
import { Pop } from '@/components/fx'
import { courseHue, courseIcon } from '@/components/emblem'
import { useTheme, type Accent } from '@/theme'

type Icon = ComponentProps<typeof Glyph>['name']

/* Your journey — the website's Class Schedule journey (2026-10-21): each
   programme's courses as levels. A level you hold opens its classes; one you
   do not explains why it is closed and lets you ask your advisor to open it
   (a support request, as on the website). The app never sells — no Buy. */
export default function JourneyScreen() {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const j = useJourney()
  const dock = useDockSpace()
  const [open, setOpen] = useState<{ level: JourneyLevel; programme: string; key: string } | null>(null)

  const programmes = (j.data?.programmes ?? []).filter(p => p.levels.length)
  const all = programmes.flatMap(p => p.levels)
  const count = (s: LevelState) => all.filter(l => l.state === s).length
  /* Where Dee stands: the level under way, else the one that comes next. */
  const here = (all.find(l => l.state === 'current') ?? all.find(l => l.state === 'next') ?? all.find(l => l.state !== 'completed'))?.courseId
  const first = THEMES[0]!
  const chip = (icon: Icon, tint: string, value: number, label: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Glyph name={icon} size={15} color={tint} />
      <Text style={{ fontFamily: fonts.bold, fontSize: 13.5, color: '#fff', fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  )

  return (
    <View style={{ flex: 1, backgroundColor: first.sky[0] }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={j.isRefetching} onRefresh={() => void j.refetch()} tintColor="#fff" progressViewOffset={insets.top + 60} />}>
        {j.isLoading ? <View style={{ padding: 16, paddingTop: insets.top + 76 }}><Loading cards={3} /></View>
          : j.error && !j.data ? <View style={{ flex: 1, paddingTop: insets.top + 60 }}><Failed error={j.error} onRetry={() => void j.refetch()} /></View>
          : !programmes.length ? <View style={{ paddingTop: insets.top + 90, padding: 16 }}><Empty icon="trail-sign-outline" title={t('journey.none')} body={t('journey.noneBody')} /></View>
          : programmes.map((p, pi) => (
            <Land key={p.program} hue={courseHue(p.program)} label={p.label} count={`${p.levels.filter(l => l.state === 'completed').length}/${p.levels.length}`}
              stops={p.levels.map((l): MapStop => ({
                id: l.courseId, title: l.title, badge: String(l.level), tone: TONE[l.state], icon: STATE_ICON[l.state],
                progress: levelHeld(l) && l.state !== 'completed' ? l.progressPercent : undefined,
                flag: l.state === 'current' ? t('journey.continue') : l.courseId === here && l.state !== 'completed' ? t('journey.upNext') : undefined,
                label: `${t('journey.level', { n: l.level })}: ${l.title}. ${t(`journey.state.${l.state}`)}`,
              }))}
              theme={THEMES[pi % THEMES.length]!} from={pi ? THEMES[(pi - 1) % THEMES.length]!.sky[1] : undefined}
              lead={pi ? 0 : insets.top + 54} tail={pi === programmes.length - 1 ? dock + (open ? 330 : 30) : 0}
              here={here} chosen={open?.level.courseId}
              onPick={id => { const l = p.levels.find(v => v.courseId === id); if (l) setOpen(open?.level.courseId === id ? null : { level: l, programme: p.label, key: p.program }) }} />
          ))}
      </ScrollView>
      <MapBar title={t('journey.title')} fallback="/schedule">
        {all.length > 0 && (
          <View style={[GLASS, { height: 44, paddingHorizontal: 14, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 11 }]}>
            {chip('checkmark-circle', '#5EE0B0', count('completed'), t('journey.state.completed'))}
            {chip('play-circle', '#FCD34D', count('current'), t('journey.state.current'))}
            {chip('lock-closed', '#D5DEEF', count('locked'), t('journey.state.locked'))}
          </View>
        )}
      </MapBar>
      {/* the stop you tapped, on a card that rises over the map */}
      {open && (
        <View style={{ position: 'absolute', left: 12, right: 12, bottom: dock + 10 }}>
          <Pop key={open.level.courseId}>
            {levelHeld(open.level)
              ? <LevelCard level={open.level} hue={courseHue(open.key)} onClose={() => setOpen(null)} />
              : <UnlockCard level={open.level} programme={open.programme} advisor={j.data?.advisor?.name} onClose={() => setOpen(null)} />}
          </Pop>
        </View>
      )}
      <StatusStrip color="transparent" />
    </View>
  )
}

const STATE_ICON = { completed: 'checkmark', current: 'play', next: 'star', locked: 'lock-closed' } as const
const TONE = { completed: 'done', current: 'live', next: 'next', locked: 'locked' } as const

/** What a stop you hold opens into: how far along you are, and the way in. */
function LevelCard({ level: l, hue, onClose }: { level: JourneyLevel; hue: Accent; onClose: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  return (
    <Card style={{ gap: 12, borderColor: hue.face }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 52, height: 52, borderRadius: 15, overflow: 'hidden', backgroundColor: hue.face, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: hue.lip }}>
          {l.thumbnailUrl ? <Img uri={l.thumbnailUrl} style={{ width: 52, height: 49 }} /> : <Glyph name={courseIcon(l.title)} size={24} color="#fff" />}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.8, color: colors.textMuted }}>{t('journey.level', { n: l.level }).toUpperCase()}</Text>
            <Badge label={t(`journey.state.${l.state}`)} tone={l.state === 'completed' ? 'success' : 'primary'} />
          </View>
          <Text accessibilityRole="header" numberOfLines={2} style={{ fontFamily: fonts.display, fontSize: 18, lineHeight: 23, color: colors.heading }}>{l.title}</Text>
        </View>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('home.dismiss')} hitSlop={10}
          style={({ pressed }) => ({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.border : colors.bgMuted })}>
          <Glyph name="close" size={18} color={colors.textMuted} />
        </Pressable>
      </View>
      <ProgressBar percent={l.progressPercent} height={12} />
      <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>
        {t('journey.heldMeta', { pct: Math.round(l.progressPercent), open: l.modulesOpen, total: l.modulesTotal, count: l.classesAttended })}
      </Text>
      <Button title={t('journey.openClasses')} icon="calendar" onPress={() => router.push({ pathname: '/schedule/[courseId]', params: { courseId: l.courseId } })} />
    </Card>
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
