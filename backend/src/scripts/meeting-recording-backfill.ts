import mongoose from 'mongoose'

/* ─────────────────────────────────────────────────────────────
   meeting-recording-backfill — put older Google Meet recordings on mentor meetings.

   The recording job (reminders.job.ts runMeetingRecordingPoller) looks for a
   meeting's recording for 48 hours after it. Meetings held before that job
   existed (2026-12-14) were never looked at. This does for a date range what
   the job does, through the same function (meetingRecording.service.ts
   findMeetingRecordings): find the meeting's finished recording in the room
   owner's Drive, share it "anyone with the link", save the link on the meeting.

   RUN ON THE SERVER, from the backend folder: the Google service-account key
   and the .env are there, and nowhere else.

   PREVIEW BY DEFAULT — counts the meetings it would look at and changes nothing.
     bun src/scripts/meeting-recording-backfill.ts --from 2026-11-01
   Do it:
     bun src/scripts/meeting-recording-backfill.ts --from 2026-11-01 --apply
   Options
     --from <YYYY-MM-DD>  first Dubai day (required)
     --to   <YYYY-MM-DD>  last Dubai day, included (default: yesterday)
     --limit <n>          only the first n meetings (try a few first)

   With --apply each recording found is SHARED BY LINK in the room owner's
   Drive; the script cannot take that back. Meetings that already have a
   recording are left alone, so it is safe to run again. One meeting a second.
───────────────────────────────────────────────────────────── */

const argv = process.argv.slice(2)
const flag = (n: string) => argv.includes(`--${n}`)
const opt  = (n: string): string | undefined => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined }
const die  = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }

const APPLY = flag('apply')
const DAY   = /^\d{4}-\d{2}-\d{2}$/
const FROM  = opt('from') ?? die('Say where to start: --from YYYY-MM-DD (a Dubai day).')
if (!DAY.test(FROM)) die('--from must be YYYY-MM-DD.')
const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' })
const TO = opt('to') ?? yesterday
if (!DAY.test(TO)) die('--to must be YYYY-MM-DD.')
if (TO < FROM) die('--to is before --from.')
const LIMIT = opt('limit') !== undefined ? Number(opt('limit')) : undefined
if (LIMIT !== undefined && !(LIMIT > 0)) die('--limit must be a positive number.')

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })

const { findMeetingRecordings } = await import('@/services/meetingRecording.service.ts')
const when = (d: Date) => new Date(d).toLocaleString('en-GB', {
  timeZone: 'Asia/Dubai', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
})

let exitCode = 0
try {
  const from = new Date(`${FROM}T00:00:00+04:00`)
  const to   = new Date(new Date(`${TO}T00:00:00+04:00`).getTime() + 86_400_000)
  if (!APPLY) {
    /* Preview: ask Google nothing — a fetch that only counts. */
    const r = await findMeetingRecordings({ from, to, limit: LIMIT, fetch: async () => null })
    console.log(`\nOnline meetings held ${FROM} to ${TO} (Dubai) in a Google Meet room the LMS can read, with no recording yet: ${r.looked}`)
    console.log(`\nPreview only — nothing was changed. Add --apply to look for their recordings (about ${Math.ceil(r.looked / 60)} min).` +
      ' Each one found is shared by link and saved on the meeting.\n')
  } else {
    console.log('Looking for recordings…\n')
    const r = await findMeetingRecordings({
      from, to, limit: LIMIT, pauseMs: 1_000,
      onFound: m => console.log(`  found  ${when(m.scheduledStart)}  ${m.title ?? ''}`),
    })
    console.log(`\nDone: ${r.found} recording${r.found === 1 ? '' : 's'} put on their meetings; ${r.looked - r.found} of ${r.looked} had none Google could give` +
      ' (no call held, not recorded, or still processing — the server log says which for each).\n')
  }
} catch (err) {
  console.error(`\n✖ ${(err as Error).message ?? String(err)}\n`)
  exitCode = 1
} finally {
  await mongoose.disconnect()
}
process.exit(exitCode)
