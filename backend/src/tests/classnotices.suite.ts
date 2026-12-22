/* ─────────────────────────────────────────────────────────────
   Class notices a student gets without having booked anything.

     A  a class is scheduled → every enrolled student gets a bell; nobody else
     B  8 AM: a class today they have not booked → one notice, once a day
     C  never told about a class they cannot book (closed, full, blocked
        module, other academy, not approved, registration due, cancelled)
     D  never nagged: booked, cancelled by them, its twin or another slot held
     E  several classes → one notice; two slots of one class → one class
     F  each academy on its own clock

   Run: bun run test:classnotices   (needs a throwaway mongod)
───────────────────────────────────────────────────────────── */
process.env.DATABASE_URL = process.env.CLASSNOTICES_SUITE_DB ?? 'mongodb://127.0.0.1:27017/lms_classnotices_suite'
process.env.NODE_ENV     = 'test'
process.env.PORT         = '0'
process.env.ENABLE_CRON  = 'false'
process.env.PUSH_ENABLED = ''
/* Nothing here may reach an outside service (dotenv fills only what is unset). */
for (const k of [
  'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_URL',
  'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM',
  'SMTP_BACKUP_HOST', 'SMTP_BACKUP_PORT', 'SMTP_BACKUP_USER', 'SMTP_BACKUP_PASS', 'SMTP_BACKUP_EMAIL_FROM',
  'WHATSAPP_API_KEY', 'MUX_TOKEN_ID', 'MUX_TOKEN_SECRET', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY',
  'COMMISSION_API_URL', 'COMMISSION_S2S_SECRET', 'CS_PORTAL_API', 'CS_PORTAL_TOKEN', 'FINANCE_S2S_SECRET', 'AI_ACADEMY_S2S_SECRET',
  'HRMS_API_URL', 'HRMS_S2S_SECRET',
]) process.env[k] = ''

export {}

let pass = 0, fail = 0
const lines: string[] = []
function check(label: string, ok: boolean, detail = '') {
  if (ok) { pass++; lines.push(`  PASS  ${label}`) }
  else    { fail++; lines.push(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`) }
}
function section(n: string) { lines.push(`\n${n}`) }

const mongoose = (await import('mongoose')).default
mongoose.set('autoIndex', false)
const { Types } = mongoose
const {
  UserModel, OrganizationModel, CourseModel, SectionModel, EnrollmentModel, LiveClassModel,
  ClassBookingModel, NotificationModel, MutexModel,
} = await import('@/models/schema.ts')
const { runTodaysUnbookedNotice } = await import('@/jobs/reminders.job.ts')
const { LiveClassService } = await import('@/services/liveClass.service.ts')

await mongoose.connect(process.env.DATABASE_URL!)
if (mongoose.connection.db!.databaseName !== 'lms_classnotices_suite') {
  console.error('REFUSING TO RUN — not the throwaway database'); process.exit(1)
}
await mongoose.connection.db!.dropDatabase()
await MutexModel.syncIndexes()   // once a day IS this unique index

/* 8:00 AM in Dubai, a month out — so "the past" never interferes. */
const DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
const at  = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+04:00`)
const NOW = at('08:00')

const dubai = await OrganizationModel.create({ name: 'Dubai', slug: 'dubai', paymentGateway: 'abzer', currency: 'AED' } as any)
const blr   = await OrganizationModel.create({ name: 'Bangalore', slug: 'bangalore', paymentGateway: 'razorpay', currency: 'INR' } as any)
const teacher = await UserModel.create({ name: 'Mentor', email: 'm@cn.local', passwordHash: 'x', role: 'instructor', isActive: true, isVerified: true, organizationId: dubai._id } as any)
const mkCourse = (title: string, org: any) => CourseModel.create({
  title, slug: title.toLowerCase().replace(/\W+/g, '-'), description: 'x', instructorId: teacher._id, organizationId: org._id, isPublished: true,
} as any)
const course = await mkCourse('Forex', dubai)
const blrCourse = await mkCourse('Forex BLR', blr)
const section1 = await SectionModel.create({ courseId: course._id, title: 'Module 1', order: 1 } as any)

let n = 0
async function student(o: { org?: any; course?: any; user?: object; enrol?: object | false } = {}) {
  n++
  const u = await UserModel.create({
    name: `S${n}`, email: `s${n}@cn.local`, passwordHash: 'x', role: 'student', isActive: true, isVerified: true,
    enrollmentStatus: 'approved', organizationId: (o.org ?? dubai)._id, ...o.user,
  } as any)
  if (o.enrol !== false) await EnrollmentModel.create({ userId: u._id, courseId: (o.course ?? course)._id, status: 'active', ...o.enrol } as any)
  return u
}
const cls = (title: string, time: string, o: object = {}) => LiveClassModel.create({
  title, courseId: course._id, sectionId: section1._id, instructorId: teacher._id, organizationId: dubai._id,
  scheduledStart: at(time), durationMins: 60, type: 'external', meetingUrl: 'https://meet.google.com/abc-defg-hij',
  isOnline: true, status: 'scheduled', language: 'English', sessionCapacity: 30, bookedCount: 0, ...o,
} as any)
const book = (u: any, c: any, status = 'booked') => ClassBookingModel.create({ userId: u._id, liveClassId: c._id, status, bookedAt: new Date() } as any)
const bells = (u: any, kind = 'class-reminder') => NotificationModel.find({ userId: u._id, kind }).lean() as Promise<any[]>
async function reset() {
  await Promise.all([UserModel.deleteMany({ role: 'student' }), EnrollmentModel.deleteMany({}), LiveClassModel.deleteMany({}),
    ClassBookingModel.deleteMany({}), NotificationModel.deleteMany({}), MutexModel.deleteMany({})])
}

/* ═════════ A ═════════ */
section('A. A class is scheduled')
{
  const inn = await student(), out = await student({ enrol: false }), left = await student({ enrol: { status: 'dropped' } })
  const off = await student({ user: { isActive: false } })
  const c = await new LiveClassService().create({
    courseId: String(course._id), instructorId: String(teacher._id), title: 'Risk management', scheduledStart: at('19:00'),
    durationMins: 60, type: 'external', meetingUrl: 'https://meet.google.com/abc-defg-hij', sectionId: String(section1._id), organizationId: String(dubai._id),
  } as any)
  for (let i = 0; i < 50 && !(await bells(inn, 'live-class-scheduled')).length; i++) await new Promise(r => setTimeout(r, 100))
  await new Promise(r => setTimeout(r, 300))
  const got = await bells(inn, 'live-class-scheduled')
  check('an enrolled student gets one bell', got.length === 1, `${got.length}`)
  check('it names the class and opens it', !!got[0]?.body?.includes('Risk management') && got[0]?.link === `/live-classes/${c.id}/watch`, JSON.stringify(got[0]))
  check('not enrolled: nothing', (await bells(out, 'live-class-scheduled')).length === 0)
  check('dropped the course: nothing', (await bells(left, 'live-class-scheduled')).length === 0)
  check('account switched off: nothing', (await bells(off, 'live-class-scheduled')).length === 0)
}
await reset()

/* ═════════ B ═════════ */
section('B. A class today, not booked')
{
  const u = await student()
  const c = await cls('Risk management', '19:00')
  await cls('Tomorrow only', '19:00', { scheduledStart: new Date(at('19:00').getTime() + 86_400_000) })
  check('one student told', await runTodaysUnbookedNotice('dubai', NOW) === 1)
  const [b, ...rest] = await bells(u)
  check('one bell, about today only', !!b && rest.length === 0 && !`${b.title}${b.body}`.includes('Tomorrow'), JSON.stringify(b))
  check('it says which class and when', /Not booked yet: Risk management today at 0?7:00 PM/.test(b?.title ?? ''), b?.title)
  check('it says when booking closes (6:45 PM)', /6:45 PM/.test(b?.body ?? ''), b?.body)
  check('its link names the class', b?.link === `/class-bookings?view=sessions&class=${c.id}`, b?.link)
  check('run again: nothing new', await runTodaysUnbookedNotice('dubai', NOW) === 0 && (await bells(u)).length === 1)
  const both = await Promise.all([1, 2, 3].map(() => runTodaysUnbookedNotice('dubai', new Date(NOW.getTime() + 86_400_000))))
  check('three runs at once the next day: one bell', both.reduce((a, x) => a + x, 0) === 1 && (await bells(u)).length === 2, both.join())
}
await reset()

/* ═════════ C ═════════ */
section('C. Only what they can book')
{
  const quiet = async (label: string, make: () => Promise<any>) => {
    const u = await make()
    await runTodaysUnbookedNotice('dubai', NOW)
    const got = await bells(u)
    check(label, got.length === 0, got[0]?.title)
    await reset()
  }
  await quiet('online, starts in 10 minutes: booking is closed', async () => { await cls('X', '08:10'); return student() })
  await quiet('in person, 3 hours away: booking is closed', async () => { await cls('X', '11:00', { isOnline: false }); return student() })
  await quiet('full', async () => { await cls('X', '19:00', { sessionCapacity: 5, bookedCount: 5 }); return student() })
  await quiet('cancelled class', async () => { await cls('X', '19:00', { status: 'cancelled' }); return student() })
  await quiet('module blocked for them', async () => { await cls('X', '19:00'); return student({ enrol: { blockedLessons: [section1._id] } }) })
  await quiet('not enrolled', async () => { await cls('X', '19:00'); return student({ enrol: false }) })
  await quiet('dropped the course', async () => { await cls('X', '19:00'); return student({ enrol: { status: 'dropped' } }) })
  await quiet('waiting for approval', async () => { await cls('X', '19:00'); return student({ user: { enrollmentStatus: 'pending' } }) })
  await quiet('registration still due', async () => { await cls('X', '19:00'); return student({ user: { registrationDue: true } }) })
  await quiet('account switched off', async () => { await cls('X', '19:00'); return student({ user: { isActive: false } }) })
  const done = await student({ enrol: { status: 'completed' } }); await cls('X', '19:00')
  await runTodaysUnbookedNotice('dubai', NOW)
  check('finished the lessons: still told (they may still book)', (await bells(done)).length === 1)
}
await reset()

/* ═════════ D ═════════ */
section('D. No nagging')
{
  const pair = new Types.ObjectId()
  const c = await cls('Risk management', '19:00')
  const online = await cls('Hybrid', '18:00', { hybridPairId: pair }), room = await cls('Hybrid (room)', '18:00', { hybridPairId: pair, isOnline: false })
  const later = await cls('Risk management', '19:00', { scheduledStart: new Date(at('19:00').getTime() + 7 * 86_400_000) })
  const booked = await student(), said = await student(), twin = await student(), series = await student(), old = await student()
  await book(booked, c); await book(booked, online)
  await book(said, c, 'cancelled'); await book(said, online)
  await book(twin, c); await book(twin, room)
  await book(series, later); await book(series, online)
  /* A class of the same name they took last month does not silence today's. */
  await book(old, await cls('Risk management', '19:00', { scheduledStart: new Date(at('19:00').getTime() - 30 * 86_400_000), status: 'ended' }), 'attended'); await book(old, online)
  await runTodaysUnbookedNotice('dubai', NOW)
  check('booked: nothing', (await bells(booked)).length === 0)
  check('they cancelled it: nothing', (await bells(said)).length === 0)
  check('they hold the in-person twin: nothing', (await bells(twin)).length === 0)
  check('they hold next week\'s seat in the same class: nothing', (await bells(series)).length === 0)
  check('attended one last month: told about today\'s', (await bells(old)).length === 1)
}
await reset()

/* ═════════ E ═════════ */
section('E. Several classes')
{
  const u = await student()
  await cls('Risk management', '10:00'); await cls('Risk management', '19:00'); await cls('Chart reading', '15:00')
  /* A booking whose class was deleted must not stop the job. */
  await book(u, { _id: new Types.ObjectId() })
  await runTodaysUnbookedNotice('dubai', NOW)
  const got = await bells(u)
  check('one notice for all of them', got.length === 1, `${got.length}`)
  check('two slots of one class count once', got[0]?.title === "2 classes today you haven't booked", got[0]?.title)
  check('both of its times are listed', /10:00 AM.* or 0?7:00 PM.* · Risk management/.test(got[0]?.body ?? ''), got[0]?.body)
  check('it opens the schedule', got[0]?.link === '/class-bookings?view=sessions', got[0]?.link)
}
await reset()

/* ═════════ F ═════════ */
section('F. Two academies')
{
  const d = await student(), b = await student({ org: blr, course: blrCourse })
  await cls('Dubai class', '19:00')
  await cls('Bangalore class', '19:00', { courseId: blrCourse._id, sectionId: undefined, organizationId: blr._id })
  await runTodaysUnbookedNotice('dubai', NOW)
  check('Dubai\'s run tells Dubai only', (await bells(d)).length === 1 && (await bells(b)).length === 0)
  await runTodaysUnbookedNotice('bangalore', at('06:30'))
  const got = await bells(b)
  check('Bangalore\'s run tells Bangalore, in Indian time (8:30 PM)', got.length === 1 && /8:30 PM/.test(got[0]!.title), got[0]?.title)
  const none = await student({ user: { organizationId: undefined } })
  await runTodaysUnbookedNotice('dubai', NOW)
  check('no academy on the account: Dubai\'s run', (await bells(none)).length === 1)
}

await mongoose.connection.db!.dropDatabase()
await mongoose.disconnect()
console.log(lines.join('\n'))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
