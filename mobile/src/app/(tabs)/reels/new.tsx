import { useEffect, useState, type ComponentProps } from 'react'
import { Animated, Easing, Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import * as ImagePicker from 'expo-image-picker'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useTranslation } from 'react-i18next'
import { REEL_MAX_BYTES, usePostReel, type PickedVideo } from '@/lib/api/reels'
import { Button, Field, Glyph } from '@/components/ui'
import { Hero } from '@/components/hero'
import { Chunky } from '@/components/game'
import { RevealScrollView } from '@/components/reveal'
import { useToast } from '@/components/toast'
import { errorText } from '@/lib/errors'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'

type Icon = ComponentProps<typeof Glyph>['name']
const CAPTION_MAX = 300

/* Post a reel: pick a video (trimmed to a minute by the system picker), say
   something about it, send it. It waits for an admin before anyone sees it. */
export default function NewReel() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const post = usePostReel()
  const [video, setVideo] = useState<PickedVideo | null>(null)
  const [caption, setCaption] = useState('')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const pick = async () => {
    setError(null)
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { setError(t('reels.needAccess')); return }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsEditing: true, videoMaxDuration: 60, quality: 1 })
    const a = res.canceled ? null : res.assets[0]
    if (!a) return
    if (a.fileSize && a.fileSize > REEL_MAX_BYTES) { setError(t('reels.tooBig')); haptic.warning(); return }
    const mov = (a.mimeType ?? '').includes('quicktime') || /\.mov$/i.test(a.fileName ?? a.uri)
    setVideo({ uri: a.uri, mimeType: mov ? 'video/quicktime' : 'video/mp4', name: a.fileName ?? (mov ? 'reel.mov' : 'reel.mp4') })
    haptic.select()
  }

  const send = () => {
    if (!video) return
    setError(null)
    post.mutate({ video, caption: caption.trim(), onProgress: setProgress }, {
      onSuccess: () => { toast(t('reels.sent')); router.replace('/reels/mine') },
      onError: e => { setError(errorText(e)); haptic.warning() },
    })
  }

  const pct = Math.round(progress * 100)
  const near = caption.length >= CAPTION_MAX - 30

  return (
    <RevealScrollView style={{ backgroundColor: colors.bgPage }} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <Hero icon="videocam" face="#0057B8" lip="#003D80" title={t('reels.post')} body={t('reels.mineHeroBody')} />

      {/* The video: a big tile to tap, then the clip itself playing silently. */}
      {video ? <Preview uri={video.uri} onChange={pick} disabled={post.isPending} /> : <PickTile onPress={() => void pick()} />}

      {/* The caption in a chunky card with its counter. */}
      <View style={{ gap: 10, padding: 16, borderRadius: 22, backgroundColor: colors.bgSurface, borderWidth: 2, borderBottomWidth: 5, borderColor: colors.border }}>
        <Heading icon="chatbubble-ellipses" face="#0E7C8C" lip="#095863" text={t('reels.caption')} />
        <Field label={t('reels.caption')} value={caption} onChangeText={setCaption} placeholder={t('reels.captionHint')}
          multiline maxLength={CAPTION_MAX} editable={!post.isPending}
          style={{ minHeight: 110, textAlignVertical: 'top', paddingTop: 13 }} />
        <View style={{ alignSelf: 'flex-end', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: near ? 'rgba(217,119,6,0.14)' : colors.bgMuted }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: near ? '#D97706' : colors.textMuted, fontVariant: ['tabular-nums'] }}>{`${caption.length}/${CAPTION_MAX}`}</Text>
        </View>
      </View>

      {/* Who sees it, and when. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: colors.primaryLight,
        borderWidth: 2, borderColor: `${colors.primaryFill}33` }}>
        <IconSquare icon="shield-checkmark" face="#059669" lip="#065F46" size={38} />
        <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>{t('reels.reviewNote')}</Text>
      </View>

      {!!error && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 18, backgroundColor: `${colors.danger}14`, borderWidth: 2, borderColor: `${colors.danger}44` }}>
          <Glyph name="alert-circle" size={20} color={colors.danger} />
          <Text accessibilityRole="alert" style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.danger }}>{error}</Text>
        </View>
      )}

      {post.isPending && (
        <View style={{ gap: 10, padding: 16, borderRadius: 22, backgroundColor: colors.bgSurface, borderWidth: 2, borderBottomWidth: 5, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <IconSquare icon="cloud-upload" face="#0057B8" lip="#003D80" size={34} />
            <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.heading }}>{t('reels.uploading', { pct })}</Text>
          </View>
          <UploadBar percent={pct} />
        </View>
      )}
      <Button title={t('reels.share')} icon="paper-plane" onPress={send} disabled={!video || post.isPending} loading={post.isPending} />
    </RevealScrollView>
  )
}

/** A white glyph on a coloured square standing on its lip. */
function IconSquare({ icon, face, lip, size = 36 }: { icon: Icon; face: string; lip: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: face, alignItems: 'center', justifyContent: 'center',
      borderBottomWidth: 3, borderBottomColor: lip }}>
      <Glyph name={icon} size={size * 0.5} color="#fff" />
    </View>
  )
}

/** A section heading with its icon square. */
function Heading({ icon, face, lip, text }: { icon: Icon; face: string; lip: string; text: string }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <IconSquare icon={icon} face={face} lip={lip} size={32} />
      <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{text}</Text>
    </View>
  )
}

/** An empty frame to tap: a big tile on its lip, with a medal that bobs. */
function PickTile({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [bob] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { bob.setValue(0); return }
    const a = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [bob, reduce])
  return (
    <View style={{ alignSelf: 'center', width: '78%' }}>
      <Chunky face={colors.bgSurface} lip={colors.borderStrong} radius={28} onPress={onPress} accessibilityLabel={t('reels.pick')}
        style={{ aspectRatio: 9 / 16, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 22, overflow: 'hidden' }}>
        <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: 14, bottom: 14, borderRadius: 20, borderWidth: 2, borderStyle: 'dashed', borderColor: `${colors.primaryFill}55` }} />
        <Animated.View style={{ transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) }] }}>
          <View style={{ width: 84, height: 84, borderRadius: 26, backgroundColor: '#0057B8', alignItems: 'center', justifyContent: 'center',
            borderBottomWidth: 6, borderBottomColor: '#003D80', transform: [{ rotate: '-6deg' }] }}>
            <Glyph name="videocam" size={38} color="#fff" />
          </View>
        </Animated.View>
        <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.heading, textAlign: 'center' }}>{t('reels.pick')}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' }}>{t('reels.pickBody')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: colors.primaryLight }}>
          <Glyph name="add-circle" size={16} color={colors.primary} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.primary }}>{t('reels.pick')}</Text>
        </View>
      </Chunky>
    </View>
  )
}

/** The upload as a fat bar on its lip, filling from the left. */
function UploadBar({ percent }: { percent: number }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const p = Math.max(0, Math.min(100, percent))
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { v.setValue(p / 100); return }
    const a = Animated.timing(v, { toValue: p / 100, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [p, reduce, v])
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: p }}
      style={{ height: 20, borderRadius: 10, backgroundColor: colors.bgMuted, borderBottomWidth: 3, borderBottomColor: colors.border, overflow: 'hidden' }}>
      <Animated.View style={{ width: '100%', height: '100%', borderRadius: 10, backgroundColor: colors.primaryFill, transformOrigin: 'left', transform: [{ scaleX: v }] }}>
        <View style={{ position: 'absolute', left: 8, right: 8, top: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' }} />
      </Animated.View>
    </View>
  )
}

function Preview({ uri, onChange, disabled }: { uri: string; onChange: () => void; disabled: boolean }) {
  const { t } = useTranslation()
  const { fonts, colors } = useTheme()
  const player = useVideoPlayer(uri, p => { p.loop = true; p.muted = true; p.play() })
  return (
    <View style={{ alignItems: 'center', gap: 14 }}>
      <View style={{ width: '78%', paddingBottom: 6 }}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 6, bottom: 0, borderRadius: 28, backgroundColor: '#003D80' }} />
        <View style={{ aspectRatio: 9 / 16, borderRadius: 28, overflow: 'hidden', backgroundColor: '#000', borderWidth: 3, borderColor: '#0057B8' }}>
          <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} />
          <View pointerEvents="none" style={{ position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 5,
            paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.5)' }}>
            <Glyph name="volume-mute" size={14} color="#fff" />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{t('reels.muted')}</Text>
          </View>
        </View>
      </View>
      <Pressable onPress={onChange} disabled={disabled} accessibilityRole="button" hitSlop={8}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, height: 40, borderRadius: 20,
          backgroundColor: colors.bgSurface, borderWidth: 2, borderBottomWidth: pressed ? 2 : 4, marginTop: pressed ? 2 : 0, borderColor: colors.border,
          opacity: disabled ? 0.5 : 1 })}>
        <Glyph name="swap-horizontal" size={16} color={colors.primary} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.primary }}>{t('reels.change')}</Text>
      </Pressable>
    </View>
  )
}
