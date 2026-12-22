'use client'
/* One page of rows at a time from the server, for DataGrid's `server` (the user, 2026-12-22: "server side pagination
   needed for every page also with page per size and all"). Sorting, filtering like Excel, exporting and "All" need every
   row: only then are the rest fetched. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { everyPage, pageReader, type PageReader } from '@/lib/api/allPages'
import { useQueryState } from '@/lib/useQueryState'

export const SIZES = [25, 50, 100] as const
/** 0 is "All". */
export type PageSize = 0 | (typeof SIZES)[number]
const CHANGED = 'lms-page-size', store = (id: string) => `lms-grid-size:${id}`
const listen = (cb: () => void) => { window.addEventListener(CHANGED, cb); return () => window.removeEventListener(CHANGED, cb) }
/** How many rows a page has, remembered per table in this browser. */
export function usePageSize(id: string): [PageSize, (n: PageSize) => void] {
  const raw = useSyncExternalStore(listen, () => { try { return localStorage.getItem(store(id)) } catch { return null } }, () => null)
  const size = raw === '0' ? 0 : SIZES.find(s => String(s) === raw) ?? 50
  return [size, useCallback(n => { try { localStorage.setItem(store(id), String(n)) } catch { /* not kept */ } window.dispatchEvent(new Event(CHANGED)) }, [id])]
}

export interface ServerRows<T> {
  rows: T[]; total: number; loading: boolean; fetching: boolean; error: unknown; refetch: () => void
  /** `rows` are every row, not one page. */
  whole: boolean
  page: number; setPage: (n: number) => void
  /** The table asks for every row while it filters or sorts. */
  needAll: (on: boolean) => void
  every: () => Promise<T[]>
}

export function useServerRows<T>({ id, queryKey, url, params = {}, read, max = 100, pageKey = 'page', enabled = true, refetchInterval }: {
  /** The DataGrid's id. */ id: string
  /** Starts with the key the page's mutations invalidate. */ queryKey: readonly unknown[]
  /** A route that answers { data: [], meta }. For any other, `read`. */ url?: string; params?: Record<string, unknown>; read?: PageReader<T>
  /** The most rows the route gives at once. */ max?: number
  /** Its name in the address bar: a second table on one page needs its own. */ pageKey?: string
  enabled?: boolean; refetchInterval?: number
}): ServerRows<T> {
  const [size] = usePageSize(id), [page, setPage] = useQueryState(pageKey, 1), [need, needAll] = useState(false)
  const qc = useQueryClient(), whole = need || size === 0
  const wanted = JSON.stringify([url, params])
  const reader = read ?? pageReader<T>(url!, params)
  const key = [...queryKey, 'rows', params]
  const one = useQuery({ queryKey: [...key, page, size], queryFn: () => reader(page, size || max), enabled: enabled && !whole, placeholderData: keepPreviousData, staleTime: 30_000, refetchInterval })
  const allQuery = { queryKey: [...key, 'all'], queryFn: () => everyPage(reader, max), staleTime: 30_000 }
  const all = useQuery({ ...allQuery, enabled: enabled && whole, placeholderData: keepPreviousData })

  /* Another search or filter starts at page 1. Not in the first second: the address bar's own filters arrive just after the first paint, and its page belongs to them. */
  const born = useRef(0), was = useRef(wanted)
  useEffect(() => { born.current = Date.now() }, [])
  useEffect(() => { if (was.current === wanted) return; was.current = wanted; if (Date.now() - born.current > 1000) setPage(1) }, [wanted, setPage])
  /* The last page can go: rows deleted, or a longer page chosen. */
  const total = (whole ? all.data : one.data)?.total ?? one.data?.total ?? 0, last = Math.max(1, Math.ceil(total / (size || Math.max(total, 1))))
  const settled = whole ? !!all.data && !all.isPlaceholderData : !!one.data && !one.isPlaceholderData
  useEffect(() => { if (!need && settled && page > last) setPage(last) }, [need, settled, page, last, setPage])

  const q = whole ? all : one, got = q.data
  /* A route without pages answers every row whatever is asked: cut the page here. */
  const rows = useMemo(() => (!got ? [] : !whole && size && got.rows.length > size ? got.rows.slice((page - 1) * size, page * size) : got.rows), [got, whole, size, page])
  return {
    rows, total, whole: whole && !!all.data, loading: enabled && !got, fetching: q.isFetching && (q.isPlaceholderData || !got), error: got ? null : q.error, refetch: () => void q.refetch(),
    page, setPage, needAll, every: async () => (await qc.fetchQuery(allQuery)).rows,
  }
}
