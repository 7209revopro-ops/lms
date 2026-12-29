/* The filters a person left on a table (the user, 2026-12-28: "when filter apply on the table in any way it need to
   save, its reload also it never need to go"). Two kinds, both remembered in this browser until they are cleared:
     a page's address-bar filters    "?/orders"        → "status=failed&q=ali"   (lib/useQueryState.ts)
     a table's own column filters    "#orders@/orders" → its Filters as JSON      (components/kit/DataGrid.tsx)
   They belong to whoever is signed in: another person on the same computer starts without them. */
const STORE = 'lms-kept-views', MOST = 150
interface Kept { owner: string; views: Record<string, string> }

function read(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Kept | null
    if (k && typeof k.owner === 'string' && k.views && typeof k.views === 'object') return k
  } catch { /* unreadable or not allowed: nothing kept */ }
  return { owner: '', views: {} }
}
function write(k: Kept) { try { localStorage.setItem(STORE, JSON.stringify(k)) } catch { /* not kept */ } }

/** Who is signed in. Someone else's are dropped. */
export function keepViewsFor(owner: string): void { if (read().owner !== owner) write({ owner, views: {} }) }
export function keptView(key: string): string { const v = read().views[key]; return typeof v === 'string' ? v : '' }
/** '' forgets it. The newest go last, and past the most the oldest are dropped. */
export function keepView(key: string, value: string): void {
  const k = read()
  if (!value && !(key in k.views)) return
  delete k.views[key]
  if (value) k.views[key] = value
  const keys = Object.keys(k.views)
  for (const old of keys.slice(0, Math.max(0, keys.length - MOST))) delete k.views[old]
  write(k)
}
