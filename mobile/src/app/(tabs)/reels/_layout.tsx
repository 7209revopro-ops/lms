import { Stack } from 'expo-router/stack'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/theme'
import { useStackTransitions } from '@/lib/transitions'
import { NavHeader } from '@/components/navHeader'
import { TabFade } from '@/components/ui'

export const unstable_settings = { anchor: 'index' }

/* The feed draws its own header over the video; the rest are ordinary pages. */
export default function ReelsLayout() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const transitions = useStackTransitions()
  return (
    <TabFade name="reels">
    <Stack screenOptions={{
      ...transitions,
      headerStyle: { backgroundColor: colors.primaryFill },
      headerTintColor: '#fff',
      headerTitleStyle: { fontFamily: fonts.semibold, color: '#fff' },
      headerShadowVisible: false,
      header: p => <NavHeader {...p} />,
      contentStyle: { backgroundColor: colors.bgPage },
    }}>
      <Stack.Screen name="index" options={{ title: t('reels.title'), headerShown: false, contentStyle: { backgroundColor: '#000' } }} />
      <Stack.Screen name="new" options={{ title: t('reels.post'), presentation: 'modal' }} />
      <Stack.Screen name="mine" options={{ title: t('reels.mine') }} />
      <Stack.Screen name="[id]" options={{ headerShown: false, contentStyle: { backgroundColor: '#000' } }} />
    </Stack>
    </TabFade>
  )
}
