import { Children, useCallback, useState, type ComponentProps, type ReactNode } from 'react'
import { Linking, Pressable, Switch, Text, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import * as Notifications from 'expo-notifications'
import * as WebBrowser from 'expo-web-browser'
import { useTranslation } from 'react-i18next'
import { needsFullRegistration } from '@shared'
import { usePendingRatings, useStreak } from '@/lib/api/engage'
import { useAuth } from '@/lib/auth'
import { appVersion } from '@/lib/device'
import { env } from '@/lib/env'
import { haptic } from '@/lib/haptics'
import { useLevel } from '@/lib/level'
import { registerForPush } from '@/lib/push'
import { Avatar, Glyph, ScrollIn, Segmented } from '@/components/ui'
import { Chunky } from '@/components/game'
import { Gradient } from '@/components/media'
import { setThemePref, useThemePref, type ThemePref } from '@/lib/themePref'
import { setSoundsOn, useSoundsOn } from '@/lib/sound'
import { useTheme } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

type Icon = ComponentProps<typeof Glyph>['name']

/* Enrolment status, as a pill on the blue card: a light face, a dark ink. */
const STATUS_LOOK = {
  approved:  { bg: '#D1FAE5', ink: '#047857', icon: 'checkmark-circle' },
  pending:   { bg: '#FEF3C7', ink: '#92400E', icon: 'time' },
  rejected:  { bg: '#FEE2E2', ink: '#B91C1C', icon: 'close-circle' },
  cancelled: { bg: '#FEE2E2', ink: '#B91C1C', icon: 'close-circle' },
} as const

/* Tints for the settings rows: every row gets its own colour, like the app's
   course colours, so the page reads at a glance. */
const TINT = {
  blue: '#0057B8', teal: '#0E7C8C', purple: '#7C3AED', amber: '#D97706',
  green: '#059669', pink: '#DB2777', slate: '#475569', red: '#DC2626',
} as const

/* Profile — the player card (who, level, status), the stats, shortcuts to
   learning, then the account, appearance, help, and leaving (sign out;
   delete — which the stores require to be easy to find). */
export default function Profile() {
  const { t } = useTranslation()
  const themePref = useThemePref()
  const soundsOn = useSoundsOn()
  const { colors, fonts } = useTheme()
  const { state, signOut } = useAuth()
  const [push, setPush] = useState<'on' | 'off' | null>(null)
  const streak = useStreak()
  const ratings = usePendingRatings()
  const { level, achievements } = useLevel()

  /* Re-read on every visit: the student may have just changed it in Settings. */
  useFocusEffect(useCallback(() => {
    let alive = true
    void Notifications.getPermissionsAsync().then(p => {
      if (!alive) return
      setPush(p.granted ? 'on' : 'off')
      if (p.granted) void registerForPush()
    }).catch(() => {})
    return () => { alive = false }
  }, []))

  if (state.status !== 'signedIn') return null
  const { user } = state
  const status = user.enrollmentStatus
  const toRate = ratings.data?.length ?? 0
  const days = streak.data?.currentStreak ?? 0
  let n = 0

  return (
    <RevealScrollView contentContainerStyle={{ padding: 16, paddingBottom: 130, gap: 14 }}>
      <ScrollIn index={n++}>
        <Chunky face={colors.primaryFill} lip={colors.primaryPressed} radius={28} style={{ padding: 20, gap: 16, overflow: 'hidden' }}>
          <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: -50, width: 190, height: 190, borderRadius: 95, borderWidth: 24, borderColor: 'rgba(255,255,255,0.06)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', right: 30, top: 26 }}><Glyph name="sparkles" size={18} color="rgba(255,255,255,0.5)" /></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <View>
              <Gradient colors={[colors.accentFrom, colors.accentTo]} style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ borderRadius: 40, borderWidth: 3, borderColor: colors.primaryFill, backgroundColor: '#fff' }}>
                  <Avatar name={user.name} uri={user.avatarUrl} size={72} />
                </View>
              </Gradient>
              {level && (
                <View style={{ position: 'absolute', right: -4, bottom: -2, minWidth: 30, height: 30, borderRadius: 15, paddingHorizontal: 6,
                  backgroundColor: '#FCD34D', borderWidth: 3, borderColor: colors.primaryFill, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.navy }}>{level.level}</Text>
                </View>
              )}
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 25, lineHeight: 29, color: '#fff' }}>{user.name}</Text>
              {level && <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: '#CFE0F7' }}>{t('game.levelTitle', { level: level.level, title: level.title })}</Text>}
              <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 13, color: '#A9C2E6' }}>{user.email}</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {status && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: STATUS_LOOK[status].bg }}>
                <Glyph name={STATUS_LOOK[status].icon} size={16} color={STATUS_LOOK[status].ink} />
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: STATUS_LOOK[status].ink }}>{t(`profile.statuses.${status}`)}</Text>
              </View>
            )}
            <View style={{ marginLeft: 'auto' }}>
              <Chunky face="#fff" lip="#B8CDEA" radius={17} onPress={() => router.push('/profile/details')} accessibilityLabel={t('profile.edit')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34 }}>
                <Glyph name="create" size={15} color={colors.primaryFill} />
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.primaryFill }}>{t('profile.edit')}</Text>
              </Chunky>
            </View>
          </View>
        </Chunky>
      </ScrollIn>

      {needsFullRegistration(user) && (
        <ScrollIn index={n++}>
          <Chunky face="#FEF3C7" lip="#F59E0B" radius={22} onPress={() => router.push('/profile/complete')} accessibilityLabel={t('account.completeRegistration')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderWidth: 2, borderColor: '#F59E0B' }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: '#F59E0B', alignItems: 'center', justifyContent: 'center' }}>
              <Glyph name="document-attach" size={22} color="#fff" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#78350F' }}>
                {status === 'rejected' || status === 'cancelled' ? t('account.registrationRejected') : t('account.completeRegistration')}
              </Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: '#92400E' }}>{t('account.completeRegistrationBody')}</Text>
            </View>
            <Glyph name="chevron-forward" size={18} color="#92400E" />
          </Chunky>
        </ScrollIn>
      )}

      <ScrollIn index={n++}><Heading text={t('profile.statsTitle')} /></ScrollIn>
      <ScrollIn index={n++}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Stat icon={days ? 'flame' : 'flame-outline'} tint="#F97316" value={String(days)} label={t('profile.stats.streak')} />
          <Stat icon="flash" tint="#EAB308" value={level ? level.xp.toLocaleString('en-US') : '–'} label={t('profile.stats.xp')} />
          <Stat icon="trophy" tint="#0057B8" value={level ? String(level.level) : '–'} label={t('profile.stats.level')} />
          <Stat icon="ribbon" tint="#7C3AED" value={achievements ? `${achievements.earned}/${achievements.total}` : '–'} label={t('profile.stats.badges')} />
        </View>
      </ScrollIn>

      <ScrollIn index={n++}><Heading text={t('profile.shortcuts')} /></ScrollIn>
      <ScrollIn index={n++}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Tile icon="stats-chart" face="#0057B8" lip="#003D80" label={t('progress.title')} onPress={() => router.push('/profile/progress')} />
          <Tile icon="calendar" face="#0E7C8C" lip="#095863" label={t('profile.bookings')} onPress={() => router.push('/bookings')} />
          <Tile icon="film" face="#7C3AED" lip="#5B21B6" label={t('recordings.title')} onPress={() => router.push('/recordings')} />
          <Tile icon="star" face="#D97706" lip="#92400E" label={t('rate.title')} badge={toRate || undefined}
            detail={toRate ? t('profile.toRate', { count: toRate }) : undefined} onPress={() => router.push('/profile/rate')} />
        </View>
      </ScrollIn>

      <ScrollIn index={n++}>
        <Section title={t('account.sections.account')}>
          <Row icon="person" tint={TINT.blue} label={t('account.details')} onPress={() => router.push('/profile/details')} />
          <Row icon="shield-checkmark" tint={TINT.green} label={t('account.security')} detail={t('account.securityDetail')} onPress={() => router.push('/profile/security')} />
          <Row icon="notifications" tint={TINT.amber} label={t('account.notifications')}
            detail={push === 'on' ? t('account.notificationsOn') : push === 'off' ? t('account.notificationsOff') : undefined}
            onPress={() => void Linking.openSettings()} />
          <Row icon="receipt" tint={TINT.teal} label={t('account.purchases')} onPress={() => router.push('/profile/purchases')} />
        </Section>
      </ScrollIn>

      {/* The website's theme toggle: follow the phone, or always light / dark. */}
      <ScrollIn index={n++}>
        <Section title={t('account.sections.appearance')}>
          <View style={{ padding: 12 }}>
            <Segmented<ThemePref> value={themePref} onChange={p => { haptic.select(); void setThemePref(p) }} options={[
              { value: 'system', label: t('account.themeSystem') },
              { value: 'light', label: t('account.themeLight') },
              { value: 'dark', label: t('account.themeDark') },
            ]} />
          </View>
          {/* Interface sounds; they also follow the phone's silent switch. */}
          <Row icon="volume-high" tint={TINT.pink} label={t('account.sounds')} detail={t('account.soundsDetail')}
            right={<Switch value={soundsOn} onValueChange={v => void setSoundsOn(v)} accessibilityLabel={t('account.sounds')}
              trackColor={{ true: colors.success }} />} />
        </Section>
      </ScrollIn>

      <ScrollIn index={n++}>
        <Section title={t('account.sections.support')}>
          <Row icon="help-buoy" tint={TINT.purple} label={t('account.support')} onPress={() => router.push('/profile/support')} />
          <Row icon="document-text" tint={TINT.slate} label={t('account.privacy')} onPress={() => void WebBrowser.openBrowserAsync(`${env.siteUrl}/privacy`)} />
          <Row icon="reader" tint={TINT.slate} label={t('account.terms')} onPress={() => void WebBrowser.openBrowserAsync(`${env.siteUrl}/terms`)} />
        </Section>
      </ScrollIn>

      <ScrollIn index={n++} style={{ gap: 12, marginTop: 6 }}>
        <Chunky face={colors.bgSurface} lip={colors.border} radius={18} onPress={() => void signOut()} accessibilityLabel={t('common.signOut')}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 54, borderWidth: 2, borderColor: colors.border }}>
          <Glyph name="log-out-outline" size={20} color={colors.primary} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: colors.primary }}>{t('common.signOut')}</Text>
        </Chunky>
        <Pressable onPress={() => router.push('/profile/delete')} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', padding: 6 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.danger }}>{t('account.deleteTitle')}</Text>
        </Pressable>
      </ScrollIn>

      <ScrollIn index={n++} style={{ alignItems: 'center', gap: 2, marginTop: 4 }}>
        <Text style={{ fontFamily: fonts.script, fontSize: 26, color: colors.primary }}>Delta</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{t('profile.version', { version: appVersion })}</Text>
      </ScrollIn>
    </RevealScrollView>
  )
}

function Heading({ text }: { text: string }) {
  const { colors, fonts } = useTheme()
  return <Text accessibilityRole="header" style={{ marginTop: 6, marginLeft: 4, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{text}</Text>
}

/** One number in the stats grid: an icon, the value, what it is. */
function Stat({ icon, tint, value, label }: { icon: Icon; tint: string; value: string; label: string }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Chunky face={colors.bgSurface} lip={colors.border} radius={20}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderWidth: 2, borderColor: colors.border }}>
        <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: `${tint}1F`, alignItems: 'center', justifyContent: 'center' }}>
          <Glyph name={icon} size={22} color={tint} />
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: colors.heading, fontVariant: ['tabular-nums'] }}>{value}</Text>
          <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textMuted }}>{label}</Text>
        </View>
      </Chunky>
    </View>
  )
}

/** A coloured shortcut: a white medal with the icon on the colour's face. */
function Tile({ icon, face, lip, label, detail, badge, onPress }: {
  icon: Icon; face: string; lip: string; label: string; detail?: string; badge?: number; onPress: () => void
}) {
  const { fonts } = useTheme()
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1 }}>
      <Chunky face={face} lip={lip} radius={22} onPress={onPress} accessibilityLabel={detail ? `${label}. ${detail}` : label}
        style={{ padding: 14, gap: 12, minHeight: 112, overflow: 'hidden' }}>
        <View pointerEvents="none" style={{ position: 'absolute', right: -24, bottom: -24, width: 90, height: 90, borderRadius: 45, backgroundColor: 'rgba(255,255,255,0.1)' }} />
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.15)' }}>
          <Glyph name={icon} size={22} color={face} />
        </View>
        <View>
          <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 15, color: '#fff' }}>{label}</Text>
          {!!detail && <Text numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 12, color: 'rgba(255,255,255,0.85)' }}>{detail}</Text>}
        </View>
        {!!badge && (
          <View style={{ position: 'absolute', right: 12, top: 12, minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6,
            backgroundColor: '#EF4444', borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{badge}</Text>
          </View>
        )}
      </Chunky>
    </View>
  )
}

/** A white card on its lip, holding rows split by hairlines. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme()
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <View style={{ gap: 10 }}>
      <Heading text={title} />
      <View style={{ paddingBottom: 4 }}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 4, bottom: 0, borderRadius: 22, backgroundColor: colors.border }} />
        <View style={{ backgroundColor: colors.bgSurface, borderRadius: 22, borderWidth: 2, borderColor: colors.border, overflow: 'hidden' }}>
          {rows.map((r, i) => (
            <View key={i}>
              {i > 0 && <View style={{ height: 2, backgroundColor: colors.bgMuted, marginLeft: 66 }} />}
              {r}
            </View>
          ))}
        </View>
      </View>
    </View>
  )
}

/** A settings row: a coloured square with a white icon, the label, a chevron. */
function Row({ icon, tint, label, detail, onPress, right }: {
  icon: Icon; tint: string; label: string; detail?: string; onPress?: () => void; right?: ReactNode
}) {
  const { colors, fonts } = useTheme()
  const body = (
    <>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: tint, alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.18)' }}>
        <Glyph name={icon} size={19} color="#fff" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{label}</Text>
        {!!detail && <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.textMuted }}>{detail}</Text>}
      </View>
      {right ?? (onPress && <Glyph name="chevron-forward" size={18} color={colors.borderStrong} />)}
    </>
  )
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 62 }
  if (!onPress) return <View style={row}>{body}</View>
  return (
    <Pressable onPress={() => { haptic.tap(); onPress() }} accessibilityRole="button" accessibilityLabel={detail ? `${label}. ${detail}` : label}
      style={({ pressed }) => [row, { backgroundColor: pressed ? colors.bgMuted : 'transparent' }]}>
      {body}
    </Pressable>
  )
}
