import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Animated, Text, View } from 'react-native'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Chunky } from './game'
import { Glyph } from './ui'

type Icon = ComponentProps<typeof Glyph>['name']

/** The coloured card at the top of a page: a white medal that springs in
    with the page's icon, the title and a line about the page, and anything
    else the page puts under them (a button, a count). */
export function Hero({ icon, face, lip, title, body, children }: {
  icon: Icon; face: string; lip: string; title: string; body: string; children?: ReactNode
}) {
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { pop.setValue(1); return }
    const a = Animated.spring(pop, { toValue: 1, delay: 160, speed: 9, bounciness: 14, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [pop, reduce])
  return (
    <Chunky face={face} lip={lip} radius={26} style={{ padding: 18, gap: 14, overflow: 'hidden' }}>
      <View pointerEvents="none" style={{ position: 'absolute', right: -44, top: -44, width: 160, height: 160, borderRadius: 80, borderWidth: 20, borderColor: 'rgba(255,255,255,0.07)' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Animated.View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)',
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
            { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '-8deg'] }) }] }}>
          <Glyph name={icon} size={28} color={face} />
        </Animated.View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 21, lineHeight: 25, color: '#fff' }}>{title}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.88)' }}>{body}</Text>
        </View>
      </View>
      {children}
    </Chunky>
  )
}
