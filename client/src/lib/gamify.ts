/* XP and levels — the mobile app's rules (mobile/src/lib/gamify.ts), so the
   site and the app show the same level:
     10 XP a lesson · 100 XP a finished course · 25 XP an achievement · 5 XP a day you learned
   Level n starts at 50·n·(n−1) XP: 0, 100, 300, 600, 1000, … */
export const XP = { lesson: 10, course: 100, achievement: 25, activeDay: 5 } as const
export const LEVEL_TITLES = ['Starter', 'Learner', 'Explorer', 'Achiever', 'Specialist', 'Expert', 'Master', 'Legend'] as const

export interface XpInput {
  enrollments: { progressPercent: number; status?: string; lessonCount?: number }[]
  achievementsEarned?: number
  daysActive?: number
}

/* The site's enrolment list has no exact count of lessons done, so it is
   worked out from the percentage and the course's lesson count. */
export function totalXp({ enrollments, achievementsEarned = 0, daysActive = 0 }: XpInput): number {
  let xp = 0
  for (const e of enrollments) {
    const pct = Math.max(0, Math.min(100, e.progressPercent))
    xp += Math.round((pct / 100) * (e.lessonCount ?? 0)) * XP.lesson
    if (e.status === 'completed' || pct >= 100) xp += XP.course
  }
  return xp + achievementsEarned * XP.achievement + daysActive * XP.activeDay
}

export const levelStart = (level: number) => 50 * level * (level - 1)

export interface Level { level: number; title: string; xp: number; percent: number; toNext: number }

export function levelOf(xp: number): Level {
  const x = Math.max(0, Math.floor(xp))
  let level = 1
  while (levelStart(level + 1) <= x) level++
  const start = levelStart(level), span = levelStart(level + 1) - start, into = x - start
  return { level, title: LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)]!, xp: x, percent: Math.round((into / span) * 100), toNext: span - into }
}
