import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ActionSheetIOS, ActivityIndicator, Alert, Animated, Easing, FlatList, Keyboard, KeyboardAvoidingView, LayoutAnimation, Modal,
  PanResponder, Platform, Pressable, Text, TextInput, View, useWindowDimensions, type GestureResponderEvent,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { useEventListener } from 'expo'
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video'
import { useAuth } from '@/lib/auth'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import {
  useAddComment, useDeleteComment, useDeleteReel, useReelComments, useReportReel, type Reel, type ReelComment,
} from '@/lib/api/reels'
import { useTheme } from '@/theme'
import { Gradient } from './media'
import { Avatar, Glyph } from './ui'
import { useToast } from './toast'

/* ─────────────────────────────────────────────────────────────
   Reels, as a short-video app shows them.

   ReelItem — one reel on the whole screen. Plays while in view; a tap
   pauses, a double tap likes (a heart and a spray of small hearts where the
   finger was), holding the finger down pauses and clears the screen for a
   clean look.
   The like button fills with a pop, a ring and sparks; counts bounce.
───────────────────────────────────────────────────────────── */

const PINK = '#FF3B5C'
/** Delta's own: the logo's teal dot, and the brand blue. */
export const DELTA = { teal: '#1ED6E0', mint: '#7EF0B5', blue: '#0057B8', deep: '#003D80' }
const DOUBLE_TAP_MS = 260
const SHADOW = { textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } }

/* The player is a native object we steer, not React state. */
const setMuted = (p: VideoPlayer, m: boolean) => { p.muted = m }
const seekTo = (p: VideoPlayer, t: number) => { p.currentTime = t }

type Spark = { id: number; dx: number; dy: number; rot: number; size: number }

export function ReelItem({ reel, height, active, muted, bottomGap, onToggleMute, onLike, onComments, onMore }: {
  reel: Reel; height: number; active: boolean; muted: boolean; bottomGap: number
  onToggleMute: () => void; onLike: (like: boolean) => void; onComments: () => void; onMore: () => void
}) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const player = useVideoPlayer(reel.videoUrl, p => { p.loop = true; p.muted = muted })

  const [paused, setPaused] = useState(false)
  const [held, setHeld] = useState(false)
  const [ready, setReady] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [hearts, setHearts] = useState<{ x: number; y: number; sparks: Spark[]; key: number } | null>(null)

  const [shown] = useState(() => new Animated.Value(0))     // the video, faded in once it can play
  const [chrome] = useState(() => new Animated.Value(1))    // the words and buttons; hidden while held
  const [enter] = useState(() => new Animated.Value(0))     // the words rising in as the reel arrives
  const [burst] = useState(() => new Animated.Value(0))     // the double-tap hearts
  const [pauseSign] = useState(() => new Animated.Value(0))
  const lastTap = useRef(0)
  const single = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seq = useRef(0)

  /* Scrolled away: back to the start, playing and folded, for next time. */
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) {
    setWasActive(active)
    if (!active) { setPaused(false); setExpanded(false) }
  }

  const playing = active && !paused && !held
  useEffect(() => { if (playing) player.play(); else player.pause() }, [playing, player])
  useEffect(() => { if (!active) seekTo(player, 0) }, [active, player])
  useEffect(() => { setMuted(player, muted) }, [muted, player])
  useEffect(() => () => { if (single.current) clearTimeout(single.current) }, [])

  useEventListener(player, 'statusChange', ({ status }) => setReady(status === 'readyToPlay'))

  /* The video fades up once it can play, instead of popping in. */
  useEffect(() => {
    if (!ready) return
    const a = Animated.timing(shown, { toValue: 1, duration: reduce ? 0 : 260, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [ready, reduce, shown])

  /* The author and caption rise in each time this reel becomes the one in view. */
  useEffect(() => {
    if (!active) { enter.setValue(0); return }
    if (reduce) { enter.setValue(1); return }
    const a = Animated.spring(enter, { toValue: 1, speed: 12, bounciness: 6, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [active, enter, reduce])

  /* Holding the finger down clears the screen; letting go brings it back. */
  useEffect(() => {
    const a = Animated.timing(chrome, { toValue: held ? 0 : 1, duration: reduce ? 0 : 180, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [held, chrome, reduce])

  /* The play sign springs in while paused. */
  useEffect(() => {
    const a = reduce
      ? Animated.timing(pauseSign, { toValue: paused ? 1 : 0, duration: 0, useNativeDriver: true })
      : Animated.spring(pauseSign, { toValue: paused ? 1 : 0, speed: 18, bounciness: 10, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [paused, pauseSign, reduce])

  const doubleTapLike = (x: number, y: number) => {
    seq.current += 1
    const n = seq.current
    /* A spray of small hearts: spread from the big one, each a little different. */
    const sparks: Spark[] = Array.from({ length: 6 }, (_, i) => {
      const a = -Math.PI / 2 + (i - 2.5) * 0.42 + (((n * 7 + i * 13) % 10) - 5) * 0.02
      const far = 90 + ((n * 11 + i * 17) % 40)
      return { id: i, dx: Math.cos(a) * far, dy: Math.sin(a) * far - 30, rot: (i % 2 ? 1 : -1) * (12 + i * 4), size: 22 + ((i * 5) % 14) }
    })
    setHearts({ x, y, sparks, key: n })
    if (!reduce) {
      burst.setValue(0)
      Animated.timing(burst, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
    }
    if (!reel.likedByMe) onLike(true)
    haptic.tap()
  }

  const onTap = (e: GestureResponderEvent) => {
    if (held) return
    const { locationX, locationY } = e.nativeEvent
    const now = Date.now()
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0
      if (single.current) { clearTimeout(single.current); single.current = null }
      doubleTapLike(locationX, locationY)
      return
    }
    lastTap.current = now
    single.current = setTimeout(() => { single.current = null; setPaused(p => !p); haptic.select() }, DOUBLE_TAP_MS)
  }

  const fade = { opacity: chrome }
  const rise = {
    opacity: Animated.multiply(chrome, enter),
    transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
  }

  return (
    <View style={{ height, backgroundColor: '#000', overflow: 'hidden' }}>
      {/* Before the first frame: a dark, gently breathing stand-in. */}
      {!ready && <ReelSkeleton bottomGap={bottomGap} />}
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: shown }}>
        <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} />
      </Animated.View>

      {/* The whole picture takes taps: one pauses, two like, a hold clears the screen. */}
      <Pressable onPress={onTap} onLongPress={() => { setHeld(true); haptic.select() }} onPressOut={() => setHeld(false)} delayLongPress={280}
        accessibilityRole="button" accessibilityLabel={paused ? t('reels.paused') : reel.caption || reel.author.name}
        accessibilityHint={t('reels.tapHint')} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />

      {/* Shades so white words read on any video. */}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 420 }, fade]}>
        <Gradient vertical colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.8)']} style={{ flex: 1 }} />
      </Animated.View>

      {/* Paused: a big frosted play sign. */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center',
        opacity: pauseSign, transform: [{ scale: pauseSign.interpolate({ inputRange: [0, 1], outputRange: [1.4, 1] }) }] }}>
        <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: 'rgba(0,0,0,0.38)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)',
          alignItems: 'center', justifyContent: 'center', paddingLeft: 6 }}>
          <Glyph name="play" size={44} color="#fff" />
        </View>
      </Animated.View>

      {/* Double tap: one big heart and a spray of small ones. */}
      {hearts && (
        <View key={hearts.key} pointerEvents="none" style={{ position: 'absolute', left: hearts.x, top: hearts.y }}>
          <Animated.View style={{ position: 'absolute', left: -64, top: -64, width: 128, height: 128, alignItems: 'center', justifyContent: 'center',
            opacity: burst.interpolate({ inputRange: [0, 0.08, 0.7, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { scale: burst.interpolate({ inputRange: [0, 0.18, 0.3, 0.7, 1], outputRange: [0.2, 1.25, 0.95, 1, 1.5] }) },
              { translateY: burst.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 0, -60] }) },
              { rotate: '-10deg' },
            ] }}>
            <Glyph name="heart" size={118} color={PINK} />
          </Animated.View>
          {hearts.sparks.map(s => (
            <Animated.View key={s.id} style={{ position: 'absolute', left: -s.size / 2, top: -s.size / 2,
              opacity: burst.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 0.9, 0] }),
              transform: [
                { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, s.dx] }) },
                { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, s.dy] }) },
                { scale: burst.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.2, 1, 0.7] }) },
                { rotate: `${s.rot}deg` },
              ] }}>
              <Glyph name="heart" size={s.size} color={s.id % 3 === 0 ? DELTA.teal : s.id % 3 === 1 ? PINK : DELTA.mint} />
            </Animated.View>
          ))}
        </View>
      )}

      {/* The actions, down the right. */}
      <Animated.View pointerEvents={held ? 'none' : 'box-none'} style={[{ position: 'absolute', right: 10, bottom: bottomGap + 34, alignItems: 'center', gap: 16 }, fade]}>
        <LikeButton liked={reel.likedByMe} count={reel.likeCount}
          label={`${reel.likedByMe ? t('reels.unlike') : t('reels.like')}, ${t('reels.likes', { count: reel.likeCount })}`}
          onPress={() => { onLike(!reel.likedByMe); haptic.tap() }} />
        <RailButton icon="chatbubble-ellipses" count={reel.commentCount} label={t('reels.commentCount', { count: reel.commentCount })}
          onPress={() => { haptic.select(); onComments() }} />
        <RailButton icon={muted ? 'volume-mute' : 'volume-high'} label={muted ? t('reels.muted') : t('reels.unmuted')}
          onPress={() => { haptic.select(); onToggleMute() }} />
        <RailButton icon="ellipsis-horizontal" label={t('reels.more')} onPress={onMore} />
      </Animated.View>

      {/* Who posted it, and what they said. */}
      <Animated.View pointerEvents={held ? 'none' : 'box-none'} style={[{ position: 'absolute', left: 14, right: 86, bottom: bottomGap + 26, gap: 10 }, rise]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {/* The avatar in a bright ring, as stories wear. */}
          <Gradient colors={[DELTA.mint, DELTA.teal, DELTA.blue]} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
              <Avatar name={reel.author.name} uri={reel.author.avatarUrl} size={36} />
            </View>
          </Gradient>
          <View style={{ flexShrink: 1 }}>
            <Text numberOfLines={1} style={[{ fontFamily: fonts.bold, fontSize: 15, color: '#fff' }, SHADOW]}>{reel.author.name}</Text>
            <Text style={[{ fontFamily: fonts.medium, fontSize: 12, color: 'rgba(255,255,255,0.75)' }, SHADOW]}>
              {reel.mine ? `${t('reels.you')} · ${ago(reel.createdAt)}` : ago(reel.createdAt)}
            </Text>
          </View>
          {reel.status !== 'approved' && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999,
              backgroundColor: reel.status === 'rejected' ? '#DC2626' : '#F59E0B' }}>
              <Glyph name={reel.status === 'rejected' ? 'close-circle' : 'time'} size={12} color="#fff" />
              <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: '#fff' }}>{t(`reels.status.${reel.status}`)}</Text>
            </View>
          )}
        </View>
        {!!reel.caption && (
          <Pressable onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setExpanded(e => !e) }}
            accessibilityRole="button" accessibilityLabel={reel.caption}>
            <Text numberOfLines={expanded ? 10 : 2} style={[{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: '#fff' }, SHADOW]}>{reel.caption}</Text>
            {!expanded && reel.caption.length > 70 && (
              <Text style={[{ fontFamily: fonts.bold, fontSize: 13, color: 'rgba(255,255,255,0.8)', marginTop: 2 }, SHADOW]}>{t('reels.moreText')}</Text>
            )}
          </Pressable>
        )}
      </Animated.View>

    </View>
  )
}

/** The like button: fills red with a pop, a ring and a few sparks. */
function LikeButton({ liked, count, label, onPress }: { liked: boolean; count: number; label: string; onPress: () => void }) {
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(1))
  const [ring] = useState(() => new Animated.Value(0))
  const was = useRef(liked)
  useEffect(() => {
    if (was.current === liked) return
    was.current = liked
    if (!liked || reduce) return
    pop.setValue(0.5)
    ring.setValue(0)
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, speed: 22, bounciness: 18, useNativeDriver: true }),
      Animated.timing(ring, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start()
  }, [liked, reduce, pop, ring])
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: liked }} hitSlop={8}
      style={{ alignItems: 'center', gap: 0 }}>
      <View style={{ width: 50, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        {/* The ring and the sparks of a new like. */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', width: 50, height: 50, borderRadius: 25, borderWidth: 3, borderColor: PINK,
          opacity: ring.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.9, 0] }),
          transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.5] }) }] }} />
        {[0, 1, 2, 3, 4, 5].map(i => {
          const a = (i / 6) * Math.PI * 2
          return (
            <Animated.View key={i} pointerEvents="none" style={{ position: 'absolute', width: 6, height: 6, borderRadius: 3,
              backgroundColor: i % 2 ? DELTA.teal : PINK,
              opacity: ring.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateX: ring.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * 34] }) },
                { translateY: ring.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * 34] }) },
              ] }} />
          )
        })}
        <Animated.View style={{ transform: [{ scale: pop }] }}>
          <Glyph name={liked ? 'heart' : 'heart-outline'} size={34} color={liked ? PINK : '#fff'} />
        </Animated.View>
      </View>
      <Count value={count} />
    </Pressable>
  )
}

/** A round button down the right, with its count under it. */
function RailButton({ icon, count, label, onPress }: {
  icon: 'chatbubble-ellipses' | 'volume-mute' | 'volume-high' | 'ellipsis-horizontal'; count?: number; label: string; onPress: () => void
}) {
  const [s] = useState(() => new Animated.Value(1))
  const press = (to: number) => Animated.spring(s, { toValue: to, speed: 40, bounciness: to === 1 ? 12 : 0, useNativeDriver: true }).start()
  return (
    <Pressable onPress={onPress} onPressIn={() => press(0.82)} onPressOut={() => press(1)}
      accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={{ alignItems: 'center', gap: 0 }}>
      <Animated.View style={{ width: 50, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', transform: [{ scale: s }] }}>
        <Glyph name={icon} size={icon === 'ellipsis-horizontal' ? 26 : 30} color="#fff" />
      </Animated.View>
      {count !== undefined && <Count value={count} />}
    </Pressable>
  )
}

/** A count that bounces when it changes. 1234 reads 1.2K. */
function Count({ value }: { value: number }) {
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [s] = useState(() => new Animated.Value(1))
  const was = useRef(value)
  useEffect(() => {
    if (was.current === value) return
    was.current = value
    if (reduce) return
    s.setValue(1.35)
    Animated.spring(s, { toValue: 1, speed: 20, bounciness: 14, useNativeDriver: true }).start()
  }, [value, reduce, s])
  return (
    <Animated.Text style={[{ fontFamily: fonts.bold, fontSize: 13, color: '#fff', transform: [{ scale: s }] }, SHADOW]}>{compact(value)}</Animated.Text>
  )
}

/** The stand-in while a reel loads: dark, with breathing shapes where its words go. */
export function ReelSkeleton({ bottomGap }: { bottomGap: number }) {
  const reduce = useReduceMotion()
  const [pulse] = useState(() => new Animated.Value(0.35))
  useEffect(() => {
    if (reduce) return
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.7, duration: 800, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.35, duration: 800, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [pulse, reduce])
  const bar = (w: number | `${number}%`, h = 12) => <View style={{ width: w, height: h, borderRadius: h / 2, backgroundColor: 'rgba(255,255,255,0.22)' }} />
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <Gradient vertical colors={['#141821', '#0B0D12']} style={{ flex: 1 }} />
      <Animated.View style={{ position: 'absolute', left: 14, right: 90, bottom: bottomGap + 30, gap: 10, opacity: pulse }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.22)' }} />
          {bar(120, 14)}
        </View>
        {bar('90%')}
        {bar('60%')}
      </Animated.View>
      <Animated.View style={{ position: 'absolute', right: 18, bottom: bottomGap + 44, gap: 26, opacity: pulse }}>
        {[0, 1, 2, 3].map(i => <View key={i} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.22)' }} />)}
      </Animated.View>
    </View>
  )
}

/** "Delta" in a handwritten hand, written in letter by letter each time the
    screen opens, with the logo's teal dot breathing after it. */
export function ScriptTitle({ text, replay }: { text: string; replay: number }) {
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const letters = Array.from(text)
  const [vs] = useState(() => letters.map(() => new Animated.Value(0)))
  const [dot] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { vs.forEach(v => v.setValue(1)); dot.setValue(1); return }
    vs.forEach(v => v.setValue(0))
    dot.setValue(0)
    const write = Animated.stagger(70, vs.map(v => Animated.spring(v, { toValue: 1, speed: 14, bounciness: 10, useNativeDriver: true })))
    const breathe = Animated.loop(Animated.sequence([
      Animated.timing(dot, { toValue: 1.25, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(dot, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    const a = Animated.sequence([write, Animated.spring(dot, { toValue: 1, speed: 16, bounciness: 14, useNativeDriver: true }), breathe])
    a.start()
    return () => a.stop()
  }, [replay, reduce, vs, dot])
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text} style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
      {letters.map((ch, i) => (
        <Animated.Text key={i} style={[{ fontFamily: fonts.script, fontSize: 40, lineHeight: 50, color: '#fff' }, SHADOW, {
          opacity: vs[i], transform: [
            { translateY: vs[i]!.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
            { rotate: vs[i]!.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '0deg'] }) },
            { scale: vs[i]!.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
          ] }]}>{ch}</Animated.Text>
      ))}
      <Animated.View style={{ marginLeft: 4, marginBottom: 12, transform: [{ scale: dot }] }}>
        <Gradient colors={[DELTA.teal, DELTA.mint]} style={{ width: 11, height: 11, borderRadius: 6 }} />
      </Animated.View>
    </View>
  )
}

/** A pill in the middle of the screen for a moment ("Sound off"). */
export function useFlash(): [ReactNode, (icon: 'volume-mute' | 'volume-high', text: string) => void] {
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  const [what, setWhat] = useState<{ icon: 'volume-mute' | 'volume-high'; text: string } | null>(null)
  const flash = (icon: 'volume-mute' | 'volume-high', text: string) => {
    setWhat({ icon, text })
    v.setValue(0)
    Animated.sequence([
      reduce ? Animated.timing(v, { toValue: 1, duration: 0, useNativeDriver: true }) : Animated.spring(v, { toValue: 1, speed: 20, bounciness: 10, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 260, delay: 700, useNativeDriver: true }),
    ]).start()
  }
  const node = what && (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center',
      opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <Glyph name={what.icon} size={20} color="#fff" />
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#fff' }}>{what.text}</Text>
      </View>
    </Animated.View>
  )
  return [node, flash]
}

/** 1234 → 1.2K, as counts read in any feed. */
function compact(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

/** "3m", "5h", "2d" — how long ago, as feeds say it. */
export function ago(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/* ── Comments: a sheet that springs up and drags down ──────── */

const QUICK = ['❤️', '🙌', '🔥', '👏', '😂', '😮', '💯']

export function CommentsSheet({ reelId, count, onClose }: { reelId: string | null; count?: number; onClose: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const reduce = useReduceMotion()
  const { state } = useAuth()
  const me = state.status === 'signedIn' ? state.user : null
  const list = useReelComments(reelId)
  const add = useAddComment(reelId ?? '')
  const del = useDeleteComment(reelId ?? '')
  const [text, setText] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  const items: ReelComment[] = list.data?.pages.flatMap(p => p.items) ?? []

  const sheetH = Math.round(height * 0.72)
  const [y] = useState(() => new Animated.Value(sheetH))

  /* Spring up when a reel's comments are asked for. */
  useEffect(() => {
    if (!reelId) return
    y.setValue(sheetH)
    const a = reduce ? Animated.timing(y, { toValue: 0, duration: 0, useNativeDriver: true })
      : Animated.spring(y, { toValue: 0, speed: 14, bounciness: 4, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [reelId, y, sheetH, reduce])

  /* Slide down, then tell the screen. */
  const [closing, setClosing] = useState(false)
  const close = () => setClosing(true)
  useEffect(() => {
    if (!closing) return
    Keyboard.dismiss()
    const a = Animated.timing(y, { toValue: sheetH, duration: reduce ? 0 : 220, easing: Easing.in(Easing.cubic), useNativeDriver: true })
    a.start(() => { setClosing(false); setText(''); onClose() })
    return () => a.stop()
  }, [closing]) // eslint-disable-line react-hooks/exhaustive-deps -- runs once per close

  /* Drag the top of the sheet down to close it. */
  const [pan] = useState(() => PanResponder.create({
    /* The grab area holds nothing else to press: take the finger at once. */
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_e, g) => y.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_e, g) => {
      if (g.dy > 120 || g.vy > 1) setClosing(true)
      else Animated.spring(y, { toValue: 0, speed: 16, bounciness: 6, useNativeDriver: true }).start()
    },
  }))

  const send = () => {
    const body = text.trim()
    if (!body || add.isPending) return
    add.mutate(body, {
      onSuccess: r => { setText(''); setFresh(r.comment.id); haptic.success() },
      onError: () => haptic.warning(),
    })
  }

  const n = count ?? items.length
  return (
    <Modal visible={!!reelId} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)',
        opacity: y.interpolate({ inputRange: [0, sheetH], outputRange: [1, 0], extrapolate: 'clamp' }) }}>
        <Pressable onPress={close} accessibilityLabel={t('reels.cancel')} style={{ flex: 1 }} />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
        <Animated.View style={{ height: sheetH, backgroundColor: colors.bgSurface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
          transform: [{ translateY: y }], shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, elevation: 16 }}>
          {/* The grab bar and title: drag here to close. */}
          <View {...pan.panHandlers} style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 12 }}>
            <View style={{ width: 42, height: 5, borderRadius: 3, backgroundColor: colors.borderStrong }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
              <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 16, color: colors.textPrimary }}>{t('reels.comments')}</Text>
              {n > 0 && (
                <View style={{ minWidth: 24, paddingHorizontal: 7, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.primary }}>{compact(n)}</Text>
                </View>
              )}
            </View>
          </View>
          <View style={{ height: 1, backgroundColor: colors.border }} />

          <FlatList
            data={items}
            keyExtractor={c => c.id}
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 14, gap: 18, flexGrow: 1 }}
            keyboardShouldPersistTaps="handled"
            onEndReached={() => { if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage() }}
            ListEmptyComponent={list.isLoading
              ? <View style={{ gap: 18 }}>{[0, 1, 2].map(i => <CommentSkeleton key={i} />)}</View>
              : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 40 }}>
                  <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
                    <Glyph name="chatbubbles" size={34} color={colors.primary} />
                  </View>
                  <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.textPrimary }}>{t('reels.noComments')}</Text>
                  <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.textMuted }}>{t('reels.noCommentsBody')}</Text>
                </View>
              )}
            renderItem={({ item: c }) => (
              <CommentRow c={c} isNew={c.id === fresh} onDelete={() => { haptic.select(); del.mutate(c.id) }} deleteLabel={t('reels.deleteComment')} />
            )}
          />

          {/* Quick reactions, then the box. */}
          <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 12), gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 10 }}>
              {QUICK.map(e => (
                <Pressable key={e} onPress={() => { haptic.select(); setText(s => (s ? `${s}${e}` : e)) }} accessibilityRole="button" accessibilityLabel={e} hitSlop={6}
                  style={({ pressed }) => ({ transform: [{ scale: pressed ? 1.3 : 1 }] })}>
                  <Text style={{ fontSize: 24 }}>{e}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12 }}>
              {me && <Avatar name={me.name} uri={me.avatarUrl} size={36} />}
              <TextInput value={text} onChangeText={setText} placeholder={t('reels.addComment')} placeholderTextColor={colors.textMuted}
                maxLength={500} multiline
                style={{ flex: 1, minHeight: 40, maxHeight: 100, fontFamily: fonts.body, fontSize: 15, color: colors.textPrimary,
                  backgroundColor: colors.bgMuted, borderRadius: 20, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10 }} />
              <SendButton ready={!!text.trim()} busy={add.isPending} onPress={send} label={t('reels.send')} />
            </View>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

function SendButton({ ready, busy, onPress, label }: { ready: boolean; busy: boolean; onPress: () => void; label: string }) {
  const { colors } = useTheme()
  const [s] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const a = Animated.spring(s, { toValue: ready ? 1 : 0, speed: 20, bounciness: 12, useNativeDriver: false })
    a.start()
    return () => a.stop()
  }, [ready, s])
  return (
    <Pressable onPress={onPress} disabled={!ready || busy} accessibilityRole="button" accessibilityLabel={label}>
      <Animated.View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
        backgroundColor: s.interpolate({ inputRange: [0, 1], outputRange: [colors.bgMuted, colors.primaryFill] }),
        transform: [{ scale: s.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] }}>
        {busy ? <ActivityIndicator color="#fff" /> : <Glyph name="arrow-up" size={20} color={ready ? '#fff' : colors.textMuted} />}
      </Animated.View>
    </Pressable>
  )
}

function CommentRow({ c, isNew, onDelete, deleteLabel }: { c: ReelComment; isNew: boolean; onDelete: () => void; deleteLabel: string }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  /* A comment just posted slides in and glows blue for a moment. */
  const [v] = useState(() => new Animated.Value(isNew && !reduce ? 0 : 1))
  useEffect(() => {
    if (!isNew || reduce) return
    const a = Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false })
    a.start()
    return () => a.stop()
  }, [isNew, reduce, v])
  return (
    <Animated.View style={{ flexDirection: 'row', gap: 12, borderRadius: 14, marginHorizontal: -8, paddingHorizontal: 8, paddingVertical: 4,
      opacity: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
      transform: [{ translateY: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [-14, 0, 0] }) }],
      backgroundColor: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: ['rgba(0,87,184,0.16)', 'rgba(0,87,184,0.1)', 'rgba(0,87,184,0)'] }) }}>
      <Avatar name={c.author.name} uri={c.author.avatarUrl} size={36} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 13, color: colors.textPrimary }}>{c.author.name}</Text>
          {c.mine && (
            <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.bgMuted }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 10, color: colors.textSecondary }}>{t('reels.you')}</Text>
            </View>
          )}
          <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{ago(c.createdAt)}</Text>
        </View>
        <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textPrimary }}>{c.body}</Text>
      </View>
      {c.mine && (
        <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={deleteLabel} hitSlop={10} style={{ paddingTop: 2 }}>
          <Glyph name="trash-outline" size={17} color={colors.textMuted} />
        </Pressable>
      )}
    </Animated.View>
  )
}

function CommentSkeleton() {
  const { colors } = useTheme()
  return (
    <View style={{ flexDirection: 'row', gap: 12, opacity: 0.7 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.bgMuted }} />
      <View style={{ flex: 1, gap: 8, paddingTop: 4 }}>
        <View style={{ width: 110, height: 11, borderRadius: 6, backgroundColor: colors.bgMuted }} />
        <View style={{ width: '80%', height: 11, borderRadius: 6, backgroundColor: colors.bgMuted }} />
      </View>
    </View>
  )
}

/* ── Your reels: a tile showing the reel's first frame ───────── */

/** A 9:16 tile with the reel's first frame, its status and its likes. */
export function ReelThumb({ reel, onPress }: { reel: Reel; onPress: () => void }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  /* Never plays: the paused player shows the first frame. */
  const player = useVideoPlayer(reel.videoUrl, p => { p.muted = true })
  const [s] = useState(() => new Animated.Value(1))
  const tone = { pending: '#F59E0B', approved: '#10B981', rejected: '#DC2626', removed: '#6B7280' }[reel.status]
  return (
    <Pressable onPress={onPress} onPressIn={() => Animated.spring(s, { toValue: 0.95, speed: 40, bounciness: 0, useNativeDriver: true }).start()}
      onPressOut={() => Animated.spring(s, { toValue: 1, speed: 24, bounciness: 10, useNativeDriver: true }).start()}
      accessibilityRole="button" accessibilityLabel={`${reel.caption || t('reels.title')}, ${t(`reels.status.${reel.status}`)}`} style={{ flex: 1 }}>
      <Animated.View style={{ aspectRatio: 9 / 16, borderRadius: 16, overflow: 'hidden', backgroundColor: '#111', transform: [{ scale: s }] }}>
        <View pointerEvents="none" style={{ flex: 1 }}>
          <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 70 }}>
          <Gradient vertical colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.7)']} style={{ flex: 1 }} />
        </View>
        <View style={{ position: 'absolute', top: 7, left: 7, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, backgroundColor: tone }}>
          <Glyph name={reel.status === 'approved' ? 'checkmark' : reel.status === 'pending' ? 'time' : 'close'} size={10} color="#fff" />
          <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 10, color: '#fff' }}>{t(`reels.statusShort.${reel.status}`)}</Text>
        </View>
        <View style={{ position: 'absolute', left: 8, bottom: 7, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Glyph name="heart" size={12} color="#fff" />
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{compact(reel.likeCount)}</Text>
        </View>
      </Animated.View>
    </Pressable>
  )
}

/** The ⋯ menu of a reel: delete your own, report anyone else's. */
export function useReelActions(onDeleted?: () => void) {
  const { t } = useTranslation()
  const report = useReportReel()
  const del = useDeleteReel()
  const toast = useToast()
  const more = (r: Reel) => {
    haptic.select()
    const doReport = () => report.mutate(r.id, { onSuccess: () => toast(t('reels.reported')) })
    const doDelete = () => Alert.alert(t('reels.delete'), t('reels.deleteAsk'), [
      { text: t('reels.cancel'), style: 'cancel' },
      { text: t('reels.delete'), style: 'destructive', onPress: () => del.mutate(r.id, { onSuccess: () => { toast(t('reels.deleted')); onDeleted?.() } }) },
    ])
    const label = r.mine ? t('reels.delete') : t('reels.report')
    const go = r.mine ? doDelete : doReport
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: [label, t('reels.cancel')], destructiveButtonIndex: 0, cancelButtonIndex: 1 }, i => { if (i === 0) go() })
    } else {
      Alert.alert(t('reels.more'), undefined, [{ text: label, style: 'destructive', onPress: go }, { text: t('reels.cancel'), style: 'cancel' }])
    }
  }
  return { more }
}
