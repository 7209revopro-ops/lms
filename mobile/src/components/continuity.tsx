import { useMemo } from 'react'
import { Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { ClassGroup, CourseNode, LiveClass, ModuleNode, MyBooking } from '@shared'
import { useCatalog } from '@/lib/catalog'
import { useJourney } from '@/lib/api/engage'
import { haptic } from '@/lib/haptics'
import { AccentContext, useTheme } from '@/theme'
import { Emblem, courseHue, courseIcon } from './emblem'
import { SectionHeader } from './classes'
import { SessionRow } from './missions'
import { Glyph, Reveal } from './ui'

/* Live-class continuity on Home: for each of your courses, the module you
   are on and its next classes. "The module you are on" is the first open
   module (not locked by payment or the academy) that still has classes
   ahead: when module 1's classes are over, module 2 takes its place, with
   whatever is scheduled for it. Modules before it count as done. */

const ahead = (lc: LiveClass, now: number) =>
  lc.status !== 'cancelled' && now < new Date(lc.scheduledStart).getTime() + (lc.durationMins || 60) * 60_000

interface Track {
  course: CourseNode
  modules: { node: ModuleNode; n: number; state: 'done' | 'current' | 'open' | 'locked' }[]
  current: { node: ModuleNode; n: number }
  next: { lc: LiveClass; group: ClassGroup; booking?: MyBooking }[]
}

export function tracksOf(catalog: CourseNode[], bookingMap: Map<string, MyBooking>, now: number): Track[] {
  const out: Track[] = []
  for (const course of catalog) {
    const mods = course.modules
      .map((m, i) => ({ m, key: m.number ?? m.order ?? i }))
      .sort((a, b) => a.key - b.key)
      .map(({ m }, i) => ({ node: m, n: m.number ?? i + 1 }))
    const ci = mods.findIndex(x => !x.node.blocked && x.node.groups.some(g => g.slots.some(lc => ahead(lc, now))))
    if (ci < 0) continue
    const current = mods[ci]!
    const next = current.node.groups
      .flatMap(g => g.slots.filter(lc => ahead(lc, now)).map(lc => ({ lc, group: g, booking: bookingMap.get(lc.id) })))
      .sort((a, b) => new Date(a.lc.scheduledStart).getTime() - new Date(b.lc.scheduledStart).getTime())
      .slice(0, 2)
    out.push({
      course,
      current,
      next,
      modules: mods.map((x, i) => ({
        ...x,
        state: x.node.blocked ? 'locked' : i < ci ? 'done' : i === ci ? 'current' : 'open',
      })),
    })
  }
  return out
}

export function ModuleJourney({ now, startIndex = 0 }: { now: number; startIndex?: number }) {
  const { t } = useTranslation()
  const { catalog, bookingMap } = useCatalog()
  const journey = useJourney()
  const tracks = useMemo(() => tracksOf(catalog, bookingMap, now), [catalog, bookingMap, now])
  /* The journey's count of all modules (the catalogue only sees ones with classes). */
  const totals = useMemo(() => new Map((journey.data?.programmes ?? []).flatMap(p => p.levels).map(l => [l.courseId, l.modulesTotal])), [journey.data])
  if (!tracks.length) return null
  return (
    <View style={{ gap: 12 }}>
      <SectionHeader title={t('continuity.title')} action={{ label: t('continuity.schedule'), onPress: () => router.push('/schedule') }} />
      {tracks.map((tr, i) => (
        <Reveal key={tr.course.id || `_${i}`} index={startIndex + i}>
          <TrackCard track={tr} index={i} total={Math.max(totals.get(tr.course.id) ?? 0, tr.modules.length)} now={now} />
        </Reveal>
      ))}
    </View>
  )
}

function TrackCard({ track: tr, total, now, index }: { track: Track; total: number; now: number; index: number }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const done = tr.modules.filter(m => m.state === 'done').length
  const band = courseHue(tr.course.id || tr.course.title)
  /* The course's own colour, as on its Schedule card; its classes below wear it too. */
  return (
    <AccentContext.Provider value={band}>
    <View style={{ borderRadius: radius.xl, backgroundColor: colors.bgSurface, overflow: 'hidden', borderBottomWidth: 6, borderBottomColor: colors.border }}>
      {/* The course's banner: where you are in it, on its own colour. */}
      <View style={{ backgroundColor: band.face, borderBottomWidth: 5, borderBottomColor: band.lip, padding: 16, gap: 12 }}>
        <Emblem icon={courseIcon(`${tr.course.title} ${tr.course.program ?? ''}`)} color={band.face} />
        <View style={{ gap: 3, paddingRight: 112, minHeight: 92 }}>
          <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: 'rgba(255,255,255,0.78)' }}>{tr.course.title.toUpperCase()}</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: '#fff' }}>{t('continuity.moduleOf', { n: tr.current.n, total })}</Text>
          <Text numberOfLines={2} style={{ fontFamily: fonts.semibold, fontSize: 15, color: '#fff' }}>{tr.current.node.title}</Text>
        </View>
        {/* The modules as steps: done, the one you are on, ahead, locked. */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }} accessibilityLabel={t('continuity.steps', { done, total })}>
          {tr.modules.map((m, i) => {
            const cur = m.state === 'current'
            const look = {
              done: { bg: '#0ECC8E', fg: '#fff', icon: 'checkmark' as const },
              current: { bg: '#fff', fg: band.face, icon: null },
              open: { bg: 'rgba(255,255,255,0.22)', fg: '#fff', icon: null },
              locked: { bg: 'rgba(255,255,255,0.14)', fg: 'rgba(255,255,255,0.7)', icon: 'lock-closed' as const },
            }[m.state]
            return (
              <View key={m.node.id || i} style={{ flexDirection: 'row', alignItems: 'center', flex: i < tr.modules.length - 1 ? 1 : 0 }}>
                <View style={{ width: cur ? 38 : 30, height: cur ? 38 : 30, borderRadius: 19, backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center',
                  borderWidth: cur ? 3 : 0, borderColor: 'rgba(255,255,255,0.45)' }}>
                  {look.icon ? <Glyph name={look.icon} size={14} color={look.fg} />
                    : <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: look.fg }}>{m.n}</Text>}
                </View>
                {i < tr.modules.length - 1 && (
                  <View style={{ flex: 1, height: 5, marginHorizontal: 4, borderRadius: 3, backgroundColor: m.state === 'done' ? '#0ECC8E' : 'rgba(255,255,255,0.22)' }} />
                )}
              </View>
            )
          })}
          {done > 0 && (
            <View style={{ marginLeft: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.16)' }}>
              <Glyph name="checkmark-circle" size={13} color="#8ED0A8" />
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{t('continuity.doneBefore', { count: done })}</Text>
            </View>
          )}
        </View>
      </View>

      <View style={{ padding: 14, gap: 12 }}>
      {tr.next.length > 0 && (
        <View style={{ gap: 10 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: colors.textMuted }}>{t('continuity.nextClasses').toUpperCase()}</Text>
          {tr.next.map(x => (
            <SessionRow key={x.lc.id} lc={x.lc} booking={x.booking} now={now}
              hasOther={!!x.group.bookedSlot && x.group.bookedSlot.id !== x.lc.id}
              onPress={() => router.push(`/class/${x.lc.id}`)} />
          ))}
        </View>
      )}

      <Pressable onPress={() => { haptic.select(); router.push({ pathname: '/schedule/[courseId]', params: { courseId: tr.course.id || '_none' } }) }}
        accessibilityRole="link" style={({ pressed }) => ({ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.55 : 1 })}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, letterSpacing: 0.8, color: band.face }}>{t('continuity.allInCourse').toUpperCase()}</Text>
      </Pressable>
      </View>
    </View>
    </AccentContext.Provider>
  )
}
