import { Types, type Model } from 'mongoose'
import {
  AnnouncementModel, AssignmentModel, AssignmentSubmissionModel, AuditLogModel, CategoryModel, ChatConversationModel, ChatMessageModel,
  ClassAssignmentModel, ClassBookingModel, ClassFeedbackModel, CouponModel, CourseModel, DeviceModel, DiscussionCommentModel,
  DiscussionThreadModel, EmailOutboxModel, EnrollmentModel, ExamAttemptModel, ExamModel, HomeworkSubmissionModel, InstructorReviewModel,
  LearningPathModel, LessonModel, LessonProgressModel, LiveClassModel, MentorAvailabilityModel, MentorMeetingModel, MentorTimeOffModel,
  NotificationModel, OrderModel, OrganizationModel, ProgramGuestModel, ProgramModel, QuizAttemptModel, QuizModel, ReviewModel, RoleModel,
  SectionModel, SessionHomeworkModel, SupportTicketModel, UserModel, WhatsAppOutboxModel,
} from '@/models/schema.ts'
import { podWindow } from '@/services/classPod.service.ts'
import type { StudentProgram } from '@/utils/programVocabulary.ts'
import { DEMO_ADMIN } from './people.ts'
import { PODS, ROOMS } from './partners.ts'
import { keepAsSeeded } from './session.ts'

/*
 * The demo's made-up academy (demo/inside.ts): two academies, their mentors and students, a hundred days of classes
 * behind today and three weeks ahead. Nobody here exists — names are put together from two short lists, phones are in
 * a range no carrier gives out, addresses are on a domain kept for examples, and so are the class links, which lead
 * nowhere. The same seed gives the same people; dates are counted from today, so "today" and "this month" are always
 * full. Every record goes through the LMS's own models, so the pages find what they expect.
 */
const SEED = 23, BACK = 100, AHEAD = 21
const FIRST = ['Aarav', 'Maya', 'Omar', 'Lina', 'Rohan', 'Sara', 'Yusuf', 'Nadia', 'Kiran', 'Tara', 'Hassan', 'Priya', 'Adil', 'Meera', 'Zayd', 'Anika', 'Farid', 'Isha', 'Samir', 'Leela', 'Tariq', 'Divya', 'Imran', 'Noor', 'Vikram', 'Rania', 'Arjun', 'Salma', 'Kabir', 'Dina']
const LAST = ['Verma', 'Haddad', 'Menon', 'Rahman', 'Kapoor', 'Nasser', 'Pillai', 'Aziz', 'Shetty', 'Farouk', 'Iyer', 'Saleh', 'Bose', 'Karim', 'Nair', 'Habib', 'Rao', 'Malik', 'Das', 'Qureshi']
const DOMAIN = 'lms-demo.example', DAY = 86_400_000, MIN = 60_000, TZ = 4 * 3_600_000

interface CourseSpec { title: string; org: 'dubai' | 'bangalore'; program: StudentProgram; price: number; level: string; hour: number; mins: number; modules: string[]; exam?: boolean; offline?: boolean; status?: string }
const COURSES: CourseSpec[] = [
  { title: 'Trading Foundations', org: 'dubai', program: '4x-trading', price: 400, level: 'beginner', hour: 10, mins: 90, modules: ['How markets move', 'Reading a chart', 'Risk before reward', 'Your first plan'], exam: true },
  { title: 'Market Mastery', org: 'dubai', program: '4x-trading', price: 900, level: 'intermediate', hour: 19, mins: 120, modules: ['Structure and trend', 'Entries and exits', 'Managing a position', 'Trading psychology'], exam: true },
  { title: 'Chart Practice Lab', org: 'dubai', program: '4x-trading', price: 300, level: 'advanced', hour: 16, mins: 60, modules: ['Live chart reading', 'Journal review'], offline: true },
  { title: 'Digital Marketing Essentials', org: 'dubai', program: 'digital-marketing', price: 500, level: 'beginner', hour: 12, mins: 90, modules: ['Knowing the customer', 'Content that works', 'Paid campaigns', 'Measuring results'], exam: true },
  { title: 'AI for Business', org: 'dubai', program: 'ai', price: 600, level: 'beginner', hour: 18, mins: 90, modules: ['What AI can do', 'Prompts that work', 'Automating a week', 'Using it safely'] },
  { title: 'Management Accounting Part 1', org: 'dubai', program: 'cma', price: 800, level: 'intermediate', hour: 20, mins: 90, modules: ['Budgets', 'Performance', 'Cost management'] },
  { title: 'Trading Foundations (Bangalore)', org: 'bangalore', program: '4x-trading', price: 300, level: 'beginner', hour: 11, mins: 90, modules: ['How markets move', 'Reading a chart', 'Risk before reward'], exam: true },
  { title: 'Performance Marketing', org: 'bangalore', program: 'digital-marketing', price: 350, level: 'intermediate', hour: 17, mins: 90, modules: ['Search', 'Social', 'Landing pages'] },
  { title: 'AI Tools at Work', org: 'bangalore', program: 'ai', price: 320, level: 'beginner', hour: 14, mins: 60, modules: ['Writing and research', 'Spreadsheets', 'Presentations'] },
  { title: 'Options Workshop', org: 'dubai', program: '4x-trading', price: 700, level: 'advanced', hour: 15, mins: 60, modules: ['Calls and puts'], status: 'draft' },
]
const CATEGORIES: Array<[string, StudentProgram]> = [['Trading', '4x-trading'], ['Digital Marketing', 'digital-marketing'], ['Artificial Intelligence', 'ai'], ['Accounting', 'cma'], ['Languages', 'jura']]
const LANGS = ['English', 'English', 'Hindi', 'Malayalam', 'Arabic']
const PRAISE = ['Explained every step clearly', 'Very patient with questions', 'The examples made it click', 'Good pace and useful homework', 'Best class so far', 'Answered everything we asked']
const GRUMBLE = ['A little fast for me', 'The sound dropped twice', 'Would like more practice time', 'Started a few minutes late']
const TICKETS: Array<[string, string, string]> = [
  ['I cannot open the recording', 'technical', 'The recording of yesterday’s class does not start on my phone.'],
  ['Please move me to the evening batch', 'course', 'My work hours changed. Can I join the evening classes instead?'],
  ['Receipt for my payment', 'billing', 'Could you send me the receipt for this month’s instalment?'],
  ['My name is spelled wrong on the certificate', 'account', 'There is one letter missing in my family name.'],
  ['Where do I submit the homework?', 'course', 'I finished it but I do not see where to upload the file.'],
  ['The class link did not work', 'technical', 'I pressed Join two times and nothing opened.'],
]

/** A small repeatable random source: the same seed, the same demo. */
function rng(seed: number) {
  let s = seed >>> 0
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!
  const some = <T>(xs: readonly T[], n: number): T[] => { const left = [...xs], out: T[] = []; while (out.length < n && left.length) out.push(left.splice(Math.floor(next() * left.length), 1)[0]!); return out }
  return { next, int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)), pick, some, chance: (p: number) => next() < p }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

/** Through the model for its defaults and its rules, then straight to the collection: no hooks, so nothing is announced. */
async function put(model: Model<any>, rows: Row[]): Promise<Row[]> {
  const docs = rows.map(r => {
    const d = new model(r), bad = d.validateSync()
    if (bad) throw new Error(`${model.modelName}: ${bad.message}`)
    const o = d.toObject({ depopulate: true, virtuals: false, getters: false, transform: false }) as Row
    if (model.schema.path('createdAt')) o['createdAt'] = r['createdAt'] ?? new Date()
    if (model.schema.path('updatedAt')) o['updatedAt'] = r['updatedAt'] ?? o['createdAt']
    return o
  })
  for (let i = 0; i < docs.length; i += 1000) await model.collection.insertMany(docs.slice(i, i + 1000))
  return docs
}

export async function seedDemo(now = new Date()): Promise<void> {
  const r = rng(SEED), today = Math.floor((now.getTime() + TZ) / DAY)
  // Ids from the same source, so a sign-in or a link still points at the same record after a rebuild.
  const oid = () => new Types.ObjectId(`6a00${Array.from({ length: 20 }, () => r.int(0, 15).toString(16)).join('')}`)
  /** That hour of the day in Dubai, so many days from today. */
  const at = (day: number, hour: number, min = 0) => new Date((today + day) * DAY - TZ + hour * 3_600_000 + min * MIN)
  /** Some moment that many days ago — never later than now. */
  const ago = (days: number) => new Date(Math.min(at(-days, 9).getTime() + r.next() * 10 * 3_600_000, now.getTime() - r.int(2, 50) * MIN))
  const dayKey = (d: Date) => new Date(d.getTime() + TZ).toISOString().slice(0, 10)
  const used = new Set<string>()
  const person = () => { for (;;) { const n = `${r.pick(FIRST)} ${r.pick(LAST)}`; if (!used.has(n)) { used.add(n); return n } } }
  const mail = (name: string) => `${name.toLowerCase().replace(/\s+/g, '.')}@${DOMAIN}`
  let phoneN = 1000
  const phone = () => `+97155501${String(++phoneN).padStart(4, '0')}`

  // ─── The academies, the roles, the staff ─────────────────────────────────────
  const orgs = Object.fromEntries((await OrganizationModel.find().lean()).map(o => [o.slug, o._id as Types.ObjectId])) as Record<'dubai' | 'bangalore', Types.ObjectId>
  // The role made at every start, under the id it always has here.
  const superRole = (await RoleModel.collection.findOneAndDelete({ name: 'Super Admin' })) as Row
  superRole['_id'] = new Types.ObjectId(DEMO_ADMIN.roleId)
  await RoleModel.collection.insertOne(superRole)
  await put(RoleModel, [{ _id: oid(), name: 'Front Desk', description: 'Sees students and bookings, changes neither', permissions: (superRole['permissions'] as Row[]).map(p => ({ resource: p['resource'], read: ['users', 'bookings', 'live-classes', 'support'].includes(p['resource']), list: ['users', 'bookings', 'live-classes', 'support'].includes(p['resource']) })) }])

  interface Who { _id: Types.ObjectId; name: string; email: string; role: string; organizationId?: Types.ObjectId; org: 'dubai' | 'bangalore'; [k: string]: unknown }
  const staff = (role: string, org: 'dubai' | 'bangalore', extra: Row = {}): Who => { const name = person(); return { _id: oid(), name, email: mail(name), role, organizationId: orgs[org], org, isVerified: true, phone: phone(), createdAt: ago(r.int(200, 500)), lastLoginAt: ago(r.int(0, 3)), ...extra } }
  const admin: Row = { _id: new Types.ObjectId(DEMO_ADMIN.id), name: DEMO_ADMIN.name, email: DEMO_ADMIN.email, role: 'super_admin', isVerified: true, createdAt: ago(500), lastLoginAt: now }
  const office = [
    staff('admin', 'dubai'), staff('admin', 'bangalore'), staff('support', 'dubai'), staff('support', 'bangalore'),
    staff('sub_admin', 'dubai', { program: 'forex' }), staff('sub_admin', 'dubai', { program: 'digital_marketing', alsoTeaches: true }), staff('sub_admin', 'bangalore', { program: 'ai' }),
  ]
  const mentor = (org: 'dubai' | 'bangalore', program: StudentProgram, headline: string) => staff('instructor', org, { category: program, categories: [program], headline, bio: `${headline}. Teaches in small groups and answers every question.` })
  const mentors = [
    mentor('dubai', '4x-trading', 'Market structure and risk'), mentor('dubai', '4x-trading', 'Short-term trading'), mentor('dubai', '4x-trading', 'Trading psychology'),
    mentor('dubai', 'digital-marketing', 'Campaigns and content'), mentor('dubai', 'ai', 'AI in everyday work'), mentor('dubai', 'cma', 'Management accounting'),
    mentor('bangalore', '4x-trading', 'Charts for beginners'), mentor('bangalore', 'digital-marketing', 'Search and social'), mentor('bangalore', 'ai', 'Practical AI tools'),
  ]
  const [saved] = await put(UserModel, [admin, ...office, ...mentors, staff('instructor', 'dubai', { isActive: false, category: 'ai', categories: ['ai'] })])
  keepAsSeeded(saved!, superRole)

  // ─── Courses ──────────────────────────────────────────────────────────────────
  const cats = CATEGORIES.map(([name, slug]) => ({ _id: oid(), name, slug, description: `Courses in ${name.toLowerCase()}`, createdAt: ago(480) }))
  await put(CategoryModel, cats)
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const teachers = (c: CourseSpec) => mentors.filter(m => m.org === c.org && m['category'] === c.program)
  const lessonRows: Row[] = [], sectionRows: Row[] = []
  const courses = COURSES.map(c => {
    const _id = oid(), sections = c.modules.map((title, order) => ({ _id: oid(), courseId: _id, title, order, description: `${title}: a class, a reading and some practice.`, createdAt: ago(300) }))
    const lessons = sections.flatMap((s, i) => (['article', 'article', i % 2 ? 'assignment' : 'quiz'] as const).map((type, order) => ({
      _id: oid(), sectionId: s._id, courseId: _id, type, order, isFree: i === 0 && order === 0, durationMins: r.int(8, 25),
      title: type === 'article' ? `${s.title}: ${order ? 'worked example' : 'the idea'}` : type === 'quiz' ? `Check yourself: ${s.title}` : `Practice: ${s.title}`,
      ...(type === 'article' ? { contentBody: `<p>${s.title} in a few minutes: what it is, when it matters, and one example to try yourself.</p>` } : {}), createdAt: ago(290),
    })))
    sectionRows.push(...sections); lessonRows.push(...lessons)
    return { ...c, _id, sections, lessons, teachers: teachers(c), students: [] as Who[] }
  })
  type Course = (typeof courses)[number]
  const open = courses.filter(c => c.status !== 'draft')

  // ─── Students ─────────────────────────────────────────────────────────────────
  const APPLY = ['Friend', 'Instagram', 'Search', 'Event']
  const student = (org: 'dubai' | 'bangalore', program: StudentProgram, extra: Row = {}): Who => {
    const s = staff('student', org, { category: program, categories: [program], signupType: 'full', createdAt: ago(r.int(3, 180)), lastLoginAt: ago(r.int(0, 12)) })
    const country = org === 'dubai' ? 'United Arab Emirates' : 'India'
    s['enrollmentApplication'] = { phone: s['phone'], gender: r.pick(['Male', 'Female']), dateOfBirth: `${r.int(1978, 2004)}-0${r.int(1, 9)}-1${r.int(0, 9)}`, nationality: r.pick(['Indian', 'Emirati', 'Jordanian', 'Egyptian']), homeCountry: country, occupation: r.pick(['Accountant', 'Designer', 'Engineer', 'Shop owner', 'Student', 'Teacher']), idType: 'passport', idNumber: `DEMO${r.int(10000, 99999)}`, countryAttendance: country, city: org === 'dubai' ? 'Dubai' : 'Bangalore', addressCountry: country, experienceLevel: r.pick(['beginner', 'intermediate']), hearAboutUs: r.pick(APPLY), programs: [program], paymentMethod: r.pick(['card', 'bank_transfer']) }
    return { ...s, ...extra }
  }
  const advisers = ['Priya Kapoor', 'Omar Saleh', 'Tara Nair']
  const students: Who[] = []
  for (const c of open) for (let i = 0, n = c.org === 'dubai' ? 13 : 11; i < n; i++) {
    const by = office[c.org === 'dubai' ? 0 : 1]!, joined = ago(r.int(3, 180))
    const s = student(c.org, c.program, { createdAt: joined, enrollmentStatus: 'approved', approvedBy: by._id, approvedByEmail: by.email, approvedByName: by.name, approvedByRole: by.role, approvedAt: joined, fullRegistrationSubmittedAt: joined, tetraCs: { name: r.pick(advisers), team: 'Student care', code: `S-${1000 + students.length}`, open: true, at: joined, onboarded: r.chance(0.85) } })
    students.push(s); c.students.push(s)
  }
  // Some take a second course of their own academy.
  for (const s of r.some(students, 34)) { const c = r.pick(open.filter(x => x.org === s.org && !x.students.includes(s))); if (c) c.students.push(s) }
  const waiting = Array.from({ length: 14 }, (_, i) => student(i % 3 ? 'dubai' : 'bangalore', r.pick(['4x-trading', 'digital-marketing', 'ai']), { enrollmentStatus: 'pending', createdAt: ago(i % 6), fullRegistrationSubmittedAt: ago(i % 6), lastLoginAt: undefined }))
  const refused = Array.from({ length: 7 }, (_, i) => { const by = office[0]!, d = ago(r.int(2, 60)); return student('dubai', '4x-trading', { enrollmentStatus: i % 3 ? 'rejected' : 'cancelled', signupType: 'express', rejectedBy: by._id, rejectedByEmail: by.email, rejectedByName: by.name, rejectedAt: d, rejectionReason: r.pick(['The document could not be read', 'Asked to join next intake', 'Applied twice']) }) })
  const express = Array.from({ length: 18 }, (_, i) => student(i % 3 ? 'dubai' : 'bangalore', '4x-trading', { signupType: 'express', createdAt: ago(r.int(0, 70)), isActive: i % 9 !== 0, category: undefined, categories: [] }))
  // Three people who signed up twice, for Duplicates.
  const twice = r.some(students, 3).map(s => student(s.org, s['category'] as StudentProgram, { name: s.name, email: s.email.replace('@', '.2@'), phone: s['phone'], enrollmentStatus: 'pending', createdAt: ago(r.int(1, 9)) }))
  for (const t of twice) (t['enrollmentApplication'] as Row)['phone'] = t['phone']
  await put(UserModel, [...students, ...waiting, ...refused, ...express, ...twice])
  await put(DeviceModel, r.some(students, 60).map((s, i) => ({ userId: s._id, deviceId: Array.from({ length: 64 }, () => r.int(0, 15).toString(16)).join(''), status: i < 8 ? 'pending' : i === 8 ? 'revoked' : 'approved', isMain: i > 8, label: r.pick(['Chrome on Windows', 'Safari on iPhone', 'Chrome on Android', 'Safari on Mac']), ip: `203.0.113.${r.int(2, 250)}`, lastSeenAt: ago(r.int(0, 9)), createdAt: ago(i < 8 ? r.int(0, 3) : r.int(10, 90)) })))

  // ─── Enrolments, progress, payments ───────────────────────────────────────────
  const byAcademy = { dubai: { currency: 'AED', rate: 3.67, gateways: ['abzer', 'tabby', 'tamara'] }, bangalore: { currency: 'INR', rate: 83, gateways: ['razorpay'] } } as const
  const enrol: Row[] = [], progress: Row[] = [], orders: Row[] = [], reviews: Row[] = []
  const coupons = [['WELCOME10', 10, 'dubai'], ['FRIEND15', 15, 'dubai'], ['START10', 10, 'bangalore']].map(([code, value, org], i) => ({ _id: oid(), code, discountType: 'percent', discountValue: value, maxUses: 100, usedCount: 12 + i * 7, expiresAt: at(40 + i * 20, 23), organizationId: orgs[org as 'dubai'], createdAt: ago(80) }))
  for (const c of open) for (const s of c.students) {
    const from = new Date(Math.max((s['createdAt'] as Date).getTime(), now.getTime() - r.int(2, 95) * DAY)), money = byAcademy[c.org], fee = Math.round(c.price * money.rate) * 100
    const done = r.chance(0.12), pct = done ? 100 : r.int(5, 90), part = r.chance(0.25), paid = part ? Math.round(fee / 200) * 100 : fee, invoice = `INV-${5000 + enrol.length}`
    enrol.push({ _id: oid(), userId: s._id, courseId: c._id, organizationId: orgs[c.org], status: done ? 'completed' : r.chance(0.04) ? 'dropped' : 'active', source: r.chance(0.7) ? 'purchase' : 'admin', progressPercent: pct, enrolledAt: from, createdAt: from, ...(done ? { completedAt: ago(r.int(0, 20)), certificateId: `DEMO-${10000 + enrol.length}` } : {}), paymentAccess: { status: part ? 'partial' : 'paid', invoiceId: invoice, updatedAt: from }, feeSummary: { invoiceId: invoice, invoiceNumber: invoice, currency: money.currency, feeMinor: fee, paidMinor: paid, balanceMinor: fee - paid, recordedAt: from } })
    c.lessons.slice(0, Math.floor(c.lessons.length * pct / 100)).forEach(l => progress.push({ userId: s._id, lessonId: l._id, courseId: c._id, isCompleted: true, watchTimeSecs: l.durationMins * 60, completedAt: ago(r.int(0, 60)) }))
    const n = orders.length, status = r.chance(0.86) ? 'paid' : r.pick(['pending', 'cancelled', 'refunded']), off = r.chance(0.2) ? coupons.find(k => k.organizationId === orgs[c.org])! : null, cut = off ? Math.round(fee * (off.discountValue as number) / 100) : 0
    orders.push({ userId: s._id, courseId: c._id, organizationId: orgs[c.org], gateway: r.pick(money.gateways), stripeCheckoutSessionId: `demo_order_${n}`, amount: fee - cut, currency: money.currency, status, createdAt: from, ...(off ? { couponId: off._id, discountAmount: cut } : {}), ...(status === 'refunded' ? { refundedAt: ago(1) } : {}), ...(status === 'cancelled' ? { cancelledAt: from } : {}) })
    if (r.chance(0.35)) { const good = r.chance(0.85); reviews.push({ userId: s._id, courseId: c._id, rating: good ? r.int(4, 5) : r.int(2, 3), comment: r.pick(good ? PRAISE : GRUMBLE), createdAt: ago(r.int(0, 80)), ...(r.chance(0.4) && c.teachers[0] ? { instructorReply: 'Thank you, see you in the next class.', instructorReplyAt: ago(0), instructorId: c.teachers[0]._id } : {}) }) }
  }
  // Something bought today and yesterday, whatever the draw gave.
  for (let i = 0; i < 7; i++) { orders[i]!['createdAt'] = ago(i % 2); orders[i]!['status'] = 'paid'; enrol[i]!['enrolledAt'] = enrol[i]!['createdAt'] = ago(i % 2) }
  await put(CourseModel, courses.map(c => {
    const own = reviews.filter(v => v['courseId'] === c._id)
    return { _id: c._id, title: c.title, slug: slug(c.title), description: `${c.title}: live classes, reading and practice with a mentor.`, price: c.price, priceAED: Math.round(c.price * 3.67), priceINR: Math.round(c.price * 83), status: c.status ?? 'published', level: c.level, durationMins: c.lessons.reduce((a, l) => a + l.durationMins, 0), tags: [c.program], program: c.program, instructorId: (c.teachers[0] ?? mentors[0]!)._id, categoryId: cats.find(k => k.slug === c.program)!._id, organizationId: orgs[c.org], enrolledCount: c.students.length, ratingAvg: own.length ? Math.round(own.reduce((a, v) => a + v['rating'], 0) / own.length * 10) / 10 : 0, ratingCount: own.length, createdAt: ago(300) }
  }))
  await put(SectionModel, sectionRows); await put(LessonModel, lessonRows)
  await put(EnrollmentModel, enrol); await put(LessonProgressModel, progress); await put(CouponModel, coupons); await put(OrderModel, orders); await put(ReviewModel, reviews)
  await put(LearningPathModel, [
    { title: 'From first chart to first plan', slug: 'first-chart-to-first-plan', courses: courses.filter(c => c.org === 'dubai' && c.program === '4x-trading' && !c.status).map((c, i) => ({ courseId: c._id, order: i + 1, isPrerequisite: i === 0 })), org: 'dubai', status: 'published' },
    { title: 'Marketing with AI', slug: 'marketing-with-ai', courses: [courses[3]!, courses[4]!].map((c, i) => ({ courseId: c._id, order: i + 1 })), org: 'dubai', status: 'published' },
    { title: 'The modern office', slug: 'the-modern-office', courses: [courses[8]!].map((c, i) => ({ courseId: c._id, order: i + 1 })), org: 'bangalore', status: 'draft' },
  ].map(({ org, ...p }) => ({ ...p, description: 'A few courses in the order that works best.', instructorId: mentors[0]!._id, organizationId: orgs[org as 'dubai'], enrolledCount: r.int(4, 20), createdAt: ago(120) })))

  // ─── Quizzes, assignments, exams ──────────────────────────────────────────────
  const question = (text: string) => ({ _id: oid(), text, type: 'mcq', choices: ['Plan first, then act', 'Act first, then plan', 'Ask nobody', 'Skip it'], correctAnswer: 'Plan first, then act', points: 1 })
  const quizzes: Row[] = [], quizTries: Row[] = [], tasks: Row[] = [], handed: Row[] = [], exams: Row[] = [], sat: Row[] = []
  for (const c of open) {
    for (const l of c.lessons) {
      if (l.type === 'quiz') {
        const q = { _id: oid(), lessonId: l._id, courseId: c._id, passPercent: 60, questions: ['What comes first?', 'What would you do before you start?', 'Which habit helps most?'].map(question), createdAt: ago(280) }
        quizzes.push(q)
        for (const s of r.some(c.students, 6)) { const score = r.int(1, 3), pc = Math.round(score / 3 * 100); quizTries.push({ userId: s._id, quizId: q._id, lessonId: l._id, courseId: c._id, answers: q.questions.map((k, i) => ({ questionId: String(k._id), answer: i < score ? k.correctAnswer : 'Skip it' })), score, maxScore: 3, scorePercent: pc, passed: pc >= 60, attemptNumber: 1, completedAt: ago(r.int(0, 50)) }) }
      } else if (l.type === 'assignment') {
        const a = { _id: oid(), lessonId: l._id, courseId: c._id, title: l.title, instructions: 'Write half a page about what you tried and what you would do differently.', dueDate: at(r.int(2, 20), 23), createdAt: ago(200) }
        tasks.push(a)
        r.some(c.students, 6).forEach((s, i) => { const g = i > 1; handed.push({ userId: s._id, assignmentId: a._id, courseId: c._id, submissionText: 'I followed the steps from the class and kept notes. The second try went better than the first.', status: g ? 'graded' : 'submitted', createdAt: ago(r.int(0, 30)), ...(g ? { grade: r.int(60, 98), feedback: 'Clear and honest. Add numbers next time.', gradedAt: ago(0), gradedBy: c.teachers[0]!._id } : {}) }) })
      }
    }
    if (!c.exam) continue
    const qs = ['What does a plan need first?', 'When do you stop?', 'What do you write down?', 'Explain one mistake and what it taught you.'].map((text, order) => ({ _id: oid(), text, order, type: order === 3 ? 'essay' : 'mcq', choices: order === 3 ? [] : ['A clear rule', 'A feeling', 'A friend’s advice'], ...(order === 3 ? {} : { correctAnswer: 'A clear rule' }), maxMarks: order === 3 ? 10 : 5 }))
    const e = { _id: oid(), courseId: c._id, title: `${c.title}: final exam`, instructions: 'Four questions. Take your time.', durationMinutes: 60, questions: qs, isPublished: true, availableFrom: at(-40, 9), availableTo: at(30, 21), createdAt: ago(60) }
    exams.push(e)
    r.some(c.students, 8).forEach((s, i) => {
      const graded = i > 2, marks = qs.map((_q, k) => (k === 3 ? r.int(4, 10) : r.chance(0.75) ? 5 : 0)), total = marks.reduce((a, b) => a + b, 0), start = ago(r.int(0, 30))
      sat.push({ userId: s._id, examId: e._id, courseId: c._id, status: i === 0 ? 'suspended' : 'submitted', ...(i === 0 ? { suspendedReason: 'Left the exam page', violations: 4 } : { submittedAt: new Date(start.getTime() + 45 * MIN) }), startedAt: start, createdAt: start, answers: qs.map((q, k) => ({ questionId: String(q._id), answer: k === 3 ? 'I went ahead without a plan once. Now I write it down first.' : marks[k] ? 'A clear rule' : 'A feeling', ...(graded || k !== 3 ? { marksAwarded: marks[k] } : {}) })), maxMarks: 25, ...(graded ? { totalMarks: total, passed: total >= 12.5, gradedAt: ago(0), gradedBy: c.teachers[0]!._id } : {}) })
    })
  }
  await put(QuizModel, quizzes); await put(QuizAttemptModel, quizTries); await put(AssignmentModel, tasks); await put(AssignmentSubmissionModel, handed); await put(ExamModel, exams); await put(ExamAttemptModel, sat)

  // ─── Programmes: a weekly open session, on a hidden course of its own ─────────
  const shows = [{ title: 'Friday Market Talk', m: mentors[0]!, wd: 5, time: '17:00' }, { title: 'Monday Marketing Clinic', m: mentors[3]!, wd: 1, time: '13:00' }].map(p => ({ ...p, _id: oid(), courseId: oid(), people: r.some(students.filter(s => s.org === 'dubai'), 14) }))
  await put(CourseModel, shows.map(p => ({ _id: p.courseId, title: `Program: ${p.title}`, slug: slug(`program ${p.title}`), status: 'draft', isFree: true, programId: p._id, instructorId: p.m._id, organizationId: orgs.dubai, program: p.m['category'], createdAt: ago(90) })))
  await put(ProgramModel, shows.map(p => ({ _id: p._id, title: p.title, description: 'An open hour with a mentor. Bring one question.', organizationId: orgs.dubai, instructorId: p.m._id, meetingMode: 'link', meetingUrl: `https://meet.${DOMAIN}/${slug(p.title)}`, joinCode: slug(p.title), courseId: p.courseId, repeat: 'weekly', weekdays: [p.wd], startDate: dayKey(at(-90, 12)), endDate: dayKey(at(AHEAD, 12)), time: p.time, durationMins: 60, studentIds: p.people.map(s => s._id), createdById: admin['_id'], createdByEmail: DEMO_ADMIN.email, createdByName: DEMO_ADMIN.name, createdAt: ago(90) })))
  await put(EnrollmentModel, shows.flatMap(p => p.people.map(s => ({ userId: s._id, courseId: p.courseId, organizationId: orgs.dubai, source: 'admin', enrolledAt: ago(60), createdAt: ago(60) }))))
  await put(ProgramGuestModel, shows.flatMap(p => Array.from({ length: 6 }, () => { const name = person(); return { programId: p._id, name, email: mail(name), phone: phone(), joins: r.int(1, 5), lastJoinAt: ago(r.int(0, 14)), createdAt: ago(r.int(15, 60)) } })))

  // ─── Live classes, who came, what they said ───────────────────────────────────
  const classes: Row[] = [], seats: Row[] = [], stars: Row[] = [], felt: Row[] = [], homework: Row[] = [], homeworkIn: Row[] = [], work: Row[] = []
  const taken = new Map<string, number[]>()
  /** The first of these rooms nobody has over that stretch. */
  const room = (rooms: typeof PODS, start: number, end: number) => rooms.find(p => { const t = taken.get(p.id) ?? []; for (let i = 0; i < t.length; i += 2) if (t[i]! < end && t[i + 1]! > start) return false; taken.set(p.id, [...t, start, end]); return true })
  const hold = (c: { title: string; _id: Types.ObjectId; courseId: Types.ObjectId; m: Who; people: Who[]; start: Date; mins: number; org: 'dubai' | 'bangalore'; offline?: boolean; section?: { _id: Types.ObjectId }; extra?: Row }) => {
    const end = new Date(c.start.getTime() + c.mins * MIN), over = end <= now, on = !over && c.start <= now
    const lost = over && r.chance(0.04), off = lost || (!on && r.chance(0.03)), daysAgo = (now.getTime() - end.getTime()) / DAY, noShow = over && !off && r.chance(0.03)
    const verified = over && !off && daysAgo > 1 && r.chance(0.9), win = podWindow({ scheduledStart: c.start, durationMins: c.mins }), by = office[0]!
    const pod = !off && c.org === 'dubai' ? room(c.offline ? ROOMS : PODS, win.start.getTime(), win.end.getTime()) : undefined
    const people = r.some(c.people, Math.min(c.people.length, r.int(7, 12)))
    classes.push({
      _id: c._id, courseId: c.courseId, instructorId: c.m._id, title: c.title, description: 'Bring your notes from the last class.', scheduledStart: c.start, durationMins: c.mins, organizationId: orgs[c.org],
      status: off ? 'cancelled' : over ? 'ended' : on ? 'live' : 'scheduled', isOnline: !c.offline, language: r.pick(LANGS), sessionCapacity: 30, bookedCount: off ? 0 : people.length, createdAt: new Date(Math.min(c.start.getTime() - 9 * DAY, now.getTime() - DAY)),
      ...(c.offline ? { location: 'Delta Academy', room: pod?.name ?? 'Class Room 1' } : { meetingUrl: `https://meet.${DOMAIN}/${String(c._id).slice(-10)}` }), ...(c.section ? { sectionId: c.section._id } : {}),
      ...(pod ? { pod: { state: 'booked', roomId: pod.id, roomName: pod.name, bookingId: `b-${String(c._id)}`, for: win.key, at: c.start, ...(c.offline ? { auto: true } : {}) } } : {}),
      ...(off ? { cancelReason: r.pick(['The mentor is unwell', 'Public holiday', 'Too few students that day']), cancelledAt: new Date(c.start.getTime() - 5 * 3_600_000 > now.getTime() ? now.getTime() - 2 * 3_600_000 : c.start.getTime() - 5 * 3_600_000), cancelledBy: by._id, cancelledByName: by.name, cancelCause: r.pick(['mentor', 'student', 'admin']) } : {}),
      ...((over || on) && !off ? { startedAt: c.start, ...(noShow ? { mentorNoShowAlertSent: true } : {}), ...(noShow && r.chance(0.5) ? {} : { instructorJoinedAt: new Date(c.start.getTime() + r.int(noShow ? 12 : -5, noShow ? 20 : 3) * MIN) }) } : {}),
      ...(over && !off ? { endedAt: end, endSource: 'mentor', mentorOutcomeAt: end, attendanceFinalized: true, reviewRequestSent: true, verifyRequestedAt: end, ...(daysAgo > 3 && !verified ? { verifyReminderAt: end, verifyFinalReminderAt: end } : {}) } : {}),
      ...(verified ? { verifiedAt: new Date(end.getTime() + 3 * 3_600_000), verifiedBy: c.m._id, mentorReview: { rating: r.int(3, 5), topics: 'The module, two worked examples and questions', issues: r.chance(0.2) ? 'Two students joined late' : '', summary: 'Everybody followed. We start the next class with the homework.' } } : {}),
      ...(over && !off && !c.offline && r.chance(0.5) ? { recordingUrl: `https://recordings.${DOMAIN}/${String(c._id).slice(-10)}`, recordingDurationSecs: c.mins * 60 - r.int(60, 600) } : {}), ...c.extra,
    })
    if (off) return
    for (const s of people) {
      const came = r.chance(0.86)
      seats.push({ userId: s._id, liveClassId: c._id, status: over ? (daysAgo < 1 && r.chance(0.3) ? 'booked' : came ? 'attended' : 'missed') : 'booked', bookedAt: new Date(Math.min(c.start.getTime() - r.int(1, 6) * DAY, now.getTime() - r.int(5, 600) * MIN)), createdAt: c.start, ...(over && came ? { attendedAt: c.start, attendanceSource: 'click' } : {}) })
      if (!over || !came) continue
      const good = r.chance(0.88), rating = good ? r.int(4, 5) : r.int(1, 3), said = r.chance(0.5) ? r.pick(good ? PRAISE : GRUMBLE) : undefined, when = new Date(Math.min(end.getTime() + r.int(5, 300) * MIN, now.getTime() - MIN))
      if (r.chance(0.16)) stars.push({ liveClassId: c._id, studentId: s._id, instructorId: c.m._id, courseId: c.courseId, organizationId: orgs[c.org], program: c.m['category'], rating, comment: said, createdAt: when })
      else if (r.chance(0.1)) felt.push({ liveClassId: c._id, userId: s._id, rating, comment: said, createdAt: when })
      if (daysAgo < 25 && r.chance(0.12)) { const st = r.pick(['pending', 'approved', 'approved', 'rejected'] as const), reason = 'Please show how you got there'; work.push({ studentId: s._id, liveClassId: c._id, courseId: c.courseId, sectionId: c.section?._id, instructorId: c.m._id, organizationId: orgs[c.org], title: `Practice after ${c.title}`, note: 'My work from the class, with the steps written out.', status: st, submittedAt: when, createdAt: when, ...(st === 'pending' ? {} : { reviewedAt: when, reviews: [{ status: st, ...(st === 'rejected' ? { reason } : {}), reviewerId: c.m._id, attempt: 1, reviewedAt: when }], ...(st === 'rejected' ? { lastReason: reason } : {}) }) }) }
    }
    if (over && daysAgo < 30 && r.chance(0.35)) {
      const h = { _id: oid(), liveClassId: c._id, assignedBy: c.m._id, title: 'Three examples of your own', description: 'Find three, note what they have in common.', dueDate: new Date(end.getTime() + 5 * DAY), createdAt: end }
      homework.push(h)
      r.some(people, 4).forEach((s, i) => homeworkIn.push({ homeworkId: h._id, userId: s._id, submissionText: 'Three examples, with a short note under each.', status: i ? 'graded' : 'submitted', createdAt: new Date(Math.min(end.getTime() + DAY, now.getTime() - MIN)), ...(i ? { grade: r.int(65, 100), feedback: 'Good choices.', gradedAt: now, gradedBy: c.m._id } : {}) }))
    }
  }
  let nth = 0
  const lesson = (c: Course, i: number, start: Date) => { const s = c.sections[Math.floor(Math.abs(i) / 3) % c.sections.length]!; hold({ _id: oid(), title: `${c.title}: ${s.title}`, courseId: c._id, m: c.teachers[nth++ % c.teachers.length]!, people: c.students, start, mins: c.mins, org: c.org, offline: c.offline, section: s }) }
  // Every course every second day: some class is over, or still to come, on any day at any hour.
  for (let d = -BACK; d <= AHEAD; d++) open.forEach((c, i) => { if ((today + d + i) % 2 === 0) lesson(c, d + BACK, at(d, c.hour)) })
  // And two going on at this moment, one of them only just begun.
  lesson(open[0]!, 7, new Date(Math.floor(now.getTime() / (5 * MIN)) * 5 * MIN - 25 * MIN)); lesson(open[6]!, 4, new Date(Math.floor(now.getTime() / (5 * MIN)) * 5 * MIN - 5 * MIN))
  for (const p of shows) for (let d = -90; d <= AHEAD; d++) if (new Date((today + d) * DAY).getUTCDay() === p.wd) hold({ _id: oid(), title: p.title, courseId: p.courseId, m: p.m, people: p.people, start: at(d, Number(p.time.slice(0, 2))), mins: 60, org: 'dubai', extra: { programId: p._id } })
  await put(LiveClassModel, classes); await put(ClassBookingModel, seats); await put(InstructorReviewModel, stars); await put(ClassFeedbackModel, felt)
  await put(SessionHomeworkModel, homework); await put(HomeworkSubmissionModel, homeworkIn); await put(ClassAssignmentModel, work)

  // ─── The mentors' days: hours, time off, meetings ─────────────────────────────
  await put(MentorAvailabilityModel, mentors.map(m => ({ mentorId: m._id, slots: [1, 2, 3, 4, 5, 6].map(dayOfWeek => ({ dayOfWeek, startTime: '09:00', endTime: '21:00' })) })))
  await put(MentorTimeOffModel, [[0, 3], [3, 6], [6, -8]].map(([i, d]) => ({ mentorId: mentors[i!]!._id, startsAt: at(d!, 0), endsAt: at(d! + 1, 0), allDay: true, reason: 'Family day', createdByEmail: mentors[i!]!.email, createdByName: mentors[i!]!.name, createdAt: ago(10) })))
  const meetings: Row[] = []
  for (const m of mentors) for (let d = -BACK; d <= 14; d++) {
    if (!(d === 0 || r.chance(0.28))) continue
    const kind = r.pick(['student', 'student', 'client', 'staff'] as const), start = at(d, r.pick([9, 13, 21]), r.pick([0, 30])), over = start.getTime() + 45 * MIN < now.getTime(), off = r.chance(0.08)
    const own = students.filter(s => s.org === m.org), who = kind === 'student' ? (({ name, email }) => ({ name, email }))(r.pick(own)) : kind === 'client' ? { name: `${r.pick(FIRST)} ${r.pick(LAST)}` } : (({ name, email }) => ({ name, email }))(r.pick(office)), c = r.pick(open.filter(x => x.org === m.org))
    const stage = r.pick(['interested', 'follow_up', 'revision', 'not_interested'] as const)
    meetings.push({
      _id: oid(), mentorId: m._id, organizationId: orgs[m.org], title: kind === 'staff' ? 'Weekly catch-up' : `${kind === 'student' ? 'Progress talk' : 'First talk'} with ${who.name}`, kind, category: kind === 'staff' ? '' : kind === 'student' ? r.pick(['overview', 'course_upgrade', 'overall_assessment']) : 'course_pitch', course: kind === 'staff' ? '' : c.title,
      scheduledStart: start, durationMins: 45, meetingUrl: `https://meet.${DOMAIN}/talk-${meetings.length}`, attendees: [who], notes: '', bookedByEmail: r.pick(office).email, bookedVia: r.pick(['portal', 'lms']), createdAt: new Date(Math.min(start.getTime() - 2 * DAY, now.getTime() - DAY)),
      ...(off ? { cancelledAt: new Date(Math.min(start.getTime(), now.getTime()) - 3_600_000), cancelReason: 'Asked for another day', cancelledBy: r.pick(['student', 'mentor']) } : {}),
      ...(over && !off && kind !== 'staff' ? { outcome: { stage, courseId: c._id, courseTitle: c.title, remark: r.pick(['Clear on the next step', 'Will talk it over at home', 'Wants to see one more class first']), ...(stage === 'follow_up' ? { followUpKind: 'cse_follow_up', followUpDate: dayKey(at(2, 12)) } : {}), ...(stage === 'interested' ? { paymentIntent: 'explicit_plan', paymentMode: 'Card', paymentDate: dayKey(at(4, 12)) } : {}), ...(stage === 'not_interested' ? { reason: 'Time' } : {}), filledById: m._id, filledByName: m.name, filledByEmail: m.email, filledVia: 'lms', filledAt: new Date(start.getTime() + 50 * MIN) } } : {}),
    })
  }
  await put(MentorMeetingModel, meetings)

  // ─── Talking: support, chats, questions under lessons ─────────────────────────
  await put(SupportTicketModel, Array.from({ length: 30 }, (_, i) => {
    const s = r.pick(students), [subject, category, body] = TICKETS[i % TICKETS.length]!, from = ago(Math.floor(i * 1.6)), status = i < 6 ? 'open' : i < 10 ? 'pending' : r.pick(['resolved', 'closed', 'resolved']), answered = i >= 4
    const reply = new Date(Math.min(from.getTime() + 2 * 3_600_000, now.getTime() - MIN))
    return { userId: s._id, subject, category, program: s['category'], status, organizationId: orgs[s.org], createdAt: from, messages: [{ senderId: s._id, senderRole: 'student', body, createdAt: from }, ...(answered ? [{ senderId: office[2]!._id, senderRole: 'admin', body: 'Thank you for telling us. It is done — please check and write back if anything is still wrong.', createdAt: reply }] : [])], lastMessageAt: answered ? reply : from, lastSenderRole: answered ? 'admin' : 'student', adminUnread: !answered, userUnread: answered && status === 'pending' }
  }))
  const chats: Row[] = [], lines: Row[] = []
  r.some(students, 26).forEach((s, i) => {
    const m = r.pick(mentors.filter(x => x.org === s.org)), _id = oid(), start = ago(Math.floor(i / 2)).getTime() - 40 * MIN
    const talk: Array<['student' | 'instructor', string]> = [['student', 'Hello, I missed the last ten minutes. What did you cover?'], ['instructor', 'The second example. It is in the recording from minute 50.'], ['student', 'Found it, thank you! One question about the homework…']]
    if (i % 3) talk.push(['instructor', 'Of course, ask away.'])
    talk.forEach(([senderRole, body], k) => lines.push({ conversationId: _id, senderId: senderRole === 'student' ? s._id : m._id, senderRole, body, createdAt: new Date(start + k * 9 * MIN) }))
    const last = talk[talk.length - 1]!
    chats.push({ _id, organizationId: orgs[s.org], studentId: s._id, instructorId: m._id, lastMessageAt: new Date(start + (talk.length - 1) * 9 * MIN), lastMessagePreview: last[1], lastSenderRole: last[0], instructorUnread: last[0] === 'student' ? 1 : 0, studentUnread: last[0] === 'instructor' ? 1 : 0, createdAt: new Date(start) })
  })
  await put(ChatConversationModel, chats); await put(ChatMessageModel, lines)
  const threads = Array.from({ length: 18 }, () => { const c = r.pick(open), l = r.pick(c.lessons), s = r.pick(c.students); return { _id: oid(), c, lessonId: l._id, courseId: c._id, authorId: s._id, title: r.pick(['Is there another example?', 'How long should this take?', 'A tip that helped me']), body: 'I read it twice and I think I have it, but I would like to be sure.', isResolved: r.chance(0.6), upvoteCount: 0, commentCount: 1, createdAt: ago(r.int(0, 50)) } })
  await put(DiscussionThreadModel, threads)
  await put(DiscussionCommentModel, threads.map(t => ({ threadId: t._id, authorId: t.c.teachers[0]!._id, body: 'Yes — we go through one more in the next class.', isInstructorAnswer: true, createdAt: new Date(Math.min(t.createdAt.getTime() + 3_600_000, now.getTime() - MIN)) })))

  // ─── What was sent, what was done ─────────────────────────────────────────────
  await put(AnnouncementModel, [['Classes over the holiday', 'Evening classes go on as usual. Morning classes start again on Monday.', -2, 12], ['New: practice lab on Saturdays', 'An hour with a mentor and real charts. Seats are limited.', -10, 20], ['Exam week', 'The final exams are open. You have one try, so pick a quiet hour.', -60, -30]].map(([title, description, a, b]) => ({ title, description, startDate: at(a as number, 0), endDate: at(b as number, 23), createdBy: admin['_id'], createdAt: at(a as number, 9) })))
  const MAILS = ['Your class starts in one hour', 'Welcome to the academy', 'Your class was moved', 'Your homework was graded', 'Your receipt']
  await put(EmailOutboxModel, Array.from({ length: 160 }, (_, i) => { const s = r.pick(students), subject = r.pick(MAILS), when = ago(Math.floor(i / 5)), bad = i % 27 === 5; return { to: s.email, subject, html: `<p>Hello ${s.name},</p><p>${subject}. Open the LMS to see it.</p><p>This message is made up: the demo sends nothing.</p>`, text: `${subject}.`, status: bad ? 'failed' : 'sent', attempts: bad ? 5 : 1, ...(bad ? { lastError: 'Mailbox not found' } : { sentAt: when, sentVia: 'primary' }), nextAttemptAt: when, createdAt: when } }))
  await put(WhatsAppOutboxModel, Array.from({ length: 110 }, (_, i) => { const s = r.pick(students), when = ago(Math.floor(i / 4)), bad = i % 31 === 7; return { to: String(s['phone']), templateName: r.pick(['class_starts_in_5_min', 'class_has_started', 'mentor_class_in_10_min']), languageCode: 'en', params: [s.name, 'Your class', '7:00 PM'], category: 'utility', status: bad ? 'failed' : 'sent', attempts: bad ? 3 : 1, ...(bad ? { lastError: 'Number not on WhatsApp' } : { sentAt: when, waMessageId: `demo-${i}` }), nextAttemptAt: when, createdAt: when } }))
  await put(NotificationModel, [
    ['system', '3 new enrolment requests', 'Three people applied since yesterday.', '/enrollment-requests', 0, false], ['support-ticket-raised', 'New support ticket', TICKETS[0]![0], '/support', 0, false], ['mentor-no-show', 'A mentor has not joined', 'The class started ten minutes ago.', '/instructor-attendance', 1, false],
    ['review-posted', 'New five-star review', PRAISE[0], '/reviews', 1, true], ['system', 'A new device is waiting', 'A student signed in on a third device.', '/devices', 2, true], ['system', 'Exam handed in', 'It is waiting to be graded.', '/exams', 3, true],
  ].map(([kind, title, body, link, d, read]) => { const when = ago(d as number); return { userId: admin['_id'], kind, title, body, link, createdAt: when, ...(read ? { readAt: when } : {}) } }))
  const DID: Array<[string, string]> = [['course.update', 'Course'], ['user.create', 'User'], ['liveclass.create', 'LiveClass'], ['liveclass.update', 'LiveClass'], ['class.verify', 'LiveClass'], ['exam.grade', 'ExamAttempt'], ['coupon.create', 'Coupon'], ['booking.cancel', 'ClassBooking'], ['message.send', 'Message']]
  await put(AuditLogModel, Array.from({ length: 140 }, (_, i) => { const who = r.pick([...office, ...mentors]), [action, entity] = r.pick(DID); return { actorId: who._id, actorEmail: who.email, actorRole: who.role, action, entity, entityId: String(entity === 'LiveClass' ? r.pick(classes)['_id'] : r.pick(courses)._id), ip: `203.0.113.${r.int(2, 250)}`, userAgent: 'Mozilla/5.0', organizationId: who.organizationId, createdAt: ago(Math.floor(i / 6)) } }))
}
