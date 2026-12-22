import { Children, createContext, forwardRef, isValidElement, useCallback, useContext, useEffect, useMemo, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react'
import {
  ActivityIndicator, Animated, Easing, KeyboardAvoidingView, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type DimensionValue, type LayoutChangeEvent, type StyleProp, type TextInputProps, type ViewStyle, useWindowDimensions, type FlatListProps, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { HeaderHeightContext, NavigationContext } from 'expo-router/react-navigation'
import { router, useFocusEffect, useSegments } from 'expo-router'
import Ionicons from '@expo/vector-icons/Ionicons'
import { OWN_DOCK, trackDockScroll, useDockSpace } from '@/lib/dock'
import { haptic } from '@/lib/haptics'
import { motion, useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { Gradient, Img } from './media'

/* The handful of building blocks P0 needs, styled from the theme. */

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const { colors, space } = useTheme()
  /* Under a navigator header: the header already clears the status bar, and
     the keyboard is measured from below it. 0 / undefined when there is none. */
  const headerHeight = useContext(HeaderHeightContext) ?? 0
  const body = scroll
    ? <RevealScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg, flexGrow: 1 }} keyboardShouldPersistTaps="handled">{children}</RevealScrollView>
    : <View style={{ flex: 1, padding: space.xl, gap: space.lg }}>{children}</View>
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgPage }} edges={headerHeight ? ['left', 'right', 'bottom'] : undefined}>
      {/* 'padding' on Android too: the app draws edge to edge, so the window no
          longer shrinks for the keyboard and nothing else lifts the fields. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
        {body}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

/* A decorative icon inside a button or card. Hidden from screen readers:
   Android otherwise reads its font glyph into the label of the button around
   it ("Basics, , 4 weekly slots"). Not for an icon that is the only meaning —
   give that one its own accessibilityLabel instead. */
export function Glyph(props: ComponentProps<typeof Ionicons>) {
  return <View importantForAccessibility="no-hide-descendants"><Ionicons {...props} /></View>
}

export function Title({ children }: { children: ReactNode }) {
  const { colors, fonts } = useTheme()
  return <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 28, color: colors.heading }}>{children}</Text>
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  const { colors, fonts } = useTheme()
  return <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: muted ? colors.textMuted : colors.textSecondary }}>{children}</Text>
}

/** The app's button. primary / danger / secondary are made to be pressed: a
    face standing on a darker lip that sinks under the finger with a tap and a
    tick, and springs back on release (secondary is white on a grey lip).
    ghost / dangerGhost are quiet text links for the way out or the
    alternative ("Use a password instead", "Back", "Try again"). */
export function Button({ title, onPress, loading, variant = 'primary', disabled, icon }: {
  title: string; onPress: () => void; loading?: boolean
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerGhost'; disabled?: boolean
  icon?: ComponentProps<typeof Ionicons>['name']
}) {
  const chunkyLinks = useContext(ChunkyLinksCtx)
  if ((variant === 'ghost' || variant === 'dangerGhost') && chunkyLinks) {
    return <ChunkyButton title={title} onPress={onPress} loading={loading} variant={variant === 'dangerGhost' ? 'danger' : 'secondary'} disabled={disabled} icon={icon} />
  }
  if (variant === 'ghost' || variant === 'dangerGhost') {
    return <TextLink title={title} onPress={onPress} loading={loading} disabled={disabled} danger={variant === 'dangerGhost'} />
  }
  return <ChunkyButton title={title} onPress={onPress} loading={loading} variant={variant} disabled={disabled} icon={icon} />
}

/* Inside a game card, the quiet actions ("Cancel reservation") are drawn as
   chunky white buttons too; everywhere else they stay text links. */
const ChunkyLinksCtx = createContext(false)
export function ChunkyLinks({ children }: { children: ReactNode }) {
  return <ChunkyLinksCtx.Provider value>{children}</ChunkyLinksCtx.Provider>
}

function TextLink({ title, onPress, loading, disabled, danger }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean; danger?: boolean }) {
  const { colors, fonts } = useTheme()
  const ink = danger ? colors.danger : colors.primary
  const off = disabled || loading
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!off, busy: !!loading }}
      onPress={() => { haptic.select(); onPress() }} disabled={off} hitSlop={6}
      style={({ pressed }) => ({ minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, opacity: off ? 0.5 : pressed ? 0.55 : 1 })}>
      {loading ? <ActivityIndicator color={ink} /> : <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: ink }}>{title}</Text>}
    </Pressable>
  )
}

function ChunkyButton({ title, onPress, loading, variant, disabled, icon }: {
  title: string; onPress: () => void; loading?: boolean; variant: 'primary' | 'secondary' | 'danger'; disabled?: boolean
  icon?: ComponentProps<typeof Ionicons>['name']
}) {
  const { colors, fonts, radius } = useTheme()
  const reduce = useReduceMotion()
  const solid = variant !== 'secondary'
  /* The colour of a ghost button's label and spinner. */
  const ink = solid ? colors.onPrimary : colors.primary
  const face = variant === 'danger' ? colors.danger : solid ? colors.primaryFill : colors.bgSurface
  const lip = variant === 'danger' ? '#B91C1C' : solid ? colors.primaryPressed : colors.borderStrong
  const off = disabled || loading
  const [down] = useState(() => new Animated.Value(0))
  const press = (to: number) => {
    if (reduce) { down.setValue(to); return }
    Animated.spring(down, { toValue: to, useNativeDriver: true, speed: 60, bounciness: to ? 0 : 8 }).start()
  }
  return (
    /* Labelled with its title: while loading only a spinner is inside, and
       Android otherwise keeps announcing "busy" after it is done. */
    <Pressable
      accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!off, busy: !!loading }}
      onPress={() => { haptic.tap(); onPress() }} disabled={off}
      onPressIn={() => press(1)} onPressOut={() => press(0)}
      style={{ opacity: off ? 0.55 : 1, paddingBottom: LIP }}>
      {/* The lip: the button's own shadow, in a deeper shade of its colour. */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: LIP, bottom: 0, borderRadius: radius.lg, backgroundColor: lip }} />
      <Animated.View style={[styles.button, {
        borderRadius: radius.lg, backgroundColor: face, flexDirection: 'row', gap: 8,
        borderWidth: solid ? 0 : 2, borderColor: colors.border,
        transform: [{ translateY: down.interpolate({ inputRange: [0, 1], outputRange: [0, LIP] }) }],
      }]}>
        {loading
          ? <ActivityIndicator color={ink} />
          : <>
              {icon && <Glyph name={icon} size={20} color={ink} />}
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, letterSpacing: 0.3, color: ink }}>{title}</Text>
            </>}
      </Animated.View>
    </Pressable>
  )
}

/** How far a button's face stands above its lip. */
const LIP = 4

export type FieldRef = ComponentRef<typeof TextInput>

/* `invalid` draws the red border the form pickers (Select, DateField) draw. */
export const Field = forwardRef<FieldRef, TextInputProps & { label: string; invalid?: boolean }>(function Field({ label, invalid, style, onFocus, onBlur, ...props }, ref) {
  const { colors, fonts } = useTheme()
  /* Chunky like the buttons: a thicker bottom edge, blue while typing. */
  const [focused, setFocused] = useState(false)
  const edge = invalid ? colors.danger : focused ? colors.primary : colors.border
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.textSecondary, marginLeft: 2 }}>{label}</Text>
      <TextInput
        ref={ref}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        onFocus={e => { setFocused(true); onFocus?.(e) }}
        onBlur={e => { setFocused(false); onBlur?.(e) }}
        style={[{
          fontFamily: fonts.medium, fontSize: 16, color: colors.textPrimary,
          backgroundColor: colors.bgSurface, borderColor: edge, borderWidth: 2, borderBottomWidth: 4,
          borderRadius: 16, paddingHorizontal: 16, paddingVertical: 13,
        }, style]}
        {...props}
      />
    </View>
  )
})

export function Notice({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'info' }) {
  const { colors, fonts } = useTheme()
  const ink = tone === 'danger' ? colors.danger : colors.primary
  return (
    <View accessibilityRole="alert" style={{
      flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 16, padding: 14,
      borderWidth: 2, borderBottomWidth: 4, borderColor: `${ink}33`,
      backgroundColor: tone === 'danger' ? colors.dangerLight : colors.primaryLight,
    }}>
      <Glyph name={tone === 'danger' ? 'alert-circle' : 'information-circle'} size={20} color={ink} />
      <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: ink }}>{children}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  button: { minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  lifted: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
})

/** A filter pill — one of a row of choices. */
export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { colors, fonts } = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} hitSlop={6}
      style={{ paddingHorizontal: 15, paddingVertical: 7, minHeight: 38, justifyContent: 'center', borderRadius: 999, borderWidth: 2, borderBottomWidth: 4,
        borderColor: active ? colors.primaryPressed : colors.border, backgroundColor: active ? colors.primaryFill : colors.bgSurface }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: active ? colors.onPrimary : colors.textSecondary }}>{label}</Text>
    </Pressable>
  )
}

/** A surface that can be pressed: shrinks a touch while held, so every card
    in the app answers a finger the same way. Not pressable without onPress. */
export function Card({ children, onPress, style, accessibilityLabel, accessibilityHint, padded = true }: {
  children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>
  accessibilityLabel?: string; accessibilityHint?: string; padded?: boolean
}) {
  const { colors } = useTheme()
  /* Stands on a lip like the app's buttons: a thicker bottom edge. */
  const surface: ViewStyle = {
    backgroundColor: colors.bgSurface, borderColor: colors.border, borderWidth: 2, borderBottomWidth: 5, borderRadius: 22,
    padding: padded ? 16 : 0, overflow: 'hidden',
  }
  if (!onPress) return <View style={[surface, style]}>{children}</View>
  return (
    <PressScale onPress={onPress} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} style={[surface, style]}>
      {children}
    </PressScale>
  )
}

/** A pressable surface that settles in under the finger on a spring and
    springs back on release: the one press feel used across the app. */
export function PressScale({ children, onPress, style, accessibilityLabel, accessibilityHint, scale = 0.97, disabled }: {
  children: ReactNode; onPress: () => void; style?: StyleProp<ViewStyle>
  accessibilityLabel?: string; accessibilityHint?: string; scale?: number; disabled?: boolean
}) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(1))
  const to = (value: number, cfg: { speed: number; bounciness: number }) =>
    Animated.spring(v, { toValue: value, useNativeDriver: true, ...cfg }).start()
  const flat = (StyleSheet.flatten(style as never) ?? {}) as ViewStyle
  /* Layout stays on the outer view; the press only scales what is drawn. */
  const { margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, flex, alignSelf, width, ...inner } = flat
  return (
    <Animated.View style={{ margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, flex, alignSelf, width,
      transform: [{ scale: v }] }}>
      <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
        onPressIn={() => { if (!reduce) to(scale, motion.press) }} onPressOut={() => { if (!reduce) to(1, motion.release) }}
        style={({ pressed }) => [inner, flex !== undefined && { flex: 1 }, pressed && { opacity: 0.94 }]}>
        {children}
      </Pressable>
    </Animated.View>
  )
}

/* The tabs in dock order: swiping a tab's first page sideways goes to the
   one beside it. */
const TAB_ORDER = ['index', 'schedule', 'reels', 'messages', 'profile'] as const
type TabName = (typeof TAB_ORDER)[number]
const TAB_PATH: Record<TabName, '/' | '/schedule' | '/reels' | '/messages' | '/profile'> = {
  index: '/', schedule: '/schedule', reels: '/reels', messages: '/messages', profile: '/profile',
}
let swipeDir = 0
/* The tab whose first page is on screen, if one is. */
let liveTab: TabName | null = null
let heldAt = 0
/** Spread on a sideways list, so swiping it scrolls it and leaves the tab alone. */
export const tabSwipeHold = {
  onTouchStart: () => { heldAt = Date.now() },
  onTouchEnd: () => { heldAt = 0 },
  onTouchCancel: () => { heldAt = 0 },
}

/** A tab's page, each time its tab is picked: fades in and settles up a few
    points, so switching tabs reads as moving to another place. Given its
    tab's `name`, its first page also swipes sideways to the next tab, and
    the page arrived at slides in from that side. */
export function TabFade({ children, name }: { children: ReactNode; name?: TabName }) {
  const reduce = useReduceMotion()
  const segments = useSegments() as string[]
  const atRoot = !!name && segments[0] === '(tabs)' && (segments[1] ?? 'index') === name && segments.length <= 2
  const [v] = useState(() => new Animated.Value(1))
  const [x] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!atRoot || !name) return
    liveTab = name
    return () => { if (liveTab === name) liveTab = null }
  }, [atRoot, name])
  const [pan] = useState(() => {
    const settle = () => Animated.spring(x, { toValue: 0, useNativeDriver: true, speed: 22, bounciness: 5 }).start()
    const beside = (dx: number) => (name ? TAB_ORDER[TAB_ORDER.indexOf(name) + (dx < 0 ? 1 : -1)] : undefined)
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        liveTab === name && Date.now() - heldAt > 10_000 && Math.abs(g.dx) > 16 && Math.abs(g.dx) > Math.abs(g.dy) * 2.2 && !!beside(g.dx),
      onPanResponderMove: (_, g) => x.setValue(g.dx * 0.45),
      onPanResponderRelease: (_, g) => {
        const next = beside(g.dx)
        if (!next || (Math.abs(g.dx) < 64 && Math.abs(g.vx) < 0.45)) { settle(); return }
        swipeDir = g.dx < 0 ? 1 : -1
        router.navigate(TAB_PATH[next])
      },
      onPanResponderTerminate: settle,
    })
  })
  useFocusEffect(useCallback(() => {
    const from = swipeDir
    swipeDir = 0
    if (reduce) { v.setValue(1); x.setValue(0); return }
    v.setValue(0)
    x.setValue(from * 90)
    const cfg = { duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }
    const a = Animated.parallel([Animated.timing(v, { toValue: 1, ...cfg }), Animated.timing(x, { toValue: 0, ...cfg })])
    a.start()
    return () => a.stop()
  }, [reduce, v, x]))
  /* The page settles in: fades up from a little lower and a touch smaller.
     With our own dock a tab's page is first built while it fades in, and iOS
     would place its title for the shifted position and leave it under the
     status bar: there it only fades. */
  return (
    <Animated.View {...pan.panHandlers} style={{ flex: 1, opacity: v, transform: OWN_DOCK ? [{ translateX: x }] : [
      { translateX: x },
      { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
      { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.975, 1] }) },
    ] }}>
      {children}
    </Animated.View>
  )
}

/* The scroll position of the page a ScrollIn lives on (Home sets it). */
export const ScrollYContext = createContext<{ y: Animated.Value; height: number } | null>(null)

/** A block that comes up as it scrolls into view: it rises, grows to full
    size and fades in over its first 160 points on screen, and plays back
    the other way when scrolled away. Tied to the finger, on the native
    thread. Must be a direct child of the page's scroll content.
    It also arrives on its own, one block after another by `index`, when the
    page opens and each time the page comes back into view. */
export function ScrollIn({ children, style, index = 0, onLayout }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; index?: number; onLayout?: (e: LayoutChangeEvent) => void
}) {
  const ctx = useContext(ScrollYContext)
  const navigation = useContext(NavigationContext)
  const reduce = useReduceMotion()
  const [top, setTop] = useState<number | null>(null)
  const [enter] = useState(() => new Animated.Value(0))

  /* Arrive: now, and again whenever this page is focused (a tab switch, a
     return from a page pushed over it). */
  useEffect(() => {
    if (reduce) { enter.setValue(1); return }
    let a: Animated.CompositeAnimation | null = null
    const play = () => {
      a?.stop()
      enter.setValue(0)
      a = Animated.timing(enter, {
        toValue: 1, duration: motion.enter + 80, delay: Math.min(index, motion.maxStagger) * motion.stagger,
        easing: Easing.out(Easing.cubic), useNativeDriver: true,
      })
      a.start()
    }
    play()
    const off = navigation?.addListener('focus', play)
    return () => { a?.stop(); off?.() }
  }, [enter, index, reduce, navigation])

  /* Always the same view, so nothing inside remounts once the motion starts. */
  let look: ViewStyle | null = null
  if (!reduce) {
    const rise = enter.interpolate({ inputRange: [0, 1], outputRange: [26, 0] })
    const grow = enter.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] })
    if (ctx && top !== null) {
      /* From when its top edge meets the bottom of the screen, for 160 points. */
      const start = top - ctx.height + 24
      const range = { inputRange: [start, start + 160], extrapolate: 'clamp' as const }
      look = {
        opacity: Animated.multiply(enter, ctx.y.interpolate({ ...range, outputRange: [0.15, 1] })),
        transform: [
          { translateY: Animated.add(rise, ctx.y.interpolate({ ...range, outputRange: [40, 0] })) },
          { scale: Animated.multiply(grow, ctx.y.interpolate({ ...range, outputRange: [0.92, 1] })) },
        ],
      } as unknown as ViewStyle
    } else {
      look = { opacity: enter, transform: [{ translateY: rise }, { scale: grow }] } as unknown as ViewStyle
    }
  }
  return (
    <Animated.View onLayout={e => { onLayout?.(e); const y = e.nativeEvent.layout.y; if (y !== top) setTop(y) }} style={[style, look]}>
      {children}
    </Animated.View>
  )
}

/** Content that arrives: fades in and rises a few points, one block after
    another by `index`. Fully drawn at once when Reduce Motion is on. */
export function Reveal({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { v.setValue(1); return }
    const a = Animated.timing(v, {
      toValue: 1, duration: motion.enter, delay: Math.min(index, motion.maxStagger) * motion.stagger,
      easing: Easing.out(Easing.cubic), useNativeDriver: true,
    })
    a.start()
    return () => a.stop()
  }, [v, index, reduce])
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
      {children}
    </Animated.View>
  )
}

/** A placeholder block that breathes while content loads — the shape of what
    is coming, so the screen does not jump when it arrives. */
export function Skeleton({ width = '100%', height = 14, radius: r = 6, style }: {
  width?: DimensionValue; height?: number; radius?: number; style?: StyleProp<ViewStyle>
}) {
  const { colors } = useTheme()
  const [pulse] = useState(() => new Animated.Value(0.55))
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [pulse])
  return <Animated.View accessible={false} style={[{ width, height, borderRadius: r, backgroundColor: colors.bgMuted, opacity: pulse }, style]} />
}

/** A stack of card-shaped skeletons — the loading state of a list. */
export function SkeletonCards({ count = 3, media = false }: { count?: number; media?: boolean }) {
  const { colors, radius } = useTheme()
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: 12 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ backgroundColor: colors.bgSurface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: 16, gap: 10 }}>
          {media && <Skeleton height={140} radius={radius.md} />}
          <Skeleton width="45%" height={12} />
          <Skeleton width="85%" height={18} />
          <Skeleton width="60%" height={12} />
        </View>
      ))}
    </View>
  )
}

type Tone = 'primary' | 'success' | 'warning' | 'danger' | 'muted'

/** A small coloured label: a status, a level, a count. */
export function Badge({ label, tone = 'primary', icon, solid }: {
  label: string; tone?: Tone; icon?: ComponentProps<typeof Ionicons>['name']
  /** Over a photo: an opaque chip with white text, readable on any picture. */
  solid?: boolean
}) {
  const { colors, fonts } = useTheme()
  const tint = tone === 'muted' ? colors.textSecondary : tone === 'primary' ? colors.primaryFill : colors[tone]
  /* As text, green and amber take their ink: the bright fills are ~2:1 on white. */
  const fg = solid ? '#FFFFFF' : tone === 'muted' ? colors.textSecondary
    : tone === 'success' ? colors.successInk : tone === 'warning' ? colors.warningInk : colors[tone]
  const bg = solid ? (tone === 'success' ? '#059669' : tint) : tone === 'muted' ? colors.bgMuted : `${fg}1F`
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3,
      borderRadius: 999, backgroundColor: bg }}>
      {icon && <Glyph name={icon} size={12} color={fg} />}
      <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: fg }}>{label}</Text>
    </View>
  )
}

/* Mid-tone hues: readable as text on their own 16% tint in light and dark. */
const AVATAR_HUES = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316', '#6366F1']

/** A round picture of a person, or their initials when there is none. */
export function Avatar({ name, uri, size = 40 }: { name: string; uri?: string | null; size?: number }) {
  const { colors, fonts } = useTheme()
  /* Letters and digits only: "[QA] Reviewer One" reads QR, not "[R". */
  const initials = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).slice(0, 2)
    .map(w => w[0]?.toUpperCase() ?? '').join('') || '?'
  if (uri) return <Img uri={uri} style={{ width: size, height: size, borderRadius: size / 2 }} placeholderColor={colors.primaryLight} />
  /* One stable colour per person, so a list of mentors is told apart at a glance. */
  const hue = AVATAR_HUES[[...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % AVATAR_HUES.length]!
  return (
    <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: `${hue}29`, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.38, color: hue }}>{initials}</Text>
    </View>
  )
}

/** Two to four mutually exclusive views of one screen ("My courses | Explore").
    The white pill slides to the picked option. */
export function Segmented<T extends string>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const { colors, fonts, radius } = useTheme()
  const reduce = useReduceMotion()
  const [w, setW] = useState(0)
  const [x] = useState(() => new Animated.Value(0))
  const i = Math.max(0, options.findIndex(o => o.value === value))
  const seg = w ? (w - 8 - 3 * (options.length - 1)) / options.length : 0
  useEffect(() => {
    if (!seg) return
    const to = i * (seg + 3)
    if (reduce) { x.setValue(to); return }
    Animated.spring(x, { toValue: to, useNativeDriver: true, speed: 22, bounciness: 4 }).start()
  }, [i, seg, reduce, x])
  return (
    <View accessibilityRole="tablist" onLayout={e => setW(e.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', padding: 4, gap: 3, borderRadius: radius.lg, backgroundColor: colors.bgMuted, borderBottomWidth: 3, borderBottomColor: colors.border }}>
      {seg > 0 && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 4, bottom: 4, left: 4, width: seg,
          borderRadius: radius.lg - 4, backgroundColor: colors.bgSurface, borderBottomWidth: 3, borderBottomColor: colors.borderStrong, transform: [{ translateX: x }] }} />
      )}
      {options.map(o => {
        const on = o.value === value
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={o.label}
            onPress={() => { if (!on) { haptic.select(); onChange(o.value) } }}
            style={{ flex: 1, paddingVertical: 10, borderRadius: radius.lg - 4, alignItems: 'center',
              backgroundColor: on && !seg ? colors.bgSurface : 'transparent' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? colors.primary : colors.textSecondary }}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** A search box with its icon and a clear button. */
export function SearchField({ value, onChangeText, placeholder, autoFocus }: { value: string; onChangeText: (v: string) => void; placeholder: string; autoFocus?: boolean }) {
  const { colors, fonts, radius } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: radius.lg,
      backgroundColor: colors.bgSurface, borderBottomWidth: 4, borderBottomColor: colors.border }}>
      <Glyph name="search" size={20} color={colors.primary} />
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.textMuted}
        accessibilityLabel={placeholder} autoFocus={autoFocus} returnKeyType="search" autoCorrect={false}
        style={{ flex: 1, paddingVertical: 14, fontFamily: fonts.medium, fontSize: 16, color: colors.textPrimary }} />
      {!!value && (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
          <Ionicons name="close-circle" size={18} color={colors.textMuted} />
        </Pressable>
      )}
    </View>
  )
}

/** One row of a settings-style list: icon, label, optional detail, chevron. */
export function ListRow({ icon, label, detail, onPress, danger, right, tint }: {
  icon?: ComponentProps<typeof Ionicons>['name']; label: string; detail?: string; onPress?: () => void; danger?: boolean; right?: ReactNode
  /** The icon tile's colour; brand blue by default, red when `danger`. */
  tint?: string
}) {
  const { colors, fonts } = useTheme()
  const tile = danger ? colors.danger : tint ?? colors.primaryFill
  const body = (
    <>
      {icon && (
        <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tile,
          borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.18)' }}>
          <Glyph name={icon} size={19} color="#fff" />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: danger ? colors.danger : colors.textPrimary }}>{label}</Text>
        {!!detail && <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.textMuted }}>{detail}</Text>}
      </View>
      {right ?? (onPress && <Glyph name="chevron-forward" size={18} color={colors.borderStrong} />)}
    </>
  )
  const row: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 62 }
  if (!onPress) return <View style={row}>{body}</View>
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={detail ? `${label}. ${detail}` : label}
      style={({ pressed }) => [row, { backgroundColor: pressed ? colors.bgMuted : 'transparent' }]}>
      {body}
    </Pressable>
  )
}

/** A rounded box of ListRows with hairlines between them. */
export function Group({ children, title }: { children: ReactNode; title?: string }) {
  const { colors, fonts } = useTheme()
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <View style={{ gap: 10 }}>
      {title && <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: colors.heading, marginLeft: 4, marginTop: 4 }}>{title}</Text>}
      <View style={{ backgroundColor: colors.bgSurface, borderColor: colors.border, borderWidth: 2, borderBottomWidth: 5, borderRadius: 22, overflow: 'hidden' }}>
        {rows.map((r, i) => (
          <View key={i}>
            {i > 0 && <View style={{ height: 2, backgroundColor: colors.bgMuted, marginLeft: 66 }} />}
            {r}
          </View>
        ))}
      </View>
    </View>
  )
}

/** A round icon-only button. The label is required — it is all a screen reader has. */
export function IconButton({ icon, label, onPress, color, size = 22, active }: {
  icon: ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; color?: string; size?: number; active?: boolean
}) {
  const { colors } = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={active === undefined ? undefined : { selected: active }} hitSlop={8}
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.bgMuted : 'transparent' })}>
      <Ionicons name={icon} size={size} color={color ?? colors.textPrimary} />
    </Pressable>
  )
}

/** A thin completion bar, 0–100. */
export function ProgressBar({ percent, tone = 'success', track, height = 8 }: {
  percent: number; tone?: 'success' | 'primary'
  /** The empty part's colour, for a bar on a dark card. */
  track?: string; height?: number
}) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const p = Math.max(0, Math.min(100, Math.round(percent)))
  const [fill] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { fill.setValue(p / 100); return }
    const a = Animated.timing(fill, { toValue: p / 100, duration: motion.fill, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [fill, p, reduce])
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: p }}
      style={{ height, borderRadius: height / 2, backgroundColor: track ?? colors.bgMuted, overflow: 'hidden' }}>
      {/* Scaled from the left edge, so the fill runs on the native thread. */}
      <Animated.View style={{ width: '100%', height: '100%', transformOrigin: 'left', transform: [{ scaleX: fill }] }}>
        {/* Learning progress wears the logo's teal-to-mint; plain counts stay blue. */}
        {tone === 'success'
          ? <Gradient colors={[colors.accentFrom, colors.accentTo]} style={{ width: '100%', height: '100%' }} />
          : <View style={{ width: '100%', height: '100%', backgroundColor: colors.primary }} />}
      </Animated.View>
    </View>
  )
}

const NOTIFICATION_ICONS: Record<string, ComponentProps<typeof Glyph>['name']> = {
  'enrollment': 'school', 'lesson-complete': 'checkmark-circle', 'course-complete': 'ribbon',
  'review-posted': 'star', 'live-class-scheduled': 'calendar', 'achievement': 'trophy',
  'booking-confirmed': 'checkmark-done', 'booking-cancelled': 'close-circle', 'class-reminder': 'alarm',
  'mentor-no-show': 'alert-circle', 'support-ticket-raised': 'help-buoy',
  'instructor-review-requested': 'star-half', 'chat-message': 'chatbubble',
}

/** The glyph for a notification's kind — the same on Home and in the list. */
export function notificationIcon(kind: string): ComponentProps<typeof Glyph>['name'] {
  return NOTIFICATION_ICONS[kind] ?? 'notifications'
}

/* Pages whose blocks come up as they scroll into view, and arrive one after
   another when the page opens or is switched back to. Drop-in for
   ScrollView / FlatList: same props. Reduce Motion turns it all off. */

type OnScroll = ((e: NativeSyntheticEvent<NativeScrollEvent>) => void) | undefined

/** The page's scroll position on the native thread, for its ScrollIn blocks. */
function useScrollY(onPage: OnScroll) {
  const [y] = useState(() => new Animated.Value(0))
  const { height } = useWindowDimensions()
  const listener = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { trackDockScroll(e); onPage?.(e) }, [onPage])
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true, listener }),
    [y, listener],
  )
  const ctx = useMemo(() => ({ y, height }), [y, height])
  return { ctx, onScroll }
}

/** Room for the app's own dock at the end of a page (older iPhones). */
export const dockInset = (dock: number) => (dock ? { contentInset: { bottom: dock }, scrollIndicatorInsets: { bottom: dock } } : null)

/** A ScrollView whose direct children each reveal (sticky headers stay still). */
export const RevealScrollView = forwardRef<ComponentRef<typeof ScrollView>, ScrollViewProps & { children?: ReactNode }>(
  function RevealScrollView({ children, onScroll, stickyHeaderIndices, ...rest }, ref) {
    const { ctx, onScroll: track } = useScrollY(onScroll as OnScroll)
    const dock = useDockSpace()
    const still = new Set(stickyHeaderIndices ?? [])
    /* toArray drops empty slots, so a sticky index counts only real blocks:
       give it the same list it is counted against. */
    const blocks = Children.toArray(children)
    let shown = 0
    return (
      <ScrollYContext.Provider value={ctx}>
        <Animated.ScrollView ref={ref as never} {...dockInset(dock)} {...rest} stickyHeaderIndices={stickyHeaderIndices} onScroll={track} scrollEventThrottle={16}>
          {blocks.map((b, i) => still.has(i) || !isValidElement(b)
            ? b
            : <ScrollIn key={(b.key as string | null) ?? i} index={shown++}>{b}</ScrollIn>)}
        </Animated.ScrollView>
      </ScrollYContext.Provider>
    )
  },
)

/** One FlatList row's cell, revealed as it scrolls in. */
function RevealCell({ children, index, onLayout, style }: {
  children?: ReactNode; index: number; onLayout?: (e: LayoutChangeEvent) => void; style?: StyleProp<ViewStyle>
}) {
  return <ScrollIn index={index} onLayout={onLayout} style={style}>{children}</ScrollIn>
}

/** A FlatList whose rows each reveal. */
export function RevealFlatList<T>(props: FlatListProps<T>) {
  const { ctx, onScroll } = useScrollY(props.onScroll as OnScroll)
  const dock = useDockSpace()
  const List = Animated.FlatList as unknown as React.ComponentType<FlatListProps<T>>
  return (
    <ScrollYContext.Provider value={ctx}>
      <List {...dockInset(dock)} {...props} onScroll={onScroll as never} scrollEventThrottle={16} CellRendererComponent={RevealCell as never} />
    </ScrollYContext.Provider>
  )
}
