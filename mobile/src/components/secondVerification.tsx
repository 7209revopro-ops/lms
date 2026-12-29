/* ─────────────────────────────────────────────────────────────
   Second verification  (2026-12-30) — the website's components/auth/SecondVerification.tsx.

   An approved student with no photo or ID on file (backend utils/secondVerification.ts)
   sees a pop-up each time the app is opened: on a fresh start, and on coming back
   after 30 minutes or more away. "Later" closes it until then. Nothing is held back,
   and it stops for good once profile/verify has the missing files.
───────────────────────────────────────────────────────────── */
import { useEffect, useRef, useState } from 'react'
import { AppState, Modal, Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '@/lib/auth'
import { Button, Glyph } from '@/components/ui'
import { useTheme } from '@/theme'

const AWAY_MS = 30 * 60 * 1000
/* Once per run of the app; a long spell in the background counts as opening it again. */
let shownThisOpen = false

export function useMissingWords(): (missing: Array<'photo' | 'id'>) => string {
  const { t } = useTranslation()
  return missing => {
    const photo = missing.includes('photo'), id = missing.includes('id')
    return t(photo && id ? 'secondVerification.photoAndId' : photo ? 'secondVerification.photo' : 'secondVerification.id')
  }
}

export function SecondVerificationPopup() {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const words = useMissingWords()
  const insets = useSafeAreaInsets()
  const { state } = useAuth()
  const user = state.status === 'signedIn' ? state.user : null
  const sv = user?.role === 'student' ? user.secondVerification : undefined
  const [open, setOpen] = useState(false)
  const leftAt = useRef<number | null>(null)

  useEffect(() => {
    if (!sv?.due) { setOpen(false); return }
    if (!shownThisOpen) {
      const id = setTimeout(() => { shownThisOpen = true; setOpen(true) }, 1200)
      return () => clearTimeout(id)
    }
  }, [sv?.due])

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') leftAt.current = Date.now()
      if (next === 'active' && leftAt.current && Date.now() - leftAt.current >= AWAY_MS) {
        leftAt.current = null
        if (sv?.due) setOpen(true)
      }
    })
    return () => sub.remove()
  }, [sv?.due])

  if (!sv?.due) return null
  const close = () => setOpen(false)
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      {/* A bottom drawer, as the website shows it on a phone. */}
      <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} accessibilityViewIsModal
          style={{ width: '100%', backgroundColor: colors.bgSurface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 22 + insets.bottom, alignItems: 'center', gap: 10 }}>
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 8 }} />
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
            <Glyph name="shield-checkmark-outline" size={26} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.semibold, fontSize: 17, color: colors.textPrimary, textAlign: 'center' }}>
            {t('secondVerification.title')}
          </Text>
          <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary, textAlign: 'center' }}>
            {t('secondVerification.body', { what: words(sv.missing) })}
          </Text>
          <View style={{ alignSelf: 'stretch', gap: 8, marginTop: 8 }}>
            <Button title={t('secondVerification.uploadNow')} onPress={() => { close(); router.push('/profile/verify') }} />
            <Button title={t('secondVerification.later')} variant="ghost" onPress={close} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
