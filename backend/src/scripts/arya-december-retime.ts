/* ─────────────────────────────────────────────────────────────
   arya-december-retime — Arya's own December timetable ("Arya_Schedule_Dec_2026.xlsx",
   2026-12-05) against what the December upload (december-schedule.ts) put on the LMS: the same 48
   classes, 28 of them at a new time. Each is moved through the LMS's own edit path
   (LiveClassService.update): its bookings, Meet room and calendar event, reminders and HRMS pod
   follow it. Only the students who booked a moved class are told (in the app, email and WhatsApp,
   as for any re-time) — not everyone enrolled (the user's choice).

   A class that has started or ended, or is cancelled, is left alone. One already at its new time
   is skipped, so it is safe to run again.

   RUN ON THE SERVER, from the backend folder.
     bun src/scripts/arya-december-retime.ts            preview, changes nothing
     bun src/scripts/arya-december-retime.ts --apply    move them
───────────────────────────────────────────────────────────── */
import '@/config/timezone.ts'
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const APPLY = argv.includes('--apply')
for (const a of argv) if (a !== '--apply') die(`Unknown option "${a}".`)

const MENTOR = 'arya@deltainstitutions.com'
/* day of December, class, time now, new time (24 h, Dubai) */
const MOVES = `
12-04 DWT1 1330 1200
12-04 DFD6 1730 1930
12-06 DWT2 1330 1200
12-06 DFD5 1730 1930
12-08 DWT3 1330 1200
12-08 DFD4 1730 1930
12-09 DFD1 1730 1930
12-10 DFD4 1730 1930
12-11 DWT3 1330 1200
12-11 DFD6 1730 1930
12-13 DWT3 1330 1200
12-13 DFD5 1730 1930
12-15 DWT4 1330 1200
12-15 DFD4 1730 1930
12-16 DFD7 1730 1930
12-17 DFD4 1730 1930
12-18 DFD7 1730 1930
12-20 DFD6 1730 1930
12-22 DFD5 1730 1930
12-23 DWT3 1330 1200
12-23 DFD7 1730 1930
12-24 DFD4 1900 1930
12-25 DFD7 1730 1930
12-27 DFD6 1730 1930
12-29 DFD6 1730 1930
12-30 DFD1 1730 1930
12-31 DWT2 1330 1200
12-31 DFD3 1730 1930
`.trim().split('\n').map(l => {
  const [md, cls, from, to] = l.split(' ')
  return { day: md!.slice(3), course: cls!.slice(0, 3), n: Number(cls!.slice(3)), from: from!, to: to! }
})
if (MOVES.length !== 28) die(`Expected 28 moves, read ${MOVES.length}.`)
const at = (day: string, hhmm: string) => new Date(`2026-12-${day}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00+04:00`)
const label = (d: Date) => d.toLocaleString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, LiveClassModel } = await import('@/models/schema.ts')
const { LiveClassService } = await import('@/services/liveClass.service.ts')
const { notifyBookedStudents } = await import('@/controllers/liveClass.controller.ts')

let exitCode = 0
try {
  const mentor = await UserModel.findOne({ email: MENTOR }).select('_id name').lean<{ _id: mongoose.Types.ObjectId; name?: string }>()
  if (!mentor) throw new Error(`No LMS account ${MENTOR}.`)
  type Cls = { _id: mongoose.Types.ObjectId; title: string; scheduledStart: Date; durationMins: number; status: string; bookedCount?: number }
  const classes = await LiveClassModel.find({ instructorId: mentor._id, scheduledStart: { $gte: at('04', '0000'), $lt: new Date('2027-01-01T00:00:00+04:00') } })
    .select('title scheduledStart durationMins status bookedCount').lean<Cls[]>()
  const now = Date.now()

  const todo: Array<{ c: Cls; to: Date; booked: number }> = []
  let done = 0, past = 0
  for (const m of MOVES) {
    const from = at(m.day, m.from), to = at(m.day, m.to)
    const isIt = (c: Cls) => c.title.startsWith(`${m.course} ${m.n} `) && c.status !== 'cancelled'
    const already = classes.find(c => isIt(c) && +c.scheduledStart === +to)
    const c = classes.find(c => isIt(c) && +c.scheduledStart === +from)
    if (already && !c) { done++; continue }
    if (!c) throw new Error(`Not found: ${m.course} ${m.n} on ${m.day} Dec at ${m.from} for ${mentor.name}.`)
    if (c.status !== 'scheduled' || +from <= now) { past++; console.log(`  · ${label(from)}  ${c.title} — already ${c.status === 'scheduled' ? 'past' : c.status}, left as it is`); continue }
    /* Her own other classes that day must not overlap the new time. */
    const end = +to + c.durationMins * 60_000
    const clash = classes.find(o => String(o._id) !== String(c._id) && o.status !== 'cancelled' && +o.scheduledStart < end && +o.scheduledStart + o.durationMins * 60_000 > +to
      && !MOVES.some(x => +at(x.day, x.from) === +o.scheduledStart && o.title.startsWith(`${x.course} ${x.n} `)))
    if (clash) throw new Error(`${c.title} at ${label(to)} would overlap her ${clash.title} at ${label(clash.scheduledStart)}.`)
    todo.push({ c, to, booked: c.bookedCount ?? 0 })
  }
  for (const t of todo) console.log(`  ${label(t.c.scheduledStart)} → ${t.to.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: 'numeric', minute: '2-digit', hour12: true })}  ${t.c.title}${t.booked ? `  (${t.booked} booked — told)` : ''}`)
  const told = todo.reduce((n, t) => n + t.booked, 0)
  console.log(`\n${todo.length} to move · ${done} already moved · ${past} past or ended (left) · ${told} booked students to tell`)

  if (!APPLY) { console.log('\nPreview only — nothing was changed. Add --apply to move them.\n') }
  else if (todo.length) {
    console.log(`\n▶ Moving ${todo.length} classes…`)
    const svc = new LiveClassService()
    let moved = 0, failed = 0
    for (const t of todo) {
      try {
        await svc.update(String(t.c._id), { scheduledStart: t.to, rescheduledReason: 'Mentor timetable updated' })
        moved++
        if (t.booked) {
          const r = await notifyBookedStudents({ liveClassId: String(t.c._id), title: t.c.title, oldStart: t.c.scheduledStart, newStart: t.to,
            wasCancelled: false, wasRescheduled: true, instructorChanged: false, bookedOnly: true })
          console.log(`  ✔ ${t.c.title} — ${r.notified} told in the app, ${r.parked} email${r.parked === 1 ? '' : 's'} queued`)
        } else console.log(`  ✔ ${t.c.title}`)
      } catch (err) {
        failed++
        console.log(`  ✖ ${t.c.title} — ${(err as Error).message}`)
      }
    }
    console.log(`\n${failed ? '⚠' : '✔'} ${moved} moved, ${failed} failed.${failed ? ' Run it again to retry.' : ''} Emails go out from the backend's mail queue within minutes.\n`)
    if (failed) exitCode = 2
  }
} catch (err) {
  console.error(`\n✖ ${(err as Error).message ?? String(err)}\n`)
  exitCode = 1
} finally {
  await mongoose.disconnect()
}
process.exit(exitCode)
