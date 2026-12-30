/* ─────────────────────────────────────────────────────
   "Class complete" notices, every two minutes (services/afterClass.service.ts)
   ─────────────────────────────────────────────────────
   A class can end by four hands (the mentor, Meet, the provider's webhook, the
   reminders job). Rather than hook each one, this pass finds the classes that
   ended and tells their students what opened. Runs on the one process with the
   scheduler (index.ts); `running` skips a tick that would overlap.
───────────────────────────────────────────────────── */
import cron from 'node-cron'
import { AfterClassService } from '@/services/afterClass.service.ts'
import { logger } from '@/utils/logger.ts'

let running = false

export function startAfterClassJob(): void {
  const svc = new AfterClassService()
  cron.schedule('15 */2 * * * *', () => {
    if (running) return
    running = true
    void svc.sendNotices()
      .then(t => { if (t.notices) logger.info(t, 'After-class notices') })
      .catch(err => logger.error({ err }, 'After-class notices failed'))
      .finally(() => { running = false })
  })
}
