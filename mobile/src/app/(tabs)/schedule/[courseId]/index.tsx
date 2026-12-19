import { RefreshControl, Text, View } from 'react-native'
import { Stack, router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { GENERAL_MODULE_ID, programName } from '@shared'
import { moduleParam, useCatalog } from '@/lib/catalog'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph } from '@/components/ui'
import { Emblem, ModuleCard, courseHue, courseIcon } from '@/components/schedule'
import { AccentContext, useTheme } from '@/theme'
import { RevealFlatList } from '@/components/reveal'

/* A course's modules, in course order; "General sessions" last. A module's
   number is its place in the course (the server's, else its position). */
export default function CourseModules() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>()
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { catalog, isLoading, error, refreshing, refresh } = useCatalog()
  const course = catalog.find(c => (c.id || '_none') === courseId)

  if (isLoading) return <Loading />
  if (!course) return error ? <Failed error={error} onRetry={refresh} /> : <Empty icon="calendar-outline" title={t('schedule.courseEmpty')} />

  const ordered = course.modules.filter(m => m.id !== GENERAL_MODULE_ID)
  return (
    <AccentContext.Provider value={courseHue(course.id || course.title)}>
      <Stack.Screen options={{ title: '' }} />
      <RevealFlatList
        data={course.modules}
        keyExtractor={m => moduleParam(m.id)}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
        ListHeaderComponent={<CourseHeader title={course.title} courseKey={course.id || course.title}
          programme={course.program ? programName(course.program) : null} modules={course.modules.length} ahead={course.sessionCount} shared={course.shared} />}
        renderItem={({ item: m }) => (
          <ModuleCard node={m} courseTitle={course.title} courseKey={course.id || course.title}
            position={m.id === GENERAL_MODULE_ID ? null : (m.number ?? ordered.indexOf(m) + 1)}
            onPress={() => router.push({ pathname: '/schedule/[courseId]/[moduleId]', params: { courseId: courseId!, moduleId: moduleParam(m.id) } })} />
        )}
      />
    </AccentContext.Provider>
  )
}

/** The course, on its own colour, with the drawn emblem from its card. */
function CourseHeader({ title, courseKey, programme, modules, ahead, shared }: {
  title: string; courseKey: string; programme: string | null; modules: number; ahead: number; shared: boolean
}) {
  const { t } = useTranslation()
  const { fonts, radius } = useTheme()
  const hue = courseHue(courseKey)
  const pills: { icon: 'layers' | 'calendar' | 'share-social'; text: string }[] = [
    { icon: 'layers', text: t('schedule.modules', { count: modules }) },
    { icon: 'calendar', text: t('schedule.sessionsAhead', { count: ahead }) },
    ...(shared ? [{ icon: 'share-social' as const, text: t('schedule.shared') }] : []),
  ]
  return (
    <View style={{ marginBottom: 8, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: hue.face, borderBottomWidth: 6, borderBottomColor: hue.lip, padding: 18, gap: 12 }}>
      <Emblem icon={courseIcon(`${title} ${programme ?? ''}`)} color={hue.face} />
      <View style={{ gap: 3, paddingRight: 110 }}>
        {!!programme && <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: 'rgba(255,255,255,0.8)' }}>{programme.toUpperCase()}</Text>}
        <Text accessibilityRole="header" numberOfLines={3} style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 30, color: '#fff' }}>{title}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {pills.map(p => (
          <View key={p.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.2)' }}>
            <Glyph name={p.icon} size={13} color="#fff" />
            <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: '#fff' }}>{p.text}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}
