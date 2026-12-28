/* What the table does with its rows — filter, sort, export — kept apart from
   the drawing of it so it can be tested alone (grid-logic.test.mjs). */

export type CellValue = string | number | null | undefined
export type ColumnType = 'text' | 'number' | 'date'
/** What the rules need to know of a column. Dates are 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm' in the academy's own time,
    so comparing them as text is comparing them in time. */
export interface LogicColumn<T> { id: string; header: string; type?: ColumnType; value: (row: T) => CellValue; text?: (row: T) => string }

export type FilterOp = 'contains' | 'notContains' | 'equals' | 'starts' | 'gte' | 'lte' | 'between'
/** `picked`: the ticked labels (undefined = every one). `op` with `a`/`b`: the condition. Both must hold. */
export interface ColumnFilter { picked?: string[]; op?: FilterOp; a?: string; b?: string }
export type Filters = Record<string, ColumnFilter>
export interface Sort { id: string; dir: 'asc' | 'desc' }

export const isBlank = (v: CellValue) => v === null || v === undefined || v === ''
/** The words a cell shows — what the tick list offers and the search reads. '' for a blank. */
export function labelOf<T>(c: LogicColumn<T>, row: T): string {
  if (c.text) return c.text(row)
  const v = c.value(row)
  return isBlank(v) ? '' : String(v)
}
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
export const compareText = (a: string, b: string) => collator.compare(a, b)

/** A condition with nothing typed in it does not filter. */
export function conditionOn(f: ColumnFilter | undefined): boolean {
  if (!f?.op) return false
  return f.op === 'between' ? !!(f.a?.trim() || f.b?.trim()) : !!f.a?.trim()
}
/** Filters as they were kept, leaving out anything that is not one. */
export function readFilters(kept: string): Filters {
  let got: unknown
  try { got = JSON.parse(kept || '{}') } catch { return {} }
  if (!got || typeof got !== 'object' || Array.isArray(got)) return {}
  const words = (v: unknown) => v === undefined || typeof v === 'string'
  return Object.fromEntries(Object.entries(got as Filters).filter(([, f]) => !!f && typeof f === 'object' && words(f.op) && words(f.a) && words(f.b)
    && (f.picked === undefined || (Array.isArray(f.picked) && f.picked.every(p => typeof p === 'string')))))
}
export const filterOn = (f: ColumnFilter | undefined): boolean => !!f && (f.picked !== undefined || conditionOn(f))

function meets<T>(c: LogicColumn<T>, row: T, f: ColumnFilter): boolean {
  const a = (f.a ?? '').trim(), b = (f.b ?? '').trim()
  if (c.type === 'number' || c.type === 'date') {
    const v = c.value(row)
    if (isBlank(v)) return false
    const isDate = c.type === 'date'
    /* A day stands for the whole day: "on or before 5 May" keeps a class at 18:00 on 5 May. */
    const x = isDate ? String(v).slice(0, 10) : Number(v), lo = isDate ? a : Number(a), hi = isDate ? b : Number(b)
    if (!isDate && ((a && Number.isNaN(lo)) || (b && Number.isNaN(hi)))) return true
    if (f.op === 'equals') return x === lo
    if (f.op === 'gte') return x >= lo
    if (f.op === 'lte') return x <= lo
    if (f.op === 'between') return (!a || x >= lo) && (!b || x <= hi)
    return true
  }
  const s = labelOf(c, row).toLowerCase(), q = a.toLowerCase()
  if (f.op === 'contains') return s.includes(q)
  if (f.op === 'notContains') return !s.includes(q)
  if (f.op === 'equals') return s === q
  if (f.op === 'starts') return s.startsWith(q)
  return true
}

/** `except`: leave one column's own filter out — its tick list offers what the OTHER filters leave, as in Excel. */
export function filterRows<T>(rows: T[], cols: LogicColumn<T>[], filters: Filters, search = '', except?: string): T[] {
  const on = cols.filter(c => c.id !== except && filterOn(filters[c.id]))
    .map(c => ({ c, f: filters[c.id]!, picked: filters[c.id]!.picked && new Set(filters[c.id]!.picked) }))
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!on.length && !words.length) return rows
  return rows.filter(row => {
    for (const { c, f, picked } of on) {
      if (picked && !picked.has(labelOf(c, row))) return false
      if (conditionOn(f) && !meets(c, row, f)) return false
    }
    if (!words.length) return true
    const hay = cols.map(c => labelOf(c, row)).join('\n').toLowerCase()
    return words.every(w => hay.includes(w))
  })
}

/** Blanks last whichever way it is sorted, and equal rows keep their order. */
export function sortRows<T>(rows: T[], cols: LogicColumn<T>[], sort: Sort | null): T[] {
  const c = sort && cols.find(x => x.id === sort.id)
  if (!sort || !c) return rows
  const way = sort.dir === 'asc' ? 1 : -1
  return rows.map(row => ({ row, v: c.value(row) })).sort((x, y) => {
    const bx = isBlank(x.v), by = isBlank(y.v)
    if (bx || by) return bx === by ? 0 : bx ? 1 : -1
    if (typeof x.v === 'number' && typeof y.v === 'number') return (x.v - y.v) * way
    return compareText(String(x.v), String(y.v)) * way
  }).map(x => x.row)
}

/** The tick list of a column: each label once, how many rows carry it, blanks last. */
export function valuesOf<T>(rows: T[], c: LogicColumn<T>): { label: string; count: number }[] {
  const m = new Map<string, { count: number; v: CellValue }>()
  for (const row of rows) {
    const l = labelOf(c, row), at = m.get(l)
    if (at) at.count++
    else m.set(l, { count: 1, v: c.value(row) })
  }
  return [...m].sort(([la, a], [lb, b]) => {
    if (!la || !lb) return la === lb ? 0 : la ? -1 : 1
    return typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : compareText(c.type === 'date' ? String(a.v) : la, c.type === 'date' ? String(b.v) : lb)
  }).map(([label, x]) => ({ label, count: x.count }))
}

/** A cell that starts like a formula gets a ' in front, so opening the file in Excel cannot run it. */
export function toCsv<T>(rows: T[], cols: LogicColumn<T>[]): string {
  const cell = (v: string, number: boolean) => `"${(!number && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`
  return [cols.map(c => cell(c.header, false)), ...rows.map(r => cols.map(c => cell(labelOf(c, r), typeof c.value(r) === 'number')))].map(l => l.join(',')).join('\r\n')
}

/** Saved column order, with columns added since put where the page has them and removed ones dropped. */
export function mergeOrder(saved: string[] | undefined, ids: string[]): string[] {
  if (!saved) return ids
  const out = saved.filter((x, i) => ids.includes(x) && saved.indexOf(x) === i)
  ids.forEach((x, i) => { if (!out.includes(x)) { const before = ids.slice(0, i).reverse().find(y => out.includes(y)); out.splice(before ? out.indexOf(before) + 1 : 0, 0, x) } })
  return out
}
