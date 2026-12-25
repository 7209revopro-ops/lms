import { Stack } from 'expo-router/stack'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/theme'
import { useStackTransitions } from '@/lib/transitions'
import { NavHeader } from '@/components/navHeader'
import { TabFade } from '@/components/ui'

/* A link straight into this tab (a course, a conversation) keeps its list under it. */
export const unstable_settings = { anchor: 'index' }

export default function ScheduleLayout() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const transitions = useStackTransitions()
  return (
    <TabFade name="schedule">
    <Stack screenOptions={{
      ...transitions,
      headerStyle: { backgroundColor: colors.primaryFill },
      headerTintColor: '#fff',
      headerTitleStyle: { fontFamily: fonts.semibold, color: '#fff' },
      headerShadowVisible: false,
      header: p => <NavHeader {...p} />,
      contentStyle: { backgroundColor: colors.bgPage },
    }}>
      <Stack.Screen name="index" options={{ title: t('schedule.title'), headerShown: false }} />
      <Stack.Screen name="journey" options={{ title: t('journey.title'), headerShown: false }} />
      <Stack.Screen name="[courseId]/index" options={{ title: t('schedule.modules'), headerShown: false }} />
      <Stack.Screen name="[courseId]/[moduleId]" options={{ title: t('schedule.sessions') }} />
    </Stack>
    </TabFade>
  )
}
