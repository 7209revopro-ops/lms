import { Stack } from 'expo-router/stack'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/theme'
import { useStackTransitions } from '@/lib/transitions'
import { NavHeader } from '@/components/navHeader'
import { TabFade } from '@/components/ui'

/* A link straight into this tab (a course, a conversation) keeps its list under it. */
export const unstable_settings = { anchor: 'index' }

export default function MessagesLayout() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const transitions = useStackTransitions()
  return (
    <TabFade name="messages">
    <Stack screenOptions={{
      ...transitions,
      headerStyle: { backgroundColor: colors.primaryFill },
      headerTintColor: '#fff',
      headerTitleStyle: { fontFamily: fonts.semibold, color: '#fff' },
      headerShadowVisible: false,
      header: p => <NavHeader {...p} />,
      contentStyle: { backgroundColor: colors.bgPage },
    }}>
      <Stack.Screen name="index" options={{ title: t('messages.title'), headerShown: false }} />
      <Stack.Screen name="[instructorId]" options={{ title: '' }} />
    </Stack>
    </TabFade>
  )
}
