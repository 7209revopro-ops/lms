import { RefreshControl, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { GENERAL_MODULE_ID, programName } from '@shared'
import { moduleParam, useCatalog } from '@/lib/catalog'
import { useDockSpace } from '@/lib/dock'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph } from '@/components/ui'
import { courseHue } from '@/components/schedule'
import { GLASS, Land, MapBar, THEMES, type MapStop } from '@/components/map'
import { StatusStrip } from '@/components/pageHeader'
import { useTheme } from '@/theme'

/* A course's modules as a map, in course order with "General sessions" last:
   each module is a stop on the road, and tapping one opens its sessions. A
   module's number is its place in the course (the server's, else its
   position). The schedule does not know which modules you have finished, so
   a stop only says open, nothing scheduled or locked. */
export default function CourseModules() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>()
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const dock = useDockSpace()
  const { catalog, isLoading, error, refreshing, refresh } = useCatalog()
  const course = catalog.find(c => (c.id || '_none') === courseId)
  /* Each course keeps its own land. */
  const key = course?.id || course?.title || courseId || ''
  const theme = THEMES[[...key].reduce((n, c) => n + c.charCodeAt(0), 0) % THEMES.length]!

  const ordered = course?.modules.filter(m => m.id !== GENERAL_MODULE_ID) ?? []
  /* Where Dee stands: the first module you can go to classes in. */
  const here = course?.modules.find(m => !m.blocked && m.sessionCount > 0)
  const stops = (course?.modules ?? []).map((m): MapStop => {
    const general = m.id === GENERAL_MODULE_ID
    const empty = m.sessionCount === 0
    const sessions = empty ? t('schedule.nothingScheduled') : t('schedule.sessionCount', { count: m.sessionCount })
    return {
      id: moduleParam(m.id), title: m.title,
      badge: general ? null : String(m.number ?? ordered.indexOf(m) + 1),
      tone: m.blocked ? 'locked' : empty ? 'quiet' : m === here ? 'live' : 'open',
      icon: m.blocked ? 'lock-closed' : empty ? 'hourglass' : general ? 'calendar' : 'play',
      note: m.blocked ? t('schedule.locked') : sessions,
      flag: m === here ? t('schedule.startHere') : undefined,
      label: `${m.title}, ${sessions}${m.blocked ? `, ${t('schedule.locked')}` : ''}`,
    }
  })

  return (
    <View style={{ flex: 1, backgroundColor: theme.sky[0] }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#fff" progressViewOffset={insets.top + 60} />}>
        {isLoading ? <View style={{ padding: 16, paddingTop: insets.top + 76 }}><Loading cards={3} /></View>
          : !course ? <View style={{ flex: 1, paddingTop: insets.top + 70 }}>{error ? <Failed error={error} onRetry={refresh} /> : <Empty icon="calendar-outline" title={t('schedule.courseEmpty')} />}</View>
          : (
            <Land stops={stops} hue={courseHue(course.id || course.title)} theme={theme}
              label={course.program ? programName(course.program) : t('schedule.modules')} count={String(stops.length)}
              lead={insets.top + 54} tail={dock + 30} here={here ? moduleParam(here.id) : undefined}
              onPick={id => router.push({ pathname: '/schedule/[courseId]/[moduleId]', params: { courseId: courseId!, moduleId: id } })} />
          )}
      </ScrollView>
      <MapBar title={course?.title ?? t('schedule.modules')} fallback="/schedule">
        {!!course && (
          <View style={[GLASS, { height: 44, paddingHorizontal: 14, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 6 }]}
            accessible accessibilityLabel={t('schedule.sessionsAhead', { count: course.sessionCount })}>
            <Glyph name="calendar" size={15} color="#FCD34D" />
            <Text style={{ fontFamily: fonts.bold, fontSize: 13.5, color: '#fff', fontVariant: ['tabular-nums'] }}>{course.sessionCount}</Text>
          </View>
        )}
      </MapBar>
      <StatusStrip color="transparent" />
    </View>
  )
}
