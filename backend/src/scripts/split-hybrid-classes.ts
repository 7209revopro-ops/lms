/* ─────────────────────────────────────────────────────────────
   split-hybrid-classes — every "online + offline" class still ahead (one online class with a place,
   e.g. "AL QUSAIS") becomes a linked PAIR (the user, 2026-12-14): the class itself stays the ONLINE
   one — same Meet link, same bookings — and loses its place; an IN-PERSON twin is added at that place
   with the same course, module, mentor, time, length, title and seats, linked by hybridPairId. A
   student can then hold a seat in only one of the two (bookings.routes.ts), so online and offline
   seats are counted apart.

   - Nobody is messaged: students already heard about the class.
   - Students already booked stay booked ONLINE (nobody can tell which mode they meant).
   - The twin books an HRMS classroom like any in-person class (classPod.service.ts); when none is
     free it is flagged "no room" and the Dubai admins see it, as for any in-person class.
   - Akhil C P's classes are never touched (they stay online only).
   - Safe to run again: a class already in a pair is skipped.

   Undo (--undo): every twin this script made that nobody has booked is deleted (its room released)
   and its online class gets its place back. A twin with bookings is kept and listed.

   RUN ON THE SERVER, from the backend folder.
     bun src/scripts/split-hybrid-classes.ts                      preview
     bun src/scripts/split-hybrid-classes.ts --apply              make the pairs
     bun src/scripts/split-hybrid-classes.ts --undo               preview the undo
     bun src/scripts/split-hybrid-classes.ts --undo --apply       undo
   Optional: --mentor <email> limits it to one mentor's classes.
───────────────────────────────────────────────────────────── */
import '@/config/timezone.ts'
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const APPLY = argv.includes('--apply')
const UNDO = argv.includes('--undo')
const at = argv.indexOf('--mentor')
const EMAIL = at >= 0 ? String(argv[at + 1] ?? '').trim().toLowerCase() : ''
argv.forEach((a, i) => { if (!['--apply', '--undo', '--mentor'].includes(a) && i !== at + 1) die(`Unknown option "${a}".`) })
if (at >= 0 && !/^[^@\s]+@[^@\s]+$/.test(EMAIL)) die('--mentor needs their LMS email.')

const EXCLUDED = ['akhilcp@deltainstitutions.com']
/* Marks a twin made here — the undo touches only these. */
const SPLIT_MARK = '#split-in-person'

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, LiveClassModel, ClassBookingModel } = await import('@/models/schema.ts')
const { LiveClassService } = await import('@/services/liveClass.service.ts')

type Id = mongoose.Types.ObjectId
type Cls = {
  _id: Id; title: string; scheduledStart: Date; durationMins: number; courseId: Id; sectionId?: Id; instructorId: Id
  sessionCapacity?: number; language?: string; location?: string; room?: string; organizationId?: Id; seriesId?: Id
  importJobId?: Id; importRef?: string; bookedCount?: number; hybridPairId?: Id
  guestCohorts?: Array<{ organizationId: Id; courseId: Id; sectionId?: Id; seatFloor?: number }>
}
const day = (d: Date) => d.toLocaleString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

let exitCode = 0
try {
  const excluded = await UserModel.find({ email: { $in: EXCLUDED } }).select('_id').lean<Array<{ _id: Id }>>()
  let mentorFilter: Record<string, unknown> = { instructorId: { $nin: excluded.map(u => u._id) } }
  if (EMAIL) {
    if (EXCLUDED.includes(EMAIL)) throw new Error("Akhil C P's classes stay online only.")
    const m = await UserModel.findOne({ email: EMAIL }).select('_id').lean<{ _id: Id }>()
    if (!m) throw new Error(`No LMS account ${EMAIL}.`)
    mentorFilter = { instructorId: m._id }
  }
  const names = new Map((await UserModel.find({ role: { $in: ['instructor', 'admin', 'super_admin', 'sub_admin'] } }).select('name').lean<Array<{ _id: Id; name?: string }>>()).map(u => [String(u._id), u.name ?? '']))
  const svc = new LiveClassService()

  if (!UNDO) {
    const todo = await LiveClassModel.find({
      ...mentorFilter,
      status: 'scheduled', isOnline: { $ne: false }, scheduledStart: { $gt: new Date() },
      location: { $nin: [null, ''] }, hybridPairId: { $exists: false }, programId: { $exists: false },
    }).sort({ scheduledStart: 1 }).lean<Cls[]>()
    for (const c of todo) console.log(`  ${day(c.scheduledStart)}  ${c.title}  · ${names.get(String(c.instructorId)) ?? ''}  · ${c.location}${c.room ? ` / ${c.room}` : ''}  · ${c.bookedCount ?? 0} booked (stay online)`)
    const booked = todo.reduce((n, c) => n + (c.bookedCount ?? 0), 0)
    console.log(`\n${todo.length} online + offline classes to split into an online class and an in-person twin · ${booked} seats already booked stay online`)

    if (!APPLY) console.log('\nPreview only — nothing was changed. Add --apply to make the pairs.\n')
    else {
      let done = 0, failed = 0
      for (const c of todo) {
        const pairId = new mongoose.Types.ObjectId()
        /* Claim the class first: a second run (or a crash) never makes a second twin for it. */
        const claimed = await LiveClassModel.updateOne(
          { _id: c._id, hybridPairId: { $exists: false } },
          { $set: { hybridPairId: pairId } },
        )
        if (!claimed.modifiedCount) continue
        try {
          await svc.create({
            courseId:        String(c.courseId),
            instructorId:    String(c.instructorId),
            title:           c.title,
            scheduledStart:  c.scheduledStart,
            durationMins:    c.durationMins,
            type:            'external',
            ...(c.sectionId ? { sectionId: String(c.sectionId) } : {}),
            sessionCapacity: c.sessionCapacity,
            language:        c.language,
            isOnline:        false,
            location:        c.location,
            ...(c.room ? { room: c.room } : {}),
            ...(c.organizationId ? { organizationId: String(c.organizationId) } : {}),
            ...(c.seriesId ? { seriesId: String(c.seriesId) } : {}),
            hybridPairId:    String(pairId),
            ...(c.importJobId ? { importJobId: String(c.importJobId) } : {}),
            importRef:       `${c.importRef ?? `class:${c._id}`}${SPLIT_MARK}`,
            notifyStudents:  false,
            ...(c.guestCohorts?.length ? { guestCohorts: c.guestCohorts.map(g => ({
              organizationId: String(g.organizationId), courseId: String(g.courseId),
              ...(g.sectionId ? { sectionId: String(g.sectionId) } : {}), seatFloor: g.seatFloor ?? 0,
            })) } : {}),
          })
          /* The online class keeps its Meet link and bookings; the place is now the twin's. */
          await LiveClassModel.updateOne({ _id: c._id }, { $unset: { location: 1, room: 1 } })
          done++
          /* Each twin asks the HRMS for a classroom in the background — one at a time. */
          await sleep(400)
        } catch (err) {
          failed++
          await LiveClassModel.updateOne({ _id: c._id, hybridPairId: pairId }, { $unset: { hybridPairId: 1 } })
          console.log(`  ✖ ${day(c.scheduledStart)} ${c.title} — ${(err as Error).message}`)
        }
      }
      await sleep(8000)
      console.log(`\n${failed ? '⚠' : '✔'} ${done} split into online + in-person, ${failed} failed.${failed ? ' Run it again to retry.' : ''}\n`)
      if (failed) exitCode = 2
    }
  } else {
    const twins = await LiveClassModel.find({
      ...mentorFilter, importRef: { $regex: `${SPLIT_MARK.replace(/[-]/g, '\\-')}$` },
    }).sort({ scheduledStart: 1 }).lean<Cls[]>()
    const plan: Array<{ twin: Cls; booked: number }> = []
    for (const t of twins) {
      const booked = await ClassBookingModel.countDocuments({ liveClassId: t._id, status: { $ne: 'cancelled' } })
      plan.push({ twin: t, booked })
      console.log(`  ${day(t.scheduledStart)}  ${t.title}  · ${names.get(String(t.instructorId)) ?? ''}${booked ? `  · KEPT: ${booked} booked in person` : ''}`)
    }
    const go = plan.filter(p => !p.booked)
    console.log(`\n${twins.length} in-person twins made by this script · ${go.length} to remove · ${twins.length - go.length} kept (booked)`)
    if (!APPLY) console.log('\nPreview only — nothing was changed. Add --apply to undo.\n')
    else {
      let done = 0, failed = 0
      for (const { twin } of go) {
        try {
          const online = await LiveClassModel.findOne({ hybridPairId: twin.hybridPairId, _id: { $ne: twin._id } }).select('_id').lean<{ _id: Id }>()
          await svc.delete(String(twin._id))
          if (online) {
            await LiveClassModel.updateOne({ _id: online._id }, {
              $set: { location: twin.location, ...(twin.room ? { room: twin.room } : {}) },
              $unset: { hybridPairId: 1 },
            })
          }
          done++
        } catch (err) {
          failed++
          console.log(`  ✖ ${day(twin.scheduledStart)} ${twin.title} — ${(err as Error).message}`)
        }
      }
      await sleep(5000)
      console.log(`\n${failed ? '⚠' : '✔'} ${done} twins removed (online class has its place back), ${failed} failed.\n`)
      if (failed) exitCode = 2
    }
  }
} catch (err) {
  console.error(`\n✖ ${(err as Error).message ?? String(err)}\n`)
  exitCode = 1
} finally {
  await mongoose.disconnect()
}
process.exit(exitCode)
