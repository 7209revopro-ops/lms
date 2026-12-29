import type { Types } from 'mongoose'
import { EnrollmentModel } from '@/models/schema.ts'
import type { EnrollmentStatus } from '@/types/index.ts'

/* ────────────────────────────────────────────────────────────────────────────
   Finance cancelled a paid enrolment — a refund — or undid that (2026-12-25).

   Cancelled: every ACTIVE enrolment that came from the invoice is dropped, and
   marked `financeCancellation` with the status it had. Undone: every enrolment
   carrying that mark goes back to that status and loses the mark.

   "Came from the invoice" is `paymentAccess.invoiceId`: the invoice id for the
   first course, `<invoiceId>:<course-slug>` for a bundle's others. Nothing else
   is touched — not another invoice's enrolments, not one somebody else dropped
   (it has no mark), not a completed one. Both ways are idempotent: a retry
   finds nothing left to change.

   Used by POST /integrations/finance/enrolment/cancellation and by
   scripts/financeCancelEnrolments.ts.
──────────────────────────────────────────────────────────────────────────── */

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every enrolment from the invoice: its first course, and a bundle's others under `<invoiceId>:`. */
export function invoiceEnrolmentFilter(invoiceId: string) {
  return {
    $or: [
      { 'paymentAccess.invoiceId': invoiceId },
      { 'paymentAccess.invoiceId': { $regex: `^${escapeRegex(invoiceId)}:` } },
    ],
  }
}

export interface InvoiceEnrolment {
  id:               string
  userId:           string
  courseId:         string
  /** `<invoiceId>` or `<invoiceId>:<course-slug>`. */
  key:              string
  status:           EnrollmentStatus
  financeCancelled: boolean
}

export interface FinanceCancellationResult {
  changed:    number
  enrolments: InvoiceEnrolment[]
}

type Row = {
  _id:                  Types.ObjectId
  userId:               Types.ObjectId
  courseId:             Types.ObjectId
  status:               EnrollmentStatus
  paymentAccess?:       { invoiceId?: string } | null
  financeCancellation?: { at: Date; prevStatus: EnrollmentStatus } | null
}

export async function invoiceEnrolments(invoiceId: string): Promise<InvoiceEnrolment[]> {
  const rows = await EnrollmentModel.find(invoiceEnrolmentFilter(invoiceId))
    .select('userId courseId status paymentAccess.invoiceId financeCancellation')
    .sort({ _id: 1 })
    .lean<Row[]>()
  return rows.map(r => ({
    id:               String(r._id),
    userId:           String(r.userId),
    courseId:         String(r.courseId),
    key:              r.paymentAccess?.invoiceId ?? '',
    status:           r.status,
    financeCancelled: !!r.financeCancellation,
  }))
}

/** Which enrolments the change would touch, without touching them — the script's dry run. */
export function wouldChange(enrolments: InvoiceEnrolment[], cancelled: boolean): InvoiceEnrolment[] {
  return cancelled
    ? enrolments.filter(e => e.status === 'active' && !e.financeCancelled)
    : enrolments.filter(e => e.financeCancelled)
}

/** Null when no enrolment here came from that invoice. */
export async function applyFinanceCancellation(invoiceId: string, cancelled: boolean): Promise<FinanceCancellationResult | null> {
  const from = invoiceEnrolmentFilter(invoiceId)
  if (!(await EnrollmentModel.exists(from))) return null

  let changed = 0
  if (cancelled) {
    const res = await EnrollmentModel.updateMany(
      { $and: [from, { status: 'active', financeCancellation: null }] },
      { $set: { status: 'dropped', financeCancellation: { at: new Date(), prevStatus: 'active' } } },
    ).exec()
    changed = res.modifiedCount
  } else {
    const marked = await EnrollmentModel.find({ $and: [from, { financeCancellation: { $ne: null } }] })
      .select('financeCancellation')
      .lean<Pick<Row, '_id' | 'financeCancellation'>[]>()
    for (const e of marked) {
      // Guarded on the mark, so two undos at once put it back once.
      const res = await EnrollmentModel.updateOne(
        { _id: e._id, financeCancellation: { $ne: null } },
        { $set: { status: e.financeCancellation?.prevStatus ?? 'active' }, $unset: { financeCancellation: 1 } },
      ).exec()
      changed += res.modifiedCount
    }
  }
  return { changed, enrolments: await invoiceEnrolments(invoiceId) }
}
