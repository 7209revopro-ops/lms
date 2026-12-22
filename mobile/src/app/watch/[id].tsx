import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video'
import { useTranslation } from 'react-i18next'
import { useWatchAccess } from '@/lib/api/classes'
import { Watermark, useContentGuard } from '@/components/protected'
import { Loading, Empty, Failed } from '@/components/states'
import { Glyph, ScrollIn } from '@/components/ui'
import { Chunky } from '@/components/game'
import { Emblem, courseHue, courseIcon } from '@/components/emblem'
import { RevealScrollView } from '@/components/reveal'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'

type Icon = ComponentProps<typeof Glyph>['name']

/* An in-app class's stream, or any class's recording, in the native player.
   The address comes from GET /live-classes/:id/watch, which checks the
   student's enrolment on every poll — the app never holds a playable URL it
   was not just given. The watermark carries the student's email, as on the
   website, so a screen recording names its source, and the screen blocks
   capture where the OS allows it (plan.md §13.9). */
/* The player is a native object driven by commands (outside the component). */
function resume(player: VideoPlayer): void {
  player.play()
}

export default function Watch() {
  const { id, recording } = useLocalSearchParams<{ id: string; recording?: string }>()
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  useContentGuard()
  const watch = useWatchAccess(id)
  const wantsRecording = recording === '1'
  const src = wantsRecording ? watch.data?.recordingUrl : (watch.data?.status === 'live' ? watch.data?.playbackUrl : undefined)

  const player = useVideoPlayer(src ?? null, p => { p.play() })
  /* The live stream can start while the screen is open. useVideoPlayer itself
     swaps in the new address (replaceAsync) when src changes — loading it here
     too would fetch every stream twice — so this only presses play. */
  useEffect(() => {
    if (src) resume(player)
  }, [src, player])

  if (watch.isLoading) return <Loading />
  /* Only when there is nothing to show: one failed 20-s poll must not unmount
     a stream that is playing (the next poll recovers). */
  if (watch.error && !watch.data) return <Failed error={watch.error} onRetry={() => void watch.refetch()} />

  const title = watch.data?.title ?? ''
  const status = watch.data?.status
  const live = !wantsRecording && status === 'live'
  const hue = courseHue(title)
  /* The chip on the title card: what is on screen right now. */
  const chip = wantsRecording ? t('watch.recording')
    : status === 'live' ? t('status.live')
    : status === 'ended' ? t('status.ended')
    : status === 'cancelled' ? t('status.cancelled')
    : t('watch.upcoming')
  let n = 0

  return (
    <>
      <Stack.Screen options={{ title, headerStyle: { backgroundColor: '#000' }, headerTintColor: '#fff' }} />
      <View style={{ flex: 1, backgroundColor: colors.bgPage }}>
        {src && (
          /* The player on its black stage, edge to edge under the header. */
          <View style={{ backgroundColor: '#000' }}>
            <View style={{ width: '100%', aspectRatio: 16 / 9 }}>
              <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls contentFit="contain"
                fullscreenOptions={{ enable: true }} allowsPictureInPicture={false} />
              <Watermark />
            </View>
          </View>
        )}
        <RevealScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
          {/* The class in its colour: what is playing, and whether it is live. */}
          <ScrollIn index={n++}>
            <Chunky face={hue.face} lip={hue.lip} radius={28} style={{ padding: 18, paddingRight: 120, gap: 10, minHeight: 140, overflow: 'hidden' }}>
              <Emblem icon={courseIcon(title)} color={hue.face} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: 999,
                  paddingHorizontal: 10, paddingVertical: 4, backgroundColor: live ? '#EF4444' : 'rgba(255,255,255,0.22)' }}>
                  {live ? <LiveDot /> : <Glyph name={wantsRecording ? 'film' : status === 'ended' ? 'checkmark-circle' : 'time'} size={13} color="#fff" />}
                  <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{chip}</Text>
                </View>
                {live && !!watch.data?.viewerCount && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Glyph name="eye" size={14} color="rgba(255,255,255,0.9)" />
                    <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: 'rgba(255,255,255,0.92)' }}>
                      {t('watch.viewers', { count: watch.data.viewerCount })}
                    </Text>
                  </View>
                )}
              </View>
              <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 23, lineHeight: 28, color: '#fff' }}>{title}</Text>
            </Chunky>
          </ScrollIn>

          {src ? (
            /* How to watch, row by row, each with its coloured icon. */
            <ScrollIn index={n++}>
              <WhiteCard>
                <Fact icon="expand" tint="#0057B8">{t('watch.fullscreen')}</Fact>
                <View style={{ height: 2, backgroundColor: colors.bgMuted, marginLeft: 66 }} />
                <Fact icon="shield-checkmark" tint="#059669">{t('watch.protected')}</Fact>
              </WhiteCard>
            </ScrollIn>
          ) : (
            <ScrollIn index={n++}>
              <WhiteCard>
                <Empty
                  icon={wantsRecording ? 'film-outline' : status === 'ended' ? 'checkmark-done-outline' : 'videocam-outline'}
                  title={wantsRecording ? t('watch.noRecording') : status === 'ended' ? t('watch.ended') : t('watch.notStarted')}
                  body={wantsRecording ? t('watch.recordingSoon') : t('watch.autoStart')} />
              </WhiteCard>
            </ScrollIn>
          )}
        </RevealScrollView>
      </View>
    </>
  )
}

/** A white card on a grey lip, as on the class page. */
function WhiteCard({ children }: { children: ReactNode }) {
  const { colors } = useTheme()
  return (
    <View style={{ paddingBottom: 4 }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 4, bottom: 0, borderRadius: 22, backgroundColor: colors.border }} />
      <View style={{ backgroundColor: colors.bgSurface, borderRadius: 22, borderWidth: 2, borderColor: colors.border, overflow: 'hidden' }}>
        {children}
      </View>
    </View>
  )
}

/** One line about watching: a coloured square with a white icon, the text. */
function Fact({ icon, tint, children }: { icon: Icon; tint: string; children: ReactNode }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 58 }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: tint, alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.18)' }}>
        <Glyph name={icon} size={19} color="#fff" />
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.textPrimary }}>{children}</Text>
    </View>
  )
}

/** A white dot that breathes while the class is live (still with Reduce Motion). */
function LiveDot() {
  const reduce = useReduceMotion()
  const [pulse] = useState(() => new Animated.Value(1))
  useEffect(() => {
    if (reduce) { pulse.setValue(1); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.3, duration: 650, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [pulse, reduce])
  return <Animated.View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff', opacity: pulse }} />
}
