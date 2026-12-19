import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import * as ImagePicker from 'expo-image-picker'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useTranslation } from 'react-i18next'
import { REEL_MAX_BYTES, usePostReel, type PickedVideo } from '@/lib/api/reels'
import { Button, Glyph, ProgressBar } from '@/components/ui'
import { useToast } from '@/components/toast'
import { errorText } from '@/lib/errors'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'

/* Post a reel: pick a video (trimmed to a minute by the system picker), say
   something about it, send it. It waits for an admin before anyone sees it. */
export default function NewReel() {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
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

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      {video ? <Preview uri={video.uri} onChange={pick} disabled={post.isPending} /> : (
        /* An empty frame to tap: a big light-blue tile on its lip. */
        <Pressable onPress={pick} accessibilityRole="button" accessibilityLabel={t('reels.pick')}
          style={({ pressed }) => ({ alignSelf: 'center', width: '70%', aspectRatio: 9 / 16, borderRadius: radius.xl, backgroundColor: colors.primaryLight,
            alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20,
            borderBottomWidth: pressed ? 2 : 7, marginTop: pressed ? 5 : 0, borderBottomColor: `${colors.primaryFill}55` })}>
          <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: colors.primaryFill, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 5, borderBottomColor: colors.primaryPressed }}>
            <Glyph name="videocam" size={34} color="#fff" />
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.primary, textAlign: 'center' }}>{t('reels.pick')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' }}>{t('reels.pickBody')}</Text>
        </Pressable>
      )}

      <View style={{ gap: 8 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.textPrimary }}>{t('reels.caption')}</Text>
        <TextInput value={caption} onChangeText={setCaption} placeholder={t('reels.captionHint')} placeholderTextColor={colors.textMuted}
          multiline maxLength={300} editable={!post.isPending}
          style={{ minHeight: 90, textAlignVertical: 'top', fontFamily: fonts.body, fontSize: 15, color: colors.textPrimary, backgroundColor: colors.bgSurface,
            borderRadius: radius.lg, padding: 14, borderBottomWidth: 4, borderBottomColor: colors.border }} />
        <Text style={{ alignSelf: 'flex-end', fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{`${caption.length}/300`}</Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: colors.bgMuted }}>
        <Glyph name="shield-checkmark" size={18} color={colors.primary} />
        <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>{t('reels.reviewNote')}</Text>
      </View>

      {!!error && <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.danger }}>{error}</Text>}

      {post.isPending && (
        <View style={{ gap: 6 }}>
          <ProgressBar percent={Math.round(progress * 100)} tone="primary" />
          <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: colors.textSecondary }}>{t('reels.uploading', { pct: Math.round(progress * 100) })}</Text>
        </View>
      )}
      <Button title={t('reels.share')} onPress={send} disabled={!video || post.isPending} loading={post.isPending} />
    </ScrollView>
  )
}

function Preview({ uri, onChange, disabled }: { uri: string; onChange: () => void; disabled: boolean }) {
  const { t } = useTranslation()
  const { fonts, radius, colors } = useTheme()
  const player = useVideoPlayer(uri, p => { p.loop = true; p.muted = true; p.play() })
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <View style={{ width: '70%', aspectRatio: 9 / 16, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#000' }}>
        <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} />
      </View>
      <Pressable onPress={onChange} disabled={disabled} accessibilityRole="button" hitSlop={8}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.primary }}>{t('reels.change')}</Text>
      </Pressable>
    </View>
  )
}
