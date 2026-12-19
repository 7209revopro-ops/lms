import { useCallback, useState } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { useMyReels, useToggleLike } from '@/lib/api/reels'
import { CommentsSheet, ReelItem, useReelActions } from '@/components/reels'
import { Empty } from '@/components/states'
import { Glyph } from '@/components/ui'

/* One of your reels on the whole screen, from "Your reels". */
export default function ReelView() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const mine = useMyReels()
  const like = useToggleLike()
  const { more } = useReelActions(() => router.back())
  const [height, setHeight] = useState(0)
  const [focused, setFocused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [comments, setComments] = useState<string | null>(null)
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false) }, []))
  const reel = mine.data?.find(r => r.id === id)
  const bottomGap = Platform.OS === 'ios' ? insets.bottom + 62 : 12

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }} onLayout={e => setHeight(e.nativeEvent.layout.height)}>
      {focused && <StatusBar style="light" />}
      {!reel ? (!mine.isLoading && <Empty icon="videocam-outline" title={t('reels.mineEmpty')} />) : height > 0 && (
        <ReelItem reel={reel} height={height} active={focused} muted={muted} bottomGap={bottomGap}
          onToggleMute={() => setMuted(m => !m)}
          onLike={l => { if (reel.status === 'approved') like.mutate({ id: reel.id, like: l }) }}
          onComments={() => { if (reel.status === 'approved') setComments(reel.id) }}
          onMore={() => more(reel)} />
      )}
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}
        style={{ position: 'absolute', top: insets.top + 6, left: 14, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' }}>
        <Glyph name="chevron-back" size={24} color="#fff" />
      </Pressable>
      <CommentsSheet reelId={comments} count={reel?.commentCount} onClose={() => setComments(null)} />
    </View>
  )
}
