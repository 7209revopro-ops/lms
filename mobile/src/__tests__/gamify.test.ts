import { XP, lessonsDone, levelOf, levelStart, totalXp } from '@/lib/gamify'

describe('levels', () => {
  it('start at 0, 100, 300, 600, 1000', () => {
    expect([1, 2, 3, 4, 5].map(levelStart)).toEqual([0, 100, 300, 600, 1000])
  })

  it('a new student is a level 1 Starter with the whole first level ahead', () => {
    expect(levelOf(0)).toMatchObject({ level: 1, title: 'Starter', into: 0, span: 100, percent: 0, toNext: 100 })
  })

  it('crosses into the next level exactly at its start', () => {
    expect(levelOf(99).level).toBe(1)
    expect(levelOf(100)).toMatchObject({ level: 2, title: 'Learner', into: 0, span: 200 })
  })

  it('reports progress inside a level', () => {
    expect(levelOf(450)).toMatchObject({ level: 3, into: 150, span: 300, percent: 50, toNext: 150 })
  })

  it('keeps the last title past the end of the list', () => {
    expect(levelOf(levelStart(20)).title).toBe('Legend')
  })

  it('treats negative or fractional XP safely', () => {
    expect(levelOf(-5).xp).toBe(0)
    expect(levelOf(100.9).xp).toBe(100)
  })
})

describe('xp', () => {
  it('counts lessons from the percentage and lesson count', () => {
    expect(lessonsDone({ progressPercent: 40, course: { lessonCount: 15 } })).toBe(6)
    expect(lessonsDone({ progressPercent: 40, course: {} })).toBe(0)
    expect(lessonsDone({ progressPercent: 140, course: { lessonCount: 10 } })).toBe(10)
  })

  it('prefers the exact count of completed lessons', () => {
    expect(lessonsDone({ progressPercent: 40, course: { lessonCount: 15 }, lessonsCompleted: 7 })).toBe(7)
    expect(lessonsDone({ progressPercent: 40, lessonsCompleted: 0 })).toBe(0)
  })

  it('adds a bonus for a finished course, achievements and active days', () => {
    const xp = totalXp({
      enrollments: [
        { progressPercent: 100, status: 'completed', course: { lessonCount: 10 } },
        { progressPercent: 50, course: { lessonCount: 4 } },
      ],
      achievementsEarned: 2,
      daysActive: 3,
    })
    expect(xp).toBe(10 * XP.lesson + XP.course + 2 * XP.lesson + 2 * XP.achievement + 3 * XP.activeDay)
  })
})
