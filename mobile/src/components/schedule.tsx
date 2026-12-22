import { useContext, useMemo, useState, type ReactNode } from 'react'
import {
  Modal, Pressable, RefreshControl, ScrollView, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle,
} from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import {
  displayStatus, effCourseId, effCourseTitle, effProgram, filterGroups, getSlotStatus, groupByDay, moduleFacets, programName, seatsLeft, showFacet,
  type ClassGroup, type CourseNode, type DayBucket, type JourneyLevel, type LiveClass, type ModuleNode,
  type MyBooking, type SessionMode, type SlotStatus,
} from '@shared'
import { useAuth } from '@/lib/auth'
import { useCatalog } from '@/lib/catalog'
import { useNow } from '@/hooks/useNow'
import { Gradient } from './media'
import { Avatar, Glyph, RevealScrollView, tabSwipeHold } from './ui'
import { ClassAction, StatusPill, fmtTime } from './classes'
import { Empty } from './states'
import { haptic } from '@/lib/haptics'
import { Chunky } from './game'
import { AccentContext, useTheme } from '@/theme'
import { Emblem, courseHue, courseIcon } from './emblem'
export { Emblem, courseHue, courseIcon } from './emblem'

/* ─────────────────────────────────────────────────────────────
   The Class Schedule, as the website draws it (client class-bookings/
   Hierarchy.tsx): courses → modules → the module's dated sessions, with the
   day strip and the Language / Instructor / Mode filter. The rules are the
   shared ones (buildCatalog, moduleFacets, filterGroups, groupByDay,
   getSlotStatus), so the app and the site always offer the same seats.
───────────────────────────────────────────────────────────── */

/* ── Module art: the website's moduleSkin, so a module wears the same colour
      in both places. FNV-1a over id·title; the hue ring starts per course. ── */

function hash(seed: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/* Six stops with Delta's 212 in the set (website HUES). */
const HUES: [number, number][] = [[196, 62], [204, 74], [212, 88], [220, 74], [228, 62], [188, 56]]

export interface Skin { from: string; to: string; tint: string; variant: number; tilt: number; ax: number }

export function skinOf(id: string, title: string, position: number | null, courseTitle: string): Skin {
  const h = hash(`${id}·${title.trim().toLowerCase()}`)
  const ring = hash(courseTitle || 'delta')
  const bit = (shift: number, n: number) => ((h >>> shift) & 0x1f) % n
  const pos = position ?? 0
  const [hue, sat] = HUES[(ring + pos * 5) % HUES.length]!
  return {
    from: `hsl(${hue}, ${sat}%, 30%)`,
    to: `hsl(${(hue + 18) % 360}, ${sat + 4}%, 18%)`,
    tint: `hsl(${hue}, 92%, 76%)`,
    variant: (bit(5, 4) + pos) % 4,
    tilt: -16 + bit(10, 5) * 8,
    ax: 0.29 + bit(15, 5) * 0.14,
  }
}

/** A delta — the one shape the banners are drawn with. `size` is its side. */
function Delta({ x, y, size, color, opacity, rotate }: { x: number; y: number; size: number; color: string; opacity: number; rotate: number }) {
  const h = size * 0.866
  return (
    <View style={{
      position: 'absolute', left: x - size / 2, top: y - h / 2, width: 0, height: 0, opacity,
      borderLeftWidth: size / 2, borderRightWidth: size / 2, borderBottomWidth: h,
      borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
      transform: [{ rotate: `${rotate}deg` }],
    }} />
  )
}

/** The gradient wash and its geometry; children sit on top. */
export function ModuleArt({ skin, style, children, muted }: { skin: Skin; style?: StyleProp<ViewStyle>; children?: ReactNode; muted?: boolean }) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null)
  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout
    if (!box || box.w !== w || box.h !== h) setBox({ w, h })
  }
  const { variant, tilt, tint } = skin
  const art = box && (() => {
    const { w, h } = box
    const ax = w * skin.ax, u = Math.max(w, h * 1.6)
    switch (variant) {
      case 0: return [1, 0.7, 0.45, 0.24].map((sc, i) => (
        <Delta key={i} x={ax} y={h * 0.55} size={u * 0.62 * sc} color={tint} opacity={0.07 + i * 0.03} rotate={tilt} />
      ))
      case 1: return [0, 1, 2, 3, 4].map(i => (
        <Delta key={i} x={ax - u * 0.25 + i * u * 0.15} y={h * (0.15 + i * 0.18)} size={u * 0.16} color={tint} opacity={0.08 + i * 0.05} rotate={tilt + i * 12} />
      ))
      case 2: {
        const step = Math.max(26, u * 0.14), out: ReactNode[] = []
        for (let r = 0; r * step < h + step; r++) for (let c = 0; c * step < w + step; c++) {
          out.push(<Delta key={`${r}-${c}`} x={c * step + (r % 2) * step / 2} y={r * step} size={step * 0.55} color={tint} opacity={0.16} rotate={tilt} />)
        }
        return out
      }
      default: return [
        <Delta key="a" x={ax} y={h * 0.48} size={u * 0.66} color={tint} opacity={0.11} rotate={tilt} />,
        <Delta key="b" x={ax - u * 0.22} y={h * 0.75} size={u * 0.3} color={tint} opacity={0.16} rotate={tilt + 180} />,
      ]
    }
  })()
  return (
    <View onLayout={onLayout} style={[{ overflow: 'hidden' }, style, muted && { opacity: 0.55 }]}>
      <Gradient colors={muted ? ['#4B5563', '#1F2937'] : [skin.from, skin.to]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {box && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          {/* one light source, on every card */}
          <View style={{ position: 'absolute', left: box.w * skin.ax - box.h * 0.7, top: -box.h * 0.35, width: box.h * 1.4, height: box.h * 1.4,
            borderRadius: box.h * 0.7, backgroundColor: tint, opacity: 0.12 }} />
          {art}
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: tint, opacity: 0.35 }} />
        </View>
      )}
      {children}
    </View>
  )
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** "Today, 5:30 PM" / "Tomorrow, 6:30 PM" / "Sat 24 Oct, 4:30 PM". */
function whenLabel(ms: number, t: (k: string) => string): string {
  const d = new Date(ms), today = new Date(), tomorrow = new Date()
  tomorrow.setDate(today.getDate() + 1)
  const time = fmtTime(d.toISOString())
  const day = d.toDateString() === today.toDateString() ? t('schedule.today')
    : d.toDateString() === tomorrow.toDateString() ? t('schedule.tomorrow')
    : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day}, ${time}`
}

/* ── Level 1: a course ──────────────────────────────────────────── */

export function CourseCard({ node, journey, onPress }: { node: CourseNode; journey?: JourneyLevel; onPress: () => void }) {
  const { t } = useTranslation()
  const { fonts, radius } = useTheme()
  const empty = node.sessionCount === 0
  /* The journey knows how many of ALL the course's modules are open; the
     catalogue only knows the modules that have classes. */
  const open = journey?.modulesTotal ? journey.modulesOpen : node.modules.filter(m => !m.blocked).length
  const total = journey?.modulesTotal ? journey.modulesTotal : node.modules.length

  const now = useNow()
  const { next, week } = useMemo(() => {
    const weekEnd = now + 7 * 86_400_000
    let next: number | null = null, week = 0
    for (const m of node.modules) for (const g of m.groups) for (const lc of g.slots) {
      const at = new Date(lc.scheduledStart).getTime()
      if (!Number.isFinite(at) || at < now - 2 * 3_600_000) continue
      if (at <= weekEnd) week++
      if (!m.blocked && (next === null || at < next)) next = at
    }
    return { next, week }
  }, [node.modules, now])
  const nextLabel = next === null ? null : whenLabel(next, t)
  const programme = node.program ? programName(node.program) : null

  const pills: { icon: 'layers' | 'calendar' | 'time'; text: string }[] = [
    { icon: 'layers', text: t('schedule.modulesPill', { open, total }) },
    ...(!empty ? [{ icon: 'calendar' as const, text: t('schedule.thisWeek', { count: week }) }] : []),
    ...(nextLabel ? [{ icon: 'time' as const, text: nextLabel }] : []),
  ]
  const hue = courseHue(node.id || node.title, empty)
  const icon = courseIcon(`${node.title} ${node.program ?? ''}`)

  /* A course as a bright card with a drawn emblem: no photo, so every course
     looks finished, whatever pictures it has. Its colour is its own, the same
     every time. The whole card is the button. */
  return (
    <Chunky onPress={onPress} face={hue.face} lip={hue.lip} radius={radius.xl}
      accessibilityLabel={[node.title, `${open} / ${total} ${t('schedule.modulesOpen')}`, nextLabel && t('schedule.nextClass', { when: nextLabel })].filter(Boolean).join(', ')}
      style={{ overflow: 'hidden', padding: 18, gap: 14 }}>
      <Emblem icon={icon} color={hue.face} />

      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', paddingRight: 110 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: 'rgba(255,255,255,0.22)' }}>
          {!empty && week > 0 && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#8ED0A8' }} />}
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>
            {empty ? t('schedule.noSessions') : week ? t('schedule.liveThisWeek') : t('schedule.sessionCount', { count: node.sessionCount })}
          </Text>
        </View>
        {journey ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#FCD34D' }}>
            <Glyph name="trophy" size={12} color="#7C2D12" />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#7C2D12' }}>{t('schedule.level', { n: journey.level })}</Text>
          </View>
        ) : null}
      </View>

      <View style={{ gap: 3, paddingRight: 110 }}>
        {!!programme && <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: 'rgba(255,255,255,0.8)' }}>{programme.toUpperCase()}</Text>}
        <Text numberOfLines={3} style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: '#fff' }}>{node.title}</Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {pills.map(p => (
          <View key={p.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' }}>
            <Glyph name={p.icon} size={13} color="#fff" />
            <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: '#fff' }}>{p.text}</Text>
          </View>
        ))}
      </View>

      {/* Drawn as a chunky white button (the whole card is what is pressed). */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: radius.lg, paddingVertical: 13,
        backgroundColor: '#fff', borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, letterSpacing: 0.6, color: hue.face }}>
          {(empty ? t('schedule.nothingScheduled') : t('schedule.viewClasses')).toUpperCase()}
        </Text>
        {!empty && <Glyph name="arrow-forward" size={17} color={hue.face} />}
      </View>
    </Chunky>
  )
}

/* ── Level 2: a module ──────────────────────────────────────────── */

export function ModuleCard({ node, position, courseKey, onPress }: { node: ModuleNode; position: number | null; courseTitle: string; courseKey: string; onPress: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const locked = node.blocked
  const empty = node.sessionCount === 0
  const hue = courseHue(courseKey, locked)
  return (
    <Chunky onPress={onPress} face={colors.bgSurface} lip={colors.border} radius={radius.lg}
      accessibilityLabel={`${node.title}, ${t('schedule.sessionCount', { count: node.sessionCount })}${locked ? `, ${t('schedule.locked')}` : ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 }}>
      {/* The module's number on a round medal, standing on its own lip. */}
      <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: hue.face, alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 5, borderBottomColor: hue.lip }}>
        {locked ? <Glyph name="lock-closed" size={24} color="#fff" />
          : position !== null ? (
            <>
              <Text style={{ fontFamily: fonts.bold, fontSize: 9, letterSpacing: 1, color: 'rgba(255,255,255,0.85)' }}>{t('schedule.moduleShort')}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 25, color: '#fff' }}>{pad2(position)}</Text>
            </>
          ) : <Glyph name="calendar" size={24} color="#fff" />}
      </View>

      <View style={{ flex: 1, gap: 7 }}>
        <Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 17, lineHeight: 22, color: colors.textPrimary }}>{node.title}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {locked && <Pill icon="lock-closed" text={t('schedule.locked')} tint={colors.warningInk} />}
          <Pill icon="calendar" text={empty ? t('schedule.nothingScheduled') : t('schedule.sessionCount', { count: node.sessionCount })} tint={hue.face} />
          {node.languages.length > 0 && <Pill icon="globe" text={node.languages.join(', ')} tint={hue.face} />}
        </View>
      </View>

      <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
        backgroundColor: locked || empty ? colors.bgMuted : hue.face, borderBottomWidth: 4, borderBottomColor: locked || empty ? colors.border : hue.lip }}>
        <Glyph name={locked ? 'lock-closed' : 'arrow-forward'} size={18} color={locked || empty ? colors.textMuted : '#fff'} />
      </View>
    </Chunky>
  )
}

/** A small fact on a soft tile: an icon in the course colour and its words. */
function Pill({ icon, text, tint }: { icon: 'calendar' | 'globe' | 'lock-closed'; text: string; tint: string }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.bgMuted }}>
      <Glyph name={icon} size={12} color={tint} />
      <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textSecondary }}>{text}</Text>
    </View>
  )
}


/* ── Level 3: the module's header ───────────────────────────────── */

export function ModuleHero({ node, position, courseTitle, courseKey }: { node: ModuleNode; position: number | null; courseTitle: string; courseKey: string }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const hue = courseHue(courseKey, node.blocked)
  const now = useNow()
  const soonest = useMemo(() => {
    let best: LiveClass | undefined
    for (const g of node.groups) for (const lc of g.slots) {
      if (!isAheadAt(lc, now)) continue
      if (!best || lc.scheduledStart < best.scheduledStart) best = lc
    }
    return best
  }, [node.groups, now])

  return (
    <View style={{ borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.bgSurface, borderBottomWidth: 6, borderBottomColor: colors.border }}>
      <View style={{ backgroundColor: hue.face, borderBottomWidth: 5, borderBottomColor: hue.lip, padding: 18, minHeight: 150, justifyContent: 'flex-end', overflow: 'hidden' }}>
        <Emblem icon={courseIcon(courseTitle)} color={hue.face} />
        {node.blocked && (
          <View style={{ position: 'absolute', left: 16, top: 16, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999,
            paddingHorizontal: 10, paddingVertical: 5, backgroundColor: 'rgba(0,0,0,0.25)' }}>
            <Glyph name="lock-closed" size={11} color="#fff" />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{t('schedule.locked')}</Text>
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 100 }}>
          <View style={{ width: 66, height: 66, borderRadius: 33, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
            borderBottomWidth: 5, borderBottomColor: 'rgba(0,0,0,0.16)' }}>
            {position !== null ? (
              <>
                <Text style={{ fontFamily: fonts.bold, fontSize: 9, letterSpacing: 1, color: hue.face }}>{t('schedule.moduleShort')}</Text>
                <Text style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 28, color: hue.face }}>{pad2(position)}</Text>
              </>
            ) : <Glyph name="calendar" size={28} color={hue.face} />}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: 'rgba(255,255,255,0.8)' }}>{courseTitle.toUpperCase()}</Text>
            <Text numberOfLines={2} style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: '#fff' }}>{node.title}</Text>
          </View>
        </View>
      </View>

      <View style={{ padding: 14, gap: 12 }}>
        {!!node.description && <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{node.description}</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Stat tint={hue.face} icon="calendar" value={String(node.sessionCount)} label={t('schedule.statSessions', { count: node.sessionCount })} />
          <Stat tint={hue.face} icon="globe" value={String(node.languages.length)} label={t('schedule.statLanguages', { count: node.languages.length })} />
          <Stat tint={hue.face} icon="layers" value={String(node.groups.length)} label={t('schedule.statSlots', { count: node.groups.length })} />
          <Stat tint={hue.face} icon="time"
            value={soonest ? new Date(soonest.scheduledStart).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}
            label={soonest ? t('schedule.statNext', { time: fmtTime(soonest.scheduledStart) }) : t('schedule.nothingAhead')} />
        </View>
        {node.blocked && (
          <View style={{ flexDirection: 'row', gap: 8, borderRadius: radius.md, padding: 12, backgroundColor: colors.bgMuted }}>
            <Glyph name="lock-closed-outline" size={14} color={colors.textMuted} />
            <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.textSecondary }}>{t('schedule.blockedLong')}</Text>
          </View>
        )}
      </View>
    </View>
  )
}

function Stat({ icon, value, label, tint }: { icon: 'calendar' | 'globe' | 'layers' | 'time'; value: string; label: string; tint: string }) {
  const { colors, fonts, radius } = useTheme()
  return (
    <View style={{ flexBasis: '46%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md,
      backgroundColor: colors.bgMuted, borderBottomWidth: 3, borderBottomColor: colors.border }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${tint}1F` }}>
        <Glyph name={icon} size={18} color={tint} />
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 18, color: colors.heading }}>{value}</Text>
        <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 11, color: colors.textSecondary }}>{label}</Text>
      </View>
    </View>
  )
}

/* ── Level 3: the dated sessions ────────────────────────────────── */

/** Running at this moment: started, not over, not cancelled. */
const runningAt = (lc: LiveClass, now: number) => {
  const s = new Date(lc.scheduledStart).getTime()
  return lc.status !== 'cancelled' && s <= now && now < s + (lc.durationMins || 60) * 60_000
}

/** Still ahead on the screen's own clock: not cancelled, not yet over. */
const isAheadAt = (lc: LiveClass, now: number) =>
  lc.status !== 'cancelled' && now < new Date(lc.scheduledStart).getTime() + (lc.durationMins || 60) * 60_000

interface Picks { key?: string; language: string | null; tutorId: string | null; mode: SessionMode | null; program: string | null; day: string }
const NO_PICKS = { language: null, tutorId: null, mode: null, program: null, day: 'all' } as const

interface Dated { lc: LiveClass; group: ClassGroup; booking?: MyBooking; status: SlotStatus; heldTwin?: LiveClass }

/**
 * The website's module sheet: a section head, a sticky day strip with a
 * Filter button (Language, Instructor, Mode in a bottom sheet), then every
 * session still ahead, banded by the student's own calendar day. The weekly
 * series survives as the one-seat-per-series rule (hasOther), not as a card.
 */
export function SessionsBoard({ groups, bookingMap, blocked = false, header, fullTop = false, refreshing, onRefresh, resetKey }: {
  /** The header runs up behind the status bar (a tab's first page). */
  fullTop?: boolean
  groups: ClassGroup[]
  bookingMap: Map<string, MyBooking>
  /** The whole module is barred for this student (drawn locked). */
  blocked?: boolean
  header?: ReactNode
  refreshing: boolean
  onRefresh: () => void
  /** Filters start over when this changes (another module). */
  resetKey?: string
}) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const { state } = useAuth()
  const pendingReg = state.status === 'signedIn' && state.user.enrollmentStatus === 'pending'

  /* The picks belong to one module (resetKey): walking to another starts
     over, so a Hindi pick never empties an English-only module. */
  const [picks, setPicks] = useState<Picks>({ key: resetKey, ...NO_PICKS })
  const cur = picks.key === resetKey ? picks : { key: resetKey, ...NO_PICKS }
  const pick = (p: Partial<Picks>) => setPicks({ ...cur, ...p })
  const clear = () => pick({ language: null, tutorId: null, mode: null, program: null })
  const [sheet, setSheet] = useState(false)

  const now = useNow(useMemo(() => groups.flatMap(g => g.slots), [groups]))
  /* Derived on the minute: nothing below changes faster than that. */
  const nowMin = Math.floor(now / 60_000)

  /* The time cut runs before the facets, so a filter never offers a value
     that comes back empty. */
  const live = useMemo(() => groups.filter(g => g.slots.some(lc => isAheadAt(lc, nowMin * 60_000))), [groups, nowMin])
  const facets = useMemo(() => moduleFacets(live), [live])
  const showLang = showFacet(facets.languages)
  const showTutor = showFacet(facets.instructors)
  const showMode = showFacet(facets.modes)
  /* Programme (Forex, Digital Marketing…) — the website's programme filter;
     offered only when the board spans more than one. */
  const programmes = useMemo(() => [...new Set(live.map(g => effProgram(g.slots[0]!)).filter((p): p is string => !!p))].sort(), [live])
  const showProg = programmes.length > 1

  /* A pick that is no longer offered stops filtering from off-screen. */
  const language = showLang && cur.language && facets.languages.includes(cur.language) ? cur.language : null
  const tutorId = showTutor && cur.tutorId && facets.instructors.some(i => i.id === cur.tutorId) ? cur.tutorId : null
  const mode = showMode && cur.mode && facets.modes.includes(cur.mode) ? cur.mode : null
  const program = showProg && cur.program && programmes.includes(cur.program) ? cur.program : null

  const filtered = useMemo(
    () => filterGroups(program ? live.filter(g => effProgram(g.slots[0]!) === program) : live, language, tutorId, mode),
    [live, program, language, tutorId, mode],
  )

  const { buckets, rows } = useMemo(() => {
    const at = nowMin * 60_000
    const byId = new Map<string, Dated>()
    const ahead: LiveClass[] = []
    /* One seat per hybrid class, as the server rules (bookings.routes): the
       twin can sit in another group when its title differs, so it is found
       by its pair id across everything on the board, not inside the group. */
    const heldByPair = new Map<string, LiveClass>()
    for (const g of groups) for (const lc of g.slots) {
      if (lc.hybridPairId && bookingMap.get(lc.id)?.status === 'booked') heldByPair.set(lc.hybridPairId, lc)
    }
    for (const g of filtered) {
      const heldId = g.bookedSlot?.id
      for (const lc of g.slots) {
        if (!isAheadAt(lc, at)) continue
        const booking = bookingMap.get(lc.id)
        const twin = lc.hybridPairId ? heldByPair.get(lc.hybridPairId) : undefined
        const heldTwin = twin && twin.id !== lc.id ? twin : undefined
        byId.set(lc.id, { lc, group: g, booking, heldTwin, status: getSlotStatus(lc, booking, (!!heldId && heldId !== lc.id) || !!heldTwin) })
        ahead.push(lc)
      }
    }
    return { buckets: groupByDay(ahead, at), rows: byId }
  }, [filtered, groups, bookingMap, nowMin])

  const shown = rows.size
  const total = useMemo(
    () => groups.reduce((n, g) => n + g.slots.filter(lc => isAheadAt(lc, nowMin * 60_000)).length, 0),
    [groups, nowMin],
  )
  /* "Live now": running at this moment (started, not over) — the website's
     Live Now filter, as a chip on the day strip, shown only while one is on. */
  const liveCount = useMemo(() => [...rows.values()].filter(r => runningAt(r.lc, nowMin * 60_000)).length, [rows, nowMin])
  /* A picked day that no longer has sessions falls back to all. */
  const day = cur.day === 'live' ? (liveCount ? 'live' : 'all')
    : cur.day !== 'all' && buckets.some(b => b.key === cur.day) ? cur.day : 'all'
  const shownBuckets = day === 'all' ? buckets
    : day === 'live' ? buckets.map(b => ({ ...b, items: b.items.filter(lc => runningAt(lc, nowMin * 60_000)) })).filter(b => b.items.length)
    : buckets.filter(b => b.key === day)
  const activeFilters = [language, tutorId, mode, program].filter(Boolean).length
  const hasFilters = showLang || showTutor || showMode || showProg
  const filtering = activeFilters > 0

  return (
    <>
      <RevealScrollView stickyHeaderIndices={buckets.length > 0 ? [1] : undefined}
        contentInsetAdjustmentBehavior={fullTop ? 'never' : undefined}
        contentContainerStyle={{ paddingBottom: fullTop ? 120 : 32, flexGrow: 1 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
        <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 16 }}>
          {header}
          <SectionHead label={t('schedule.upcoming')} note={shown !== total ? t('schedule.shownOf', { shown, total }) : t('schedule.sessionCount', { count: total })} />
        </View>

        {buckets.length > 0 ? (
          <View style={{ backgroundColor: colors.bgPage, paddingVertical: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 16 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} {...tabSwipeHold}
                contentContainerStyle={{ gap: 8, paddingLeft: 16, paddingRight: 4 }}>
                {[{ key: 'all', label: t('schedule.all'), n: shown, date: false }, ...(liveCount ? [{ key: 'live', label: t('schedule.liveNow'), n: liveCount, date: false }] : []), ...buckets.map(b => ({ key: b.key, label: b.label, n: b.items.length, date: true }))].map(c => (
                  <DayChip key={c.key} label={c.label} dateKey={c.date ? c.key : undefined} live={c.key === 'live'} count={c.n} active={day === c.key}
                    onPress={() => { haptic.select(); pick({ day: c.key }) }} />
                ))}
              </ScrollView>
              {hasFilters && (
                <Pressable onPress={() => setSheet(true)} accessibilityRole="button"
                  accessibilityLabel={`${t('schedule.filter')}${activeFilters ? `, ${activeFilters}` : ''}`}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 44, borderRadius: 16,
                    borderBottomWidth: pressed ? 1 : 4, marginTop: pressed ? 3 : 0, borderBottomColor: filtering ? `${colors.primaryFill}55` : colors.border,
                    backgroundColor: filtering ? colors.primaryLight : colors.bgSurface })}>
                  <Glyph name="options-outline" size={16} color={colors.primary} />
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.primary }}>{t('schedule.filter')}</Text>
                  {filtering && (
                    <View style={{ minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryFill }}>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: '#FFFFFF' }}>{activeFilters}</Text>
                    </View>
                  )}
                </Pressable>
              )}
            </View>
          </View>
        ) : <View />}

        {/* Each day's heading and each class are blocks of their own, so each
            comes up as it scrolls into view. */}
        {buckets.length === 0 ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
            <Empty icon={filtering ? 'funnel-outline' : 'calendar-outline'}
              title={filtering ? t('schedule.noMatch') : t('schedule.nothingYet')}
              body={filtering ? t('schedule.noMatchBody') : t('schedule.nothingYetBody')}
              action={filtering ? { label: t('schedule.clear'), onPress: clear } : undefined} />
          </View>
        ) : shownBuckets.flatMap((bucket, b) => [
          <View key={bucket.key} style={{ paddingHorizontal: 16, marginTop: b === 0 ? 4 : 22 }}><DayHead bucket={bucket} /></View>,
          ...bucket.items.flatMap(lc => {
            const s = rows.get(lc.id)
            return s ? [<View key={lc.id} style={{ paddingHorizontal: 16, marginTop: 10 }}><SessionCard s={s} blocked={blocked} pendingReg={pendingReg} now={now} /></View>] : []
          }),
        ])}
      </RevealScrollView>

      <FilterSheet visible={sheet} onClose={() => setSheet(false)} shown={shown}
        onClear={clear}>
        {showLang && (
          <FilterRow icon="globe-outline" label={t('schedule.language')} value={language} onChange={v => pick({ language: v })}
            options={facets.languages.map(l => ({ id: l, label: l }))} />
        )}
        {showTutor && (
          <FilterRow icon="person-outline" label={t('schedule.instructor')} value={tutorId} onChange={v => pick({ tutorId: v })}
            options={facets.instructors.map(i => ({ id: i.id, label: i.name, avatar: i.avatarUrl ?? null }))} />
        )}
        {showProg && (
          <FilterRow icon="school-outline" label={t('schedule.programme')} value={program} onChange={v => pick({ program: v })}
            options={programmes.map(p => ({ id: p, label: programName(p) }))} />
        )}
        {showMode && (
          <FilterRow icon="location-outline" label={t('schedule.mode')} value={mode} onChange={v => pick({ mode: v as SessionMode | null })}
            options={facets.modes.map(m => ({ id: m, label: m === 'online' ? t('schedule.online') : t('schedule.inPerson') }))} />
        )}
      </FilterSheet>
    </>
  )
}

/** A section heading in the display face, its count as a quiet pill. */
function SectionHead({ label, note }: { label: string; note?: string }) {
  const { colors, fonts, type } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: type.section - 2, color: colors.heading }}>{label}</Text>
      {!!note && (
        <Text style={{ fontFamily: fonts.semibold, fontSize: 12, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden',
          color: colors.textSecondary, backgroundColor: colors.bgMuted }}>{note}</Text>
      )}
    </View>
  )
}

/** A tile on the day strip: weekday over date for a day, a word for All and
    Live now; the count of sessions in the corner. The picked tile is navy. */
function DayChip({ label, dateKey, live, count, active, onPress }: {
  label: string; dateKey?: string; live?: boolean; count: number; active: boolean; onPress: () => void
}) {
  const { colors, accent, fonts, radius } = useTheme()
  let top = '', big = label
  if (dateKey) {
    /* Formatted at noon UTC from the key's own parts, as groupByDay does,
       so the weekday is right in every device zone. */
    const [y, m, d] = dateKey.split('-').map(Number)
    const at = new Date(Date.UTC(y!, m! - 1, d!, 12))
    top = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(at)
    big = String(d)
  }
  const ink = active ? '#FFFFFF' : colors.textPrimary
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={`${label}, ${count}`}
      style={({ pressed }) => ({ minWidth: 56, height: 68, paddingHorizontal: dateKey ? 0 : 14, borderRadius: radius.md + 2,
        alignItems: 'center', justifyContent: 'center', gap: 1,
        borderBottomWidth: pressed ? 1 : 4, marginTop: pressed ? 3 : 0, borderBottomColor: active ? (accent ? accent.lip : '#0A1A33') : colors.border,
        backgroundColor: active ? (accent ? accent.face : colors.navy) : colors.bgSurface })}>
      {dateKey
        ? <>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: active ? 'rgba(255,255,255,0.75)' : colors.textSecondary }}>{top}</Text>
            <Text style={{ fontFamily: fonts.bold, fontSize: 19, lineHeight: 23, color: ink, fontVariant: ['tabular-nums'] }}>{big}</Text>
          </>
        : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {live && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger }} />}
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: ink }}>{big}</Text>
          </View>}
      <Text style={{ fontFamily: fonts.semibold, fontSize: 11, color: active ? colors.accentTo : colors.textMuted, fontVariant: ['tabular-nums'] }}>{count}</Text>
    </Pressable>
  )
}

/** "Today · Fri 23 Oct ───── 2 classes". */
function DayHead({ bucket }: { bucket: DayBucket }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const needsDate = bucket.label === 'Today' || bucket.label === 'Tomorrow'
  const [y, m, d] = bucket.key.split('-').map(Number)
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(Date.UTC(y!, m! - 1, d!, 12)))
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {bucket.today && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary }} />}
      <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 19, color: bucket.today ? colors.primary : colors.heading }}>
        {bucket.label === 'Today' ? t('schedule.today') : bucket.label === 'Tomorrow' ? t('schedule.tomorrow') : bucket.label}
      </Text>
      {needsDate && <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textMuted }}>{date}</Text>}
      <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: colors.textMuted }}>
        {t('schedule.classes', { count: bucket.items.length }).toUpperCase()}
      </Text>
    </View>
  )
}

/** One dated session, and the one thing to do with it. */
/** A class in its course's colour: its Book button, badge and lip. In the
    list of every session it also names its course; on a course's own pages
    (already in that colour) it need not. */
function SessionCard(props: { s: Dated; blocked: boolean; pendingReg: boolean; now: number }) {
  const inCourse = useContext(AccentContext) !== null
  const lc = props.s.lc
  if (inCourse) return <SessionCardBody {...props} />
  return (
    <AccentContext.Provider value={courseHue(effCourseId(lc) || effCourseTitle(lc) || '')}>
      <SessionCardBody {...props} course={effCourseTitle(lc) ?? null} />
    </AccentContext.Provider>
  )
}

function SessionCardBody({ s, blocked, pendingReg, now, course }: { s: Dated; blocked: boolean; pendingReg: boolean; now: number; course?: string | null }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const { lc, group, booking, status } = s
  /* Barred: the module is locked for this student, or this one session is
     outside their entitlement — the API would refuse the seat. */
  const barred = blocked || (lc.isEnrolled === true && lc.isEntitled === false)
  const effective: SlotStatus = barred && (status === 'bookable' || status === 'full') ? 'locked' : status
  const shown = displayStatus(effective, lc, now)
  const live = shown === 'live'
  const offline = lc.isOnline === false
  const where = offline ? [lc.location, lc.room].filter(Boolean).join(' · ') || t('schedule.inPerson') : t('schedule.online')
  const [clock, ampm] = fmtTime(lc.scheduledStart).split(' ')

  const cap = lc.sessionCapacity
  const left = Math.max(0, seatsLeft(lc))
  const yours = lc.seatsLeftForYou != null
  const showSeats = !barred && cap > 0 && (effective === 'bookable' || effective === 'full' || effective === 'booked')
  const taken = cap ? Math.min(100, Math.max(0, Math.round(((cap - left) / cap) * 100))) : 0
  const scarce = left > 0 && left <= 3

  const heldTwin = s.heldTwin

  return (
    /* Not grouped: Book / Join / Cancel inside must stay reachable by a
       screen reader. The title is the card's summary and opens the class. */
    <Pressable onPress={() => router.push(`/class/${lc.id}`)} accessible={false}
      style={({ pressed }) => ({
        backgroundColor: colors.bgSurface, borderRadius: radius.lg, padding: 14, gap: 10,
        borderBottomWidth: 5, borderBottomColor: live ? colors.danger : `${colors.primaryFill}40`,
        opacity: barred ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }],
      })}>
      {!!course && (
        /* The course, as a tag: its medal and its name, in its colour. */
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: '100%',
          paddingLeft: 4, paddingRight: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.primaryLight }}>
          <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryFill,
            borderBottomWidth: 2, borderBottomColor: colors.primaryPressed }}>
            <Glyph name={courseIcon(`${course} ${lc.title}`)} size={14} color="#fff" />
          </View>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.4, color: colors.primary }}>{course.toUpperCase()}</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.display, color: colors.textPrimary }}>
            <Text style={{ fontSize: 26 }}>{clock}</Text>
            {!!ampm && <Text style={{ fontSize: 14 }}>{` ${ampm}`}</Text>}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
            <Glyph name={offline ? 'location-outline' : 'videocam-outline'} size={12} color={colors.textMuted} />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>
              {`${t('classes.minutesShort', { mins: lc.durationMins || 60 })} · ${where}`}
            </Text>
          </View>
        </View>
        <StatusPill status={shown} />
      </View>

      <Text numberOfLines={2} onPress={() => router.push(`/class/${lc.id}`)} accessibilityRole="button"
        accessibilityLabel={`${fmtTime(lc.scheduledStart)}, ${lc.title}${group.instructor ? `, ${group.instructor.name}` : ''}, ${t(`status.${shown}`)}`}
        style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, color: colors.textPrimary }}>{lc.title}</Text>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {group.instructor ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
            <Avatar name={group.instructor.name} uri={group.instructor.avatarUrl} size={22} />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13, color: colors.textSecondary }}>{group.instructor.name}</Text>
          </View>
        ) : (
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted }}>{t('schedule.tba')}</Text>
        )}
        {!!lc.language && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: `${colors.success}22` }}>
            <Glyph name="globe-outline" size={11} color={colors.successInk} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: colors.successInk }}>{lc.language}</Text>
          </View>
        )}
      </View>

      {showSeats && (
        <View style={{ gap: 5 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: scarce ? colors.warningInk : colors.textSecondary }}>
              {left === 0 ? t('schedule.noSeats') : yours ? t('schedule.seatsYours', { count: left }) : t('schedule.seatsLeft', { count: left, total: cap })}
            </Text>
            {!yours && <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: colors.textMuted }}>{t('schedule.bookedCount', { count: cap - left })}</Text>}
          </View>
          {/* Shared classes count YOUR academy's allocation, so no meter. */}
          {!yours && (
            <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.bgMuted, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
              <View style={{ width: `${taken}%`, height: '100%', backgroundColor: left === 0 ? colors.textMuted : scarce ? colors.warning : colors.success }} />
            </View>
          )}
        </View>
      )}

      {barred && effective === 'locked'
        ? <Note icon="lock-closed-outline" text={t('schedule.moduleLocked')} />
        : pendingReg && effective === 'bookable'
          ? <Note icon="document-text-outline" text={t('schedule.finishRegistration')} onPress={() => router.push('/profile/complete')} />
          : <ClassAction lc={lc} booking={booking} status={effective} heldTwin={heldTwin} now={now} />}
    </Pressable>
  )
}

function Note({ icon, text, onPress }: { icon: 'lock-closed-outline' | 'document-text-outline'; text: string; onPress?: () => void }) {
  const { colors, fonts, radius } = useTheme()
  return (
    <Pressable disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'link' : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.md, padding: 11, backgroundColor: colors.bgMuted }}>
      <Glyph name={icon} size={15} color={onPress ? colors.primary : colors.textMuted} />
      <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13, color: onPress ? colors.primary : colors.textSecondary }}>{text}</Text>
      {onPress && <Glyph name="chevron-forward" size={14} color={colors.primary} />}
    </Pressable>
  )
}

/* ── The filter, in a bottom sheet ──────────────────────────────── */

function FilterSheet({ visible, onClose, onClear, shown, children }: {
  visible: boolean; onClose: () => void; onClear: () => void; shown: number; children: ReactNode
}) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(2,6,16,0.5)' }} />
        <View style={{ backgroundColor: colors.bgSurface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
          paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16 + insets.bottom, gap: 18 }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong }} />
          <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: colors.textPrimary }}>{t('schedule.filterTitle')}</Text>
          {children}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <Pressable onPress={onClear} accessibilityRole="button"
              style={{ flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: radius.lg, backgroundColor: colors.bgMuted }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{t('schedule.clear')}</Text>
            </Pressable>
            <Pressable onPress={onClose} accessibilityRole="button"
              style={{ flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: radius.lg, backgroundColor: colors.primaryFill }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#FFFFFF' }}>{t('schedule.show', { count: shown })}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

function FilterRow({ icon, label, options, value, onChange }: {
  icon: 'globe-outline' | 'person-outline' | 'location-outline' | 'school-outline'; label: string
  options: { id: string; label: string; avatar?: string | null }[]
  value: string | null; onChange: (v: string | null) => void
}) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const chip = (id: string | null, text: string, avatar?: string | null) => {
    const on = value === id
    return (
      <Pressable key={id ?? 'any'} onPress={() => { haptic.select(); onChange(id) }} accessibilityRole="button" accessibilityState={{ selected: on }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: avatar !== undefined ? 4 : 14, paddingRight: 14, height: 36, borderRadius: 18,
          borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primaryLight : colors.bgSurface }}>
        {avatar !== undefined && <Avatar name={text} uri={avatar} size={26} />}
        <Text style={{ fontFamily: on ? fonts.semibold : fonts.medium, fontSize: 13, color: on ? colors.primary : colors.textSecondary }}>{text}</Text>
      </Pressable>
    )
  }
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Glyph name={icon} size={14} color={colors.primary} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: colors.textMuted }}>{label.toUpperCase()}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {chip(null, t('schedule.all'))}
        {options.map(o => chip(o.id, o.label, o.avatar))}
      </View>
    </View>
  )
}

/* ── The course page's live classes (the website's LiveClassesPanel) ───── */

/** The next sessions of one course, each a tap from its detail, and a way
 *  into that course's full schedule. Nothing at all when none is ahead. */
export function CourseLiveClasses({ courseId }: { courseId: string }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const { catalog, bookingMap } = useCatalog()
  const now = useNow()
  const node = catalog.find(c => c.id === courseId)
  const next = useMemo(() => (node ? node.modules.flatMap(m => m.groups.flatMap(g => g.slots)) : [])
    .filter(lc => isAheadAt(lc, now))
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart)), [node, now])
  if (!node || next.length === 0) return null

  return (
    <View style={{ gap: 10 }}>
      <SectionHead label={t('schedule.courseClasses')} note={t('schedule.sessionCount', { count: next.length })} />
      {next.slice(0, 3).map(lc => {
        const booked = bookingMap.get(lc.id)?.status === 'booked'
        const running = runningAt(lc, now)
        return (
          <Pressable key={lc.id} onPress={() => router.push(`/class/${lc.id}`)} accessibilityRole="button"
            accessibilityLabel={`${lc.title}, ${whenLabel(new Date(lc.scheduledStart).getTime(), t)}${booked ? `, ${t('status.booked')}` : ''}`}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg,
              backgroundColor: colors.bgSurface, borderWidth: 1, borderColor: running ? colors.danger : colors.border, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
            <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
              backgroundColor: running ? colors.dangerLight : colors.primaryLight }}>
              <Glyph name={lc.isOnline === false ? 'location-outline' : 'videocam-outline'} size={18} color={running ? colors.danger : colors.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.textPrimary }}>{lc.title}</Text>
              <Text numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 12, color: running ? colors.danger : colors.textMuted }}>
                {running ? t('schedule.liveNow') : whenLabel(new Date(lc.scheduledStart).getTime(), t)}
                {lc.instructor?.name ? ` · ${lc.instructor.name}` : ''}
              </Text>
            </View>
            {booked
              ? <Glyph name="checkmark-circle" size={20} color={colors.successInk} accessibilityLabel={t('status.booked')} />
              : <Glyph name="chevron-forward" size={18} color={colors.textMuted} />}
          </Pressable>
        )
      })}
      <Pressable onPress={() => router.push({ pathname: '/schedule/[courseId]', params: { courseId } })} accessibilityRole="link"
        style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.primary }}>{t('schedule.seeCourseSchedule')}</Text>
      </Pressable>
    </View>
  )
}
