import { useEffect, useState, type ComponentProps } from 'react'
import { Animated, Pressable, Text, useWindowDimensions, View } from 'react-native'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { DOCK_HEIGHT, dockBottom, setDockSmall, useDockSmall } from '@/lib/dock'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Glyph } from './ui'

type Icon = ComponentProps<typeof Glyph>['name']
export type DockTab = { name: string; label: string; icon: [Icon, Icon]; badge: number }

const SIDE = 21
const PAD = 4
const SMALL = 48

/** Apple's floating dock, drawn by the app for iPhones older than iOS 26: a
    white capsule over the page, a grey pill sliding to the tab you are on, and
    a shrink to one round button while the page scrolls down. */
export function Dock({ tabs, page, hidden, state, emitter, navigateToTab }: Pick<BottomTabBarProps, 'state' | 'emitter' | 'navigateToTab'> & {
  tabs: DockTab[]; page: string; hidden: boolean
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const reduce = useReduceMotion()
  const small = useDockSmall()
  const full = Math.min(width - SIDE * 2, 440)
  const slot = (full - PAD * 2) / tabs.length
  const current = state.routes[state.index]
  const at = tabs.findIndex(t => t.name === current?.name)
  const active = tabs[at]

  /* 0 whole, 1 small. It moves the size, so it runs in JavaScript. */
  const [shrink] = useState(() => new Animated.Value(0))
  const [x] = useState(() => new Animated.Value(Math.max(0, at) * slot))
  useEffect(() => {
    const to = small ? 1 : 0
    if (reduce) { shrink.setValue(to); return }
    const a = Animated.spring(shrink, { toValue: to, speed: 18, bounciness: 4, useNativeDriver: false })
    a.start()
    return () => a.stop()
  }, [small, shrink, reduce])
  useEffect(() => {
    if (at < 0) return
    if (reduce) { x.setValue(at * slot); return }
    const a = Animated.spring(x, { toValue: at * slot, speed: 18, bounciness: 7, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [at, slot, x, reduce])
  /* A new tab, or a page opened inside one, always starts with the whole dock. */
  useEffect(() => { setDockSmall(false) }, [page])

  if (hidden) return null

  const open = (name: string) => {
    const route = state.routes.find(r => r.name === name)
    if (!route) return
    /* The tab's own stack listens for this: tapping the tab you are on goes
       back to its first page. */
    const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
    if (route.key !== current?.key && !e.defaultPrevented) navigateToTab(route.key)
  }
  const between = (a: number, b: number) => shrink.interpolate({ inputRange: [0, 1], outputRange: [a, b], extrapolate: 'clamp' })
  const bottom = dockBottom(insets.bottom)

  return (
    <Animated.View style={{ position: 'absolute', left: between((width - full) / 2, 28), bottom: between(bottom, bottom + (DOCK_HEIGHT - SMALL) / 2),
      width: between(full, SMALL), height: between(DOCK_HEIGHT, SMALL), borderRadius: DOCK_HEIGHT / 2, backgroundColor: '#FFFFFF',
      shadowColor: '#0D0F1A', shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } }}>
      <View style={{ flex: 1, borderRadius: DOCK_HEIGHT / 2, borderWidth: 1, borderColor: 'rgba(13,15,26,0.08)', overflow: 'hidden' }}>
        <Animated.View accessibilityRole="tablist" pointerEvents={small ? 'none' : 'auto'} accessibilityElementsHidden={small}
          style={{ position: 'absolute', left: PAD - 1, top: PAD - 1, width: full - PAD * 2, height: DOCK_HEIGHT - PAD * 2, flexDirection: 'row',
            opacity: shrink.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }) }}>
          {at >= 0 && (
            <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: slot, borderRadius: DOCK_HEIGHT / 2,
              backgroundColor: 'rgba(13,15,26,0.08)', transform: [{ translateX: x }] }} />
          )}
          {tabs.map(t => <Tab key={t.name} tab={t} on={t === active} onPress={() => open(t.name)} />)}
        </Animated.View>
        <Animated.View pointerEvents={small ? 'auto' : 'none'} accessibilityElementsHidden={!small}
          style={{ position: 'absolute', left: -1, top: -1, width: SMALL, height: SMALL,
            opacity: shrink.interpolate({ inputRange: [0.5, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }}>
          <Pressable onPress={() => setDockSmall(false)} accessibilityRole="button" accessibilityLabel={active?.label} hitSlop={10}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {active && <Glyph name={active.icon[1]} size={25} color={colors.primary} />}
          </Pressable>
        </Animated.View>
      </View>
    </Animated.View>
  )
}

function Tab({ tab, on, onPress }: { tab: DockTab; on: boolean; onPress: () => void }) {
  const { colors, fonts } = useTheme()
  const ink = on ? colors.primary : colors.textPrimary
  const count = tab.badge > 99 ? '99+' : String(tab.badge)
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: on }}
      accessibilityLabel={tab.badge > 0 ? `${tab.label}, ${count}` : tab.label}
      style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, opacity: pressed ? 0.6 : 1 })}>
      <View>
        <Glyph name={tab.icon[on ? 1 : 0]} size={25} color={ink} />
        {tab.badge > 0 && (
          <View style={{ position: 'absolute', top: -5, left: 16, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: colors.danger,
            alignItems: 'center', justifyContent: 'center' }}>
            <Text allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, color: '#fff' }}>{count}</Text>
          </View>
        )}
      </View>
      {/* Like the system's bar, the labels keep their size at large text. */}
      <Text numberOfLines={1} allowFontScaling={false} style={{ fontFamily: fonts.semibold, fontSize: 10.5, lineHeight: 14, color: ink }}>{tab.label}</Text>
    </Pressable>
  )
}
