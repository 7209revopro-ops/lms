/* Ticket facts for Root's performance system, and the kinds of class in the mentors' report (2026-12-26).
   Run: bun --no-env-file src/tests/portalticketfacts.suite.ts */
process.env.DATABASE_URL = process.env.PORTALTICKETFACTS_DB_URL || 'mongodb://localhost:27017/lms_portalticketfacts'
process.env.NODE_ENV = 'test'
process.env.JWT_ACCESS_SECRET ??= 'portalticketfacts-access-secret-0123456789'
process.env.JWT_REFRESH_SECRET ??= 'portalticketfacts-refresh-secret-0123456789'
process.env.ROOT_ERP_SECRET = 'portalticketfacts-root-secret-0123456789abcdef'
process.env.SALES_CRM_SECRET = 'portalticketfacts-crm-secret-0123456789abcdef'
export {}
let pass = 0, fail = 0
const check = (l: string, ok: boolean, d: unknown = '') => { if (ok) { pass++; console.log(`  PASS  ${l}`) } else { fail++; console.log(`  FAIL  ${l}  ${JSON.stringify(d)?.slice(0, 500)}`) } }
const mongoose = (await import('mongoose')).default
mongoose.set('autoIndex', false)
const M = await import('@/models/schema.ts')
const { mentorReportForPortal } = await import('@/services/portalMentorReport.service.ts')
const router = (await import('@/routes/portal.routes.ts')).default
const express = (await import('express')).default
await mongoose.connect(process.env.DATABASE_URL!)
const db = mongoose.connection.db!
if (db.databaseName !== 'lms_portalticketfacts' || !/^(127\.0\.0\.1|localhost)$/.test(mongoose.connection.host)) { console.error('REFUSING TO RUN'); process.exit(1) }
await db.dropDatabase()
const id = () => new mongoose.Types.ObjectId(), at = (s: string) => new Date(s)
const app = express()
app.use('/s', router)
app.use((e: any, _q: any, r: any, _n: any) => r.status(e.statusCode ?? 500).json({ error: e.code }))
const server = app.listen(0, '127.0.0.1')
await new Promise(r => server.once('listening', r))
const call = async (q: string, secret = process.env.ROOT_ERP_SECRET!, method = 'GET') => {
  const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/s/ticket-facts?${q}`, { method, headers: { 'x-portal-secret': secret } })
  return { status: r.status, body: await r.json().catch(() => null) as any }
}
try {
  const org = id(), staff = id(), student = id()
  const ticket = (created: string, messages: any[], extra = {}) => ({ _id: id(), subject: 'SECRET', userId: student, organizationId: org, category: 'technical', status: 'open', messages, createdAt: at(created), updatedAt: at(created), ...extra })
  await M.SupportTicketModel.collection.insertMany([
    ticket('2026-09-01T06:00:00Z', [{ senderRole: 'user', senderId: student, message: 'SECRET', createdAt: at('2026-09-01T06:00:00Z') }, { senderRole: 'admin', message: 'SECRET welcome', createdAt: at('2026-09-01T06:00:01Z') }, { senderRole: 'admin', senderId: staff, message: 'SECRET', createdAt: at('2026-09-01T08:00:00Z') }], { status: 'resolved' }),
    ticket('2026-09-05T06:00:00Z', [{ senderRole: 'admin', message: 'SECRET welcome', createdAt: at('2026-09-05T06:00:01Z') }]),
    ticket('2026-08-31T19:59:00Z', []),
  ] as any)
  const w = 'from=2026-09-01&to=2026-09-30', before = JSON.stringify(await db.collection(M.SupportTicketModel.collection.name).find().toArray())
  const a = await call(w)
  const rows = a.body?.data?.rows ?? []
  check('two tickets of the days (Dubai), oldest first', a.status === 200 && rows.length === 2, a)
  check('the first answer is a person\'s, never the automatic welcome', rows[0]?.firstAnswerAt === '2026-09-01T08:00:00.000Z' && rows[0]?.firstAnswerById === String(staff), rows[0])
  check('no answer yet is null, and no resolved moment is made up', rows[1]?.firstAnswerAt === null && a.body.data.resolvedAtKept === false && !('resolvedAt' in rows[0]), rows)
  check('no subject, message or student', !JSON.stringify(a.body).includes('SECRET') && !JSON.stringify(a.body).includes(String(student)))
  const p = await call(`${w}&limit=1`), p2 = await call(`${w}&limit=1&cursor=${p.body.data.nextCursor}`)
  check('two pages, none twice', p.body.data.rows[0].id !== p2.body.data.rows[0].id && p2.body.data.nextCursor === null)
  check('the CRM\'s secret and a wrong one are refused', (await call(w, process.env.SALES_CRM_SECRET!)).status === 403 && (await call(w, 'x')).status === 401)
  check('a bad day, over 93 days or a bad cursor is refused', (await Promise.all(['from=x&to=y', 'from=2026-01-01&to=2026-12-31', `${w}&cursor=x`].map(q => call(q)))).every(r => r.status === 400))
  check('only GET is there', (await Promise.all(['POST', 'PUT', 'DELETE'].map(m => call(w, undefined, m)))).every(r => r.status === 404))
  let last = 0; for (let i = 0; i < 61 && last !== 429; i++) last = (await call(w)).status
  check('more than 60 a minute: told to wait', last === 429, last)
  check('nothing was written', before === JSON.stringify(await db.collection(M.SupportTicketModel.collection.name).find().toArray()))

  const ann = { _id: id(), name: 'ANN', email: 'ann@d.local', role: 'instructor', organizationId: org, createdAt: new Date(), updatedAt: new Date() }
  const program = { _id: id(), name: 'P', organizationId: org }
  await M.UserModel.collection.insertOne(ann as any)
  await M.ProgramModel.collection.insertOne(program as any)
  const cls = (hour: string, extra = {}) => ({ _id: id(), title: 'C', instructorId: ann._id, scheduledStart: at(`2026-09-07T${hour}:00:00Z`), durationMins: 60, status: 'ended', organizationId: org, createdAt: new Date(), updatedAt: new Date(), ...extra })
  const [regular, prog, gone, off, progOff] = [cls('05'), cls('06', { programId: program._id }), cls('07', { programId: id() }), cls('08', { status: 'cancelled' }), cls('09', { status: 'cancelled', programId: program._id })]
  await M.LiveClassModel.collection.insertMany([regular, prog, gone, off, progOff] as any)
  const seat = (c: any, status: string) => ({ _id: id(), liveClassId: c._id, userId: id(), status, organizationId: org, createdAt: new Date(), updatedAt: new Date() })
  await M.ClassBookingModel.collection.insertMany([seat(regular, 'attended'), seat(regular, 'missed'), seat(prog, 'attended'), seat(prog, 'missed'), seat(prog, 'missed'), seat(gone, 'missed')] as any)
  const t = ((await mentorReportForPortal({ from: '2026-09-07', to: '2026-09-07', emails: 'ann@d.local' })) as any).mentors[0]?.total ?? {}
  check('the totals it gave before are the same', [t.classes, t.held, t.attended, t.missed, t.classesCancelled, t.programHeld, t.programAttended, t.programMissed].join() === '3,3,2,4,2,2,1,3', t)
  check('programme classes scheduled and cancelled', t.programClasses === 2 && t.programCancelled === 1, t)
  check('a class whose programme is gone is told apart', [t.unknownClasses, t.unknownHeld, t.unknownAttended, t.unknownMissed].join() === '1,1,0,1', t)
} finally {
  server.close(); await db.dropDatabase(); await mongoose.disconnect()
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
