/* Online + offline as a linked pair (hybridPairId, 2026-12-14): an online class and its in-person twin are ONE
   session in two rooms. Anything that counts a mentor's classes must count the pair once — as the online class —
   or every pair is two classes, one of them never "joined". */

type Pairable = { _id: unknown; isOnline?: boolean; status?: string; hybridPairId?: unknown }

/** In-person twin id → its online class's id, for every twin whose online class is in the same list. */
export function foldHybridTwins(classes: Pairable[]): Map<string, string> {
  const onlineOf = new Map<string, string>()
  for (const c of classes) {
    if (c.isOnline !== false && c.hybridPairId) onlineOf.set(String(c.hybridPairId), String(c._id))
  }
  const twinTo = new Map<string, string>()
  for (const c of classes) {
    if (c.isOnline !== false || !c.hybridPairId) continue
    const online = onlineOf.get(String(c.hybridPairId))
    if (online) twinTo.set(String(c._id), online)
  }
  return twinTo
}
