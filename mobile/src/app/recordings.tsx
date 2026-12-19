import { useMemo, useState } from 'react'
import { RefreshControl, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { effCourseId, effCourseTitle, normalizeLiveClass, type LiveClass } from '@shared'
import { apiGet } from '@/lib/http'
import { Glyph, ScrollIn, SearchField } from '@/components/ui'
import { Chunky } from '@/components/game'
import { courseHue } from '@/components/emblem'
import { fmtWhen } from '@/components/classes'
import { Empty, Failed, Loading } from '@/components/states'
import { useTheme } from '@/theme'
import { RevealFlatList } from '@/components/reveal'

/* Recordings — past classes the student can watch again, newest first.
   (The website's live-classes page has a Recordings tab that is always empty
   — it asks an endpoint that only returns upcoming classes; this asks for the
   ended ones directly.) */
export default function Recordings() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const [q, setQ] = useState('')
  const ended = useQuery({
    queryKey: ['live-classes', 'ended'],
    queryFn: async () => (await apiGet<unknown[]>('/live-classes', { status: 'ended' })).map(normalizeLiveClass),
    staleTime: 60_000,
  })
  const { total, rows } = useMemo(() => {
    const withRec = (ended.data ?? []).filter((c: LiveClass) => !!c.recordingUrl)
      .sort((a, b) => b.scheduledStart.localeCompare(a.scheduledStart))
    const term = q.trim().toLowerCase()
    return { total: withRec.length, rows: term ? withRec.filter(c => `${c.title} ${effCourseTitle(c) ?? ''}`.toLowerCase().includes(term)) : withRec }
  }, [ended.data, q])

  if (ended.isLoading) return <View style={{ padding: 16 }}><Loading cards={4} /></View>
  if (ended.error && !ended.data) return <Failed error={ended.error} onRetry={() => void ended.refetch()} />

  return (
    <RevealFlatList
      data={rows}
      keyExtractor={c => c.id}
      contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={{ gap: 14, marginBottom: 4 }}>
          {total > 0 && <ScrollIn index={0}><Hero total={total} /></ScrollIn>}
          <ScrollIn index={1}><SearchField value={q} onChangeText={setQ} placeholder={t('recordings.search')} /></ScrollIn>
        </View>
      }
      refreshControl={<RefreshControl refreshing={ended.isRefetching} onRefresh={() => void ended.refetch()} tintColor={colors.primary} />}
      ListEmptyComponent={<Empty icon="film-outline" title={q ? t('learning.noMatch') : t('recordings.none')} body={q ? undefined : t('recordings.noneBody')} />}
      renderItem={({ item: c }) => {
        const hue = courseHue(effCourseId(c) || effCourseTitle(c) || '')
        const d = new Date(c.scheduledStart)
        return (
          <Chunky face={colors.bgSurface} lip={colors.border} radius={20}
            onPress={() => router.push({ pathname: '/watch/[id]', params: { id: c.id, recording: '1' } })} accessibilityLabel={`${c.title}, ${fmtWhen(c.scheduledStart)}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 2, borderColor: colors.border }}>
            <View style={{ width: 52, height: 58, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
              backgroundColor: hue.face, borderBottomWidth: 4, borderBottomColor: hue.lip }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: 'rgba(255,255,255,0.85)' }}>{d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}</Text>
              <Text style={{ fontFamily: fonts.bold, fontSize: 21, lineHeight: 24, color: '#fff' }}>{d.getDate()}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{c.title}</Text>
              <Text numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>
                {[fmtWhen(c.scheduledStart), effCourseTitle(c)].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
              backgroundColor: hue.face, borderBottomWidth: 3, borderBottomColor: hue.lip }}>
              <Glyph name="play" size={18} color="#fff" style={{ marginLeft: 2 }} />
            </View>
          </Chunky>
        )
      }}
    />
  )
}

/** The purple card on top: a film medal and how many classes can be watched again. */
function Hero({ total }: { total: number }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  return (
    <Chunky face="#7C3AED" lip="#5B21B6" radius={26} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 16, overflow: 'hidden' }}>
      <View pointerEvents="none" style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, borderWidth: 20, borderColor: 'rgba(255,255,255,0.08)' }} />
      <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)', transform: [{ rotate: '-8deg' }] }}>
        <Glyph name="film" size={30} color="#7C3AED" />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 21, lineHeight: 25, color: '#fff' }}>{t('recordings.count', { count: total })}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.88)' }}>{t('recordings.heroBody')}</Text>
      </View>
    </Chunky>
  )
}
