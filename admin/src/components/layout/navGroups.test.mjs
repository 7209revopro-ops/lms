/* bun test src/components/layout — the new menu may move a page, never lose or add one. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagesFor } from './navAccess.ts'
import { PERSONAL, dockFor, findPages, menuFor, within } from './navGroups.ts'

const only = (...resources) => resources.map(resource => ({ resource, read: true, list: true, create: false, update: false, delete: false }))
const PEOPLE = {
  'super admin': { role: 'super_admin' }, admin: { role: 'admin' }, support: { role: 'support' }, manager: { role: 'sub_admin' },
  'manager who teaches': { role: 'sub_admin', alsoTeaches: true }, instructor: { role: 'instructor' },
  'custom admin': { role: 'admin', permissions: only('orders', 'users') }, 'custom instructor': { role: 'instructor', permissions: only('live-classes') }, 'nothing allowed': { role: 'admin', permissions: [] },
}
for (const [name, user] of Object.entries(PEOPLE)) {
  test(`${name}: same pages as the old menu`, () => {
    const { main, bottom } = pagesFor(user), { groups, pages } = menuFor(user)
    const old = [...main, ...bottom].map(p => p.href), now = groups.flatMap(g => g.items.flatMap(i => i.tabs.map(t => t.href)))
    assert.equal(new Set(now).size, now.length, 'a page is listed twice')
    const expected = new Set(old.filter(h => !PERSONAL.has(h)))
    if (user.role === 'instructor') expected.add('/')
    assert.deepEqual([...now].sort(), [...expected].sort())
    assert.ok(!groups.some(g => g.name === 'More'), 'a page has no place in the new menu')
    for (const h of old) assert.ok(pages.some(p => p.href === h), `${h} cannot be found by search`)
  })
}
test('a super admin sees 28 menu items', () => assert.equal(menuFor({ role: 'super_admin' }).groups.flatMap(g => g.items).length, 28))
test('search knows old names, and a page inside another', () => {
  const { pages } = menuFor({ role: 'super_admin' })
  assert.equal(findPages(pages, 'users')[0].href, '/users')
  assert.equal(findPages(pages, 'dupl')[0].href, '/duplicates')
  assert.equal(findPages(pages, 'mentor kpis')[0].href, '/mentor-kpis')
  assert.deepEqual(findPages(pages, ' '), [])
  assert.ok(within('/courses/12', '/courses')); assert.ok(!within('/courses', '/'))
})

test('the bottom bar holds at most four pages, all ones the person may open', () => {
  for (const user of Object.values(PEOPLE)) {
    const { groups, allowed } = menuFor(user), dock = dockFor(groups, user.role)
    assert.ok(dock.length <= 4 && dock.every(i => allowed.has(i.tabs[0].href)))
  }
  assert.deepEqual(dockFor(menuFor({ role: 'instructor' }).groups, 'instructor').map(i => i.short), ['My day', 'Classes', 'Calendar', 'Messages'].map(x => x === 'My day' ? 'Home' : x))
})
