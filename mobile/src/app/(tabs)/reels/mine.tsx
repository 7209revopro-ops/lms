import { useMemo } from 'react'
import { Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useMyReels } from '@/lib/api/reels'
import { RevealFlatList } from '@/components/reveal'
import { ReelThumb } from '@/components/reels'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph } from '@/components/ui'
import { Hero } from '@/components/hero'
import { Chunky } from '@/components/game'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'

/* Your reels as a grid of first frames, each with where it stands, under
   a row of totals: live, waiting, and every like they have had. */
export default function MyReels() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const mine = useMyReels()
  const items = useMemo(() => mine.data ?? [], [mine.data])
  const totals = useMemo(() => ({
    live: items.filter(r => r.status === 'approved').length,
    waiting: items.filter(r => r.status === 'pending').length,
    likes: items.reduce((n, r) => n + r.likeCount, 0),
  }), [items])
  /* Three to a row; a short last row keeps its tiles the same size. */
  const rows = useMemo(() => {
    const out: (typeof items)[] = []
    for (let i = 0; i < items.length; i += 3) out.push(items.slice(i, i + 3))
    return out
  }, [items])

  if (mine.isLoading) return <Loading />
  if (mine.error && !mine.data) return <Failed error={mine.error} onRetry={() => void mine.refetch()} />
  const stat = (icon: 'play-circle' | 'time' | 'heart', tint: string, value: number, label: string) => (
    <View style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)' }}
      accessible accessibilityLabel={`${label}: ${value}`}>
      <Glyph name={icon} size={18} color={tint} />
      <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: '#fff' }}>{value}</Text>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 11, color: '#CFE0F7' }}>{label}</Text>
    </View>
  )
  return (
    <RevealFlatList
      data={rows}
      keyExtractor={row => row[0]!.id}
      contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1, paddingBottom: 120 }}
      onRefresh={() => void mine.refetch()} refreshing={mine.isRefetching}
      style={{ backgroundColor: colors.bgPage }}
      ListHeaderComponent={
        <View style={{ marginBottom: 8 }}>
          <Hero icon="videocam" face="#0057B8" lip="#003D80" title={t('reels.mineHero')} body={t('reels.mineHeroBody')}>
            {items.length > 0 && (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {stat('play-circle', '#5EE0B0', totals.live, t('reels.stats.live'))}
                {stat('time', '#FCD34D', totals.waiting, t('reels.stats.waiting'))}
                {stat('heart', '#FF8FA3', totals.likes, t('reels.stats.likes'))}
              </View>
            )}
            <View style={{ alignSelf: 'flex-start' }}>
              <Chunky face="#fff" lip="#B8CDEA" radius={17} onPress={() => router.push('/reels/new')} accessibilityLabel={t('reels.post')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, height: 38 }}>
                <Glyph name="add-circle" size={18} color="#0057B8" />
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#0057B8' }}>{t('reels.post')}</Text>
              </Chunky>
            </View>
          </Hero>
        </View>
      }
      ListEmptyComponent={<Empty icon="videocam-outline" title={t('reels.mineEmpty')} body={t('reels.mineEmptyBody')} />}
      renderItem={({ item: row }) => (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[0, 1, 2].map(i => {
            const r = row[i]
            return r
              ? <ReelThumb key={r.id} reel={r} onPress={() => { haptic.select(); router.push({ pathname: '/reels/[id]', params: { id: r.id } }) }} />
              : <View key={i} style={{ flex: 1 }} />
          })}
        </View>
      )}
    />
  )
}
