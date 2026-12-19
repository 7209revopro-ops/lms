import type { CourseNode, LiveClass, ModuleNode } from '@shared'
import { tracksOf } from '@/components/continuity'

const NOW = Date.parse('2026-12-17T12:00:00Z')
const DAY = 86_400_000

const slot = (id: string, at: number, status = 'scheduled') =>
  ({ id, scheduledStart: new Date(at).toISOString(), durationMins: 60, status }) as unknown as LiveClass
const mod = (id: string, n: number, slots: LiveClass[], blocked = false) =>
  ({ id, title: `Module ${n}`, number: n, blocked, languages: [], sessionCount: slots.length,
    groups: [{ id: `g${id}`, title: 't', instructor: null, slots, bookedSlot: undefined }] }) as unknown as ModuleNode
const course = (modules: ModuleNode[]) => ({ id: 'c1', title: 'Forex', shared: false, instructors: [], modules }) as unknown as CourseNode

describe('module continuity', () => {
  it('moves on to module 2 once module 1 has no classes ahead', () => {
    const [tr] = tracksOf([course([
      mod('m1', 1, [slot('a', NOW - 3 * DAY)]),
      mod('m2', 2, [slot('b', NOW + DAY), slot('c', NOW + 2 * DAY), slot('d', NOW + 3 * DAY)]),
    ])], new Map(), NOW)
    expect(tr!.current.n).toBe(2)
    expect(tr!.modules.map(m => m.state)).toEqual(['done', 'current'])
    /* The next two classes of that module, soonest first. */
    expect(tr!.next.map(x => x.lc.id)).toEqual(['b', 'c'])
  })

  it('stays on module 1 while it still has classes ahead', () => {
    const [tr] = tracksOf([course([
      mod('m1', 1, [slot('a', NOW + DAY)]),
      mod('m2', 2, [slot('b', NOW + 2 * DAY)]),
    ])], new Map(), NOW)
    expect(tr!.current.n).toBe(1)
    expect(tr!.modules.map(m => m.state)).toEqual(['current', 'open'])
  })

  it('skips a locked module and orders modules by number', () => {
    const [tr] = tracksOf([course([
      mod('m3', 3, [slot('c', NOW + 2 * DAY)]),
      mod('m2', 2, [slot('b', NOW + DAY)], true),
      mod('m1', 1, [slot('a', NOW - DAY)]),
    ])], new Map(), NOW)
    expect(tr!.current.n).toBe(3)
    expect(tr!.modules.map(m => m.state)).toEqual(['done', 'locked', 'current'])
  })

  it('ignores cancelled classes and courses with nothing ahead', () => {
    expect(tracksOf([course([mod('m1', 1, [slot('a', NOW + DAY, 'cancelled'), slot('b', NOW - DAY)])])], new Map(), NOW)).toEqual([])
  })

  it('counts a class that is running right now as ahead', () => {
    const [tr] = tracksOf([course([mod('m1', 1, [slot('a', NOW - 30 * 60_000)])])], new Map(), NOW)
    expect(tr!.next.map(x => x.lc.id)).toEqual(['a'])
  })
})
