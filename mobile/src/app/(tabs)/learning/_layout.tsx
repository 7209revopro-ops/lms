import { Stack } from 'expo-router/stack'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/theme'
import { useStackTransitions } from '@/lib/transitions'
import { NavHeader } from '@/components/navHeader'
import { TabFade } from '@/components/ui'

/* A link straight into this tab (a course, a conversation) keeps its list under it. */
export const unstable_settings = { anchor: 'index' }

export default function LearningLayout() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const transitions = useStackTransitions()
  return (
    <TabFade>
    <Stack screenOptions={{
      ...transitions,
      headerStyle: { backgroundColor: colors.primaryFill },
      headerTintColor: '#fff',
      headerTitleStyle: { fontFamily: fonts.semibold, color: '#fff' },
      headerShadowVisible: false,
      header: p => <NavHeader {...p} />,
      contentStyle: { backgroundColor: colors.bgPage },
    }}>
      <Stack.Screen name="index" options={{ title: t('tabs.learning') }} />
      <Stack.Screen name="[slug]/index" options={{ title: t('learning.course') }} />
      <Stack.Screen name="[slug]/[lessonId]" options={{ title: t('learning.lesson') }} />
      <Stack.Screen name="[slug]/exam" options={{ title: t('exam.title') }} />
      <Stack.Screen name="paths/index" options={{ title: t('paths.title') }} />
      <Stack.Screen name="paths/[slug]" options={{ title: t('paths.title') }} />
      <Stack.Screen name="favorites" options={{ title: t('favorites.title') }} />
      <Stack.Screen name="assignments/index" options={{ title: t('assignments.title') }} />
      <Stack.Screen name="assignments/submit" options={{ title: t('assignments.submit'), presentation: 'modal' }} />
    </Stack>
    </TabFade>
  )
}
