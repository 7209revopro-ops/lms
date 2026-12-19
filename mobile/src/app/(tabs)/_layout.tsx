import { useEffect, useRef } from 'react'
import { useSegments } from 'expo-router'
import { NativeTabs } from 'expo-router/native-tabs'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useTranslation } from 'react-i18next'
import type { SFSymbol } from 'sf-symbols-typescript'
import { useChatUnread } from '@/lib/api/chat'
import { useNewClassCount } from '@/lib/api/engage'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'

type IconName = keyof typeof Ionicons.glyphMap
type Label = 'home' | 'schedule' | 'reels' | 'messages' | 'profile'

/* The system's own tab bar: on iOS 26+ Apple's floating glass dock, which
   shrinks while you scroll down; Material's bottom bar on Android. SF Symbols
   on iOS, the app's Ionicons on Android. */
const TABS: { name: string; label: Label; sf: [SFSymbol, SFSymbol]; icon: [IconName, IconName] }[] = [
  { name: 'index',    label: 'home',     sf: ['house', 'house.fill'],                           icon: ['home-outline', 'home'] },
  { name: 'schedule', label: 'schedule', sf: ['calendar', 'calendar'],                          icon: ['calendar-outline', 'calendar'] },
  { name: 'reels',    label: 'reels',    sf: ['play.rectangle', 'play.rectangle.fill'],         icon: ['play-circle-outline', 'play-circle'] },
  { name: 'messages', label: 'messages', sf: ['bubble.left.and.bubble.right', 'bubble.left.and.bubble.right.fill'], icon: ['chatbubbles-outline', 'chatbubbles'] },
  { name: 'profile',  label: 'profile',  sf: ['person.crop.circle', 'person.crop.circle.fill'], icon: ['person-circle-outline', 'person-circle'] },
]

export default function TabsLayout() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  /* Unread mentor replies on the Messages tab. */
  const unread = useChatUnread(true).data ?? 0
  /* New classes scheduled on your courses — read when the Schedule opens. */
  const fresh = useNewClassCount().data ?? 0
  const segments = useSegments() as string[]
  /* A conversation gets the whole screen, as in any messaging app; the tab
     bar comes back on leaving it. */
  const inThread = segments[1] === 'messages' && segments.length > 2
  const badge = (name: string) => (name === 'messages' ? unread : name === 'schedule' ? fresh : 0)

  /* The tick and sound of a tab change (the system bar has neither). */
  const tab = segments[1] ?? 'index'
  const last = useRef(tab)
  useEffect(() => {
    if (last.current !== tab) { last.current = tab; haptic.select() }
  }, [tab])

  return (
    <NativeTabs tintColor={colors.primary} iconColor={{ default: colors.textMuted, selected: colors.primary }}
      badgeBackgroundColor={colors.danger} minimizeBehavior="onScrollDown" hidden={inThread}>
      {TABS.map(tab => {
        const n = badge(tab.name)
        return (
          <NativeTabs.Trigger key={tab.name} name={tab.name}>
            <NativeTabs.Trigger.Icon sf={{ default: tab.sf[0], selected: tab.sf[1] }}
              src={{
                default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name={tab.icon[0]} />,
                selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name={tab.icon[1]} />,
              }} />
            <NativeTabs.Trigger.Label>{t(`tabs.${tab.label}`)}</NativeTabs.Trigger.Label>
            {n > 0 && <NativeTabs.Trigger.Badge>{n > 99 ? '99+' : String(n)}</NativeTabs.Trigger.Badge>}
          </NativeTabs.Trigger>
        )
      })}
      {/* Learning (courses, lessons, exams) is off the dock: the app is about
          classes now, and Reels took its place. Its pages stay in the code. */}
      <NativeTabs.Trigger name="learning" hidden />
    </NativeTabs>
  )
}
