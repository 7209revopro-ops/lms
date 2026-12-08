/* ─────────────────────────────────────────────────────────────
   dslp-december — put the DSLP chief mentors' December classes (8–31 Dec 2026,
   36 classes, from "DSLP december.xlsx") on the LMS.
   Online only, Google Meet, 30 seats, 2 hours, English, Dubai time.
   Titles "DSLP <module> · Chief Mentor", like the earlier DSLP weeks.

   Same engine as Import timetable (services/classImport.service.ts): the same
   checks (time off, clashes, modules) and the same duplicate protection, so
   running it again only adds what is still missing.

   RUN ON THE SERVER, from the backend folder (Google Meet is set up there).
     bun src/scripts/dslp-december.ts             preview, writes nothing
     bun src/scripts/dslp-december.ts --commit    create the classes
     bun src/scripts/dslp-december.ts --undo      remove them (a class with a
                                                  booking, or one that has
                                                  started, is kept)
   Options
     --only <day>   just that day of December, e.g. --only 9

   Nobody is messaged by this script, as with december-schedule.ts.
───────────────────────────────────────────────────────────── */
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const COMMIT = argv.includes('--commit')
const UNDO   = argv.includes('--undo')
const onlyAt = argv.indexOf('--only')
const ONLY   = onlyAt >= 0 ? Number(argv[onlyAt + 1]) : null
argv.forEach((a, i) => { if (!['--commit', '--undo', '--only'].includes(a) && !(onlyAt >= 0 && i === onlyAt + 1)) die(`Unknown option "${a}".`) })
if (COMMIT && UNDO) die('Use --commit or --undo, not both.')
if (UNDO && ONLY != null) die('--undo removes the whole upload; it cannot be used with --only.')
if (ONLY != null && !(Number.isInteger(ONLY) && ONLY >= 8 && ONLY <= 31)) die('--only must be a day from 8 to 31.')

const FILE = 'DSLP december 2026'
/* DSLP - Delta Structure & Liquidity Programme (Dubai). Mn = "MODULE n - …";
   the module is found by its number, whatever the file or the LMS calls it. */
const COURSE_ID = '6a8d9ad05fb90dbe87d40370'
const MENTORS: Record<string, string> = {
  AMJ: 'amjad@deltainstitutions.com',  MID: 'midlaj@deltainstitutions.com',
  MUJ: 'mujeebrahmanp@deltainstitutions.com', RAG: 'raghav@deltainstitutions.com',
}

/* day of December: start (24 h, Dubai) module mentor, … — every class 2 hours */
const SCHEDULE = `
08: 1800 M2 RAG, 2000 M9 MUJ
09: 1800 M10 MUJ, 2000 M6 MID
10: 1800 M11 MUJ, 2000 M13 AMJ
11: 1800 M12 MUJ, 2000 M3 RAG
12: 1800 M7 MID, 2000 M14 AMJ
13: 1800 M9 MUJ, 2000 M8 MID
14: 1800 M4 RAG, 2000 M13 AMJ
15: 1800 M14 AMJ, 2000 M5 RAG
16: 1800 M2 RAG, 2000 M13 AMJ
17: 1800 M14 AMJ, 2000 M3 RAG
18: 1800 M4 RAG, 2000 M13 AMJ
19: 1800 M14 AMJ, 2000 M5 RAG
25: 1800 M6 MID, 2000 M2 RAG
26: 1800 M3 RAG, 2000 M7 MID
27: 1800 M8 MID
28: 1800 M4 RAG
29: 1800 M13 AMJ, 2000 M6 MID
30: 1800 M7 MID, 2000 M14 AMJ
31: 1800 M13 AMJ, 2000 M8 MID
`
const EXPECTED = 36
const DURATION = 120

type Cls = { day: number; start: string; n: number; mentor: string }
const classes: Cls[] = SCHEDULE.trim().split('\n').flatMap(line => {
  const [d, rest] = line.split(': ')
  return rest!.split(', ').map(t => {
    const m = /^(\d{4}) M(\d{1,2}) ([A-Z]{3})$/.exec(t) ?? die(`Bad entry "${t}" on ${d}.`)
    return { day: Number(d), start: m[1]!, n: Number(m[2]), mentor: m[3]! }
  })
})
if (classes.length !== EXPECTED) die(`Expected ${EXPECTED} classes, read ${classes.length}.`)

const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
const rowOf = (moduleIds: Map<number, string>) => (c: Cls): Record<string, string> => {
  const start = Number(c.start.slice(0, 2)) * 60 + Number(c.start.slice(2))
  return {
    session_id: `DSLP26D-${c.mentor}-12${String(c.day).padStart(2, '0')}-${c.start}`,
    day: new Date(Date.UTC(2026, 11, c.day)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    start_time: hhmm(start), end_time: hhmm(start + DURATION),
    mentor: c.mentor, mentor_email: MENTORS[c.mentor] ?? die(`No mentor ${c.mentor}.`),
    batch: 'DSLP', session_number: String(c.n),
    module: moduleIds.get(c.n) ?? die(`The DSLP course has no "MODULE ${c.n} - …".`),
    mode: 'Online Only', platform: 'Google Meet',
  }
}

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, ClassImportModel, LiveClassModel, SectionModel } = await import('@/models/schema.ts')
const { ClassImportService } = await import('@/services/classImport.service.ts')

const svc = new ClassImportService()
/* Silent: see the note at the top. An own property wins over the class's method. */
Object.assign(svc, { sendSummaries: async () => {}, notifyStudents: async () => {} })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function countdown() {
  for (let i = 5; i > 0; i--) { process.stdout.write(`\r  Starting in ${i}s — Ctrl-C to cancel `); await sleep(1000) }
  process.stdout.write('\r' + ' '.repeat(40) + '\r')
}

let exitCode = 0
try {
  const admin = await UserModel.findOne({ role: 'super_admin', isActive: { $ne: false } }).sort({ createdAt: 1 }).select('_id name').lean<{ _id: unknown; name?: string }>()
  if (!admin) throw new Error('No super admin account found.')
  const actor = { id: String(admin._id), role: 'super_admin' }
  if (UNDO) await undo(actor)
  else await upload(actor)
} catch (err) {
  console.error(`\n✖ ${(err as Error).message ?? String(err)}\n`)
  exitCode = 1
} finally {
  await mongoose.disconnect()
}
process.exit(exitCode)

type Actor = { id: string; role: string }
async function upload(actor: Actor) {
  /* The module column carries the module's id, so MODULE 7 and MODULE 8 (same name in the LMS) can't be confused. */
  const sections = await SectionModel.find({ courseId: COURSE_ID }).select('_id title').lean<Array<{ _id: unknown; title?: string }>>()
  if (!sections.length) throw new Error(`DSLP course ${COURSE_ID} has no modules.`)
  const moduleIds = new Map<number, string>()
  for (const s of sections) {
    const m = /^MODULE\s+(\d+)\b/i.exec(s.title ?? '')
    if (m) moduleIds.set(Number(m[1]), String(s._id))
  }

  /* One import per 7 days from the 8th: the engine reads weekdays. */
  const groups: Array<{ settings: Parameters<typeof svc.preview>[0]; rows: Record<string, string>[]; name: string }> = []
  for (const first of [8, 15, 22, 29]) {
    const mine = classes.filter(c => c.day >= first && c.day < first + 7 && (ONLY == null || c.day === ONLY))
    if (!mine.length) continue
    groups.push({
      name: `${first}–${Math.min(first + 6, 31)} Dec · DSLP`,
      rows: mine.map(rowOf(moduleIds)),
      settings: {
        courseId: COURSE_ID, startDate: `2026-12-${String(first).padStart(2, '0')}`, weeks: 1, capacity: 30,
        language: 'English', titleLabel: 'Chief Mentor', defaultPlatform: 'meet',
      },
    })
  }

  const total = { new: 0, exists: 0, conflict: 0, past: 0, blocked: 0 }
  const ready: typeof groups = []
  for (const g of groups) {
    const p = await svc.preview(g.settings, g.rows, actor)
    if (p.settingsErrors.length) throw new Error(p.settingsErrors.join(' '))
    const n = { new: 0, exists: 0, conflict: 0, past: 0 }
    for (const r of p.rows) {
      if (r.status === 'error') { total.blocked++; console.log(`  ✖ ${r.sessionId} ${r.title}: ${r.messages.join(' ')}`); continue }
      for (const o of r.occurrences) {
        n[o.state]++
        if (o.state === 'conflict') console.log(`  ! ${o.label} ${r.startLabel} ${r.title} — ${r.instructor?.name}: ${o.note}`)
      }
    }
    console.log(`${g.name.padEnd(22)} ${String(n.new).padStart(3)} to add${n.exists ? ` · ${n.exists} already there` : ''}${n.conflict ? ` · ${n.conflict} clash` : ''}${n.past ? ` · ${n.past} already past` : ''}`)
    for (const k of ['new', 'exists', 'conflict', 'past'] as const) total[k] += n[k]
    if (n.new) ready.push(g)
  }
  console.log(`\n${total.new} to add · ${total.exists} already there · ${total.conflict} clash (skipped) · ${total.past} already past (skipped) · ${total.blocked} blocked`)

  if (total.blocked) throw new Error('Some classes are blocked (above). Nothing was added.')
  if (!COMMIT) { console.log('\nPreview only — nothing was changed. Add --commit to create them.\n'); return }
  if (!total.new) { console.log('\nNothing to add.\n'); return }

  console.log(`\n▶ Creating ${total.new} classes with Google Meet links, recorded as ${await nameOf(actor.id)}. No messages are sent.`)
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
  console.log('  Calendar invitations already made stay on the calendars.')
  if (!n) return
  await countdown()
  let deleted = 0, kept = 0
  for (const j of jobs) { const r = await svc.undo(String(j._id), actor); deleted += r.deleted; kept += r.kept }
  console.log(`\n✔ ${deleted} removed, ${kept} kept.\n`)
}

async function nameOf(id: string): Promise<string> {
  return (await UserModel.findById(id).select('name').lean<{ name?: string }>())?.name ?? id
}
