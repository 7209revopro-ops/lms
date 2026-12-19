import { useMemo } from 'react'
import { Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useMyReels } from '@/lib/api/reels'
import { RevealFlatList } from '@/components/reveal'
import { ReelThumb } from '@/components/reels'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph } from '@/components/ui'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'

/* Your reels as a grid of first frames, each with where it stands, under
   a row of totals: live, waiting, and every like they have had. */
export default function MyReels() {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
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
    <View style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 14, borderRadius: radius.lg, backgroundColor: colors.bgSurface,
      borderBottomWidth: 4, borderBottomColor: colors.border }}>
      <Glyph name={icon} size={20} color={tint} />
      <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.heading }}>{value}</Text>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textSecondary }}>{label}</Text>
    </View>
  )
  return (
    <RevealFlatList
      data={rows}
      keyExtractor={row => row[0]!.id}
      contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
      onRefresh={() => void mine.refetch()} refreshing={mine.isRefetching}
      style={{ backgroundColor: colors.bgPage }}
      ListHeaderComponent={items.length ? (
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 8 }}>
          {stat('play-circle', '#10B981', totals.live, t('reels.stats.live'))}
          {stat('time', '#F59E0B', totals.waiting, t('reels.stats.waiting'))}
          {stat('heart', '#FF3B5C', totals.likes, t('reels.stats.likes'))}
        </View>
      ) : undefined}
      ListEmptyComponent={<Empty icon="videocam-outline" title={t('reels.mineEmpty')} body={t('reels.mineEmptyBody')}
        action={{ label: t('reels.post'), onPress: () => router.push('/reels/new') }} />}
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
