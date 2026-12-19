/* XP and levels: a game layer drawn entirely from what the student has
   really done, so it never disagrees with their progress. The rules are
   kept simple enough to say in one line in the app:

     10 XP a lesson · 100 XP a finished course · 25 XP an achievement
     · 5 XP a day you learned

   Level n starts at 50·n·(n−1) XP: 0, 100, 300, 600, 1000, 1500, … so each
   level asks a little more than the last. */

export const XP = { lesson: 10, course: 100, achievement: 25, activeDay: 5 } as const

export const LEVEL_TITLES = ['Starter', 'Learner', 'Explorer', 'Achiever', 'Specialist', 'Expert', 'Master', 'Legend'] as const

export interface XpInput {
  enrollments: {
    progressPercent: number; status?: string; course?: { lessonCount?: number } | null
    /** The exact count, when known (the course's progress); preferred over the estimate. */
    lessonsCompleted?: number
  }[]
  achievementsEarned?: number
  daysActive?: number
}

/** Lessons done in one enrolment: the exact count when known, else an
    estimate from its percentage and lesson count. */
export function lessonsDone(e: XpInput['enrollments'][number]): number {
  if (e.lessonsCompleted !== undefined) return Math.max(0, e.lessonsCompleted)
  const n = e.course?.lessonCount ?? 0
  if (!n) return 0
  return Math.round((Math.max(0, Math.min(100, e.progressPercent)) / 100) * n)
}

export function totalXp({ enrollments, achievementsEarned = 0, daysActive = 0 }: XpInput): number {
  let xp = 0
  for (const e of enrollments) {
    xp += lessonsDone(e) * XP.lesson
    if (e.status === 'completed' || e.progressPercent >= 100) xp += XP.course
  }
  return xp + achievementsEarned * XP.achievement + daysActive * XP.activeDay
}

/** The XP at which a level starts. */
export const levelStart = (level: number) => 50 * level * (level - 1)

export interface Level {
  level: number
  title: string
  xp: number
  /** XP earned inside this level, and the size of the level. */
  into: number
  span: number
  /** 0–100 towards the next level. */
  percent: number
  toNext: number
}

export function levelOf(xp: number): Level {
  const x = Math.max(0, Math.floor(xp))
  let level = 1
  while (levelStart(level + 1) <= x) level++
  const start = levelStart(level)
  const span = levelStart(level + 1) - start
  const into = x - start
  return {
    level,
    title: LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)]!,
    xp: x, into, span,
    percent: Math.round((into / span) * 100),
    toNext: span - into,
  }
}
