/* ─────────────────────────────────────────────────────────────
   msnr-december — put Tony's MSNR December classes (8–30 Dec 2026, from
   "MSNR tony.xlsx") on the LMS: three batches of classes and practices, plus
   one "Live Trade with Mr. Tony" each Thursday shared by all three batches
   (the file lists it under every batch at the same time) — 39 classes.
   Online only, Google Meet, 30 seats, 90 minutes, Malayalam, Dubai time.
   Titles "MSNR 5 Part 1 · Batch 1 Class", "MSNR 4 · Batch 1 Practice",
   "MSNR · Live Trade with Mr. Tony" (no module).

   Same engine as Import timetable (services/classImport.service.ts): the same
   checks (time off, clashes, modules) and the same duplicate protection, so
   running it again only adds what is still missing. A class that clashes
   with another of Tony's classes is skipped and listed.

   RUN ON THE SERVER, from the backend folder (Google Meet is set up there).
     bun src/scripts/msnr-december.ts             preview, writes nothing
     bun src/scripts/msnr-december.ts --commit    create the classes
     bun src/scripts/msnr-december.ts --undo      remove them (a class with a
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
if (ONLY != null && !(Number.isInteger(ONLY) && ONLY >= 8 && ONLY <= 30)) die('--only must be a day from 8 to 30.')

const FILE = 'MSNR december 2026'
/* MSNR - Malaysian Support & Resistance. Module n = "MODULE n - …", found by its number. */
const COURSE_ID = '6acfdd2753257c3996cdf5ea'
const MENTOR = 'tony.alexm@deltainstitutions.com'

/* day of December: start (24 h, Dubai) then either
     LT                 — Live Trade with Mr. Tony, all batches
     B<batch> C|P <m>   — Class or Practice of module m; m.p = part p of 2 */
const SCHEDULE = `
08: 1830 B1 P 4, 2030 B1 C 5.1
09: 1830 B1 P 5.1, 2030 B2 C 2
10: 1830 LT, 2030 B3 C 1
11: 1830 B3 P 1, 2030 B1 C 5.2
12: 1830 B1 P 5.2, 2030 B2 C 3
13: 1830 B2 P 3, 2030 B3 C 2
15: 1830 B3 P 2, 2030 B1 C 6.1
16: 1830 B1 P 6.1, 2030 B2 C 4
17: 1830 LT, 2030 B3 C 3
18: 1830 B3 P 3, 2030 B1 C 6.2
19: 1830 B1 P 6.2, 2030 B2 C 5.1
20: 1830 B2 P 5.1, 2030 B3 C 4
22: 1830 B3 P 4, 2030 B2 C 5.2
23: 1830 B2 P 5.2, 2030 B3 C 5.1
24: 1830 LT, 2030 B2 C 6.1
25: 1830 B2 P 6.1, 2030 B3 C 5.2
26: 1830 B3 P 5.2, 2030 B2 C 6.2
27: 1830 B2 P 6.2, 2030 B3 C 6.1
29: 1830 B3 P 6.1, 2030 B3 C 6.2
30: 1830 B3 P 6.2
`
const EXPECTED = 39
const DURATION = 90

type Cls = { day: number; start: string; batch: number | null; kind: 'C' | 'P' | 'LT'; module: number | null; part: number | null }
const classes: Cls[] = SCHEDULE.trim().split('\n').flatMap(line => {
  const [d, rest] = line.split(': ')
  return rest!.split(', ').map((t): Cls => {
    if (/^\d{4} LT$/.test(t)) return { day: Number(d), start: t.slice(0, 4), batch: null, kind: 'LT', module: null, part: null }
    const m = /^(\d{4}) B([123]) ([CP]) ([1-6])(?:\.([12]))?$/.exec(t) ?? die(`Bad entry "${t}" on ${d}.`)
    return { day: Number(d), start: m[1]!, batch: Number(m[2]), kind: m[3] as 'C' | 'P', module: Number(m[4]), part: m[5] ? Number(m[5]) : null }
  })
})
if (classes.length !== EXPECTED) die(`Expected ${EXPECTED} classes, read ${classes.length}.`)

const labelOf = (c: Cls) => c.kind === 'LT' ? 'Live Trade with Mr. Tony' : `Batch ${c.batch} ${c.kind === 'C' ? 'Class' : 'Practice'}`
const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
const rowOf = (moduleIds: Map<number, string>) => (c: Cls): Record<string, string> => {
  const start = Number(c.start.slice(0, 2)) * 60 + Number(c.start.slice(2))
  const tag = c.kind === 'LT' ? 'LT' : `B${c.batch}${c.kind}`
  return {
    session_id: `MSNR26D-${tag}-12${String(c.day).padStart(2, '0')}-${c.start}`,
    day: new Date(Date.UTC(2026, 11, c.day)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    start_time: hhmm(start), end_time: hhmm(start + DURATION),
    mentor: 'TON', mentor_email: MENTOR,
    batch: 'MSNR', session_number: c.module == null ? '' : `${c.module}${c.part ? ` Part ${c.part}` : ''}`,
    module: c.module == null ? 'none' : (moduleIds.get(c.module) ?? die(`The MSNR course has no "MODULE ${c.module} - …".`)),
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
  /* The module column carries the module's id: no guessing from names. */
  const sections = await SectionModel.find({ courseId: COURSE_ID }).select('_id title').lean<Array<{ _id: unknown; title?: string }>>()
  if (!sections.length) throw new Error(`MSNR course ${COURSE_ID} has no modules.`)
  const moduleIds = new Map<number, string>()
  for (const s of sections) {
    const m = /^MODULE\s+(\d+)\b/i.exec(s.title ?? '')
    if (m) moduleIds.set(Number(m[1]), String(s._id))
  }

  /* One import per 7 days from the 8th × title label: the engine reads weekdays, and the label is per import. */
  const groups: Array<{ settings: Parameters<typeof svc.preview>[0]; rows: Record<string, string>[]; name: string }> = []
  const labels = [...new Set(classes.map(labelOf))]
  for (const first of [8, 15, 22, 29]) for (const label of labels) {
    const mine = classes.filter(c => c.day >= first && c.day < first + 7 && labelOf(c) === label && (ONLY == null || c.day === ONLY))
    if (!mine.length) continue
    groups.push({
      name: `${first}–${Math.min(first + 6, 31)} Dec · ${label}`,
      rows: mine.map(rowOf(moduleIds)),
      settings: {
        courseId: COURSE_ID, startDate: `2026-12-${String(first).padStart(2, '0')}`, weeks: 1, capacity: 30,
        language: 'Malayalam', titleLabel: label, defaultPlatform: 'meet',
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
    console.log(`${g.name.padEnd(40)} ${String(n.new).padStart(3)} to add${n.exists ? ` · ${n.exists} already there` : ''}${n.conflict ? ` · ${n.conflict} clash` : ''}${n.past ? ` · ${n.past} already past` : ''}`)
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
