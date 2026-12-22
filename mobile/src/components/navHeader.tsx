import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import type { NativeStackHeaderProps } from 'expo-router/native-stack'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'
import { Gradient } from './media'
import { Glyph } from './ui'
import { HEADER_BLUE } from './pageHeader'

/* The top of every page that is opened from another: in place of the
   system's navigation bar, the same blue as the tabs' headers, edge to edge
   and up behind the status bar, with a round Back button and the title. A page
   opened straight from a link has nothing under it: Back then goes Home. */

export function NavHeader({ options, back, navigation }: NativeStackHeaderProps) {
  const { colors, fonts } = useTheme()
  const insets = useSafeAreaInsets()
  /* A sheet starts below the status bar by itself, and closes, not goes back. */
  const sheet = options.presentation === 'modal'
  const title = typeof options.headerTitle === 'string' ? options.headerTitle : options.title ?? ''
  const custom: ReactNode = typeof options.headerTitle === 'function' ? options.headerTitle({ children: title, tintColor: '#fff' }) : null
  /* The video page asks for a black top, to sit with its player. */
  const dark = (options.headerStyle as { backgroundColor?: string } | undefined)?.backgroundColor === '#000'
  const right: ReactNode = options.headerRight?.({ tintColor: '#fff', canGoBack: !!back })
  return (
    <View style={{ backgroundColor: dark ? '#000' : colors.bgPage }}>
      <View style={{ backgroundColor: dark ? '#000' : '#003D80', borderBottomLeftRadius: 26, borderBottomRightRadius: 26, paddingBottom: 5 }}>
        <Gradient vertical colors={dark ? ['#000', '#000'] : HEADER_BLUE} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60,
          paddingTop: sheet ? 14 : insets.top + 6, paddingBottom: 12, paddingHorizontal: 14,
          borderBottomLeftRadius: 24, borderBottomRightRadius: 24, overflow: 'hidden' }}>
          <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 24, borderColor: 'rgba(255,255,255,0.06)' }} />
          {(
            <Pressable onPress={() => { haptic.select(); if (back || navigation.canGoBack()) navigation.goBack(); else router.replace('/') }} accessibilityRole="button" accessibilityLabel={sheet ? 'Close' : 'Back'} hitSlop={10}
              style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
                borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.26)', backgroundColor: pressed ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.15)' })}>
              <Glyph name={sheet ? 'close' : 'chevron-back'} size={22} color="#fff" />
            </Pressable>
          )}
          <View style={{ flex: 1 }}>
            {custom ?? (!!title && <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 21, lineHeight: 26, color: '#fff' }}>{title}</Text>)}
          </View>
          {right}
        </Gradient>
      </View>
    </View>
  )
}
