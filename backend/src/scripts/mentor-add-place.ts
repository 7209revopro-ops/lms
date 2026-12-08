/* ─────────────────────────────────────────────────────────────
   mentor-add-place — every class still ahead of ONE mentor made "online + offline" (the user,
   2026-12-08: all of Haffisullah's classes): each keeps its Google Meet link and gets the academy
   written on it as its place, like december-add-place.ts did for the December upload. Any class of
   theirs counts here, not only the December upload's.

   Through the LMS's own edit path (LiveClassService.update). Nobody is messaged: the place simply
   shows on the class. Only scheduled online classes still ahead; one that already has a place is
   skipped, so it is safe to run again.

   RUN ON THE SERVER, from the backend folder.
     bun src/scripts/mentor-add-place.ts --mentor haffizullakhan@deltainstitutions.com            preview
     bun src/scripts/mentor-add-place.ts --mentor haffizullakhan@deltainstitutions.com --apply    write it
───────────────────────────────────────────────────────────── */
import '@/config/timezone.ts'
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const APPLY = argv.includes('--apply')
const at = argv.indexOf('--mentor')
const EMAIL = at >= 0 ? String(argv[at + 1] ?? '').trim().toLowerCase() : ''
argv.forEach((a, i) => { if (a !== '--apply' && a !== '--mentor' && i !== at + 1) die(`Unknown option "${a}".`) })
if (!/^[^@\s]+@[^@\s]+$/.test(EMAIL)) die('Give the mentor: --mentor <their LMS email>.')
if (EMAIL === 'akhilcp@deltainstitutions.com') die("Akhil C P's classes stay online only.")

const PLACE = 'AL QUSAIS'

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, LiveClassModel } = await import('@/models/schema.ts')
const { LiveClassService } = await import('@/services/liveClass.service.ts')

let exitCode = 0
try {
  const mentor = await UserModel.findOne({ email: EMAIL }).select('_id name').lean<{ _id: mongoose.Types.ObjectId; name?: string }>()
  if (!mentor) throw new Error(`No LMS account ${EMAIL}.`)
  type Cls = { _id: mongoose.Types.ObjectId; title: string; scheduledStart: Date; location?: string }
  const all = await LiveClassModel.find({
    instructorId: mentor._id, status: 'scheduled', isOnline: { $ne: false }, scheduledStart: { $gt: new Date() },
  }).select('title scheduledStart location').sort({ scheduledStart: 1 }).lean<Cls[]>()
  const todo = all.filter(c => !String(c.location ?? '').trim())
  const day = (d: Date) => d.toLocaleString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  for (const c of todo) console.log(`  ${day(c.scheduledStart)}  ${c.title}`)
  console.log(`\n${mentor.name ?? EMAIL}: ${todo.length} classes to make online + offline (place "${PLACE}") · ${all.length - todo.length} already have a place`)

  if (!APPLY) console.log('\nPreview only — nothing was changed. Add --apply to write the place on them.\n')
  else if (todo.length) {
    const svc = new LiveClassService()
    let done = 0, failed = 0
    for (const c of todo) {
      try { await svc.update(String(c._id), { location: PLACE }); done++ }
      catch (err) { failed++; console.log(`  ✖ ${day(c.scheduledStart)} ${c.title} — ${(err as Error).message}`) }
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
