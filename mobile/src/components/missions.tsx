import { useEffect, useState } from 'react'
import { Animated, Easing, Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { displayStatus, effCourseId, effCourseTitle, effSectionTitle, getSlotStatus, type LiveClass, type MyBooking } from '@shared'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'
import { ClassAction, StatusPill, fmtTime } from './classes'
import { ChunkyLinks, Glyph } from './ui'
import { Gradient } from './media'
import { courseHue, courseIcon } from './emblem'

/* The class pieces of Home, drawn as a game: the next class as a mission
   with its countdown, and every other class as a short row that opens it.
   Status and actions are the shared ones (getSlotStatus, ClassAction), so
   what a class allows is exactly what the class page allows. */

/** "in 2d 4h", "in 3h 20m", "in 12 min", or null once it has started. */
export function countdown(startIso: string, now: number): { d: number; h: number; m: number } | null {
  const ms = new Date(startIso).getTime() - now
  if (!(ms > 0)) return null
  const mins = Math.ceil(ms / 60_000)
  return { d: Math.floor(mins / 1440), h: Math.floor((mins % 1440) / 60), m: mins % 60 }
}

/** The next booked class: a dark mission card with the time left to it. */
export function NextClassHero({ lc, booking, now, onPress }: { lc: LiveClass; booking?: MyBooking; now: number; onPress: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const status = getSlotStatus(lc, booking, false)
  const shown = displayStatus(status, lc, now)
  const live = shown === 'live'
  const left = countdown(lc.scheduledStart, now)
  const when = left
    ? left.d ? t('missions.inDays', { d: left.d, h: left.h }) : left.h ? t('missions.inHours', { h: left.h, m: left.m }) : t('missions.inMins', { m: left.m })
    : live ? t('status.live') : t('missions.started')
  const inPerson = lc.isOnline === false
  const urgent = live || (!!left && !left.d && !left.h)
  return (
    /* A warm yellow card on a deeper gold lip; red lip while it is live. */
    <View style={{ borderRadius: radius.xl, backgroundColor: '#FFD43B', borderBottomWidth: 6, borderBottomColor: live ? '#DC2626' : '#E0A800' }}>
      <Pressable onPress={() => { haptic.tap(); onPress() }} accessibilityRole="button"
        accessibilityLabel={`${t('missions.next')}: ${lc.title}, ${when}`}>
        <Gradient vertical colors={['#FFE680', '#FFD43B']} style={{ borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 18, paddingBottom: 12, gap: 12 }}>
          <View pointerEvents="none" style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, borderWidth: 20, borderColor: 'rgba(255,255,255,0.28)' }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.2, color: '#7A4A00' }}>{t('missions.next').toUpperCase()}</Text>
            <Countdown text={when} live={live} soon={urgent && !live} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {/* The course's medal: its icon on white, in its colour. */}
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
              borderBottomWidth: 4, borderBottomColor: '#E0A800', transform: [{ rotate: '-8deg' }] }} importantForAccessibility="no-hide-descendants">
              <Glyph name={courseIcon(`${effCourseTitle(lc) ?? ''} ${lc.title}`)} size={26} color={courseHue(effCourseId(lc) || effCourseTitle(lc) || '').face} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              {!!effCourseTitle(lc) && <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 12, color: '#7A4A00' }}>{effCourseTitle(lc)}</Text>}
              <Text numberOfLines={2} style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: '#3B2A00' }}>{lc.title}</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Fact icon="calendar" text={`${new Date(lc.scheduledStart).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })} · ${fmtTime(lc.scheduledStart)}`} />
            {lc.instructor?.name && <Fact icon="person" text={lc.instructor.name} />}
            <Fact icon={inPerson ? 'location' : 'videocam'} text={inPerson ? ([lc.location, lc.room].filter(Boolean).join(' · ') || t('classes.inPerson')) : t('classes.onlineLabel')} />
          </View>
        </Gradient>
      </Pressable>
      {/* Join, cancel and the rest, as on the class page, as chunky buttons. */}
      <View style={{ marginHorizontal: 12, marginBottom: 12, borderRadius: radius.lg, backgroundColor: colors.bgSurface, padding: 12 }}>
        <ChunkyLinks>
          <ClassAction lc={lc} booking={booking} status={status} now={now} />
        </ChunkyLinks>
      </View>
    </View>
  )
}

function Fact({ icon, text }: { icon: 'calendar' | 'person' | 'location' | 'videocam'; text: string }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999,
      backgroundColor: 'rgba(255,255,255,0.92)' }}>
      <Glyph name={icon} size={13} color={colors.primary} />
      <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textPrimary }}>{text}</Text>
    </View>
  )
}

/** The time left, in a chip that pulses once the class is close or live. */
function Countdown({ text, live, soon }: { text: string; live: boolean; soon: boolean }) {
  const { fonts } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(1))
  const urgent = live || soon
  useEffect(() => {
    if (!urgent || reduce) { v.setValue(1); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 0.55, duration: 650, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [urgent, reduce, v])
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999,
      backgroundColor: live ? '#EF4444' : urgent ? '#EA580C' : '#122B4F' }}>
      <Animated.View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff', opacity: v }} />
      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#fff', fontVariant: ['tabular-nums'] }}>{text}</Text>
    </View>
  )
}

/** A class as one short row: date bubble, time and title, its status. */
export function SessionRow({ lc, booking, hasOther, now, onPress }: { lc: LiveClass; booking?: MyBooking; hasOther: boolean; now: number; onPress: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const shown = displayStatus(getSlotStatus(lc, booking, hasOther), lc, now)
  const d = new Date(lc.scheduledStart)
  const live = shown === 'live'
  const mine = shown === 'booked'
  const sub = [effCourseTitle(lc), effSectionTitle(lc)].filter(Boolean).join(' · ')
  const hue = courseHue(effCourseId(lc) || effCourseTitle(lc) || '')
  return (
    <Pressable onPress={() => { haptic.select(); onPress() }} accessibilityRole="button"
      accessibilityLabel={`${d.toDateString()}, ${fmtTime(lc.scheduledStart)}, ${lc.title}, ${t(`status.${shown}`)}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.lg,
        backgroundColor: live ? 'rgba(239,68,68,0.1)' : mine ? `${hue.face}1A` : colors.bgMuted,
        borderBottomWidth: pressed ? 1 : 4, marginTop: pressed ? 3 : 0,
        borderBottomColor: live ? 'rgba(239,68,68,0.35)' : mine ? `${hue.face}55` : colors.border })}>
      {/* The day, on a tile in its course's colour, standing on its lip. */}
      <View style={{ width: 50, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        backgroundColor: live ? colors.danger : hue.face, borderBottomWidth: 4, borderBottomColor: live ? '#B91C1C' : hue.lip }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: 'rgba(255,255,255,0.8)' }}>{d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 20, lineHeight: 23, color: '#fff' }}>{d.getDate()}</Text>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textSecondary }}>
          {`${fmtTime(lc.scheduledStart)} · ${t('classes.minutesShort', { mins: lc.durationMins })}`}
        </Text>
        <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{lc.title}</Text>
        {!!sub && <Text numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{sub}</Text>}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <StatusPill status={shown} />
        <Glyph name="chevron-forward" size={16} color={colors.textMuted} />
      </View>
    </Pressable>
  )
}
