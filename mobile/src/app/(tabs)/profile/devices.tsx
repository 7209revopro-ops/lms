import { Alert, Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useRevokeSession, useSessions, type SessionRow } from '@/lib/api/account'
import { useAuth } from '@/lib/auth'
import { errorText } from '@/lib/errors'
import { fmtWhen } from '@/components/classes'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph, ScrollIn } from '@/components/ui'
import { Chunky } from '@/components/game'
import { useTheme } from '@/theme'
import { RevealFlatList } from '@/components/reveal'
import { Hero } from '@/components/hero'


/* Where this account is signed in. Signing out another device ends its
   session at once; signing out this phone signs the app out. */
export default function Devices() {
  const { t } = useTranslation()
  const sessions = useSessions()
  if (sessions.isLoading) return <Loading />
  if (sessions.error && !sessions.data) return <Failed error={sessions.error} onRetry={() => void sessions.refetch()} />
  const rows = [...(sessions.data ?? [])].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent))
  return (
    <RevealFlatList data={rows} keyExtractor={s => s.id} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}
      ListHeaderComponent={
        <ScrollIn index={0}>
          <Hero icon="phone-portrait" face="#0E7C8C" lip="#095863" title={t('account.devices')} body={t('account.heroes.devices', { count: rows.length })} />
        </ScrollIn>
      }
      ListHeaderComponentStyle={{ marginBottom: 6 }}
      ListEmptyComponent={<Empty icon="phone-portrait-outline" title={t('account.devices')} />}
      renderItem={({ item }) => <SessionCard s={item} />} />
  )
}

/** "DeltaLMS/1.0.0 (Pixel 8; Android 15)" → "Delta app · Pixel 8 · Android 15";
 *  a browser's user agent → the browser and system it names. */
function deviceName(ua?: string): string {
  if (!ua) return 'Unknown device'
  const app = /DeltaLMS\/[\d.]+ \(([^;]+); ([^)]+)\)/.exec(ua)
  if (app) return `Delta app · ${app[1]} · ${app[2]}`
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''
  return [browser, os].filter(Boolean).join(' · ')
}

function SessionCard({ s }: { s: SessionRow }) {
  const { t } = useTranslation()
  const { colors, fonts, scheme } = useTheme()
  const { signOut } = useAuth()
  const revoke = useRevokeSession()
  const isApp = /DeltaLMS\//.test(s.userAgent ?? '')
  const confirm = () => Alert.alert(t('account.signOutDeviceTitle'), deviceName(s.userAgent), [
    { text: t('common.back'), style: 'cancel' },
    { text: t('account.signOutDevice'), style: 'destructive', onPress: () => revoke.mutate(s.id, {
      onSuccess: r => { if (r.revokedCurrent) void signOut() },
      onError: e => Alert.alert(errorText(e)),
    }) },
  ])
  const tint = s.isCurrent ? { face: '#0E7C8C', lip: '#095863' } : isApp ? { face: '#0057B8', lip: '#003D80' } : { face: '#475569', lip: '#1E293B' }
  return (
    <Chunky face={colors.bgSurface} lip={s.isCurrent ? tint.face : colors.border} radius={20}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderWidth: 2, borderColor: s.isCurrent ? tint.face : colors.border }}>
      <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: tint.face,
        borderBottomWidth: 3, borderBottomColor: tint.lip }}>
        <Glyph name={isApp ? 'phone-portrait' : 'desktop'} size={22} color="#fff" />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{deviceName(s.userAgent)}</Text>
        {s.isCurrent ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingHorizontal: 9, height: 22, borderRadius: 11, backgroundColor: `${tint.face}1F` }}>
            <Glyph name="checkmark-circle" size={13} color={scheme === 'dark' ? '#5ED3E0' : tint.face} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: scheme === 'dark' ? '#5ED3E0' : tint.face }}>{t('account.thisDevice')}</Text>
          </View>
        ) : (
          <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>
            {t('account.lastUsed', { when: fmtWhen(s.lastUsedAt ?? s.createdAt) })}
          </Text>
        )}
      </View>
      <Pressable onPress={confirm} accessibilityRole="button" disabled={revoke.isPending} hitSlop={8}
        style={({ pressed }) => ({ paddingHorizontal: 12, height: 36, justifyContent: 'center', borderRadius: 18, borderWidth: 2,
          borderBottomWidth: pressed ? 2 : 4, marginTop: pressed ? 2 : 0, borderColor: `${colors.danger}55`, backgroundColor: colors.dangerLight,
          opacity: revoke.isPending ? 0.5 : 1 })}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.danger }}>{t('account.signOutDevice')}</Text>
      </Pressable>
    </Chunky>
  )
}
