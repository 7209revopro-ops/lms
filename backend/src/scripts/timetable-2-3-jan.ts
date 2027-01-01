/* ─────────────────────────────────────────────────────────────
   timetable-2-3-jan — the forex classes for Sat 2 and Sun 3 Jan 2027
   ("mentors jan 2 and jan 3rd.xlsx"): 19 DFD + 5 DWT, every one 90 minutes,
   ONLINE only, UAE time.

   Left out on purpose (asked 2027-01-02): the sheet's four Elliott classes
   and its one Liquidity class.

   Nothing is cancelled — those two days had no forex classes. The classes go
   in through the Import timetable engine (services/classImport.service.ts):
   same checks (time off, clashes, modules), same duplicate protection, so
   running it again only adds what is missing. A class whose start has passed
   is skipped. Nobody is messaged about the new classes.

   Both academies: DFD and DWT are "Both academies" courses, but a new class
   is only the Dubai academy's until it is opened. After --commit, run the
   two share commands below.

   RUN ON THE SERVER, from the backend folder (Google Meet is set up there):
     bun src/scripts/timetable-2-3-jan.ts              preview
     bun src/scripts/timetable-2-3-jan.ts --commit     create them
     bun src/scripts/share-classes-both-academies.ts --course 6a3bdaa925c9f5a007590e0e            DFD, preview
     bun src/scripts/share-classes-both-academies.ts --course 6a3bdaa925c9f5a007590e0e --apply
     bun src/scripts/share-classes-both-academies.ts --course 6a3cfcbf62479daf447af492            DWT, preview
     bun src/scripts/share-classes-both-academies.ts --course 6a3cfcbf62479daf447af492 --apply
     bun src/scripts/timetable-2-3-jan.ts --undo       remove the new classes (a booked class,
                                                       or one that has started, is kept)
───────────────────────────────────────────────────────────── */
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const COMMIT = argv.includes('--commit')
const UNDO   = argv.includes('--undo')
argv.forEach(a => { if (!['--commit', '--undo'].includes(a)) die(`Unknown option "${a}".`) })
if (UNDO && COMMIT) die('--undo goes on its own.')

const FILE = 'Timetable 2-3 Jan 2027'
const REF  = 'T02J-'                              // every session_id of this upload starts with it; importRef = <course>:<session_id>:<date>
const START_DATE = '2027-01-02'                   // a Saturday; one week from it covers Sat 2 and Sun 3

/* Dubai courses, both "Both academies". DFD n is module "DFD n"; DWT n is module "IM n". */
const COURSES = {
  DFD: { id: '6a3bdaa925c9f5a007590e0e' },
  DWT: { id: '6a3cfcbf62479daf447af492' },
} as const
type Course = keyof typeof COURSES
const DWT_MODULES = ['IM 1', 'IM 2', 'IM 3', 'IM 4 - PART 1', 'IM 4 - PART 2']

const MENTORS: Record<string, string> = {
  AKH: 'akhilcp@deltainstitutions.com',            ANF: 'nafeesathul.anfida@deltainstitutions.com',
  ARY: 'arya@deltainstitutions.com',               FOU: 'fousiya@deltainstitutions.com',
  HAF: 'haffizullakhan@deltainstitutions.com',     KIR: 'kiran@deltainstitutions.com',
  MOI: 'moiz@deltainstitutions.com',               NAD: 'nadeem@deltainstitutions.com',
  TON: 'tony.alexm@deltainstitutions.com',
}
/* The sheet's language column. */
const GROUPS = {
  ML: { language: 'Malayalam',     label: 'MALAYALAM BATCH' },
  HE: { language: 'Hindi/English', label: 'Hindi/English batch' },
  EN: { language: 'English',       label: 'English batch' },
  TA: { language: 'Tamil',         label: 'Tamil batch' },
} as const
type Group = keyof typeof GROUPS

/* day of January: start (24 h, UAE) class mentor group, … — the sheet's rows, in its order. */
const SCHEDULE = `
2: 1030 DFD1 ANF ML, 1130 DFD3 FOU ML, 1600 DWT5 ANF ML, 1630 DFD1 AKH ML, 1630 DWT3 FOU ML, 1630 DFD7 MOI HE
2: 1730 DFD2 KIR EN, 1800 DFD3 NAD ML, 1830 DFD4 AKH ML, 1830 DFD1 HAF HE, 1830 DWT2 MOI HE, 1900 DFD2 TON TA
2: 1930 DWT1 KIR ML, 2030 DFD3 AKH ML, 2030 DFD4 ARY ML
3: 1030 DFD1 ANF ML, 1400 DWT4 NAD ML, 1630 DFD7 AKH ML, 1630 DFD6 FOU ML, 1800 DFD5 NAD ML, 1830 DFD2 AKH ML
3: 1830 DFD1 HAF HE, 2030 DFD1 AKH ML, 2030 DFD2 HAF HE
`
const EXPECTED = 24
const DURATION = 90

type Cls = { day: number; start: string; course: Course; n: number; mentor: string; group: Group }
const classes: Cls[] = SCHEDULE.trim().split('\n').flatMap(line => {
  const [d, rest] = line.split(': ')
  return rest!.split(', ').map((t): Cls => {
    const m = /^(\d{4}) (DFD|DWT)(\d) ([A-Z]{3}) (ML|HE|EN|TA)$/.exec(t) ?? die(`Bad entry "${t}" on ${d}.`)
    return { day: Number(d), start: m[1]!, course: m[2] as Course, n: Number(m[3]), mentor: m[4]!, group: m[5] as Group }
  })
})
if (classes.length !== EXPECTED) die(`Expected ${EXPECTED} classes, read ${classes.length}.`)

const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
const rowOf = (c: Cls): Record<string, string> => {
  const start = Number(c.start.slice(0, 2)) * 60 + Number(c.start.slice(2))
  return {
    session_id: `${REF}${c.course}${c.n}-${c.mentor}-01${String(c.day).padStart(2, '0')}-${c.start}`,
    day: new Date(Date.UTC(2027, 0, c.day)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    start_time: hhmm(start), end_time: hhmm(start + DURATION),
    mentor: c.mentor, mentor_email: MENTORS[c.mentor] ?? die(`No mentor ${c.mentor}.`),
    batch: c.course, session_number: String(c.n),
    module: c.course === 'DWT' ? (DWT_MODULES[c.n - 1] ?? die(`No module for DWT ${c.n}.`)) : `DFD ${c.n}`,
    mode: 'Online Only', platform: 'Google Meet',
  }
}

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, ClassImportModel, LiveClassModel } = await import('@/models/schema.ts')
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
  const admin = await UserModel.findOne({ role: 'super_admin', isActive: { $ne: false } }).sort({ createdAt: 1 }).select('_id').lean<{ _id: unknown }>()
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
  /* One import per course × language: an import has one course and one language. */
  const groups: Array<{ settings: Parameters<typeof svc.preview>[0]; rows: Record<string, string>[]; name: string }> = []
  for (const course of Object.keys(COURSES) as Course[]) for (const g of Object.keys(GROUPS) as Group[]) {
    const mine = classes.filter(c => c.course === course && c.group === g)
    if (!mine.length) continue
    const G = GROUPS[g]
    groups.push({
      name: `${course} · ${G.language}`,
      rows: mine.map(rowOf),
      settings: {
        courseId: COURSES[course].id, startDate: START_DATE, weeks: 1, capacity: 30,
        language: G.language, titleLabel: G.label, defaultPlatform: 'meet',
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
        if (o.state === 'past') console.log(`  – ${o.label} ${r.startLabel} ${r.title} — ${r.instructor?.name}: already started, skipped`)
      }
    }
    console.log(`${g.name.padEnd(28)} ${String(n.new).padStart(3)} to add${n.exists ? ` · ${n.exists} already there` : ''}${n.conflict ? ` · ${n.conflict} clash` : ''}${n.past ? ` · ${n.past} already past` : ''}\n`)
    for (const k of ['new', 'exists', 'conflict', 'past'] as const) total[k] += n[k]
    if (n.new) ready.push(g)
  }
  console.log(`${total.new} to add · ${total.exists} already there · ${total.conflict} clash (skipped) · ${total.past} already past (skipped) · ${total.blocked} blocked`)

  if (total.blocked) throw new Error('Some classes are blocked (above). Nothing was added.')
  if (!COMMIT) { console.log('\nPreview only — nothing was changed. Add --commit to create them.\n'); return }
  if (!total.new) { console.log('\nNothing to add.\n'); return }

  console.log(`\n▶ Creating ${total.new} online classes with Google Meet links. No messages are sent.`)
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
  console.log(`\n${failed ? '⚠' : '✔'} ${created} created, ${failed} failed.${failed ? ' Run the same command again to retry the failed ones.' : ''}`)
  console.log('Next: open them to both academies with share-classes-both-academies.ts (the commands are at the top of this file).\n')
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
