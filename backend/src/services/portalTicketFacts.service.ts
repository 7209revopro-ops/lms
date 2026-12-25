import mongoose from 'mongoose'
import { PortalError } from '@/services/portal.service.ts'

/* ─────────────────────────────────────────────────────────────
   GET /service/ticket-facts?from=&to=&cursor=&limit= — for the Root
   portal's performance system (DPMS, 2026-12-26). Read only.

   A ticket keeps no owner and no moment it was resolved, so neither is given
   and neither is guessed: `status` is how it stands now. The first answer is
   the first staff message with a person behind it — the automatic welcome has
   no sender. Ids and moments only: no subject, message, name or address.
   ───────────────────────────────────────────────────────────── */
const DAY_MS = 86_400_000, MAX_DAYS = 93, MAX_LIMIT = 200, PER_MINUTE = 60
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`))
let calls: number[] = []

export async function ticketFactsForPortal(q: { from?: unknown; to?: unknown; cursor?: unknown; limit?: unknown }) {
  if (!isDay(q.from) || !isDay(q.to)) throw new PortalError('VALIDATION_ERROR', 'from and to are days (YYYY-MM-DD)', 400)
  const start = new Date(`${q.from}T00:00:00+04:00`), end = new Date(new Date(`${q.to}T00:00:00+04:00`).getTime() + DAY_MS)
  if (!(end > start)) throw new PortalError('VALIDATION_ERROR', 'to comes before from', 400)
  if (end.getTime() - start.getTime() > MAX_DAYS * DAY_MS) throw new PortalError('VALIDATION_ERROR', `${MAX_DAYS} days at most`, 400)
  const cursor = String(q.cursor ?? '')
  if (cursor && !/^[a-f\d]{24}$/i.test(cursor)) throw new PortalError('VALIDATION_ERROR', "cursor isn't one this route gave", 400)
  const now = Date.now()
  calls = calls.filter(t => now - t < 60_000)
  if (calls.length >= PER_MINUTE) throw new PortalError('RATE_LIMITED', 'Too many requests, try again in a minute', 429)
  calls.push(now)
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(q.limit) || 100)))

  const { SupportTicketModel } = await import('@/models/schema.ts')
  const found = await SupportTicketModel.find(
    { createdAt: { $gte: start, $lt: end }, ...(cursor ? { _id: { $gt: new mongoose.Types.ObjectId(cursor) } } : {}) },
    { category: 1, program: 1, status: 1, organizationId: 1, createdAt: 1, updatedAt: 1, 'messages.senderId': 1, 'messages.senderRole': 1, 'messages.createdAt': 1 },
  ).sort({ _id: 1 }).limit(limit + 1).maxTimeMS(15_000).lean() as any[]
  const rows = found.slice(0, limit).map(t => {
    const first = (t.messages ?? []).filter((m: any) => m.senderRole === 'admin' && m.senderId && m.createdAt)
      .sort((a: any, b: any) => +new Date(a.createdAt) - +new Date(b.createdAt))[0]
    return {
      id: String(t._id), organizationId: String(t.organizationId ?? ''), category: t.category ?? 'other', program: t.program ?? '', status: t.status,
      openedAt: new Date(t.createdAt).toISOString(), firstAnswerAt: first ? new Date(first.createdAt).toISOString() : null,
      firstAnswerById: first ? String(first.senderId) : '', updatedAt: new Date(t.updatedAt ?? t.createdAt).toISOString(),
    }
  })
  return { rows, nextCursor: found.length > limit ? rows[rows.length - 1]!.id : null, timeZone: 'Asia/Dubai', resolvedAtKept: false }
}
