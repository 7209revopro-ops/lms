/**
 * financeCancelEnrolments.ts — close (or reopen) the enrolments that came
 * from one finance invoice, by hand (2026-12-25).
 *
 * The same change finance makes through POST /integrations/finance/enrolment/
 * cancellation when it cancels a paid enrolment (a refund) or undoes that —
 * for an invoice cancelled before finance sent it, or while the LMS could not
 * be reached. See services/financeCancellation.service.ts for the rule: only
 * the invoice's active enrolments are dropped, only the ones it dropped are
 * reopened.
 *
 * A dry run unless told otherwise: it lists what it would change. Refuses an
 * invoice with more than 10 enrolments to change — that is not one sale.
 *
 *   bun src/scripts/financeCancelEnrolments.ts --invoice <invoiceId>                  # dry run: close
 *   bun src/scripts/financeCancelEnrolments.ts --invoice <invoiceId> --write          # close
 *   bun src/scripts/financeCancelEnrolments.ts --invoice <invoiceId> --undo           # dry run: reopen
 *   bun src/scripts/financeCancelEnrolments.ts --invoice <invoiceId> --undo --write   # reopen
 */
import '@/config/timezone.ts'
import 'dotenv/config'
import { connectDatabase, disconnectDatabase } from '@/config/database.ts'
import { applyFinanceCancellation, invoiceEnrolments, wouldChange } from '@/services/financeCancellation.service.ts'

const MAX = 10
const write = process.argv.includes('--write')
const undo = process.argv.includes('--undo')
const at = process.argv.indexOf('--invoice')
const invoiceId = at >= 0 ? (process.argv[at + 1] ?? '').trim() : ''

async function main() {
  if (!invoiceId || invoiceId.startsWith('--')) {
    console.error('Usage: bun src/scripts/financeCancelEnrolments.ts --invoice <invoiceId> [--write] [--undo]')
    process.exit(1)
  }
  await connectDatabase()

  const all = await invoiceEnrolments(invoiceId)
  if (!all.length) {
    console.log(`\nNo enrolment came from invoice ${invoiceId}.`)
    await disconnectDatabase()
    return
  }
  console.log(`\n${all.length} enrolment(s) from invoice ${invoiceId}:`)
  for (const e of all) {
    console.log(`  ${e.id}  user ${e.userId}  course ${e.courseId}  ${e.key}  ${e.status}${e.financeCancelled ? '  (closed by finance)' : ''}`)
  }

  const touch = wouldChange(all, !undo)
  console.log(`\n${undo ? 'Would reopen' : 'Would close'} ${touch.length}${write ? '' : ' — dry run, nothing written'}`)
  for (const e of touch) console.log(`  ${e.id}  ${e.status} → ${undo ? 'its status before the cancellation' : 'dropped'}`)

  if (touch.length > MAX) {
    console.error(`\nREFUSING — ${touch.length} enrolments is more than ${MAX}; that is not one sale. Check the invoice id.`)
    await disconnectDatabase()
    process.exit(1)
  }

  if (write && touch.length) {
    const result = await applyFinanceCancellation(invoiceId, !undo)
    console.log(`\n✅ ${result?.changed ?? 0} enrolment(s) ${undo ? 'reopened' : 'closed'}`)
  } else if (touch.length) {
    console.log('\nRun again with --write to apply.')
  }
  await disconnectDatabase()
}

main().catch(async (err) => {
  console.error(err)
  await disconnectDatabase().catch(() => {})
  process.exit(1)
})
