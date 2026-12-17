/* ─────────────────────────────────────────────────────
   Forex students → CS Portal, every 15 seconds
   ─────────────────────────────────────────────────────
   The sweep itself is services/commissionStudents.service.ts: only students
   put on a FOREX Trading course go. Runs on the one process with the
   scheduler (see index.ts), like the outbox drains: two processes sweeping the
   same students would send each twice — harmless on the far side, which is
   idempotent, but pointless.

   Every 15 seconds rather than every minute, so a new Forex student is in
   CS Portal within half a minute. The sweep is a few small queries when
   there is nothing to send, and `running` skips a tick that would overlap.
───────────────────────────────────────────────────── */
import cron from 'node-cron'
import { commissionConfigured, drainCommissionStudentsOnce } from '@/services/commissionStudents.service.ts'
import { logger } from '@/utils/logger.ts'

let running = false

/* Off unless asked for (2026-12-17). A student reaches CS Portal one way only:
   finance → LMS → CS Portal, sent by finance once the LMS has them. Students the
   LMS takes on by itself — a sign-up, the website checkout, an admin or a script
   putting them on a Forex course — are no longer sent from here. The CS Portal
   link (COMMISSION_API_URL / COMMISSION_S2S_SECRET) stays set for meetings,
   merges and rechecks; this switch is only for this sweep. */
export const lmsSendsStudents = (): boolean => process.env['LMS_SENDS_STUDENTS_TO_CS_PORTAL'] === 'true'

export function startCommissionStudentsJob(): void {
  if (!lmsSendsStudents()) {
    logger.info('LMS students are not sent to CS Portal — only finance sends students there (LMS_SENDS_STUDENTS_TO_CS_PORTAL is not "true")')
    return
  }
  if (!commissionConfigured()) {
    logger.info('CS Portal is not configured — Forex students are not sent there')
    return
  }
  logger.info('CS Portal is configured — Forex students are sent there')
  cron.schedule('*/15 * * * * *', () => {
    if (running) return
    running = true
    void drainCommissionStudentsOnce()
      .then(t => { if (t.sent || t.skipped || t.failed) logger.info(t, 'CS Portal students sweep') })
      .catch(err => logger.error({ err }, 'CS Portal students sweep failed'))
      .finally(() => { running = false })
  })
}
