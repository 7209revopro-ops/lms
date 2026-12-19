import { useEffect } from 'react'
import * as SecureStore from 'expo-secure-store'
import { useQueries } from '@tanstack/react-query'
import type { CourseProgress } from '@shared'
import { apiGet } from '@/lib/http'
import { useAchievements, useStreak } from '@/lib/api/engage'
import { learningKeys, useMyEnrollments } from '@/lib/api/learning'
import { useAuth } from '@/lib/auth'
import { levelOf, totalXp, type Level } from './gamify'

/** The student's XP and level, from their enrolments, achievements and streak. */
export function useLevel(): { level: Level | null; achievements: { earned: number; total: number } | null } {
  const enrollments = useMyEnrollments()
  const achievements = useAchievements()
  const streak = useStreak()
  const { state } = useAuth()
  /* The enrolments list carries no lesson counts, so each course's own
     progress gives the exact lessons done. The same query (and cache) the
     course screen uses; refused to students not yet approved, so not asked. */
  const approved = state.status === 'signedIn' && state.user.enrollmentStatus === 'approved'
  const slugs = (enrollments.data ?? []).map(e => e.course?.slug).filter((s): s is string => !!s)
  const progress = useQueries({
    queries: slugs.map(slug => ({
      queryKey: learningKeys.progress(slug),
      queryFn: () => apiGet<CourseProgress>(`/courses/${encodeURIComponent(slug)}/progress`),
      enabled: approved,
    })),
  })
  /* No level until every course has answered: a level drawn from half the
     data would read low, and the watcher would then "level up" a moment later. */
  if (!enrollments.data || (approved && progress.some(p => p.isPending)) || achievements.isPending || streak.isPending) {
    return { level: null, achievements: null }
  }
  const done = new Map(slugs.map((s, i) => [s, progress[i]?.data?.completedLessons.length]))
  const xp = totalXp({
    enrollments: enrollments.data.map(e => ({ ...e, lessonsCompleted: e.course?.slug ? done.get(e.course.slug) : undefined })),
    achievementsEarned: achievements.data?.earnedCount ?? 0,
    daysActive: streak.data?.totalDaysActive ?? 0,
  })
  return {
    level: levelOf(xp),
    achievements: achievements.data ? { earned: achievements.data.earnedCount, total: achievements.data.total } : null,
  }
}

const KEY = 'lms.game.level'

/* Calls onLevelUp once when the level is higher than the one last seen on
   this phone. The first time, it only remembers: nobody gets a "level up"
   for the levels they had before the feature existed. */
export function useLevelUpWatcher(level: Level | null, onLevelUp: (l: Level) => void) {
  const n = level?.level
  useEffect(() => {
    if (!n || !level) return
    let alive = true
    void (async () => {
      let seen: number | null = null
      try { const s = await SecureStore.getItemAsync(KEY); seen = s ? Number(s) : null } catch { /* first run */ }
      if (!alive) return
      if (seen !== null && n > seen) onLevelUp(level)
      if (seen !== n) { try { await SecureStore.setItemAsync(KEY, String(n)) } catch { /* try again next time */ } }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of level matters
  }, [n])
}
