/* node --test src/components/kit/grid-logic.test.mjs */
import test from 'node:test'
import assert from 'node:assert/strict'
import { filterRows, sortRows, valuesOf, toCsv, mergeOrder, filterOn, readFilters } from './grid-logic.ts'

const cols = [
  { id: 'name', header: 'Name', value: r => r.name },
  { id: 'seats', header: 'Seats', type: 'number', value: r => r.seats },
  { id: 'at', header: 'When', type: 'date', value: r => r.at, text: r => r.at ? `on ${r.at.slice(0, 10)}` : '' },
]
const rows = [
  { name: 'DFD 10', seats: 5, at: '2026-05-05T18:00' }, { name: 'dfd 2', seats: 40, at: '2026-05-06T09:00' },
  { name: '', seats: null, at: null }, { name: 'Wave', seats: 0, at: '2026-05-05T08:00' },
]
const names = l => l.map(r => r.name)
const f = (filters, search, except) => names(filterRows(rows, cols, filters, search, except))

test('ticked values, blanks and none ticked', () => {
  assert.deepEqual(f({ name: { picked: ['Wave', ''] } }), ['', 'Wave'])
  assert.deepEqual(f({ name: { picked: [] } }), [])
  assert.equal(filterOn({ picked: [] }), true)
})
test('text conditions ignore case; an empty one does nothing', () => {
  assert.deepEqual(f({ name: { op: 'contains', a: 'DFD' } }), ['DFD 10', 'dfd 2'])
  assert.deepEqual(f({ name: { op: 'notContains', a: 'dfd' } }), ['', 'Wave'])
  assert.deepEqual(f({ name: { op: 'starts', a: 'w' } }), ['Wave'])
  assert.equal(f({ name: { op: 'equals', a: ' ' } }).length, 4)
})
test('numbers: 0 is a number, a blank never matches', () => {
  assert.deepEqual(f({ seats: { op: 'lte', a: '5' } }), ['DFD 10', 'Wave'])
  assert.deepEqual(f({ seats: { op: 'between', a: '1', b: '' } }), ['DFD 10', 'dfd 2'])
})
test('a date condition covers the whole day', () => {
  assert.deepEqual(f({ at: { op: 'lte', a: '2026-05-05' } }), ['DFD 10', 'Wave'])
  assert.deepEqual(f({ at: { op: 'equals', a: '2026-05-05' } }), ['DFD 10', 'Wave'])
})
test('columns combine, search needs every word, a column can be left out', () => {
  assert.deepEqual(f({ name: { op: 'contains', a: 'dfd' }, seats: { op: 'gte', a: '10' } }), ['dfd 2'])
  assert.deepEqual(f({}, 'wave 2026-05-05'), ['Wave'])
  assert.deepEqual(f({ name: { picked: [] } }, '', 'name').length, 4)
})
test('sort is natural, blanks stay last both ways, rows untouched', () => {
  assert.deepEqual(names(sortRows(rows, cols, { id: 'name', dir: 'asc' })), ['dfd 2', 'DFD 10', 'Wave', ''])
  assert.deepEqual(names(sortRows(rows, cols, { id: 'seats', dir: 'desc' })), ['dfd 2', 'DFD 10', 'Wave', ''])
  assert.equal(rows[0].name, 'DFD 10')
})
test('tick list: counted, in time order, blank last', () => {
  assert.deepEqual(valuesOf(rows, cols[2]), [{ label: 'on 2026-05-05', count: 2 }, { label: 'on 2026-05-06', count: 1 }, { label: '', count: 1 }])
})
test('export: quotes doubled, formulas made harmless, numbers left alone', () => {
  const csv = toCsv([{ name: '=HYPERLINK("x")', seats: -4, at: null }], cols)
  assert.equal(csv.split('\r\n')[1], `"'=HYPERLINK(""x"")","-4",""`)
})
test('saved order survives columns added and removed', () => {
  assert.deepEqual(mergeOrder(['c', 'gone', 'a'], ['a', 'b', 'c']), ['c', 'a', 'b'])
  assert.deepEqual(mergeOrder(undefined, ['a', 'b']), ['a', 'b'])
})
test('kept filters come back as they were; anything broken is left out', () => {
  const kept = { name: { picked: ['Wave', ''] }, seats: { op: 'between', a: '1', b: '9' }, at: { picked: [] } }
  assert.deepEqual(readFilters(JSON.stringify(kept)), kept)
  assert.deepEqual(readFilters(''), {})
  assert.deepEqual(readFilters('{oops'), {})
  assert.deepEqual(readFilters('[1]'), {})
  assert.deepEqual(readFilters(JSON.stringify({ a: null, b: { picked: 'x' }, c: { op: 3 }, seats: { op: 'gte', a: '5' } })), { seats: { op: 'gte', a: '5' } })
})
