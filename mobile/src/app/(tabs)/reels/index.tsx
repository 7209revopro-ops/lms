import { useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react'
import { ActivityIndicator, FlatList, Platform, type FlatListProps, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { router, useFocusEffect, useSegments } from 'expo-router'
import { setStatusBarStyle } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { problemOf } from '@shared'
import { useReelFeed, useToggleLike } from '@/lib/api/reels'
import { CommentsSheet, DELTA, ReelItem, ScriptTitle, useFlash, useReelActions } from '@/components/reels'
import { Gradient } from '@/components/media'
import { Glyph } from '@/components/ui'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'

/* Reels: the academy's short videos, one to a screen, snapping as you swipe. */
export default function ReelsFeed() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const feed = useReelFeed()
  const like = useToggleLike()
  const { more } = useReelActions()
  const [height, setHeight] = useState(0)
  const [active, setActive] = useState(0)
  /* Not on screen until the tab is actually shown: native tabs may load this
     one in the background, and a reel must never play (or be heard) from
     behind another tab. */
  const [focused, setFocused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [comments, setComments] = useState<string | null>(null)
  const reels = useMemo(() => feed.data?.pages.flatMap(p => p.items) ?? [], [feed.data])
  /* A feed that failed is not an empty one. A server without Reels yet answers
     404: say it is on its way and offer nothing that cannot work. */
  const problem = feed.isError && reels.length === 0 ? problemOf(feed.error) : null
  const unavailable = problem?.kind === 'refused' && problem.status === 404
  /* The page is a black stage only while there are videos on it. Loading,
     empty, coming soon and failed all wear the app's own theme. */
  const stage = reels.length > 0
  const [flashNode, flash] = useFlash()
  const toggleMute = () => setMuted(m => { flash(m ? 'volume-high' : 'volume-mute', m ? t('reels.unmuted') : t('reels.muted')); return !m })

  /* Nothing plays while another tab or page is in front. */
  /* Each visit writes the name in again. */
  const [visits, setVisits] = useState(0)
  useFocusEffect(useCallback(() => { setFocused(true); setVisits(v => v + 1); return () => setFocused(false) }, []))
  /* Every other page has a dark top and a white clock; this one is light
     until there are videos to play. */
  const onTab = useSegments()[1] === 'reels'
  useEffect(() => {
    if (!onTab || !focused || stage) return
    setStatusBarStyle('dark')
    return () => setStatusBarStyle('light')
  }, [onTab, focused, stage])

  /* The one reel mostly on screen plays (FlatList wants this never to change). */
  const [onViewable] = useState((): NonNullable<FlatListProps<unknown>['onViewableItemsChanged']> => ({ viewableItems }) => {
    const first = viewableItems[0]
    if (first?.index != null) setActive(first.index)
  })
  /* The floating dock sits over the bottom of the video on iOS. */
  const bottomGap = Platform.OS === 'ios' ? insets.bottom + 62 : 12

  const glass = { width: 44, height: 44, borderRadius: 22, alignItems: 'center' as const, justifyContent: 'center' as const,
    backgroundColor: stage ? 'rgba(255,255,255,0.16)' : colors.bgSurface, borderWidth: stage ? 1 : 2, borderColor: stage ? 'rgba(255,255,255,0.22)' : colors.border }
  const header = (
    <>
      {/* A shade at the top, so the header reads over any video. */}
      {stage && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 110 }}>
          <Gradient vertical colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)']} style={{ flex: 1 }} />
        </View>
      )}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 6, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <ScriptTitle text={t('reels.brand')} replay={visits} color={stage ? undefined : colors.primary} />
        </View>
        {!unavailable && <Pressable onPress={() => { haptic.select(); router.push('/reels/mine') }} accessibilityRole="button" accessibilityLabel={t('reels.mine')} hitSlop={8}
          style={({ pressed }) => [glass, { transform: [{ scale: pressed ? 0.9 : 1 }] }]}>
          <Glyph name="person-circle-outline" size={24} color={stage ? '#fff' : colors.textPrimary} />
        </Pressable>}
        {/* Post: Delta's chunky blue button, standing on its lip. */}
        {!unavailable && <Pressable onPress={() => { haptic.tap(); router.push('/reels/new') }} accessibilityRole="button" accessibilityLabel={t('reels.post')}
          style={({ pressed }) => ({ width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: DELTA.blue,
            borderBottomWidth: pressed ? 1 : 4, marginTop: pressed ? 3 : 0, borderBottomColor: DELTA.deep })}>
          <Glyph name="add" size={28} color="#fff" />
        </Pressable>}
      </View>
    </>
  )

  return (
    <View style={{ flex: 1, backgroundColor: stage ? '#000' : colors.bgPage }} onLayout={e => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 && (feed.isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" color={colors.primary} /></View>
      ) : problem ? (
        <EmptyFeed icon={unavailable ? 'time' : 'cloud-offline'}
          title={t(unavailable ? 'reels.soon' : 'reels.failed')} body={t(unavailable ? 'reels.soonBody' : 'reels.failedBody')}
          action={unavailable ? undefined : t('common.tryAgain')} onAction={() => void feed.refetch()}
          refreshing={feed.isRefetching} onRefresh={() => void feed.refetch()} />
      ) : reels.length === 0 ? (
        <EmptyFeed icon="play" title={t('reels.empty')} body={t('reels.emptyBody')}
          action={t('reels.post').toUpperCase()} onAction={() => router.push('/reels/new')}
          refreshing={feed.isRefetching} onRefresh={() => void feed.refetch()} />
      ) : (
        <FlatList
          data={reels}
          keyExtractor={r => r.id}
          renderItem={({ item, index }) => (
            <ReelItem reel={item} height={height} active={focused && index === active} muted={muted} bottomGap={bottomGap}
              onToggleMute={toggleMute}
              onLike={l => like.mutate({ id: item.id, like: l })}
              onComments={() => setComments(item.id)}
              onMore={() => more(item)} />
          )}
          pagingEnabled
          snapToInterval={height}
          snapToAlignment="start"
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 70 }}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          onEndReachedThreshold={2}
          onEndReached={() => { if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage() }}
          refreshControl={<RefreshControl refreshing={feed.isRefetching && !feed.isFetchingNextPage} onRefresh={() => void feed.refetch()} tintColor="#fff" />}
          contentInsetAdjustmentBehavior="never"
        />
      ))}
      {header}
      {flashNode}
      <CommentsSheet reelId={comments} count={reels.find(r => r.id === comments)?.commentCount} onClose={() => setComments(null)} />
    </View>
  )
}

/** The feed with nothing to play: empty, not available yet, or failed to load. */
function EmptyFeed({ icon, title, body, action, onAction, refreshing, onRefresh }: {
  icon: ComponentProps<typeof Glyph>['name']; title: string; body: string; action?: string; onAction: () => void
  refreshing: boolean; onRefresh: () => void
}) {
  const { colors, fonts } = useTheme()
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 }}>
          <View style={{ width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: DELTA.blue,
            borderBottomWidth: 6, borderBottomColor: DELTA.deep }}>
            <Glyph name={icon} size={46} color="#fff" />
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: 24, color: colors.heading, textAlign: 'center' }}>{title}</Text>
          <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' }}>{body}</Text>
          {!!action && <Pressable onPress={onAction} accessibilityRole="button"
            style={({ pressed }) => ({ marginTop: 8, paddingHorizontal: 28, paddingVertical: 14, borderRadius: 18, backgroundColor: DELTA.blue,
              borderBottomWidth: pressed ? 1 : 5, marginBottom: pressed ? 4 : 0, borderBottomColor: DELTA.deep })}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, letterSpacing: 0.5, color: '#fff' }}>{action}</Text>
          </Pressable>}
        </View>
    </ScrollView>
  )
}
