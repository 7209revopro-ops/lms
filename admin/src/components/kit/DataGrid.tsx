'use client'
/* ─────────────────────────────────────────────────────────────
   The admin's one table (the user, 2026-12-22: "the table columns will edit
   like excel and filter like excel"):

   - a column is dragged by its heading to move it and by its edge to size it;
     its menu sorts, filters, freezes and hides it. The layout is remembered
     per table in this browser, and so are the filters (the user,
     2026-12-28), until removed: each stays in sight above the table;
   - a cell is reached with the arrow keys, opened with a double click, Enter,
     F2 or by typing, and saved with Enter or Tab. Only columns given `edit`
     open, and one cell is saved at a time through the page's own API call, so
     the server's rules still decide. A refused save puts the old value back
     and says why; the last save can be undone.

   Rows come a page at a time from the server (`server`, see server-rows.ts),
   or all at once (`rows`) and are paged here. Filters and sorting always look
   through every row, not only the page on screen.
───────────────────────────────────────────────────────────── */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointer, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Columns3, Download, EyeOff, Filter, Loader2, Pencil, Pin, PinOff, Undo2, X } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { keepView, keptView } from '@/lib/keptViews'
import { useIsMobile } from '@/hooks/useIsMobile'
import { KButton, KEmpty, KIconButton, KInput, KSearch, KSelect } from './controls'
import { AnimatePresence, motion } from 'framer-motion'
import { SPRING } from './motion'
import { KPopover } from './overlays'
import { SIZES, usePageSize, type PageSize, type ServerRows } from './server-rows'
import { readFilters, conditionOn, filterOn, filterRows, isBlank, labelOf, mergeOrder, sortRows, toCsv, valuesOf, type ColumnFilter, type FilterOp, type Filters, type LogicColumn, type Sort } from './grid-logic'

export interface CellEdit<T> {
  kind: 'text' | 'number' | 'date' | 'select'
  options?: ReadonlyArray<{ value: string; label: string }> | ((row: T) => ReadonlyArray<{ value: string; label: string }>)
  /** What the editor opens with, when it is not `value` (an id behind a name). */
  from?: (row: T) => string
  can?: (row: T) => boolean
  /** A sentence to show instead of saving, or null. */
  check?: (value: string, row: T) => string | null
  /** Resolves once the page's rows carry the new value; throws an Error with words for the person if refused. */
  save: (row: T, value: string) => Promise<unknown>
}
export interface GridColumn<T> extends LogicColumn<T> {
  cell?: (row: T) => ReactNode
  width?: number
  /** The column that names the row: always shown. */
  main?: boolean
  noFilter?: boolean
  edit?: CellEdit<T>
}
interface Layout { order?: string[]; widths: Record<string, number>; hidden: string[]; frozen: number; sort: Sort | null }
interface Props<T> {
  /** Names the saved layout; keep it the same between releases. */
  id: string; label: string
  /** Every row; or `server` for a page at a time. */
  rows?: T[]; server?: ServerRows<T>
  columns: GridColumn<T>[]; rowId: (row: T) => string
  search?: string; filters?: Filters; onFilters?: (f: Filters) => void
  onOpen?: (row: T) => void
  bulk?: (rows: T[], clear: () => void) => ReactNode
  loading?: boolean; error?: string; onRetry?: () => void
  empty?: ReactNode; total?: number
  frozen?: number; sort?: Sort; height?: string; exportName?: string
  /** On a phone: a row drawn the page's own way, and a heading wherever its value changes from one row to the next. */
  phoneCard?: (row: T) => ReactNode; phoneGroup?: (row: T) => string
}

const ROW = 46, HEAD = 42, TICK = 44, OVER = 8, MIN = 72, MAX = 640
const store = (id: string) => `lms-grid:${id}`
const clamp = (n: number) => Math.max(MIN, Math.min(MAX, Math.round(n)))
const NONE: unknown[] = []
/** The server's own words for what went wrong. */
const said = (e: unknown) => (e as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message
const isLayout = (x: unknown): x is Layout => { const l = x as Layout | null; return !!l && typeof l === 'object' && !!l.widths && typeof l.widths === 'object' && Array.isArray(l.hidden) && typeof l.frozen === 'number' }

/* On the window, not the heading: a release outside it, or after the browser took the pointer back, must still end the drag. */
function follow(move: (e: PointerEvent) => void, end: (e: PointerEvent) => void) {
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end)
  return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }
}

export function DataGrid<T>(props: Props<T>) {
  const { id, label, server, columns, rowId, search = '', onOpen, bulk, empty, height = '68vh', exportName } = props
  const rows = server?.rows ?? props.rows ?? (NONE as T[]), total = server?.total ?? props.total
  const fresh = useCallback((): Layout => ({ widths: {}, hidden: [], frozen: props.frozen ?? 1, sort: props.sort ?? null }), [props.frozen, props.sort?.id, props.sort?.dir]) // eslint-disable-line react-hooks/exhaustive-deps
  const [layout, setLayoutState] = useState<Layout>(fresh)
  /* After mount, not in useState: the server has no localStorage and the two first renders must agree. */
  useEffect(() => { try { const l: unknown = JSON.parse(localStorage.getItem(store(id)) ?? 'null'); if (isLayout(l)) setLayoutState({ ...l, sort: l.sort ?? null }) } catch { /* unreadable: the page's own layout */ } }, [id])
  const setLayout = useCallback((up: (l: Layout) => Layout) => setLayoutState(l => { const n = up(l); try { localStorage.setItem(store(id), JSON.stringify(n)) } catch { /* not kept */ } return n }), [id])

  /* By page too: the students of one course are not filtered by what was ticked on another. */
  const [own, setOwn] = useState<Filters>({}), keptAs = `#${id}@${usePathname()}`
  useEffect(() => { setOwn(readFilters(keptView(keptAs))) }, [keptAs])
  const keepOwn = (f: Filters) => { setOwn(f); keepView(keptAs, Object.keys(f).length ? JSON.stringify(f) : '') }
  const filters = props.filters ?? own, setFilters = props.onFilters ?? keepOwn
  const setFilter = (cid: string, f: ColumnFilter | undefined) => { const n = { ...filters }; if (f && (f.picked || f.op)) n[cid] = f; else delete n[cid]; setFilters(n) }

  const phone = useIsMobile(640)
  const order = useMemo(() => mergeOrder(layout.order, columns.map(c => c.id)), [layout.order, columns])
  const shown = useMemo(() => order.map(x => columns.find(c => c.id === x)!).filter(c => c.main || !layout.hidden.includes(c.id)), [order, columns, layout.hidden])
  const filtered = useMemo(() => filterRows(rows, columns, filters, search), [rows, columns, filters, search])
  const sorted = useMemo(() => sortRows(filtered, columns, layout.sort), [filtered, columns, layout.sort])

  /* ── Pages ── */
  const [menu, setMenu] = useState<string | null>(null)
  const [size, setSize] = usePageSize(id), [ownPage, setOwnPage] = useState(1)
  /* The page's own order is the server's; any other has to look at every row, and so do a filter and a column's list of values. */
  const looks = !!search.trim() || columns.some(c => filterOn(filters[c.id])) || (!!layout.sort && (layout.sort.id !== props.sort?.id || layout.sort.dir !== props.sort?.dir))
  const needs = looks || !!menu?.startsWith('col:'), needAll = server?.needAll
  useEffect(() => { needAll?.(needs) }, [needAll, needs])
  /** Rows of one page only, while every row is needed: they are on their way. */
  const waits = !!server && needs && !server.whole
  const loading = server ? server.loading && !server.error || (looks && waits && !server.error) : props.loading
  const error = server ? (server.error ? said(server.error) ?? 'The server did not answer. Try again in a moment.' : undefined) : props.error, onRetry = server ? server.refetch : props.onRetry
  const paged = !!server && !server.whole, count = paged ? server.total : sorted.length
  const pages = Math.max(1, size ? Math.ceil(count / size) : 1), page = Math.min(paged ? server.page : ownPage, pages)
  const setPage = (n: number) => { if (paged) server.setPage(n); else setOwnPage(n); setPicked(new Set()); setAt(null); if (box.current) box.current.scrollTop = 0 }
  const list = useMemo(() => (paged || !size ? sorted : sorted.slice((page - 1) * size, page * size)), [paged, sorted, size, page])
  /* Other words or filters start at the first page; so does leaving the server's pages for every row. */
  const asked = JSON.stringify([filters, search, layout.sort, paged])
  useEffect(() => { setOwnPage(1) }, [asked])

  const [picked, setPicked] = useState<Set<string>>(new Set())
  /* Only rows still in the list: a bulk action must never reach one that a filter has hidden. */
  const chosen = useMemo(() => picked.size ? list.filter(r => picked.has(rowId(r))) : [], [list, picked, rowId])

  const [live, setLive] = useState<{ id: string; w: number } | null>(null)
  const widthOf = (c: GridColumn<T>) => (live?.id === c.id ? live.w : layout.widths[c.id] ?? c.width ?? 160)
  const lead = bulk ? TICK : 0
  /* Frozen columns may not fill the screen, or there would be nowhere left to scroll the others. */
  const [boxW, setBoxW] = useState(0)
  const lefts: number[] = []; { let x = lead; for (const c of shown) { lefts.push(x); x += widthOf(c) } }
  const frozen = shown.slice(0, layout.frozen).reduce((n, c, i) => (n === i && (!boxW || lefts[i]! + widthOf(c) <= boxW * 0.7) ? n + 1 : n), 0)
  const full = lead + shown.reduce((n, c) => n + widthOf(c), 0)

  /* Only the rows in view are drawn, so thousands stay quick. */
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, h: 600 })
  const drawn = !loading && !error && list.length > 0 && !phone
  useEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => { setView({ top: el.scrollTop, h: el.clientHeight }); setBoxW(el.clientWidth) }
    read(); el.addEventListener('scroll', read, { passive: true })
    const ro = new ResizeObserver(read); ro.observe(el)
    return () => { el.removeEventListener('scroll', read); ro.disconnect() }
  }, [drawn])
  const first = Math.max(0, Math.floor(view.top / ROW) - OVER), last = Math.min(list.length, Math.ceil((view.top + view.h) / ROW) + OVER)

  /* ── Cells ── by row id and column id, so a sort or a refresh does not move the place to another row. */
  const [at, setAt] = useState<{ r: string; c: string } | null>(null)
  const [editing, setEditing] = useState<{ start?: string } | null>(null)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState<Record<string, string>>({})
  const [undo, setUndo] = useState<{ col: string; row: string; name: string; header: string; back: string } | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const pos = at ? { r: list.findIndex(r => rowId(r) === at.r), c: shown.findIndex(c => c.id === at.c) } : null
  const mainCol = shown.find(c => c.main) ?? shown[0]
  const canEdit = (c: GridColumn<T>, row: T) => !!c.edit && (c.edit.can?.(row) ?? true) && !((`${rowId(row)}|${c.id}`) in saving)
  const rawOf = (c: GridColumn<T>, row: T) => { if (c.edit?.from) return c.edit.from(row); const v = c.value(row); return isBlank(v) ? '' : String(v) }
  const optionsOf = (c: GridColumn<T>, row: T) => (typeof c.edit?.options === 'function' ? c.edit.options(row) : c.edit?.options ?? [])

  const goTo = (r: number, c: number) => {
    const row = list[Math.max(0, Math.min(list.length - 1, r))], ci = Math.max(0, Math.min(shown.length - 1, c)), col = shown[ci], el = box.current
    if (!row || !col) return
    setAt({ r: rowId(row), c: col.id }); setEditing(null); setProblem('')
    if (!el) return
    const y = Math.max(0, Math.min(list.length - 1, r)) * ROW
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + ROW + HEAD > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW + HEAD - el.clientHeight
    if (ci >= frozen) {
      const x = lefts[ci]!, w = widthOf(col), held = frozen ? lefts[frozen - 1]! + widthOf(shown[frozen - 1]!) : lead
      if (x - held < el.scrollLeft) el.scrollLeft = x - held
      else if (x + w > el.scrollLeft + el.clientWidth) el.scrollLeft = x + w - el.clientWidth
    }
  }
  const begin = (c: GridColumn<T>, row: T) => { clearTimeout(opening.current); setAt({ r: rowId(row), c: c.id }); setProblem(''); setEditing({}) }
  /* A name that can be edited waits a moment before it opens the row: a double click means edit. */
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(opening.current), [])
  const openRow = (c: GridColumn<T>, row: T, mouse: boolean) => { clearTimeout(opening.current); if (mouse && canEdit(c, row)) opening.current = setTimeout(() => onOpen?.(row), 230); else onOpen?.(row) }
  const focusBox = () => box.current?.focus({ preventScroll: true })

  const write = async (c: GridColumn<T>, row: T, value: string, keepUndo: boolean) => {
    const key = `${rowId(row)}|${c.id}`, back = rawOf(c, row), name = mainCol ? labelOf(mainCol, row) : ''
    const words = c.edit!.kind === 'select' ? optionsOf(c, row).find(o => o.value === value)?.label ?? value : value
    setSaving(s => ({ ...s, [key]: words })); setProblem(''); setUndo(null)
    try {
      await c.edit!.save(row, value)
      if (alive.current && keepUndo) setUndo({ col: c.id, row: rowId(row), name, header: c.header, back })
    } catch (e) {
      if (alive.current) setProblem(`${c.header} was not changed${name ? ` for ${name}` : ''}. ${e instanceof Error && e.message ? e.message : 'Try again.'}`)
    } finally {
      if (alive.current) setSaving(s => { const n = { ...s }; delete n[key]; return n })
    }
  }
  /** False when the value will not do: the editor stays open with the reason under the table. */
  const commit = (c: GridColumn<T>, row: T, value: string): boolean => {
    const v = c.edit!.kind === 'text' ? value.trim() : value
    if (v === rawOf(c, row)) { setEditing(null); setProblem(''); return true }
    const no = c.edit!.kind === 'number' && v !== '' && Number.isNaN(Number(v)) ? 'Enter a number.' : c.edit!.check?.(v, row) ?? null
    if (no) { setProblem(no); return false }
    setEditing(null); void write(c, row, v, true)
    return true
  }
  const undoLast = () => {
    const u = undo, c = u && columns.find(x => x.id === u.col), row = u && rows.find(r => rowId(r) === u.row)
    if (u && c?.edit && row) void write(c, row, u.back, false)
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== box.current) return
    const cmd = e.ctrlKey || e.metaKey
    if (cmd && e.key.toLowerCase() === 'z' && undo) { e.preventDefault(); undoLast(); return }
    if (!pos || pos.r < 0 || pos.c < 0) { if (e.key.startsWith('Arrow')) { e.preventDefault(); goTo(first && Math.ceil(view.top / ROW), 0) } return }
    const row = list[pos.r]!, col = shown[pos.c]!, page = Math.max(1, Math.floor(view.h / ROW) - 2)
    const to: Record<string, [number, number]> = {
      ArrowDown: [cmd ? list.length - 1 : pos.r + 1, pos.c], ArrowUp: [cmd ? 0 : pos.r - 1, pos.c], ArrowRight: [pos.r, cmd ? shown.length - 1 : pos.c + 1], ArrowLeft: [pos.r, cmd ? 0 : pos.c - 1],
      PageDown: [pos.r + page, pos.c], PageUp: [pos.r - page, pos.c], Home: [cmd ? 0 : pos.r, 0], End: [cmd ? list.length - 1 : pos.r, shown.length - 1],
    }
    if (to[e.key]) { e.preventDefault(); goTo(...to[e.key]!); return }
    if (cmd && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) { e.preventDefault(); void navigator.clipboard?.writeText(labelOf(col, row)).catch(() => {}); return }
    if (e.key === 'Escape') { setProblem(''); return }
    if (e.key === ' ' && bulk && !(canEdit(col, row) && col.edit!.kind === 'text')) { e.preventDefault(); toggle(row); return }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); if (canEdit(col, row)) setEditing({}); else if (e.key === 'Enter') onOpen?.(row); return }
    if (e.key.length === 1 && !cmd && !e.altKey && canEdit(col, row) && (col.edit!.kind === 'text' || col.edit!.kind === 'number')) { e.preventDefault(); setEditing({ start: e.key }) }
  }
  const toggle = (row: T) => setPicked(p => { const n = new Set(p), k = rowId(row); if (n.has(k)) n.delete(k); else n.add(k); return n })

  /* ── Headings: drag the edge to size, the heading to move ── */
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null)
  const stretch = (e: RPointer<HTMLElement>, c: GridColumn<T>) => {
    e.preventDefault(); e.stopPropagation()
    const el = e.currentTarget, from = e.clientX, w0 = widthOf(c)
    let w = w0
    el.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => { w = clamp(w0 + m.clientX - from); setLive({ id: c.id, w }) }
    const end = (m: PointerEvent) => {
      stop()
      setLive(null); if (m.type === 'pointerup' && w !== w0) setLayout(l => ({ ...l, widths: { ...l.widths, [c.id]: w } }))
    }
    const stop = follow(move, end)
  }
  /** As wide as the longest text of its rows, up to a limit — a double click on the edge. */
  const fit = (c: GridColumn<T>) => {
    const ctx = document.createElement('canvas').getContext('2d')
    if (!ctx || !box.current) return
    ctx.font = `600 14px ${getComputedStyle(box.current).fontFamily}`
    const w = list.slice(0, 500).reduce((m, r) => Math.max(m, ctx.measureText(labelOf(c, r)).width + 44), ctx.measureText(c.header).width + 76)
    setLayout(l => ({ ...l, widths: { ...l.widths, [c.id]: clamp(w) } }))
  }
  const place = (cid: string, before: string | null) => setLayout(l => { const o = mergeOrder(l.order, columns.map(c => c.id)).filter(x => x !== cid); o.splice(before ? o.indexOf(before) : o.length, 0, cid); return { ...l, order: o } })
  /** The frozen part keeps its other columns when one inside it is hidden or comes back. */
  const show = (cid: string, on: boolean) => setLayout(l => {
    const before = order.slice(0, order.indexOf(cid)).filter(x => !l.hidden.includes(x) || columns.find(c => c.id === x)?.main).length
    return { ...l, hidden: on ? l.hidden.filter(h => h !== cid) : [...l.hidden, cid], frozen: before < l.frozen ? Math.max(0, l.frozen + (on ? 1 : -1)) : l.frozen }
  })
  const step = (cid: string, by: -1 | 1) => { const i = shown.findIndex(c => c.id === cid); place(cid, by < 0 ? shown[i - 1]?.id ?? cid : shown[i + 2]?.id ?? null) }
  const heads = useRef<HTMLDivElement>(null), moved = useRef(false)
  const carry = (e: RPointer<HTMLElement>, c: GridColumn<T>) => {
    if (e.button !== 0 || e.pointerType === 'touch') return
    const from = e.clientX, el = e.currentTarget
    let over = -1
    moved.current = false
    /* From the start: a quick flick leaves the heading before its first move is reported. */
    el.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => {
      if (over < 0 && Math.abs(m.clientX - from) < 6) return
      moved.current = true
      const cells = [...(heads.current?.querySelectorAll<HTMLElement>('[data-head]') ?? [])]
      over = cells.reduce((n, h, i) => { const b = h.getBoundingClientRect(); return m.clientX > b.left + b.width / 2 ? i + 1 : n }, 0)
      setDrag({ id: c.id, over })
    }
    const end = (m: PointerEvent) => {
      stop()
      setDrag(null); setTimeout(() => { moved.current = false })   // after the click that follows a release
      if (m.type === 'pointerup' && over >= 0) { const before = shown[over]?.id ?? null; if (before !== c.id) place(c.id, before) }
    }
    const stop = follow(move, end)
  }
  const sortBy = (cid: string, dir?: 'asc' | 'desc') => setLayout(l => ({ ...l, sort: dir ? { id: cid, dir } : l.sort?.id !== cid ? { id: cid, dir: 'asc' } : l.sort.dir === 'asc' ? { id: cid, dir: 'desc' } : null }))

  const anchor = useRef<HTMLElement | null>(null)
  const openMenu = (key: string, el: HTMLElement) => { anchor.current = el; setMenu(m => (m === key ? null : key)) }
  const closeMenu = useCallback(() => setMenu(null), [])
  const menuCol = menu?.startsWith('col:') ? columns.find(c => c.id === menu.slice(4)) : undefined
  const onFilters = columns.filter(c => filterOn(filters[c.id]))

  const [exporting, setExporting] = useState(false)
  const save = async () => {
    let out = sorted
    if (paged) {
      setExporting(true)
      try { out = await server.every() } catch { setProblem('The export could not read every row. Try again.'); return } finally { setExporting(false) }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\ufeff' + toCsv(out, shown)], { type: 'text/csv;charset=utf-8' }))
    a.download = `${exportName ?? id}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const cellOf = (c: GridColumn<T>, row: T) => {
    const wait = saving[`${rowId(row)}|${c.id}`]
    if (wait !== undefined) return <span className="flex items-center gap-1.5 text-k-mute"><Loader2 size={13} className="flex-none animate-spin" aria-hidden /><span className="truncate">{wait || 'Clearing'}</span></span>
    return c.cell ? c.cell(row) : labelOf(c, row) || <span className="text-k-mute">—</span>
  }

  return (
    <section aria-label={label} className="min-w-0">
      {/* ── What is filtered, and the table's own tools ── */}
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <AnimatePresence initial={false} mode="popLayout">{onFilters.map(c => (
          <motion.span layout key={c.id} initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} transition={SPRING} className="inline-flex min-h-8 items-center rounded-full bg-k-tint pl-3 pr-1 text-[13px] font-semibold text-k-link">
            <button type="button" onClick={e => openMenu(`col:${c.id}`, e.currentTarget)}>{c.header}: {filterWords(filters[c.id]!)}</button>
            <button type="button" aria-label={`Remove the ${c.header} filter`} onClick={() => setFilter(c.id, undefined)} className="ml-1 grid h-6 w-6 place-items-center rounded-full hover:bg-k-card"><X size={13} /></button>
          </motion.span>
        ))}</AnimatePresence>
        {onFilters.length > 1 && <button type="button" onClick={() => setFilters({})} className="min-h-8 px-1 text-[13px] font-semibold text-k-link hover:underline">Clear all</button>}
        <span className="flex-1" />
        <KButton small tone="quiet" icon={<Columns3 size={16} />} aria-expanded={menu === 'cols'} onClick={e => openMenu('cols', e.currentTarget)}>{phone ? 'Sort and filter' : 'Columns'}</KButton>
        {exportName && <KButton small tone="quiet" icon={<Download size={16} />} disabled={!list.length} busy={exporting} onClick={() => void save()}>Export</KButton>}
      </div>

      {/* ── The table ── */}
      <div className="overflow-hidden rounded-[14px] border border-k-line bg-k-card">
        {error ? <KEmpty title="Could not load this list" body={error} action={onRetry && <KButton onClick={onRetry}>Try again</KButton>} />
          : loading ? <div role="status" aria-label="Loading" className="divide-y divide-k-line">{Array.from({ length: 8 }, (_, i) => <div key={i} className="flex h-[46px] items-center gap-6 px-4">{[28, 18, 14, 12].map(w => <span key={w} className="h-3 animate-pulse rounded bg-k-raise" style={{ width: `${w}%` }} />)}</div>)}</div>
          : !rows.length ? empty ?? <KEmpty title="Nothing here yet" />
          : !list.length ? <KEmpty icon={<Filter size={26} />} title="No rows match" body={onFilters.length ? 'Remove a filter to see more.' : 'Try other words in the search.'} action={onFilters.length ? <KButton onClick={() => setFilters({})}>Clear filters</KButton> : undefined} />
          : phone ? <PhoneRows list={list} columns={shown} rowId={rowId} cellOf={cellOf} onOpen={onOpen} card={props.phoneCard} group={props.phoneGroup} />
          : (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} ref={box} role="grid" aria-label={label} tabIndex={0} aria-rowcount={list.length + 1} aria-colcount={shown.length + (bulk ? 1 : 0)} aria-multiselectable={bulk ? true : undefined}
              aria-activedescendant={pos && pos.r >= first && pos.r < last && pos.c >= 0 ? `${id}-${pos.r}-${pos.c}` : undefined}
              onKeyDown={onKey} className="relative overflow-auto outline-offset-[-2px]" style={{ maxHeight: height }}>
              <div style={{ width: full, minWidth: '100%' }}>
                <div ref={heads} role="row" aria-rowindex={1} className="sticky top-0 z-20 flex border-b border-k-line bg-k-card" style={{ height: HEAD }}>
                  {bulk && <div role="columnheader" className="sticky left-0 z-10 grid flex-none place-items-center bg-k-card" style={{ width: TICK }}>
                    <Tick label="Select every row shown" on={chosen.length === list.length} part={chosen.length > 0 && chosen.length < list.length} flip={() => setPicked(chosen.length === list.length ? new Set() : new Set(list.map(rowId)))} />
                  </div>}
                  {shown.map((c, i) => {
                    const on = layout.sort?.id === c.id ? layout.sort.dir : null, f = filterOn(filters[c.id]), Arrow = on === 'asc' ? ArrowUp : ArrowDown
                    return (
                      <div key={c.id} data-head={c.id} role="columnheader" aria-colindex={i + 1 + (bulk ? 1 : 0)} aria-sort={on ? (on === 'asc' ? 'ascending' : 'descending') : 'none'}
                        className={cn('group relative flex flex-none items-center bg-k-card pl-3.5 pr-2 text-[13px] font-semibold text-k-mute', i < frozen && 'sticky z-10', i === frozen - 1 && 'border-r border-k-line', drag?.id === c.id && 'opacity-50')}
                        style={{ width: widthOf(c), ...(i < frozen ? { left: lefts[i] } : {}) }}>
                        {drag && drag.over === i && <span aria-hidden className="absolute inset-y-1 left-0 w-[3px] rounded bg-k-blue" />}
                        {drag && drag.over === shown.length && i === shown.length - 1 && <span aria-hidden className="absolute inset-y-1 right-0 w-[3px] rounded bg-k-blue" />}
                        <button type="button" onPointerDown={e => carry(e, c)} onClick={() => { if (moved.current) { moved.current = false; return } sortBy(c.id) }} title="Click to sort, drag to move"
                          className={cn('flex h-full min-w-0 flex-1 touch-pan-x select-none items-center gap-1 hover:text-k-ink', c.type === 'number' && 'justify-end')}>
                          <span className="truncate">{c.header}</span>{on && <Arrow size={14} aria-hidden className="flex-none text-k-link" />}
                        </button>
                        <button type="button" aria-label={`${c.header}: sort, filter and more${f ? ', filtered' : ''}`} aria-expanded={menu === `col:${c.id}`} onClick={e => openMenu(`col:${c.id}`, e.currentTarget)}
                          className={cn('ml-0.5 grid h-7 w-6 flex-none place-items-center rounded-[6px] hover:bg-k-raise hover:text-k-ink', f && 'bg-k-tint text-k-link')}>{f ? <Filter size={13} fill="currentColor" /> : <ChevronDown size={14} />}</button>
                        <span aria-hidden onPointerDown={e => stretch(e, c)} onDoubleClick={() => fit(c)} title="Drag to size, double click to fit"
                          className={cn('absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize touch-none after:absolute after:inset-y-2.5 after:left-[3px] after:w-px after:bg-k-line hover:after:inset-y-0 hover:after:w-0.5 hover:after:bg-k-blue', live?.id === c.id && 'after:!inset-y-0 after:!bg-k-blue')} />
                      </div>
                    )
                  })}
                </div>
                <div style={{ height: first * ROW }} aria-hidden />
                {list.slice(first, last).map((row, k) => {
                  const r = first + k, key = rowId(row), sel = picked.has(key), base = sel ? 'bg-k-tint' : 'bg-k-card group-hover/r:bg-k-raise'
                  return (
                    <div key={key} role="row" aria-rowindex={r + 2} aria-selected={bulk ? sel : undefined} className={cn('group/r flex border-b border-k-line', sel ? 'bg-k-tint' : 'hover:bg-k-raise')} style={{ height: ROW }}>
                      {bulk && <div role="gridcell" className={cn('sticky left-0 z-10 grid flex-none place-items-center', base)} style={{ width: TICK }}><Tick label={`Select ${mainCol ? labelOf(mainCol, row) : 'row'}`} on={sel} flip={() => toggle(row)} /></div>}
                      {shown.map((c, i) => {
                        const here = pos?.r === r && pos.c === i, open = here && !!editing, can = canEdit(c, row)
                        return (
                          <div key={c.id} id={`${id}-${r}-${i}`} role="gridcell" aria-colindex={i + 1 + (bulk ? 1 : 0)} aria-readonly={c.edit ? !can : undefined}
                            onMouseDown={e => { if (open || (e.target as HTMLElement).closest('a,button,input,select')) return; e.preventDefault(); focusBox(); setAt({ r: key, c: c.id }); setEditing(null) }}
                            onDoubleClick={() => { if (open) return; if (can) begin(c, row); else if (!c.edit) onOpen?.(row) }}
                            className={cn('group/c relative flex flex-none items-center', !open && 'px-3.5', c.type === 'number' && 'justify-end tabular-nums', base, i < frozen && 'sticky z-10', i === frozen - 1 && 'border-r border-k-line', here && 'z-[11] outline outline-2 -outline-offset-2 outline-k-link')}
                            style={{ width: widthOf(c), ...(i < frozen ? { left: lefts[i] } : {}) }}>
                            {open ? (
                              <CellEditor kind={c.edit!.kind} label={`${c.header}${mainCol ? ` for ${labelOf(mainCol, row)}` : ''}`} start={editing.start ?? rawOf(c, row)} typed={editing.start !== undefined} options={optionsOf(c, row)} bad={!!problem}
                                onCancel={() => { setEditing(null); setProblem(''); focusBox() }}
                                onDone={(v, go) => { if (!commit(c, row, v)) return false; if (go !== 'stay') { focusBox(); if (go === 'down') goTo(r + 1, i); if (go === 'next') goTo(r, i + 1); if (go === 'back') goTo(r, i - 1) } return true }} />
                            ) : <>
                              {c.main && onOpen ? <button type="button" tabIndex={-1} onClick={e => openRow(c, row, e.detail > 0)} className="min-w-0 truncate text-left font-semibold hover:text-k-link hover:underline">{cellOf(c, row)}</button> : <div className={cn('min-w-0 truncate', c.main && 'font-semibold')}>{cellOf(c, row)}</div>}
                              {can && <button type="button" tabIndex={-1} aria-label={`Edit ${c.header}`} onClick={() => begin(c, row)} className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-[6px] border border-k-line bg-k-card text-k-ink2 opacity-0 hover:text-k-link group-hover/c:opacity-100"><Pencil size={12} aria-hidden /></button>}
                            </>}
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
                <div style={{ height: Math.max(0, list.length - last) * ROW }} aria-hidden />
              </div>
            </motion.div>
          )}
      </div>

      {/* ── Under the table: how many, what went wrong, undo ── */}
      <div className="mt-2 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-k-mute">
        {!loading && !error && count > 0 && <Pager count={count} of={looks && total !== undefined ? Math.max(total, rows.length) : looks ? rows.length : count} page={page} pages={pages} size={size} busy={!!server?.fetching} label={label} go={setPage} setSize={n => { setSize(n); setPage(1) }} />}
        {!paged && total !== undefined && total > rows.length && !waits && <span className="font-semibold text-k-amber">Only the first {rows.length.toLocaleString('en-US')} of {total.toLocaleString('en-US')} are loaded, so filters and sorting leave the rest out.</span>}
        <span role="alert" className="font-semibold text-k-red">{problem}</span>
        <span role="status" className="inline-flex items-center gap-1.5">{undo && <>{undo.header} saved{undo.name && ` for ${undo.name}`}.<button type="button" onClick={undoLast} className="inline-flex min-h-7 items-center gap-1 px-1 font-semibold text-k-link hover:underline"><Undo2 size={13} aria-hidden />Undo</button></>}</span>
      </div>

      <AnimatePresence>{bulk && chosen.length > 0 && !phone && (
        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }} transition={SPRING} role="region" aria-label="Selected rows" className="fixed inset-x-0 bottom-[calc(var(--dock,0px)+20px)] z-40 mx-auto flex w-fit max-w-[calc(100vw-32px)] flex-wrap items-center gap-2.5 rounded-[14px] border border-k-line bg-k-card px-3.5 py-2.5 shadow-[var(--k-shadow)]">
          <b>{chosen.length} selected</b>{bulk(chosen, () => setPicked(new Set()))}<KIconButton label="Clear selection" onClick={() => setPicked(new Set())}><X size={16} /></KIconButton>
        </motion.div>
      )}</AnimatePresence>

      {/* ── Menus ── */}
      <KPopover anchor={anchor} open={!!menuCol} onClose={closeMenu} label={menuCol ? `${menuCol.header} column` : ''} className="w-[290px]">
        {menuCol && waits && <p role="status" className="flex items-center gap-2 p-4 text-k-mute"><Loader2 size={15} aria-hidden className="animate-spin" />Getting every row</p>}
        {menuCol && !waits && <ColumnMenu key={menuCol.id} column={menuCol} rows={filterRows(rows, columns, filters, search, menuCol.id)} filter={filters[menuCol.id]} setFilter={f => setFilter(menuCol.id, f)} close={closeMenu}
          tools={<>
            <Item icon={<ArrowUp size={15} />} on={layout.sort?.id === menuCol.id && layout.sort.dir === 'asc'} go={() => { sortBy(menuCol.id, 'asc'); closeMenu() }}>{menuCol.type === 'number' ? 'Sort smallest first' : menuCol.type === 'date' ? 'Sort oldest first' : 'Sort A to Z'}</Item>
            <Item icon={<ArrowDown size={15} />} on={layout.sort?.id === menuCol.id && layout.sort.dir === 'desc'} go={() => { sortBy(menuCol.id, 'desc'); closeMenu() }}>{menuCol.type === 'number' ? 'Sort largest first' : menuCol.type === 'date' ? 'Sort newest first' : 'Sort Z to A'}</Item>
          </>}
          more={phone ? null : (() => { const i = shown.findIndex(c => c.id === menuCol.id); return i < 0 ? null : <>
            <Item icon={<ArrowLeft size={15} />} off={i === 0} go={() => step(menuCol.id, -1)}>Move left</Item>
            <Item icon={<ArrowRight size={15} />} off={i === shown.length - 1} go={() => step(menuCol.id, 1)}>Move right</Item>
            {layout.frozen === i + 1 ? <Item icon={<PinOff size={15} />} go={() => { setLayout(l => ({ ...l, frozen: 0 })); closeMenu() }}>Unfreeze columns</Item>
              : <Item icon={<Pin size={15} />} go={() => { setLayout(l => ({ ...l, frozen: i + 1 })); closeMenu() }}>Freeze up to here</Item>}
            <Item icon={<EyeOff size={15} />} off={menuCol.main} go={() => { show(menuCol.id, false); closeMenu() }}>Hide column</Item>
          </> })()} />}
      </KPopover>
      <KPopover anchor={anchor} open={menu === 'cols'} onClose={closeMenu} label="Columns" className="w-[270px] p-2">
        {phone ? <><p className="px-2 pb-1 pt-1.5 text-[13px] font-semibold text-k-mute">Pick a column</p>{columns.map(c => <Item key={c.id} on={filterOn(filters[c.id])} go={() => setMenu(`col:${c.id}`)}>{c.header}</Item>)}</> : <>
          <p className="px-2 pb-1 pt-1.5 text-[13px] font-semibold text-k-mute">Show these columns</p>
          {order.map(x => columns.find(c => c.id === x)!).map(c => <label key={c.id} className={cn('flex min-h-9 items-center gap-2.5 rounded-[8px] px-2', c.main ? 'text-k-mute' : 'cursor-pointer hover:bg-k-raise')}>
            <input type="checkbox" className="h-4 w-4" disabled={c.main} checked={!!c.main || !layout.hidden.includes(c.id)} onChange={e => show(c.id, e.target.checked)} />{c.header}</label>)}
          <div className="mt-1 border-t border-k-line pt-1"><Item icon={<Undo2 size={15} />} go={() => { setLayout(fresh); closeMenu() }}>Reset the table layout</Item></div>
        </>}
      </KPopover>
    </section>
  )
}

/** Which rows are on screen, how many a page has, and the way to the others. */
function Pager({ count, of, page, pages, size, busy, label, go, setSize }: { count: number; /** Before filters. */ of: number; page: number; pages: number; size: PageSize; busy: boolean; label: string; go: (n: number) => void; setSize: (n: PageSize) => void }) {
  const n = (x: number) => x.toLocaleString('en-US'), from = size ? (page - 1) * size + 1 : 1, to = size ? Math.min(count, page * size) : count
  /* First, last, and the ones around this page. */
  const near = [...new Set([1, page - 1, page, page + 1, pages])].filter(p => p >= 1 && p <= pages)
  return (
    <nav aria-label={`Pages of ${label}`} className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
      <label className="flex items-center gap-2">Rows per page
        <KSelect value={size} onChange={e => setSize(Number(e.target.value) as PageSize)} className="!min-h-9 w-auto !py-1 text-[13px] max-md:!min-h-11">{SIZES.map(s => <option key={s} value={s}>{s}</option>)}<option value={0}>All</option></KSelect>
      </label>
      <span aria-live="polite" className="inline-flex items-center gap-2 tabular-nums">{pages > 1 ? `${n(from)} to ${n(to)} of ${n(count)}` : `${n(count)} ${count === 1 ? 'row' : 'rows'}`}{of > count && `, filtered from ${n(of)}`}{busy && <Loader2 size={14} aria-label="Loading" className="animate-spin" />}</span>
      {pages > 1 && <span className="ml-auto flex items-center gap-1 max-md:ml-0 max-md:w-full max-md:justify-between">
        <KIconButton label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={17} /></KIconButton>
        {near.map((p, i) => <span key={p} className="contents">{i > 0 && p - near[i - 1]! > 1 && <span aria-hidden>…</span>}
          <button type="button" aria-label={`Page ${p}`} aria-current={p === page ? 'page' : undefined} onClick={() => go(p)} className={cn('min-h-9 min-w-9 rounded-[8px] px-2 font-semibold tabular-nums max-md:min-h-11 max-md:min-w-11', p === page ? 'bg-k-tint text-k-link' : 'text-k-ink2 hover:bg-k-raise')}>{n(p)}</button></span>)}
        <KIconButton label="Next page" disabled={page >= pages} onClick={() => go(page + 1)}><ChevronRight size={17} /></KIconButton>
      </span>}
    </nav>
  )
}

/** The same pager for a list that is not a table: cards, an inbox. */
export function KPager<T>({ id, label, server }: { id: string; label: string; server: ServerRows<T> }) {
  const [size, setSize] = usePageSize(id)
  if (!server.total) return null
  const pages = Math.max(1, size ? Math.ceil(server.total / size) : 1)
  return <div className="text-[13px] text-k-mute"><Pager count={server.total} of={server.total} page={Math.min(server.page, pages)} pages={pages} size={size} busy={server.fetching} label={label} go={server.setPage} setSize={n => { setSize(n); server.setPage(1) }} /></div>
}

function filterWords(f: ColumnFilter): string {
  const parts: string[] = []
  if (conditionOn(f)) parts.push(f.op === 'between' ? (f.a && f.b ? `${f.a} to ${f.b}` : f.a ? `from ${f.a}` : `up to ${f.b}`) : `${({ contains: 'contains', notContains: 'without', equals: 'is', starts: 'starts with', gte: 'from', lte: 'up to' } as Record<string, string>)[f.op!]} ${f.a}`)
  if (f.picked) parts.push(f.picked.length === 1 ? f.picked[0] || 'blank' : f.picked.length ? `${f.picked.length} chosen` : 'none')
  return parts.join(', ')
}

function Item({ icon, on, off, go, children }: { icon?: ReactNode; on?: boolean; off?: boolean; go: () => void; children: ReactNode }) {
  return <button type="button" disabled={off} onClick={go} aria-pressed={on} className={cn('flex min-h-9 w-full items-center gap-2.5 rounded-[8px] px-2 text-left hover:bg-k-raise disabled:opacity-40', on && 'font-semibold text-k-link')}>{icon}{children}</button>
}
function Tick({ label, on, part, flip }: { label: string; on: boolean; part?: boolean; flip: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!part }, [part])
  return <input ref={ref} type="checkbox" aria-label={label} checked={on} onChange={flip} className="h-4 w-4 cursor-pointer" />
}

const OPS: Record<'text' | 'number' | 'date', [FilterOp, string][]> = {
  text: [['contains', 'Contains'], ['notContains', 'Does not contain'], ['equals', 'Is exactly'], ['starts', 'Starts with']],
  number: [['equals', 'Equals'], ['gte', 'At least'], ['lte', 'At most'], ['between', 'Between']],
  date: [['between', 'Between'], ['equals', 'On'], ['gte', 'On or after'], ['lte', 'On or before']],
}
/** The heading's menu: sort, a condition, the tick list. Every change shows in the table at once. */
function ColumnMenu<T>({ column, rows, filter, setFilter, close, tools, more }: { column: GridColumn<T>; rows: T[]; filter?: ColumnFilter; setFilter: (f: ColumnFilter | undefined) => void; close: () => void; tools: ReactNode; more: ReactNode }) {
  const [q, setQ] = useState('')
  const kind = column.type ?? 'text', ops = OPS[kind], op = filter?.op ?? ops[0]![0]
  const all = useMemo(() => valuesOf(rows, column), [rows, column])
  const seen = all.filter(v => (v.label || 'Blank').toLowerCase().includes(q.trim().toLowerCase()))
  const on = filter?.picked ? new Set(filter.picked) : null
  const isOn = (l: string) => !on || on.has(l)
  /* All ticked is no filter: a value that turns up tomorrow should then show too. */
  const pick = (n: Set<string>) => setFilter({ ...filter, picked: all.every(v => n.has(v.label)) ? undefined : [...n] })
  const now = () => new Set(on ?? all.map(v => v.label))
  const cond = (p: Partial<ColumnFilter>) => setFilter({ ...filter, op, ...p })
  const allSeen = seen.length > 0 && seen.every(v => isOn(v.label))
  const input = kind === 'date' ? 'date' : kind === 'number' ? 'number' : 'text'
  return (
    <div className="p-2">
      {tools}
      {!column.noFilter && <div className="mt-1 border-t border-k-line px-2 pb-1 pt-2.5">
        <p className="mb-1.5 text-[13px] font-semibold text-k-mute">Filter by condition</p>
        <div className="grid gap-2">
          <KSelect aria-label="Condition" value={op} onChange={e => cond({ op: e.target.value as FilterOp })}>{ops.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</KSelect>
          <div className={cn('grid gap-2', op === 'between' && kind !== 'date' && 'grid-cols-2')}>
            <KInput type={input} aria-label={op === 'between' ? 'From' : 'Value'} placeholder={op === 'between' ? 'From' : 'Value'} value={filter?.a ?? ''} onChange={e => cond({ a: e.target.value })} />
            {op === 'between' && <KInput type={input} aria-label="To" placeholder="To" value={filter?.b ?? ''} onChange={e => cond({ b: e.target.value })} />}
          </div>
        </div>
        <p className="mb-1.5 mt-3 text-[13px] font-semibold text-k-mute">Filter by value</p>
        {all.length > 8 && <KSearch label="Search values" value={q} onChange={setQ} className="mb-1.5" />}
        <div className="-mx-1 max-h-[190px] overflow-y-auto">
          {seen.length > 0 && <label className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-[8px] px-1 font-semibold hover:bg-k-raise"><Tick label={q ? 'Select every value found' : 'Select all'} on={allSeen} part={!allSeen && seen.some(v => isOn(v.label))} flip={() => { const n = now(); seen.forEach(v => (allSeen ? n.delete(v.label) : n.add(v.label))); pick(n) }} /><span aria-hidden>{q ? 'Select every value found' : 'Select all'}</span></label>}
          {seen.slice(0, 300).map(v => <label key={v.label} className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-[8px] px-1 hover:bg-k-raise"><input type="checkbox" className="h-4 w-4 flex-none" checked={isOn(v.label)} onChange={() => { const n = now(); if (n.has(v.label)) n.delete(v.label); else n.add(v.label); pick(n) }} /><span className="min-w-0 flex-1 truncate">{v.label || 'Blank'}</span><span className="text-[13px] text-k-mute">{v.count}</span></label>)}
          {seen.length > 300 && <p className="px-1 py-1.5 text-[13px] text-k-mute">{seen.length - 300} more. Search to find them.</p>}
          {!seen.length && <p className="px-1 py-1.5 text-k-mute">No values found.</p>}
        </div>
      </div>}
      {more && <div className="mt-1 border-t border-k-line pt-1">{more}</div>}
      <div className="sticky -bottom-2 -mx-2 -mb-2 mt-1 flex justify-end gap-2 border-t border-k-line bg-k-card p-2">{!column.noFilter && <KButton small disabled={!filterOn(filter)} onClick={() => setFilter(undefined)}>Clear filter</KButton>}<KButton small tone="main" onClick={close}>Done</KButton></div>
    </div>
  )
}

type Go = 'down' | 'next' | 'back' | 'stay'
function CellEditor({ kind, label, start, typed, options, bad, onDone, onCancel }: { kind: CellEdit<unknown>['kind']; label: string; start: string; typed: boolean; options: ReadonlyArray<{ value: string; label: string }>; bad: boolean; onDone: (v: string, go: Go) => boolean; onCancel: () => void }) {
  const [v, setV] = useState(start)
  const ref = useRef<HTMLInputElement & HTMLSelectElement>(null), over = useRef(false)
  useLayoutEffect(() => { const el = ref.current; el?.focus({ preventScroll: true }); if (kind !== 'select' && kind !== 'date' && !typed) el?.select() }, [kind, typed])
  /* Leaving the cell saves it, as in Excel — once: Enter also takes the focus away. */
  const done = (value: string, go: Go) => { if (over.current) return; over.current = true; if (!onDone(value, go)) { over.current = false; if (go !== 'stay') ref.current?.focus() } }
  const cancel = () => { over.current = true; onCancel() }
  const p = {
    ref, 'aria-label': label, 'aria-invalid': bad || undefined, value: v, onBlur: () => done(v, 'stay'),
    className: 'h-full w-full min-w-0 bg-k-card px-3.5 text-sm text-k-ink outline outline-2 -outline-offset-2 outline-k-blue aria-[invalid=true]:outline-k-red',
    onKeyDown: (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); cancel() } else if (e.key === 'Enter') { e.preventDefault(); done(v, 'down') } else if (e.key === 'Tab') { e.preventDefault(); done(v, e.shiftKey ? 'back' : 'next') } },
  }
  return kind === 'select'
    ? <select {...p} onChange={e => setV(e.target.value)}>{!options.some(o => o.value === start) && <option value={start}>Choose…</option>}{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    : <input {...p} type={kind === 'number' ? 'text' : kind} inputMode={kind === 'number' ? 'decimal' : undefined} onChange={e => setV(e.target.value)} />
}

/** On a phone each row is a short card: its name and status, the first few filled-in values, and the rest behind "More".
 *  A hundred at a time. Changing a value there is done from the row's own page. */
function PhoneRows<T>({ list, columns, rowId, cellOf, onOpen, card, group }: { list: T[]; columns: GridColumn<T>[]; rowId: (r: T) => string; cellOf: (c: GridColumn<T>, r: T) => ReactNode; onOpen?: (r: T) => void; card?: (r: T) => ReactNode; group?: (r: T) => string }) {
  const [n, setN] = useState(100), [open, setOpen] = useState<Record<string, boolean>>({})
  const main = columns.find(c => c.main) ?? columns[0]!, status = columns.find(c => c.id === 'status' && c !== main), acts = columns.filter(c => c.noFilter && c !== main)
  const rest = columns.filter(c => c !== main && c !== status && !c.noFilter)
  /* A name and its value side by side, as many to a line as fit; a long text takes the line, and wraps once "More" is open. */
  const Field = (c: GridColumn<T>, r: T, whole: boolean) => { const wide = (c.width ?? 0) >= 230; return <div key={c.id} className={cn('flex min-w-0 max-w-full items-baseline gap-1.5', (wide || whole) && 'basis-full')}><dt className="flex-none text-[13px] text-k-mute">{c.header}</dt><dd className={cn('min-w-0', whole ? 'break-words' : wide ? 'line-clamp-2 break-words' : 'truncate')}>{cellOf(c, r)}</dd></div> }
  let last: string | undefined
  return <>
    <ul>{list.slice(0, n).map(r => {
      const id = rowId(r), g = group?.(r), head = g !== undefined && g !== last ? g : undefined; last = g
      const full = rest.filter(c => !isBlank(c.value(r))), top = full.length <= 5 ? full : full.slice(0, 4), more = full.slice(top.length), on = !!open[id]
      return (
        <li key={id} className="border-b border-k-line last:border-b-0">
          {head !== undefined && <h3 className="sticky top-0 z-[1] border-b border-k-line bg-k-raise px-4 py-1.5 text-[13px] font-bold text-k-ink2">{head}</h3>}
          {card ? card(r) : (
            <div className="px-4 py-3">
              <div className="flex items-start gap-2">
                {onOpen ? <button type="button" onClick={() => onOpen(r)} className="min-h-8 min-w-0 flex-1 break-words text-left text-[15px] font-bold text-k-link">{cellOf(main, r)}</button> : <p className="min-w-0 flex-1 break-words text-[15px] font-bold">{cellOf(main, r)}</p>}
                {status && <span className="flex-none pt-1">{cellOf(status, r)}</span>}
              </div>
              {top.length > 0 && <dl className="mt-0.5 flex flex-wrap gap-x-5 gap-y-1">{top.map(c => Field(c, r, on))}{on && more.map(c => Field(c, r, true))}</dl>}
              {(acts.length > 0 || more.length > 0) && <div className="mt-0.5 flex items-center gap-2">
                {acts.map(c => <span key={c.id} className="min-w-0">{cellOf(c, r)}</span>)}
                {more.length > 0 && <button type="button" aria-expanded={on} onClick={() => setOpen(o => ({ ...o, [id]: !on }))} className="ml-auto inline-flex min-h-11 flex-none items-center gap-1 px-1 text-[13px] font-semibold text-k-link">{on ? 'Less' : `${more.length} more`}<ChevronDown size={15} aria-hidden className={cn('transition-transform', on && 'rotate-180')} /></button>}
              </div>}
            </div>
          )}
        </li>)
    })}</ul>
    {list.length > n && <div className="border-t border-k-line p-3 text-center"><KButton onClick={() => setN(n + 100)}>Show 100 more</KButton></div>}
  </>
}
