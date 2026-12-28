/* A student's classes for a sales CRM's enrolment page (2026-12-28, portalStudentClasses.service.ts): coming up and live
   now, by email, as the student's own upcoming feed — their courses only, a dropped enrolment's none, ended and cancelled
   left out, their seat marked.
   Run: bun --no-env-file src/tests/portalstudentclasses.suite.ts */
process.env.DATABASE_URL = process.env.PORTALSTUDENTCLASSES_DB_URL || 'mongodb://localhost:27017/lms_portalstudentclasses'
process.env.NODE_ENV = 'test'
process.env.JWT_ACCESS_SECRET ??= 'portalstudentclasses-suite-access-secret-0123456789'
process.env.JWT_REFRESH_SECRET ??= 'portalstudentclasses-suite-refresh-secret-0123456789'
export {}
let pass = 0, fail = 0
const check = (l: string, ok: boolean, d = '') => { if (ok) { pass++; console.log(`  PASS  ${l}`) } else { fail++; console.log(`  FAIL  ${l}  ${d}`) } }
const j = (v: unknown) => JSON.stringify(v).slice(0, 600)
const mongoose = (await import('mongoose')).default
mongoose.set('autoIndex', false)
const M = await import('@/models/schema.ts')
const { studentClassesForPortal } = await import('@/services/portalStudentClasses.service.ts')
await mongoose.connect(process.env.DATABASE_URL!)
if (mongoose.connection.db!.databaseName !== 'lms_portalstudentclasses') { console.error('REFUSING TO RUN'); process.exit(1) }
await mongoose.connection.db!.dropDatabase()
try {
  const MIN = 60_000, now = Date.now()
  const oid = () => new mongoose.Types.ObjectId()
  const org = { _id: oid(), name: 'Dubai Academy', slug: 'dubai' }
  await M.OrganizationModel.collection.insertMany([org] as any)
  const u = (name: string, extra: Record<string, unknown> = {}) => ({ _id: oid(), name, email: `${name.toLowerCase()}@s.local`, role: 'student', isActive: true, organizationId: org._id, categories: ['4x-trading'], createdAt: new Date(), updatedAt: new Date(), ...extra })
  const sara = u('Sara'), dropped = u('Dee'), teacher = u('Tom', { role: 'instructor', categories: [] })
  await M.UserModel.collection.insertMany([sara, dropped, teacher] as any)
  const forex = { _id: oid(), title: 'Forex Basics', program: '4x-trading', organizationId: org._id, createdAt: new Date(), updatedAt: new Date() }
  const other = { _id: oid(), title: 'Advanced', program: '4x-trading', organizationId: org._id, createdAt: new Date(), updatedAt: new Date() }
  await M.CourseModel.collection.insertMany([forex, other] as any)
  await M.EnrollmentModel.collection.insertMany([
    { _id: oid(), userId: sara._id, courseId: forex._id, status: 'active', enrolledAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
    { _id: oid(), userId: dropped._id, courseId: forex._id, status: 'dropped', enrolledAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
  ] as any)
  const cls = (title: string, startIn: number, extra: Record<string, unknown> = {}) => M.LiveClassModel.create({
    title, courseId: forex._id, instructorId: teacher._id, organizationId: org._id, scheduledStart: new Date(now + startIn * MIN), durationMins: 60,
    type: 'external', isOnline: true, status: 'scheduled', language: 'English', sessionCapacity: 30, bookedCount: 0, meetingUrl: 'https://meet.google.com/x', ...extra,
  })
  const live = await cls('Running now', -10)
  const tomorrow = await cls('Tomorrow', 24 * 60)
  await cls('Later today', 3 * 60, { isOnline: false })
  await cls('Ended', -55, { status: 'ended' })
  await cls('Cancelled', 60, { status: 'cancelled' })
  await cls('Another course', 120, { courseId: other._id })
  await M.ClassBookingModel.create({ userId: sara._id, liveClassId: tomorrow._id, status: 'booked', bookedAt: new Date() })

  const r = await studentClassesForPortal({ email: 'SARA@s.local ' })
  check('found by email, whatever its capitals', r.found === true, j(r))
  check('her course\'s classes, soonest first: live, later today, tomorrow — ended, cancelled and another course left out',
    j(r.classes.map((c) => c.title)) === j(['Running now', 'Later today', 'Tomorrow']), j(r.classes))
  const by = new Map(r.classes.map((c) => [c.title, c]))
  check('running now is live; later is scheduled', by.get('Running now')?.status === 'live' && by.get('Tomorrow')?.status === 'scheduled' && by.get('Later today')?.status === 'scheduled')
  check('course, mentor, length, online or in class', by.get('Tomorrow')?.course === 'Forex Basics' && by.get('Tomorrow')?.instructor === 'Tom'
    && by.get('Tomorrow')?.durationMins === 60 && by.get('Tomorrow')?.online === true && by.get('Later today')?.online === false, j(by.get('Tomorrow')))
  check('her seat is marked', by.get('Tomorrow')?.booked === true && by.get('Running now')?.booked === false)
  check('no Meet link in the answer', !JSON.stringify(r).includes('meet.google.com'))
  check('the live one is the one running', by.get('Running now')?.id === String(live._id))

  const d = await studentClassesForPortal({ email: 'dee@s.local' })
  check('a dropped enrolment: found, no classes', d.found === true && d.classes.length === 0, j(d))
  check('staff, not a student: not found', (await studentClassesForPortal({ email: 'tom@s.local' })).found === false)
  check('nobody with that email: not found', j(await studentClassesForPortal({ email: 'nobody@s.local' })) === j({ found: false, classes: [] }))
  check('not an email: not found', (await studentClassesForPortal({ email: 'sara' })).found === false && (await studentClassesForPortal({})).found === false)
} finally {
  await mongoose.connection.db!.dropDatabase()
  await mongoose.disconnect()
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
