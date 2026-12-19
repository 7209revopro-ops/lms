import { useEffect, useState } from 'react'
import { Animated, Easing, RefreshControl, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { PendingRating } from '@shared'
import { usePendingRatings, useRateInstructor } from '@/lib/api/engage'
import { errorText } from '@/lib/errors'
import { useReduceMotion } from '@/lib/motion'
import { Avatar, Button, Field, Glyph, ScrollIn } from '@/components/ui'
import { Chunky } from '@/components/game'
import { courseHue } from '@/components/emblem'
import { StarInput } from '@/components/catalog'
import { fmtWhen } from '@/components/classes'
import { Empty, Failed, Loading } from '@/components/states'
import { useToast } from '@/components/toast'
import { useTheme } from '@/theme'
import { RevealFlatList } from '@/components/reveal'

/* Rate your classes — the website's "Rate classes" page: every class the
   student attended and has not rated yet, each rated once (stars and an
   optional comment for the mentor). */
export default function RateClasses() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const list = usePendingRatings()
  if (list.isLoading) return <View style={{ padding: 16 }}><Loading cards={2} /></View>
  if (list.error && !list.data) return <Failed error={list.error} onRetry={() => void list.refetch()} />
  const count = list.data?.length ?? 0
  return (
    <RevealFlatList
      data={list.data ?? []}
      keyExtractor={r => r.liveClassId}
      contentContainerStyle={{ padding: 16, gap: 14, flexGrow: 1, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={count ? <ScrollIn><Hero count={count} /></ScrollIn> : undefined}
      ListEmptyComponent={<Empty icon="star-outline" title={t('rate.none')} body={t('rate.noneBody')} />}
      renderItem={({ item }) => <RateCard r={item} />}
    />
  )
}

/** The pink card on top: a twinkling star medal and how many are waiting. */
function Hero({ count }: { count: number }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [tw] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) return
    const go = (to: number) => Animated.timing(tw, { toValue: to, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    const a = Animated.loop(Animated.sequence([go(1), go(0), Animated.delay(1200)]))
    a.start()
    return () => a.stop()
  }, [tw, reduce])
  return (
    <View style={{ marginBottom: 4 }}>
      <Chunky face="#DB2777" lip="#9D174D" radius={26} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 16, overflow: 'hidden' }}>
        <View pointerEvents="none" style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, borderWidth: 20, borderColor: 'rgba(255,255,255,0.08)' }} />
        <Animated.View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)',
          transform: [
            { rotate: tw.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '8deg'] }) },
            { scale: tw.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) },
          ] }}>
          <Glyph name="star" size={30} color="#F59E0B" />
        </Animated.View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 25, color: '#fff' }}>{t('rate.waiting', { count })}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.88)' }}>{t('rate.promptBody')}</Text>
        </View>
      </Chunky>
    </View>
  )
}

function RateCard({ r }: { r: PendingRating }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const rate = useRateInstructor()
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const hue = courseHue(r.courseId ?? r.courseTitle ?? '')
  const d = new Date(r.scheduledStart)
  return (
    <Chunky face={colors.bgSurface} lip={rating ? hue.face : colors.border} radius={22}
      style={{ padding: 14, gap: 14, borderWidth: 2, borderColor: rating ? hue.face : colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 52, height: 58, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
          backgroundColor: hue.face, borderBottomWidth: 4, borderBottomColor: hue.lip }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: 'rgba(255,255,255,0.85)' }}>{d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}</Text>
          <Text style={{ fontFamily: fonts.bold, fontSize: 21, lineHeight: 24, color: '#fff' }}>{d.getDate()}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 16, color: colors.textPrimary }}>{r.title}</Text>
          <Text numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>
            {[fmtWhen(r.scheduledStart), r.courseTitle].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 16, backgroundColor: colors.bgMuted }}>
        <Avatar name={r.instructorName} size={32} />
        <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 13, color: colors.textSecondary }}>{t('classes.mentor', { name: r.instructorName })}</Text>
      </View>
      <StarInput value={rating} onChange={setRating} />
      {/* The comment and the send button appear once a star is chosen. */}
      {rating > 0 && <>
      <Field label={t('rate.comment')} value={comment} onChangeText={setComment} maxLength={2000} multiline textAlignVertical="top" style={{ minHeight: 72 }} />
      <Button title={t('rate.send')} disabled={!rating} loading={rate.isPending}
        onPress={() => rate.mutate({ liveClassId: r.liveClassId, rating, comment: comment.trim() || undefined }, {
          onSuccess: () => toast(t('rate.thanks')),
          onError: e => toast(errorText(e), 'danger'),
        })} />
      </>}
    </Chunky>
  )
}
