import { useEffect, useState, type ComponentProps } from 'react'
import { Animated, Easing, Pressable, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Buddy } from './buddy'
import { courseIcon } from './emblem'
import { Float } from './fx'
import { Chunky } from './game'
import { Gradient } from './media'
import { Glyph, ProgressBar } from './ui'
import { useReduceMotion } from '@/lib/motion'
import { useTheme, type Accent } from '@/theme'

/* The game map (Your journey, and a course's modules): a land the full width
   of the screen with a road that winds from stop to stop. Drawn from plain
   shapes, so it needs no drawing library and no pictures. */

type Icon = ComponentProps<typeof Glyph>['name']

/** One stop on the road. */
export type MapStop = {
  id: string; title: string
  /** The number on the corner of the button, or none. */
  badge: string | null
  /** done: green with stars. live: the land's colour, with a ring that breathes.
      open: the land's colour. next: amber. quiet: pale. locked: grey. */
  tone: 'done' | 'live' | 'open' | 'next' | 'quiet' | 'locked'
  icon: Icon
  /** A small line under the name. */
  note?: string
  /** A bar under the name, 0 to 100. */
  progress?: number
  /** Words on a flag that bobs over the button. */
  flag?: string
  /** What a screen reader says. */
  label: string
}

/** The bar that floats over the map: Back, the title, and what you pass in. */
export function MapBar({ title, fallback, children }: { title: string; fallback: string; children?: React.ReactNode }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 6, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable onPress={() => { if (router.canGoBack()) router.back(); else router.replace(fallback as never) }} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={10}
        style={[GLASS, { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }]}>
        <Glyph name="chevron-back" size={22} color="#fff" />
      </Pressable>
      <View style={[GLASS, { flexShrink: 1, height: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: 'center' }]}>
        <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 18, color: '#fff' }}>{title}</Text>
      </View>
      <View style={{ flex: 1 }} />
      {children}
    </View>
  )
}
export const GLASS = { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(0,24,66,0.5)' } as const

/* The road winds: how far each stop sits from the middle, as a share of the room there is. */
const WIND = [0, 0.7, 1, 0.7, 0, -0.7, -1, -0.7]
const NODE = 78, STEP = 190

/* Each programme is a land of its own, and the lands run into one another. */
export type Theme = { kind: 'meadow' | 'desert' | 'ice' | 'night'; sky: [string, string]; hill: string; hill2: string; road: string; edge: string; dash: string
  tree: string; leaf: string; trunk: string; rock: string }
export const THEMES: Theme[] = [
  { kind: 'meadow', sky: ['#8FDD9F', '#55C476'], hill: '#6FCF88', hill2: '#A9E8B5', road: '#FBEBC2', edge: '#C9A55C', dash: '#E6CC90', tree: '#228B4A', leaf: '#4DBF72', trunk: '#8A5A33', rock: '#8FA3A0' },
  { kind: 'desert', sky: ['#FBDFA2', '#F0BC62'], hill: '#F3C877', hill2: '#FFEBC0', road: '#FFF7E3', edge: '#C98F3C', dash: '#EFD49C', tree: '#2F8F58', leaf: '#5DBB81', trunk: '#2F8F58', rock: '#C4803F' },
  { kind: 'ice', sky: ['#BFE9FF', '#74C4EE'], hill: '#9AD6F5', hill2: '#E4F6FF', road: '#FFFFFF', edge: '#7FB2D6', dash: '#CBE4F4', tree: '#2F7FB6', leaf: '#F1FAFF', trunk: '#6B5B4B', rock: '#9DBDD3' },
  { kind: 'night', sky: ['#3A2F80', '#1E174F'], hill: '#2D2468', hill2: '#4A3F97', road: '#8D82D6', edge: '#463C90', dash: '#B9B0F0', tree: '#150F3C', leaf: '#2A2166', trunk: '#0F0B2B', rock: '#5A4FA5' },
]

/** One programme's land, the full width of the screen: its signpost, then a
    road that curves from stop to stop to a trophy, over rolling ground with
    scenery on both sides. The road is short straight pieces laid along the
    curve, so it needs no drawing library. */
export function Land({ stops, hue, label, count, theme: th, from, lead, tail, here, chosen, onPick }: {
  stops: MapStop[]; hue: Accent; label: string; count: string; theme: Theme; from?: string; lead: number; tail: number
  here?: string; chosen?: string; onPick: (id: string) => void
}) {
  const { fonts } = useTheme()
  const { width: w } = useWindowDimensions()
  const cx = w / 2, top = lead + 196
  const reach = Math.min(96, cx - NODE / 2 - 56)
  const at = (i: number) => ({ x: cx + (WIND[i % WIND.length] ?? 0) * reach, y: top + i * STEP })
  const n = stops.length, end = at(n)
  const height = end.y + 120 + tail
  const done = stops.filter(l => l.tone === 'done').length
  const night = th.kind === 'night'
  // the road, in pieces: eight to a stretch, bent like an S
  const pieces: { x: number; y: number; len: number; turn: number; done: boolean }[] = []
  for (let i = 0; i < n; i++) {
    const a = at(i), b = at(i + 1), walked = stops[i]!.tone === 'done'
    const on = (t: number) => ({ x: a.x + (b.x - a.x) * (1 - Math.cos(Math.PI * t)) / 2, y: a.y + (b.y - a.y) * t })
    for (let k = 0; k < 8; k++) {
      const p = on(k / 8), q = on((k + 1) / 8)
      pieces.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, len: Math.hypot(q.x - p.x, q.y - p.y), turn: Math.atan2(q.y - p.y, q.x - p.x), done: walked })
    }
  }
  const strip = (p: typeof pieces[number], thick: number, color: string, key: string, drop = 0, short = false) => (
    <View key={key} style={{ position: 'absolute', left: p.x - (short ? thick : (p.len + thick) / 2), top: p.y - thick / 2 + drop, width: short ? thick * 2 : p.len + thick, height: thick,
      borderRadius: thick / 2, backgroundColor: color, transform: [{ rotate: `${p.turn}rad` }] }} />
  )
  return (
    <View style={{ height, overflow: 'hidden' }}>
      <Gradient vertical colors={th.sky} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      {/* the land before this one fades into it */}
      {from && <Gradient vertical colors={[from, th.sky[0]]} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 90 }} />}
      {/* rolling ground: wide soft hills, darker then lighter */}
      {Array.from({ length: n + 2 }, (_, i) => (
        <View key={`h${i}`} pointerEvents="none">
          <View style={{ position: 'absolute', left: i % 2 ? -w * 0.35 : w * 0.3, top: top + (i - 1) * STEP + 30, width: w * 1.05, height: 230, borderRadius: 115, backgroundColor: th.hill, opacity: 0.5 }} />
          <View style={{ position: 'absolute', left: i % 2 ? w * 0.42 : -w * 0.3, top: top + (i - 1) * STEP + 112, width: w * 0.85, height: 130, borderRadius: 65, backgroundColor: th.hill2, opacity: night ? 0.16 : 0.26 }} />
        </View>
      ))}
      {/* little things on the ground */}
      {Array.from({ length: n * 3 }, (_, i) => (
        <View key={`t${i}`} pointerEvents="none" style={{ position: 'absolute', left: ((i * 131 + 37) % (w - 40)) + 16, top: top - 60 + ((i * 89) % 40) + i * (STEP / 3),
          width: i % 3 ? 7 : 12, height: i % 3 ? 7 : 6, borderRadius: 4, backgroundColor: night ? '#FFF3B0' : i % 3 === 1 ? '#fff' : th.tree, opacity: night ? 0.8 : 0.35 }} />
      ))}
      {pieces.map((p, i) => strip(p, 50, 'rgba(0,0,0,0.13)', `s${i}`, 7))}
      {pieces.map((p, i) => strip(p, 50, th.edge, `e${i}`))}
      {pieces.map((p, i) => strip(p, 40, th.road, `r${i}`))}
      {pieces.map((p, i) => (i % 2 ? null : strip(p, 5, p.done ? '#F5B800' : th.dash, `d${i}`, 0, true)))}
      {/* scenery: a large piece on the side the road leaves free, a small one near it, and one across when there is room */}
      {stops.map((l, i) => {
        const p = at(i), free = p.x >= cx ? 'left' : 'right', near = free === 'left' ? 'right' : 'left'
        const middle = Math.abs(p.x - cx) < 20
        return (
          <View key={`c${l.id}`} pointerEvents="none">
            {l.id !== here && <View style={{ position: 'absolute', top: p.y - 78, [free]: 10 + (i % 3) * 8 }}><Scenery theme={th} kind={i % 4} scale={1.2} /></View>}
            <View style={{ position: 'absolute', top: p.y + 44, [free]: 62 + (i % 2) * 22 }}><Scenery theme={th} kind={(i + 2) % 4} scale={0.62} /></View>
            {middle && <View style={{ position: 'absolute', top: p.y - 40, [near]: 6 }}><Scenery theme={th} kind={(i + 1) % 4} scale={0.9} /></View>}
            <View style={{ position: 'absolute', top: p.y + STEP / 2 - 30, [near]: -8 }}><Scenery theme={th} kind={(i + 3) % 4} scale={0.75} /></View>
          </View>
        )
      })}
      {/* clouds drift over the day lands */}
      {!night && Array.from({ length: Math.ceil(n / 2) }, (_, i) => (
        <Float key={`k${i}`} by={7} ms={2600 + i * 300} delay={i * 400} style={{ position: 'absolute', left: i % 2 ? w * 0.62 : w * 0.06, top: top + i * STEP * 2 + 70 }}>
          <View pointerEvents="none" style={{ opacity: 0.75 }}><Puff width={84 - (i % 2) * 20} /></View>
        </Float>
      ))}
      {/* the signpost at the land's gate */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: lead + 34, alignItems: 'center' }}>
        <View style={{ position: 'absolute', top: 40, flexDirection: 'row', gap: 120 }}>
          <View style={{ width: 10, height: 40, borderRadius: 4, backgroundColor: '#8A5A33' }} />
          <View style={{ width: 10, height: 40, borderRadius: 4, backgroundColor: '#8A5A33' }} />
        </View>
        <View style={{ maxWidth: w - 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 8, paddingRight: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#fff',
          borderBottomWidth: 6, borderBottomColor: 'rgba(0,0,0,0.18)', shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 5 }}>
          <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: hue.face, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: hue.lip }}>
            <Glyph name={courseIcon(label)} size={20} color="#fff" />
          </View>
          <Text accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.display, fontSize: 19, color: '#14213D' }}>{label}</Text>
          <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11, backgroundColor: '#EEF2F7' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#475569', fontVariant: ['tabular-nums'] }}>{count}</Text>
          </View>
        </View>
      </View>
      {/* the trophy the road leads to, on its stand */}
      <View pointerEvents="none" style={{ position: 'absolute', left: end.x - 52, top: end.y + 22, width: 104, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.16)' }} />
      <Float by={5} ms={1400} style={{ position: 'absolute', left: end.x - 42, top: end.y - 46 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: done === n ? '#F5B800' : '#C9CED8', borderWidth: 5, borderColor: '#fff',
          borderBottomWidth: 10, borderBottomColor: done === n ? '#B88500' : '#9AA3B2' }}>
          <Glyph name="trophy" size={36} color="#fff" />
        </View>
      </Float>
      {stops.map((l, i) => {
        const p = at(i)
        return <Stop key={l.id} stop={l} hue={hue} x={p.x} y={p.y} side={p.x >= cx ? 'left' : 'right'} guide={l.id === here} selected={l.id === chosen} onPress={() => onPick(l.id)} />
      })}
    </View>
  )
}

function Puff({ width }: { width: number }) {
  const h = width * 0.36, c = '#fff'
  return (
    <View style={{ width, height: h * 1.5 }}>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h, borderRadius: h / 2, backgroundColor: c }} />
      <View style={{ position: 'absolute', left: width * 0.18, bottom: h * 0.3, width: h * 1.1, height: h * 1.1, borderRadius: h, backgroundColor: c }} />
      <View style={{ position: 'absolute', left: width * 0.5, bottom: h * 0.35, width: h * 0.8, height: h * 0.8, borderRadius: h, backgroundColor: c }} />
    </View>
  )
}

/** A piece of scenery in the land's own colours, with its shadow on the
    ground: 0 a tree (or cactus), 1 a pine, 2 rocks, 3 water (or a crystal). */
function Scenery({ theme: th, kind, scale = 1 }: { theme: Theme; kind: number; scale?: number }) {
  const shadow = (wide: number) => <View style={{ position: 'absolute', bottom: -5, alignSelf: 'center', width: wide, height: 14, borderRadius: 7, backgroundColor: 'rgba(0,0,0,0.14)' }} />
  if (th.kind === 'desert' && kind === 3) kind = 2 // the desert has rocks, not water
  let body
  if (kind === 3) body = th.kind === 'night' ? ( // a crystal
    <View style={{ width: 70, height: 70, alignItems: 'center', justifyContent: 'flex-end' }}>
      {shadow(50)}
      <View style={{ position: 'absolute', bottom: 6, left: 14, width: 22, height: 22, borderRadius: 4, backgroundColor: '#5EE6F0', transform: [{ rotate: '45deg' }, { scaleY: 1.5 }] }} />
      <View style={{ position: 'absolute', bottom: 12, left: 30, width: 28, height: 28, borderRadius: 5, backgroundColor: '#9AF3F9', transform: [{ rotate: '45deg' }, { scaleY: 1.6 }] }} />
    </View>
  ) : ( // a pond
    <View style={{ width: 96, height: 56, justifyContent: 'center' }}>
      <View style={{ width: 96, height: 50, borderRadius: 26, backgroundColor: th.kind === 'ice' ? '#DDF3FF' : '#3FA9E0', borderWidth: 4, borderColor: th.kind === 'ice' ? '#fff' : '#8AD3F7' }} />
      <View style={{ position: 'absolute', left: 18, top: 16, width: 30, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)' }} />
      <View style={{ position: 'absolute', left: 44, top: 30, width: 20, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.45)' }} />
    </View>
  )
  else if (kind === 2) body = (
    <View style={{ width: 74, height: 56, justifyContent: 'flex-end' }}>
      {shadow(66)}
      <View style={{ position: 'absolute', left: 4, bottom: 0, width: 48, height: 38, borderRadius: 18, backgroundColor: th.rock }} />
      <View style={{ position: 'absolute', left: 36, bottom: 0, width: 34, height: 25, borderRadius: 12, backgroundColor: th.rock, opacity: 0.85 }} />
      <View style={{ position: 'absolute', left: 12, bottom: 23, width: 18, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.35)' }} />
    </View>
  )
  else if (th.kind === 'desert') body = ( // a cactus
    <View style={{ width: 64, height: 90, alignItems: 'center', justifyContent: 'flex-end' }}>
      {shadow(44)}
      <View style={{ position: 'absolute', left: 6, bottom: 30, width: 16, height: 30, borderRadius: 8, backgroundColor: th.tree }} />
      <View style={{ position: 'absolute', right: 6, bottom: 40, width: 16, height: 28, borderRadius: 8, backgroundColor: th.tree }} />
      <View style={{ position: 'absolute', left: 6, bottom: 30, width: 30, height: 12, borderRadius: 6, backgroundColor: th.tree }} />
      <View style={{ position: 'absolute', right: 6, bottom: 40, width: 30, height: 12, borderRadius: 6, backgroundColor: th.tree }} />
      <View style={{ width: 24, height: 84, borderRadius: 12, backgroundColor: th.leaf }} />
      <View style={{ position: 'absolute', top: 2, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF8FB1' }} />
    </View>
  )
  else if (th.kind === 'ice' || th.kind === 'night' || kind === 1) body = ( // a pine
    <View style={{ width: 70, height: 100, alignItems: 'center', justifyContent: 'flex-end' }}>
      {shadow(48)}
      <View style={{ width: 12, height: 20, borderRadius: 3, backgroundColor: th.trunk }} />
      {[[62, 44, 14, th.tree], [50, 38, 38, th.tree], [36, 32, 60, th.tree]].map(([base, tall, up, c]) => (
        <View key={up as number} style={{ position: 'absolute', bottom: up as number, width: 0, height: 0, borderLeftWidth: (base as number) / 2, borderRightWidth: (base as number) / 2, borderBottomWidth: tall as number,
          borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: c as string }} />
      ))}
      {th.kind === 'ice' && [[30, 12, 58], [22, 10, 82]].map(([wd, ht, up]) => (
        <View key={up} style={{ position: 'absolute', bottom: up, width: wd, height: ht, borderRadius: 6, backgroundColor: th.leaf }} />
      ))}
    </View>
  )
  else body = ( // a round tree with flowers at its foot
    <View style={{ width: 80, height: 100, alignItems: 'center', justifyContent: 'flex-end' }}>
      {shadow(56)}
      <View style={{ width: 13, height: 30, borderRadius: 4, backgroundColor: th.trunk }} />
      <View style={{ position: 'absolute', bottom: 22, width: 68, height: 62, borderRadius: 32, backgroundColor: th.tree }} />
      <View style={{ position: 'absolute', bottom: 50, left: 4, width: 40, height: 40, borderRadius: 20, backgroundColor: th.tree }} />
      <View style={{ position: 'absolute', bottom: 52, left: 16, width: 30, height: 22, borderRadius: 12, backgroundColor: th.leaf }} />
      <View style={{ position: 'absolute', bottom: 34, right: 12, width: 16, height: 12, borderRadius: 7, backgroundColor: th.leaf, opacity: 0.7 }} />
      <View style={{ position: 'absolute', bottom: 0, left: 4, width: 9, height: 9, borderRadius: 5, backgroundColor: '#FF8FB1' }} />
      <View style={{ position: 'absolute', bottom: 4, right: 2, width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFE066' }} />
    </View>
  )
  return <View style={{ transform: [{ scale }] }}>{body}</View>
}

/** One stop on the road: a big round button with the level's name on a tag
    under it. The level under way has a bobbing flag and a ring that breathes,
    and Dee stands beside the one to play next. */
function Stop({ stop: l, hue, x, y, side, guide, selected, onPress }: {
  stop: MapStop; hue: Accent; x: number; y: number; side: 'left' | 'right'; guide: boolean; selected: boolean; onPress: () => void
}) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [ring] = useState(() => new Animated.Value(0))
  const live = l.tone === 'live'
  useEffect(() => {
    if (!live || reduce) { ring.setValue(0); return }
    const a = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1700, easing: Easing.out(Easing.cubic), useNativeDriver: true }))
    a.start()
    return () => a.stop()
  }, [live, reduce, ring])
  const [face, lip] = l.tone === 'done' ? ['#10B981', '#047857'] : l.tone === 'live' || l.tone === 'open' ? [hue.face, hue.lip]
    : l.tone === 'next' ? ['#F59E0B', '#B45309'] : l.tone === 'quiet' ? ['#EEF1F6', '#B7C0CE'] : ['#D5DAE3', '#9AA3B2']
  const dim = l.tone === 'locked' || l.tone === 'quiet'
  const W = 190, H = NODE + 14
  return (
    <View style={{ position: 'absolute', left: x - W / 2, top: y - H / 2, width: W, alignItems: 'center' }}>
      {guide && (
        <View style={{ position: 'absolute', top: -26, [side === 'left' ? 'right' : 'left']: W / 2 + NODE / 2 + 4 }}>
          <Buddy size={98} label={t('studio.dee')} />
        </View>
      )}
      {!!l.flag && (
        <Float by={5} ms={900} style={{ position: 'absolute', top: -40, zIndex: 2, alignItems: 'center' }}>
          <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: '#fff', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.14)' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12.5, letterSpacing: 0.6, color: lip }}>{l.flag.toUpperCase()}</Text>
          </View>
          <View style={{ width: 12, height: 12, marginTop: -8, borderRadius: 2, backgroundColor: '#fff', transform: [{ rotate: '45deg' }] }} />
        </Float>
      )}
      <View style={{ width: NODE + 22, height: H, alignItems: 'center', justifyContent: 'center' }}>
        {live && !reduce && (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', width: NODE + 6, height: NODE, borderRadius: NODE / 2, backgroundColor: '#fff',
            opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }] }} />
        )}
        <View pointerEvents="none" style={{ position: 'absolute', bottom: -6, width: NODE + 10, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.17)' }} />
        {l.tone === 'done' && (
          <View pointerEvents="none" style={{ position: 'absolute', top: -24, flexDirection: 'row', alignItems: 'flex-end', gap: 1 }}>
            {[18, 24, 18].map((size, k) => <View key={k} style={{ marginBottom: k === 1 ? 5 : 0 }}><Glyph name="star" size={size} color="#F5B800" /></View>)}
          </View>
        )}
        {/* the plate the button stands on; gold round the chosen one */}
        <View pointerEvents="none" style={{ position: 'absolute', width: NODE + 18, height: NODE + 10, borderRadius: (NODE + 18) / 2, backgroundColor: selected ? '#F5B800' : '#fff', opacity: selected ? 1 : 0.9 }} />
        <Chunky face={face} lip={lip} radius={NODE / 2} onPress={onPress}
          accessibilityLabel={l.label}
          style={{ width: NODE, height: NODE - 12, alignItems: 'center', justifyContent: 'center' }}>
          <View pointerEvents="none" style={{ position: 'absolute', top: 7, left: 14, width: 30, height: 13, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.28)', transform: [{ rotate: '-18deg' }] }} />
          <Glyph name={l.icon} size={32} color={dim ? '#7B8494' : '#fff'} />
        </Chunky>
        {l.badge !== null && <View pointerEvents="none" style={{ position: 'absolute', right: 2, top: 0, minWidth: 26, height: 26, paddingHorizontal: 6, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
          backgroundColor: '#fff', borderWidth: 2, borderColor: lip }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12.5, color: lip, fontVariant: ['tabular-nums'] }}>{l.badge}</Text>
        </View>}
      </View>
      {/* the name, on a tag */}
      <View style={{ maxWidth: W - 8, alignItems: 'center', gap: 5, marginTop: 2, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: '#fff',
        borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.14)' }}>
        <Text numberOfLines={2} style={{ textAlign: 'center', fontFamily: fonts.bold, fontSize: 12.5, lineHeight: 16, color: dim ? '#6B7280' : '#1F2937' }}>{l.title}</Text>
        {!!l.note && <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 11, color: '#6B7280' }}>{l.note}</Text>}
        {l.progress !== undefined && <View style={{ width: 84 }}><ProgressBar percent={l.progress} height={7} /></View>}
      </View>
    </View>
  )
}

