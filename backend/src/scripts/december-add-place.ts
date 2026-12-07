/* ─────────────────────────────────────────────────────────────
   december-add-place — the rest of December's DFD / DWT classes (the December upload,
   december-schedule.ts) made "online + offline" (the user, 2026-12-07): each keeps its Google
   Meet link and gets the academy written on it as its place, so students may join online or come
   in person — one class, one booking list, as many November classes were. Akhil C P's classes are
   left online only.

   Through the LMS's own edit path (LiveClassService.update). Nobody is messaged: the place simply
   shows on the class. No class room is booked; the mentor keeps their meeting pod.

   Only classes still ahead and scheduled; one that already has a place is skipped, so it is safe
   to run again.

   RUN ON THE SERVER, from the backend folder.
     bun src/scripts/december-add-place.ts            preview, changes nothing
     bun src/scripts/december-add-place.ts --apply    write the place on them
───────────────────────────────────────────────────────────── */
import '@/config/timezone.ts'
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const APPLY = argv.includes('--apply')
for (const a of argv) if (a !== '--apply') die(`Unknown option "${a}".`)

const PLACE = 'AL QUSAIS'
const LEFT_OUT = ['akhilcp@deltainstitutions.com']
const END = new Date('2027-01-01T00:00:00+04:00')

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, LiveClassModel } = await import('@/models/schema.ts')
const { LiveClassService } = await import('@/services/liveClass.service.ts')

let exitCode = 0
try {
  const out = await UserModel.find({ email: { $in: LEFT_OUT } }).select('_id').lean<Array<{ _id: mongoose.Types.ObjectId }>>()
  if (out.length !== LEFT_OUT.length) throw new Error(`Could not find ${LEFT_OUT.join(', ')} on the LMS.`)
  type Cls = { _id: mongoose.Types.ObjectId; title: string; scheduledStart: Date; location?: string; instructorId: mongoose.Types.ObjectId }
  const all = await LiveClassModel.find({
    importRef: /:R26D-/, status: 'scheduled', isOnline: { $ne: false },
    scheduledStart: { $gt: new Date(), $lt: END },
    instructorId: { $nin: out.map(u => u._id) },
  }).select('title scheduledStart location instructorId').sort({ scheduledStart: 1 }).lean<Cls[]>()
  const todo = all.filter(c => !String(c.location ?? '').trim())
  const mentors = new Map((await UserModel.find({ _id: { $in: [...new Set(todo.map(c => String(c.instructorId)))] } }).select('name').lean<Array<{ _id: unknown; name?: string }>>())
    .map(u => [String(u._id), u.name ?? '']))
  const per = new Map<string, number>()
  for (const c of todo) { const n = mentors.get(String(c.instructorId)) ?? '?'; per.set(n, (per.get(n) ?? 0) + 1) }
  for (const [n, k] of [...per].sort((a, b) => b[1] - a[1])) console.log(`  ${String(k).padStart(3)}  ${n}`)
  const first = todo[0]?.scheduledStart, last = todo.at(-1)?.scheduledStart
  const day = (d?: Date) => d ? d.toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '—'
  console.log(`\n${todo.length} classes to make online + offline (place "${PLACE}"), ${day(first)} → ${day(last)} · ${all.length - todo.length} already have a place · Akhil C P's left out`)

  if (!APPLY) console.log('\nPreview only — nothing was changed. Add --apply to write the place on them.\n')
  else if (todo.length) {
    const svc = new LiveClassService()
    let done = 0, failed = 0
    for (const c of todo) {
      try { await svc.update(String(c._id), { location: PLACE }); done++ }
      catch (err) { failed++; console.log(`  ✖ ${day(c.scheduledStart)} ${c.title} — ${(err as Error).message}`) }
      if ((done + failed) % 50 === 0) console.log(`  … ${done + failed}/${todo.length}`)
    }
    /* Each save asks the HRMS about the class's pod in the background: let those finish before disconnecting. */
    await new Promise(r => setTimeout(r, 5000))
    console.log(`\n${failed ? '⚠' : '✔'} ${done} made online + offline, ${failed} failed.${failed ? ' Run it again to retry.' : ''}\n`)
    if (failed) exitCode = 2
  }
} catch (err) {
  console.error(`\n✖ ${(err as Error).message ?? String(err)}\n`)
  exitCode = 1
} finally {
  await mongoose.disconnect()
}
process.exit(exitCode)
