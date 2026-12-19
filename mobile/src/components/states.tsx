import type { ComponentProps } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useTranslation } from 'react-i18next'
import { errorText } from '@/lib/errors'
import { Button, Glyph, SkeletonCards } from './ui'
import { useTheme } from '@/theme'

/* Loading, failed and empty — three different things, never drawn the same.
   (A failed fetch that renders like "nothing here" is the class-schedule
   silent-error bug the website already had once.) */

/** Loading. `cards` shows the shape of a list instead of a spinner. */
export function Loading({ cards, media }: { cards?: number; media?: boolean } = {}) {
  const { colors } = useTheme()
  if (cards) return <SkeletonCards count={cards} media={media} />
  return <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: 48, alignItems: 'center' }}><ActivityIndicator color={colors.primary} /></View>
}

export function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  return (
    <View style={{ paddingVertical: 32, gap: 12, alignItems: 'center' }}>
      <Glyph name="cloud-offline-outline" size={36} color={colors.textMuted} />
      <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.danger, textAlign: 'center' }}>{errorText(error)}</Text>
      <Button variant="ghost" title={t('common.tryAgain')} onPress={onRetry} />
    </View>
  )
}

export function Empty({ title, body, icon, action, compact }: {
  title: string; body?: string; icon?: ComponentProps<typeof Ionicons>['name']
  /** A way forward from the empty screen ("Browse courses"). */
  action?: { label: string; onPress: () => void }
  /** Inside a card: tighter, a smaller icon. */
  compact?: boolean
}) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ paddingVertical: compact ? 8 : 40, paddingHorizontal: 16, gap: compact ? 4 : 8, alignItems: 'center' }}>
      {/* A medal: soft rings round a white coin standing on its lip. */}
      {icon && (compact ? (
        <View style={{ width: 52, height: 52, borderRadius: 26, marginBottom: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight }}>
          <Glyph name={icon} size={24} color={colors.primary} />
        </View>
      ) : (
        <View style={{ width: 128, height: 128, borderRadius: 64, marginBottom: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight }}>
          <View style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgSurface,
            borderWidth: 2, borderColor: colors.border, borderBottomWidth: 6, transform: [{ rotate: '-8deg' }] }}>
            <Glyph name={icon} size={38} color={colors.primary} />
          </View>
          <View style={{ position: 'absolute', right: 14, top: 18, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FCD34D' }} />
          <View style={{ position: 'absolute', left: 16, bottom: 22, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accentFrom }} />
        </View>
      ))}
      <Text style={{ fontFamily: compact ? fonts.semibold : fonts.display, fontSize: compact ? 16 : 20, color: colors.heading, textAlign: 'center' }}>{title}</Text>
      {body && <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' }}>{body}</Text>}
      {action && <View style={{ marginTop: 12, alignSelf: 'stretch' }}><Button variant={compact ? 'ghost' : 'primary'} title={action.label} onPress={action.onPress} /></View>}
    </View>
  )
}
