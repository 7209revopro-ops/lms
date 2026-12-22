import { useCallback, useMemo, useState } from 'react'
import { Pressable, RefreshControl, Text, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { ClassGroup } from '@shared'
import { journeyKeys, markNewClassesSeen, useJourney, useNewClassCount } from '@/lib/api/engage'
import { useCatalog } from '@/lib/catalog'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph, SearchField, Segmented } from '@/components/ui'
import { PageHeader, StatusStrip } from '@/components/pageHeader'
import { Float, Shine } from '@/components/fx'
import { haptic } from '@/lib/haptics'
import { CourseCard, SessionsBoard } from '@/components/schedule'
import { useTheme } from '@/theme'
import { RevealFlatList } from '@/components/reveal'

type View_ = 'courses' | 'sessions'

/* The Class Schedule, as on the website: your journey on top, a search, then
   your own courses (the website's ?mine=1) — or every session ahead, by day.
   Opening it reads the "new class scheduled" notices, as the website does. */
export default function ScheduleCourses() {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const qc = useQueryClient()
  const { catalog, bookingMap, isLoading, error, refreshing, refresh } = useCatalog()
  const journey = useJourney()
  const fresh = useNewClassCount()
  const [view, setView] = useState<View_>('courses')
  const [search, setSearch] = useState('')
  const levels = useMemo(() => (journey.data?.programmes ?? []).flatMap(p => p.levels), [journey.data])
  const held = levels.filter(l => l.state === 'completed' || l.state === 'current').length

  useFocusEffect(useCallback(() => {
    if (!fresh.data) return
    void markNewClassesSeen().then(() => qc.setQueryData(journeyKeys.newClasses, 0)).catch(() => {})
  }, [fresh.data, qc]))

  const q = search.trim().toLowerCase()
  /* A module or an instructor's name finds the course that holds it. */
  const courses = useMemo(() => !q ? catalog : catalog.filter(c =>
    c.title.toLowerCase().includes(q) || (c.program ?? '').toLowerCase().includes(q) ||
    c.modules.some(m => m.title.toLowerCase().includes(q)) ||
    c.instructors.some(i => i.name.toLowerCase().includes(q))), [catalog, q])
  const groups: ClassGroup[] = useMemo(() => {
    const all = catalog.flatMap(c => c.modules.flatMap(m => m.groups))
    return !q ? all : all.filter(g =>
      g.title.toLowerCase().includes(q) || (g.instructor?.name ?? '').toLowerCase().includes(q) ||
      ((g.slots[0] as { language?: string } | undefined)?.language ?? '').toLowerCase().includes(q))
  }, [catalog, q])

  const onRefresh = () => { refresh(); void journey.refetch() }

  const TEAL: [string, string] = ['#0A7F8C', '#075F6B']
  const top = (
    <PageHeader title={t('schedule.title')} subtitle={t('schedule.headerBody')} tones={TEAL} lip="#054650">
      {levels.length > 0 && (
        <Pressable onPress={() => { haptic.tap(); router.push('/schedule/journey') }} accessibilityRole="button"
          accessibilityLabel={`${t('journey.entry')}. ${t('journey.entryBody')}`}
          style={({ pressed }) => ({ borderRadius: 22, padding: 14, gap: 12, overflow: 'hidden', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.26)',
            backgroundColor: pressed ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.15)' })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Float by={3} ms={1400}>
              <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: '#FCD34D', alignItems: 'center', justifyContent: 'center',
                borderBottomWidth: 4, borderBottomColor: '#D97706' }}>
                <Glyph name="trophy" size={24} color="#7C2D12" />
              </View>
            </Float>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 19, color: '#fff' }}>{t('journey.entry')}</Text>
              <Text numberOfLines={2} style={{ fontFamily: fonts.medium, fontSize: 13, color: 'rgba(255,255,255,0.85)' }}>{t('journey.entryBody')}</Text>
            </View>
            <Glyph name="chevron-forward" size={20} color="#fff" />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' }}>
              <View style={{ width: `${levels.length ? Math.round((held / levels.length) * 100) : 0}%`, height: '100%', borderRadius: 6, backgroundColor: '#B8F3C9' }} />
            </View>
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#fff', fontVariant: ['tabular-nums'] }}>{t('schedule.levelsHeld', { held, total: levels.length })}</Text>
          </View>
          <Shine every={5200} width={60} delay={1200} />
        </Pressable>
      )}
    </PageHeader>
  )
  const header = (
    <View style={{ gap: 12 }}>
      {top}
      {!!fresh.data && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: '#FFD43B', borderBottomWidth: 4, borderBottomColor: '#E0A800' }}>
          <Glyph name="sparkles" size={20} color="#7A4A00" />
          <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: '#3B2A00' }}>{t('journey.newClasses', { count: fresh.data })}</Text>
        </View>
      )}
      <SearchField value={search} onChangeText={setSearch} placeholder={t('schedule.search')} />
      <Segmented<View_> value={view} onChange={setView} options={[
        { value: 'courses', label: t('schedule.coursesTab') },
        { value: 'sessions', label: t('schedule.allSessionsTab') },
      ]} />
    </View>
  )

  const strip = <StatusStrip color={TEAL[0]} />
  if (isLoading) return <View style={{ flex: 1, padding: 16, gap: 16 }}>{top}<Loading cards={3} />{strip}</View>
  if (error && catalog.length === 0) return <View style={{ flex: 1, padding: 16, gap: 16 }}>{top}<Failed error={error} onRetry={refresh} />{strip}</View>

  if (view === 'sessions') {
    return <><SessionsBoard groups={groups} bookingMap={bookingMap} header={header} fullTop refreshing={refreshing} onRefresh={onRefresh} resetKey={q} />{strip}</>
  }

  return (
    <>
    <RevealFlatList
      data={courses}
      keyExtractor={c => c.id || 'unassigned'}
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ padding: 16, gap: 14, flexGrow: 1, paddingBottom: 120 }}
      ListHeaderComponent={<View style={{ marginBottom: 2 }}>{header}</View>}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" />}
      ListEmptyComponent={q
        ? <Empty icon="search-outline" title={t('schedule.noCourseMatch')} body={t('schedule.noCourseMatchBody')} />
        : <Empty icon="calendar-outline" title={t('schedule.noneTitle')} body={t('schedule.noneBody')} />}
      renderItem={({ item: c }) => (
        <CourseCard node={c} journey={levels.find(l => l.courseId === c.id)}
          onPress={() => router.push({ pathname: '/schedule/[courseId]', params: { courseId: c.id || '_none' } })} />
      )}
    />
    {strip}
    </>
  )
}
