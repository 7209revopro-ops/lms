import { Stack } from 'expo-router/stack'
import { useTheme } from '@/theme'
import { useStackTransitions } from '@/lib/transitions'

/* Signed out, the app opens on the password sign-in. */
export const unstable_settings = { anchor: 'sign-in' }

export default function AuthLayout() {
  const { colors } = useTheme()
  const transitions = useStackTransitions()
  return <Stack screenOptions={{ ...transitions, headerShown: false, contentStyle: { backgroundColor: colors.bgPage } }} />
}
