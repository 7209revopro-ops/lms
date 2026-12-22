import { api } from '@/lib/axios'

/* Reading a list that the server gives out in pages (docs/admin-design.md). */
export interface AllRows<T> { rows: T[]; total: number }
export type PageReader<T> = (page: number, perPage: number) => Promise<AllRows<T>>

/** Reads one page of a route that answers { data: [], meta: { total_count } }. A route without pages answers every row: then that is the total. */
export const pageReader = <T,>(url: string, params: Record<string, unknown>): PageReader<T> => async (page, perPage) => {
  const { data } = await api.get<{ success: true; data: T[]; meta?: { total_count?: number } }>(url, { params: { ...params, page, per_page: perPage } })
  return { rows: data.data, total: data.meta?.total_count ?? data.data.length }
}

/* Past this the browser would be slow: the table then says that some are left out. */
const CAP = 5000

/** Every row, four pages at a time: for "All", and for what an Excel-style filter or sort has to look through. */
export async function everyPage<T>(read: PageReader<T>, /** The most the route allows. */ perPage = 100): Promise<AllRows<T>> {
  const first = await read(1, perPage), rows = [...first.rows]
  /* Some routes give fewer than asked and say nothing: count with what came, or rows would be skipped. */
  const step = first.total > first.rows.length ? Math.min(perPage, first.rows.length || perPage) : perPage
  const pages = first.rows.length >= first.total ? 1 : Math.ceil(Math.min(first.total, CAP) / step)
  for (let n = 2; n <= pages; n += 4) {
    for (const p of await Promise.all(Array.from({ length: Math.min(4, pages - n + 1) }, (_, i) => read(n + i, perPage)))) rows.push(...p.rows)
  }
  /* A row added while the pages were being read moves the rest along by one, and one of them then comes twice. */
  const seen = new Set<unknown>(), once = rows.filter(r => { const o = r as { id?: unknown; _id?: unknown }, id = o.id ?? o._id; if (id === undefined) return true; if (seen.has(id)) return false; seen.add(id); return true })
  return { rows: once, total: first.total > CAP ? first.total : once.length }
}
export const allPages = <T,>(url: string, params: Record<string, unknown>, perPage = 100) => everyPage(pageReader<T>(url, params), perPage)
