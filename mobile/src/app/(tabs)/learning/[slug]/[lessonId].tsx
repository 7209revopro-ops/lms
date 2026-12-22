import { useCallback, useMemo, useRef } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Stack, router, useLocalSearchParams } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useTranslation } from 'react-i18next'
import { lessonGate, lessonSequence, type LessonGate, type LessonOutline } from '@shared'
import { useCourse, useCourseProgress, useMarkComplete } from '@/lib/api/learning'
import { useStreak } from '@/lib/api/engage'
import { useAuth } from '@/lib/auth'
import { errorText } from '@/lib/errors'
import { useDockSpace } from '@/lib/dock'
import { haptic } from '@/lib/haptics'
import { XP } from '@/lib/gamify'
import { useCelebrate } from '@/components/celebrate'
import { ArticleView, LessonVideo, type PlayerHandle } from '@/components/lesson'
import { LessonExtras } from '@/components/lessonExtras'
import { QuizPlayer } from '@/components/QuizPlayer'
import { useContentGuard } from '@/components/protected'
import { Button, Notice, Glyph } from '@/components/ui'
import { Empty, Failed, Loading } from '@/components/states'
import { useTheme } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

/* One lesson: the video, article or quiz; Mark complete (& next);
   Previous / Next across modules; and the student's private note.
   Screen capture is blocked for as long as a lesson is open. */
export default function Lesson() {
  const { slug, lessonId } = useLocalSearchParams<{ slug: string; lessonId: string }>()
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const { state } = useAuth()
  const headerHeight = useHeaderHeight()
  useContentGuard()
  const celebrate = useCelebrate()
  const streak = useStreak()
  /* Clear of iOS's floating tab bar (its height is in the bottom inset). */
  const insets = useSafeAreaInsets()
  const bottomInset = Math.max(useDockSpace(), Platform.OS === 'ios' ? insets.bottom : 0)
  /* The playing video, for bookmarks (set by LessonVideo once it has a player). */
  const playerRef = useRef<PlayerHandle | null>(null)
  const onPlayer = useCallback((h: PlayerHandle | null) => { playerRef.current = h }, [])

  const enrollmentStatus = state.status === 'signedIn' ? state.user.enrollmentStatus : undefined
  const course = useCourse(slug)
  const progress = useCourseProgress(slug, enrollmentStatus !== 'pending')
  const complete = useMarkComplete(slug!)

  const seq = useMemo(() => (course.data ? lessonSequence(course.data) : []), [course.data])
  const idx = seq.findIndex(l => l.id === lessonId)
  const lesson = idx >= 0 ? seq[idx] : undefined
  const prev = idx > 0 ? seq[idx - 1] : undefined
  const next = idx >= 0 && idx < seq.length - 1 ? seq[idx + 1] : undefined

  if (course.isLoading || (progress.isLoading && enrollmentStatus !== 'pending')) return <Loading />
  if (course.error || !course.data) return <Failed error={course.error} onRetry={() => void course.refetch()} />
  if (!lesson) return <Empty icon="help-circle-outline" title={t('lesson.notFound')} />

  /* Replace rather than push, so Back returns to the course, not through
     every lesson read on the way. */
  const go = (l: LessonOutline) => router.replace({ pathname: '/learning/[slug]/[lessonId]', params: { slug: slug!, lessonId: l.id } })
  const gate = lessonGate(lesson, progress.data, enrollmentStatus)
  const isDone = !!progress.data?.completedLessons.includes(lesson.id)
  const canTrack = gate === 'open' && !!progress.data?.isEnrolled

  return (
    <>
      <Stack.Screen options={{ title: course.data.course.title }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
        <RevealScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          {gate !== 'open'
            ? <Locked gate={gate} />
            : lesson.type === 'video'
              ? <LessonVideo key={lesson.id} lesson={lesson} onPlayer={onPlayer} />
              : lesson.type === 'article'
                ? <ArticleView lesson={lesson} />
                : <View style={{ padding: 16 }}><QuizPlayer key={lesson.id} lessonId={lesson.id} onNext={next ? () => go(next) : undefined} /></View>}

          <View style={{ padding: 16, gap: 14 }}>
            <View style={{ gap: 6 }}>
              <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 30, color: colors.heading }}>{lesson.title}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.textSecondary }}>
                {[t('lesson.of', { n: idx + 1, total: seq.length }), lesson.durationMins > 0 ? t('lesson.minutes', { mins: lesson.durationMins }) : null].filter(Boolean).join(' · ')}
              </Text>
            </View>

            {canTrack && (isDone ? (
              <View accessibilityRole="text" style={{ minHeight: 48, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
                backgroundColor: 'rgba(14,204,142,0.12)' }}>
                <Ionicons name="checkmark-circle" size={20} color={colors.successInk} />
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.successInk }}>{t('lesson.completed')}</Text>
              </View>
            ) : (
              <Button title={next ? t('lesson.completeNext') : t('lesson.complete')} loading={complete.isPending}
                onPress={() => complete.mutate(lesson.id, {
                  onSuccess: r => {
                    /* The results page: XP for the lesson (and the course bonus on the
                       last one), the streak, the course so far; Continue moves on. */
                    const finished = r?.status === 'completed'
                    celebrate({ complete: {
                      xp: XP.lesson + (finished ? XP.course : 0),
                      streak: Math.max(1, streak.data?.currentStreak ?? 0),
                      percent: Math.round(r?.progressPercent ?? 0),
                      courseDone: finished,
                      onContinue: () => { if (next) go(next) },
                    } })
                    void streak.refetch()
                  },
                  onError: () => haptic.warning(),
                })} />
            ))}
            {complete.error && <Notice>{`${t('lesson.completeFailed')}: ${errorText(complete.error)}`}</Notice>}

            <Pressable accessibilityRole="button" accessibilityLabel={t('ai.askTutor')}
              onPress={() => router.push({ pathname: '/tutor', params: { courseSlug: slug!, lessonId: lesson.id, title: lesson.title } })}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.lg,
                backgroundColor: pressed ? colors.primaryLight : colors.bgSurface, borderWidth: 1, borderColor: colors.border })}>
              <Glyph name="sparkles" size={20} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.textPrimary }}>{t('ai.askTutor')}</Text>
                <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.textMuted }}>{t('ai.askTutorBody')}</Text>
              </View>
              <Glyph name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>

            {canTrack && <LessonExtras key={lesson.id} lessonId={lesson.id} isVideo={lesson.type === 'video'} player={() => playerRef.current} />}
          </View>
        </RevealScrollView>

        {/* Previous / Next stay in reach while the lesson scrolls. */}
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 + bottomInset,
          backgroundColor: colors.bgSurface, borderTopWidth: 1, borderTopColor: colors.border }}>
          <NavButton label={t('lesson.previous')} icon="chevron-back" onPress={prev ? () => go(prev) : undefined} />
          <NavButton label={next ? next.title : t('lesson.next')} a11y={t('lesson.next')} icon="chevron-forward" trailing primary
            onPress={next ? () => go(next) : undefined} />
        </View>
      </KeyboardAvoidingView>
    </>
  )
}

function Locked({ gate }: { gate: Exclude<LessonGate, 'open'> }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const text = gate === 'pending' ? t('lesson.lockedPending') : gate === 'notEnrolled' ? t('lesson.lockedEnroll') : t('lesson.lockedModule')
  return (
    <View style={{ aspectRatio: 16 / 9, backgroundColor: colors.bgMuted, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 }}>
      <Ionicons name="lock-closed" size={28} color={colors.textMuted} />
      <Text style={{ fontFamily: fonts.medium, fontSize: 15, textAlign: 'center', color: colors.textSecondary }}>{text}</Text>
    </View>
  )
}

/** Previous is quiet; Next is the filled button and names the lesson it opens. */
function NavButton({ label, a11y, icon, onPress, trailing, primary }: {
  label: string; a11y?: string; icon: 'chevron-back' | 'chevron-forward'; onPress?: () => void; trailing?: boolean; primary?: boolean
}) {
  const { colors, fonts, radius } = useTheme()
  const off = !onPress
  const ink = primary ? colors.onPrimary : colors.textPrimary
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off }} disabled={off} onPress={onPress}
      accessibilityLabel={a11y && a11y !== label ? `${a11y}: ${label}` : label}
      style={({ pressed }) => ({
        flex: primary ? 1.5 : 1, flexDirection: trailing ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
        minHeight: 48, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: primary ? 0 : 1, borderColor: colors.borderStrong,
        backgroundColor: primary ? (pressed ? colors.primaryPressed : colors.primaryFill) : pressed ? colors.bgMuted : colors.bgSurface,
        opacity: off ? 0.4 : 1,
      })}>
      <Glyph name={icon} size={18} color={ink} />
      <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 15, color: ink }}>{label}</Text>
    </Pressable>
  )
}
