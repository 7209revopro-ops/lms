/* ─────────────────────────────────────────────────────────────
   timetable-27-31-dec — the new forex timetable for 27–31 Dec 2026
   ("Delta_Class_Timetable.xlsx"), replacing what the December uploads
   (december-schedule, dslp-december, msnr-december) put on those days.

   Two steps, each a preview first:

   1. --cancel   cancel the OLD classes of the Dubai DFD, DWT, DSLP and MSNR
                 courses from 27 to 31 Dec (online and in person), except
                 Akhil C P's and except the classes this script uploads.
                 Never deleted — cancelled, with a reason students see; the
                 Meet / calendar event is withdrawn by the normal cancel path.
                 Each booked student gets ONE email + ONE in-app message
                 listing their cancelled classes, with a link to book others.
   2. (upload)   add the 42 classes of the new timetable through the Import
                 timetable engine (services/classImport.service.ts): same
                 checks (time off, clashes, modules), same duplicate
                 protection, so running it again only adds what is missing.
                 English & Hindi classes are online + in-person PAIRS (the
                 sheet says "Hybrid"), at AL QUSAIS; Malayalam and DSLP are
                 online only. Nobody is messaged about the new classes.

   RUN ON THE SERVER, from the backend folder (Google Meet is set up there),
   in this order:
     bun src/scripts/timetable-27-31-dec.ts --cancel             preview
     bun src/scripts/timetable-27-31-dec.ts --cancel --commit    cancel + tell students (type CANCEL)
     bun src/scripts/timetable-27-31-dec.ts                      preview the new classes
     bun src/scripts/timetable-27-31-dec.ts --commit             create them
     bun src/scripts/timetable-27-31-dec.ts --undo               remove the new classes (a booked
                                                                 class, or one that has started, is kept)

   Left out on purpose: Wed 30 Dec 8:30 PM DFD 8 ("Mentor TBC" in the sheet).
   Moiz's DWT 2 on Tue 29 Dec reads "5:00 – 7:30 PM"; it is put in as
   6:00 – 7:30 PM like every other 90-minute class (agreed 2026-12-26).
───────────────────────────────────────────────────────────── */
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const COMMIT = argv.includes('--commit')
const UNDO   = argv.includes('--undo')
const CANCEL = argv.includes('--cancel')
argv.forEach(a => { if (!['--commit', '--undo', '--cancel'].includes(a)) die(`Unknown option "${a}".`) })
if (UNDO && (COMMIT || CANCEL)) die('--undo goes on its own.')

const FILE = 'Timetable 27-31 Dec 2026'
const REF  = 'T27D-'                              // every session_id of this upload starts with it; importRef = <course>:<session_id>:<date>
const REASON = 'The class timetable for 27–31 December has been updated'
const LOCATION = 'AL QUSAIS'
const FROM = new Date('2026-12-27T00:00:00+04:00')
const TO   = new Date('2026-12-31T23:59:59.999+04:00')

/* Dubai courses. DWT n is module "IM n"; DSLP n and MSNR modules are "MODULE n - …", found by number. */
const COURSES = {
  DFD:  { id: '6a3bdaa925c9f5a007590e0e' },
  DWT:  { id: '6a3cfcbf62479daf447af492' },
  DSLP: { id: '6a8d9ad05fb90dbe87d40370' },
  MSNR: { id: '6acfdd2753257c3996cdf5ea' },
} as const
type Course = keyof typeof COURSES
const DWT_MODULES = ['IM 1', 'IM 2', 'IM 3', 'IM 4 - PART 1', 'IM 4 - PART 2']
const KEEP_MENTOR = 'akhilcp@deltainstitutions.com'

const MENTORS: Record<string, string> = {
  AMJ: 'amjad@deltainstitutions.com',              ANF: 'nafeesathul.anfida@deltainstitutions.com',
  ARY: 'arya@deltainstitutions.com',               FOU: 'fousiya@deltainstitutions.com',
  HAF: 'haffizullakhan@deltainstitutions.com',     JUG: 'jugal@deltainstitutions.com',
  KIR: 'kiran@deltainstitutions.com',              MOI: 'moiz@deltainstitutions.com',
  NAD: 'nadeem@deltainstitutions.com',             RAG: 'raghav@deltainstitutions.com',
  TON: 'tony.alexm@deltainstitutions.com',         VIS: 'vishnuprasad@deltainstitutions.com',
}
/* ML = Malayalam (online), HE = English & Hindi (online + in person), DS = DSLP (online, English). */
const GROUPS = {
  ML: { language: 'Malayalam',     label: 'MALAYALAM BATCH',     hybrid: false },
  HE: { language: 'Hindi/English', label: 'Hindi/English batch', hybrid: true },
  DS: { language: 'English',       label: 'Chief Mentor',        hybrid: false },
} as const
type Group = keyof typeof GROUPS

/* day of December: start (24 h, Dubai) class mentor group, … — every class 90 minutes.
   MSNR has no module in the sheet. */
const SCHEDULE = `
27: 1100 DFD2 FOU ML, 1800 DFD7 NAD ML, 1930 DFD1 JUG ML, 2030 DWT3 VIS ML, 1800 DFD5 ANF ML, 1930 MSNR TON ML, 2030 DFD6 KIR ML
27: 2000 DFD2 HAF HE, 1830 DWT1 MOI HE, 2100 DSLP2 RAG DS
28: 1100 DFD3 FOU ML, 1800 DFD4 ANF ML, 1930 DFD6 ARY ML, 2030 MSNR TON ML, 1800 DFD5 JUG ML, 1930 DFD7 KIR ML, 2030 DWT1 NAD ML
28: 1800 DFD4 HAF HE, 1830 DFD1 MOI HE, 2000 DSLP13 AMJ DS
29: 1100 DFD5 FOU ML, 1800 DFD7 VIS ML, 1930 MSNR TON ML, 2030 DWT1 NAD ML, 1800 DWT2 ARY ML, 1930 DFD2 VIS ML, 2030 DFD1 JUG ML
29: 2030 DFD7 HAF HE, 1800 DWT2 MOI HE, 2100 DSLP3 RAG DS
30: 1100 DWT2 FOU ML, 1800 DFD1 JUG ML, 1930 MSNR TON ML, 1800 DFD7 ARY ML, 1930 DWT3 NAD ML, 2030 DFD3 ANF ML
30: 1800 DFD1 MOI HE, 1830 DWT3 HAF HE, 2100 DSLP14 AMJ DS
31: 1100 DFD1 FOU ML
31: 1600 DFD5 HAF HE, 1700 DFD7 MOI HE
`
const EXPECTED = 42
const DURATION = 90

type Cls = { day: number; start: string; course: Course; n: number | null; mentor: string; group: Group }
const classes: Cls[] = SCHEDULE.trim().split('\n').flatMap(line => {
  const [d, rest] = line.split(': ')
  return rest!.split(', ').map((t): Cls => {
    const m = /^(\d{4}) (DFD|DWT|DSLP|MSNR)(\d{1,2})? ([A-Z]{3}) (ML|HE|DS)$/.exec(t) ?? die(`Bad entry "${t}" on ${d}.`)
    const course = m[2] as Course
    if ((course === 'MSNR') !== (m[3] == null)) die(`"${t}" on ${d}: MSNR has no number, every other class has one.`)
    return { day: Number(d), start: m[1]!, course, n: m[3] ? Number(m[3]) : null, mentor: m[4]!, group: m[5] as Group }
  })
})
if (classes.length !== EXPECTED) die(`Expected ${EXPECTED} classes, read ${classes.length}.`)

const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
const rowOf = (moduleIds: Map<Course, Map<number, string>>) => (c: Cls): Record<string, string> => {
  const start = Number(c.start.slice(0, 2)) * 60 + Number(c.start.slice(2))
  const byNumber = (course: Course) =>
    moduleIds.get(course)?.get(c.n!) ?? die(`The ${course} course has no "MODULE ${c.n} - …".`)
  const module =
    c.course === 'MSNR' ? 'none'
    : c.course === 'DWT' ? (DWT_MODULES[c.n! - 1] ?? die(`No module for DWT ${c.n}.`))
    : c.course === 'DSLP' ? byNumber('DSLP')
    : `DFD ${c.n}`
  return {
    session_id: `${REF}${c.course}${c.n ?? ''}-${c.mentor}-12${String(c.day).padStart(2, '0')}-${c.start}`,
    day: new Date(Date.UTC(2026, 11, c.day)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    start_time: hhmm(start), end_time: hhmm(start + DURATION),
    mentor: c.mentor, mentor_email: MENTORS[c.mentor] ?? die(`No mentor ${c.mentor}.`),
    batch: c.course, session_number: c.n == null ? '' : String(c.n),
    module,
    mode: GROUPS[c.group].hybrid ? 'Offline + Online' : 'Online Only', platform: 'Google Meet',
  }
}

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, ClassImportModel, LiveClassModel, SectionModel, ClassBookingModel } = await import('@/models/schema.ts')
const { ClassImportService } = await import('@/services/classImport.service.ts')

const svc = new ClassImportService()
/* Silent: the engine's mentor email says "Every <weekday> …", wrong for single dates. */
Object.assign(svc, { sendSummaries: async () => {}, notifyStudents: async () => {} })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function countdown() {
  for (let i = 5; i > 0; i--) { process.stdout.write(`\r  Starting in ${i}s — Ctrl-C to cancel `); await sleep(1000) }
  process.stdout.write('\r' + ' '.repeat(40) + '\r')
}

let exitCode = 0
try {
  const admin = await UserModel.findOne({ role: 'super_admin', isActive: { $ne: false } }).sort({ createdAt: 1 }).select('_id name email').lean<{ _id: unknown; name?: string; email?: string }>()
  if (!admin) throw new Error('No super admin account found.')
  const actor = { id: String(admin._id), role: 'super_admin' }
  if (UNDO) await undo(actor)
  else if (CANCEL) await cancelOld(admin)
  else await upload(actor)
} catch (err) {
  console.error(`\n✖ ${(err as Error).message ?? String(err)}\n`)
  exitCode = 1
} finally {
  await mongoose.disconnect()
}
process.exit(exitCode)

type Actor = { id: string; role: string }

/* ── step 1: cancel the old classes ── */
async function cancelOld(admin: { _id: unknown; name?: string; email?: string }) {
  const keep = await UserModel.findOne({ email: KEEP_MENTOR }).select('_id').lean<{ _id: unknown }>()
  const all = await LiveClassModel.find({
    courseId: { $in: Object.values(COURSES).map(c => new mongoose.Types.ObjectId(c.id)) },
    scheduledStart: { $gte: FROM, $lte: TO },
    ...(keep ? { instructorId: { $ne: keep._id } } : {}),
    importRef: { $not: new RegExp(`^[0-9a-f]{24}:${REF}`) },
  }).select('title scheduledStart status isOnline instructorId').populate('instructorId', 'name').sort({ scheduledStart: 1 }).lean<any[]>()
  const now = new Date()
  const target  = all.filter(c => c.status === 'scheduled' && new Date(c.scheduledStart) > now)
  const already = all.filter(c => c.status === 'cancelled')
  const started = all.filter(c => !target.includes(c) && !already.includes(c))

  const seats = await ClassBookingModel.find({ liveClassId: { $in: target.map(c => c._id) }, status: { $in: ['booked', 'attended'] } })
    .select('liveClassId userId').lean<any[]>()
  const seatsOf = new Map<string, any[]>()
  for (const b of seats) seatsOf.set(String(b.liveClassId), [...(seatsOf.get(String(b.liveClassId)) ?? []), b])
  const students = new Set(seats.map(b => String(b.userId)))

  const dubai  = (t: Date | string) => new Date(new Date(t).getTime() + 4 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')
  const pretty = (t: Date | string) => new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  const line   = (c: any) => `${dubai(c.scheduledStart)}  ${c.title} · ${c.isOnline === false ? 'in person' : 'online'}${c.instructorId?.name ? ` · ${c.instructorId.name}` : ''}`

  console.log(`\nOld DFD / DWT / DSLP / MSNR classes, 27–31 Dec (Dubai courses, not Akhil C P's) — ${COMMIT ? 'CANCELLING' : 'preview, nothing changed'}\n`)
  for (const c of target) console.log(`  ${line(c)} · ${(seatsOf.get(String(c._id)) ?? []).length} booked`)
  console.log(`\nTo cancel: ${target.length} · ${seats.length} bookings · ${students.size} students to tell`)
  if (already.length) console.log(`Already cancelled (skipped): ${already.length}`)
  if (started.length) console.log(`Started or over (left alone): ${started.length}`)
  console.log(`Reason students see: "${REASON}"`)
  if (!COMMIT) { console.log('\nPreview only — nothing was changed. Add --commit to cancel them.\n'); return }
  if (!target.length) { console.log('\nNothing to cancel.\n'); return }

  /* Bun's prompt() — not in the TypeScript DOM-less lib. */
  const ok = (globalThis as unknown as { prompt: (m: string) => string | null }).prompt(`\nThis CANCELS ${target.length} classes on the LIVE LMS and tells ${students.size} students. Type CANCEL to continue:`)
  if (ok !== 'CANCEL') throw new Error('Stopped — nothing changed.')

  const { LiveClassService } = await import('@/services/liveClass.service.ts')
  const live = new LiveClassService()
  let cancelled = 0, n = 0
  const failed: string[] = []
  const cancelledIds = new Set<string>()
  for (const c of target) {
    try {
      await live.update(String(c._id), {
        status: 'cancelled', cancelReason: REASON, cancelledAt: new Date(), cancelledBy: String(admin._id),
        cancelledByName: admin.name ?? admin.email, cancelCause: 'admin',
      } as any)
      cancelled++; cancelledIds.add(String(c._id))
    } catch (e) { failed.push(`cancel ${line(c)} — ${(e as Error).message}`) }
    if (++n % 10 === 0) console.log(`  ${n}/${target.length}`)
    await sleep(1000)
  }

  /* One message per student, listing their cancelled classes. */
  const { NotificationService } = await import('@/services/notification.service.ts')
  const { sendAdminMessageEmail } = await import('@/services/email.service.ts')
  const { SCHEDULE_LINK, scheduleUrl } = await import('@/utils/clientLinks.ts')
  const notes = new NotificationService()
  const byStudent = new Map<string, any[]>()
  for (const c of target) if (cancelledIds.has(String(c._id)))
    for (const b of seatsOf.get(String(c._id)) ?? []) byStudent.set(String(b.userId), [...(byStudent.get(String(b.userId)) ?? []), c])
  const users = await UserModel.find({ _id: { $in: [...byStudent.keys()].map(id => new mongoose.Types.ObjectId(id)) }, isActive: { $ne: false } })
    .select('name email').lean<any[]>()
  let told = 0, emailed = 0
  for (const u of users) {
    const list = byStudent.get(String(u._id)) ?? []
    const items = list.map(c => `• ${c.title} — ${pretty(c.scheduledStart)} (UAE time)`).join('\n')
    const title = list.length === 1 ? 'A class you booked has been cancelled' : `${list.length} classes you booked have been cancelled`
    try {
      await notes.create(String(u._id), { kind: 'system', title, body: `${REASON}, so ${list.length === 1 ? 'this class' : 'these classes'} will not run:\n${items}\n\nPlease book a class from the new timetable on your schedule.`, link: SCHEDULE_LINK })
      told++
    } catch (e) { failed.push(`in-app ${u.email} — ${(e as Error).message}`) }
    if (u.email) {
      try {
        await sendAdminMessageEmail(u.email, title,
          `Hi ${u.name ?? 'there'},\n\n${REASON}, so ${list.length === 1 ? 'this class you booked' : 'these classes you booked'} will not run:\n\n${items}\n\nThe new classes for your module are on your schedule — please book the one that suits you.`,
          { label: 'Book a class', url: scheduleUrl() })
        emailed++
      } catch (e) { failed.push(`email ${u.email} — ${(e as Error).message}`) }
    }
  }
  console.log(`\n${failed.length ? '⚠' : '✔'} ${cancelled} cancelled · ${told} students told in the app · ${emailed} emailed · ${failed.length} problems`)
  for (const f of failed) console.log(`  ✖ ${f}`)
  console.log('')
  if (failed.length) exitCode = 2
}

/* ── step 2: the new classes ── */
async function upload(actor: Actor) {
  /* DSLP + MSNR modules by number: the module column carries the id, so same-named modules can't be confused. */
  const moduleIds = new Map<Course, Map<number, string>>()
  for (const course of ['DSLP', 'MSNR'] as const) {
    const sections = await SectionModel.find({ courseId: COURSES[course].id }).select('_id title').lean<Array<{ _id: unknown; title?: string }>>()
    const map = new Map<number, string>()
    for (const s of sections) { const m = /^MODULE\s+(\d+)\b/i.exec(s.title ?? ''); if (m) map.set(Number(m[1]), String(s._id)) }
    moduleIds.set(course, map)
  }

  /* One import per course × group: an import has one course, one language, one place. */
  const groups: Array<{ settings: Parameters<typeof svc.preview>[0]; rows: Record<string, string>[]; name: string }> = []
  for (const course of Object.keys(COURSES) as Course[]) for (const g of Object.keys(GROUPS) as Group[]) {
    const mine = classes.filter(c => c.course === course && c.group === g)
    if (!mine.length) continue
    const G = GROUPS[g]
    groups.push({
      name: `${course} · ${G.language}${G.hybrid ? ' · online + in person' : ''}`,
      rows: mine.map(rowOf(moduleIds)),
      settings: {
        courseId: COURSES[course].id, startDate: '2026-12-27', weeks: 1, capacity: 30,
        language: G.language, titleLabel: G.label, defaultPlatform: 'meet',
        ...(G.hybrid ? { location: LOCATION } : {}),
      },
    })
  }

  const total = { new: 0, exists: 0, conflict: 0, past: 0, blocked: 0 }
  const ready: typeof groups = []
  for (const g of groups) {
    const p = await svc.preview(g.settings, g.rows, actor)
    if (p.settingsErrors.length) throw new Error(`${g.name}: ${p.settingsErrors.join(' ')}`)
    const n = { new: 0, exists: 0, conflict: 0, past: 0 }
    for (const r of p.rows) {
      if (r.status === 'error') { total.blocked++; console.log(`  ✖ ${r.sessionId} ${r.title}: ${r.messages.join(' ')}`); continue }
      for (const o of r.occurrences) {
        n[o.state]++
        if (o.state === 'new') console.log(`  + ${o.label} ${r.startLabel}  ${r.title} — ${r.instructor?.name} · ${r.module?.title ?? 'no module'}`)
        if (o.state === 'conflict') console.log(`  ! ${o.label} ${r.startLabel} ${r.title} — ${r.instructor?.name}: ${o.note}`)
      }
    }
    console.log(`${g.name.padEnd(44)} ${String(n.new).padStart(3)} to add${n.exists ? ` · ${n.exists} already there` : ''}${n.conflict ? ` · ${n.conflict} clash` : ''}${n.past ? ` · ${n.past} already past` : ''}\n`)
    for (const k of ['new', 'exists', 'conflict', 'past'] as const) total[k] += n[k]
    if (n.new) ready.push(g)
  }
  console.log(`${total.new} to add · ${total.exists} already there · ${total.conflict} clash (skipped) · ${total.past} already past (skipped) · ${total.blocked} blocked`)
  if (total.conflict) console.log('A clash is usually an old class still on the LMS: run the --cancel step first.')

  if (total.blocked) throw new Error('Some classes are blocked (above). Nothing was added.')
  if (!COMMIT) { console.log('\nPreview only — nothing was changed. Add --commit to create them.\n'); return }
  if (!total.new) { console.log('\nNothing to add.\n'); return }

  console.log(`\n▶ Creating ${total.new} classes with Google Meet links (English & Hindi ones also get their in-person twin). No messages are sent.`)
  await countdown()
  await LiveClassModel.collection.createIndex({ importRef: 1 }, { unique: true, partialFilterExpression: { importRef: { $type: 'string' } } })
  await LiveClassModel.collection.createIndex({ importJobId: 1 }, { sparse: true })
  await ClassImportModel.createIndexes()

  let created = 0, failed = 0
  for (const g of ready) {
    const { jobId, total: n } = await svc.start(g.settings, g.rows, actor, {}, `${FILE} · ${g.name}`)
    let last = ''
    for (;;) {
      const s = await svc.status(jobId, actor)
      const line = `  ${g.name}: ${s.done}/${n}`
      if (line !== last) { console.log(line); last = line }
      if (!s.running) {
        created += s.created; failed += s.failed
        for (const f of s.failures) console.log(`   ✖ ${f.dateKey} ${f.title} — ${f.error}`)
        break
      }
      await sleep(1500)
    }
  }
  console.log(`\n${failed ? '⚠' : '✔'} ${created} created, ${failed} failed.${failed ? ' Run the same command again to retry the failed ones.' : ''}\n`)
  if (failed) exitCode = 2
}

async function undo(actor: Actor) {
  const jobs = await ClassImportModel.find({ fileName: { $regex: `^${FILE} ·` }, status: { $ne: 'undone' } }).select('_id fileName').lean<Array<{ _id: unknown; fileName?: string }>>()
  const n = await LiveClassModel.countDocuments({ importJobId: { $in: jobs.map(j => j._id) } })
  console.log(`\n▶ Undo: ${n} classes from ${jobs.length} imports. A booked class, or one that has started, is kept.`)
  console.log('  The cancelled old classes stay cancelled. Calendar invitations already made stay on the calendars.')
  if (!n) return
  await countdown()
  let deleted = 0, kept = 0
  for (const j of jobs) { const r = await svc.undo(String(j._id), actor); deleted += r.deleted; kept += r.kept }
  console.log(`\n✔ ${deleted} removed, ${kept} kept.\n`)
}
