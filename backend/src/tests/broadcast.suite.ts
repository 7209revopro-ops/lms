/* ─────────────────────────────────────────────────────────────
   Send message (services/broadcast.service.ts, /admin/messages/*).

     A. templates per audience;
     B. preview: who (active enrolments, academy scope, module filter), counts
        without phone / email, the message personalised for the first student;
     C. send: WhatsApp + email queued per student, each with their own
        sign-in link (join link for a join template), audited;
     D. a session's booked students;
     E. refused: missing values, wrong template for the audience, sub_admin.
     F. attachments (2026-12-07): uploaded once, checked by their real bytes, never served, listed in the
        preview, sent with every student's email; foreign, missing, too many — refused.
   Run: bun --no-env-file src/tests/broadcast.suite.ts
───────────────────────────────────────────────────────────── */
export {}
process.env.DATABASE_URL = 'mongodb://localhost:27017/lms_broadcast'
process.env.NODE_ENV = 'test'; process.env.PORT = '0'
process.env.RATE_LIMIT_AUTH_MAX = '900'; process.env.RATE_LIMIT_API_MAX = '9000'
process.env.SMTP_HOST = ''; process.env.SMTP_USER = ''; process.env.SMTP_PASS = ''; process.env.EMAIL_FROM = ''
process.env.EMAIL_OUTBOX = 'on'
process.env.WHATSAPP_API_KEY = ''; process.env.WHATSAPP_PHONE_NUMBER_ID = ''
process.env.CLIENT_URL = 'https://lms.example.test'
process.env.EMAIL_LOG_DIR = `${process.env.TMPDIR ?? '/tmp'}/lms-broadcast-mail-${process.pid}`
process.env.R2_ACCOUNT_ID = ''; process.env.R2_ACCESS_KEY_ID = ''; process.env.R2_SECRET_ACCESS_KEY = ''; process.env.R2_PUBLIC_URL = ''
process.env.JWT_ACCESS_SECRET  ??= 'broadcast-suite-access-secret-0123456789'
process.env.JWT_REFRESH_SECRET ??= 'broadcast-suite-refresh-secret-0123456789'

let pass = 0, fail = 0
const lines: string[] = []
const check = (l: string, ok: boolean, d = '') => { if (ok) { pass++; lines.push(`  PASS  ${l}`) } else { fail++; lines.push(`  FAIL  ${l}${d ? '  — ' + d : ''}`) } }
const section = (n: string) => lines.push(`\n${n}`)

const mongoose = (await import('mongoose')).default
mongoose.set('autoIndex', false)
const app = (await import('@/app.ts')).default
const M = await import('@/models/schema.ts')
const { hashPassword } = await import('@/utils/hash.ts')
const { hashSigninCode } = await import('@/services/signinLink.service.ts')
const { hashJoinCode } = await import('@/services/joinLink.service.ts')
await mongoose.connect(process.env.DATABASE_URL!)
if (mongoose.connection.db!.databaseName !== 'lms_broadcast') process.exit(1)
await mongoose.connection.db!.dropDatabase()
const server = app.listen(0)
await new Promise<void>(r => server.once('listening', () => r()))
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`
type Jar = Map<string, string>
async function call(method: string, p: string, jar: Jar, body?: unknown) {
  const res = await fetch(`${BASE}${p}`, { method, headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body === undefined ? undefined : JSON.stringify(body) })
  for (const c of res.headers.getSetCookie?.() ?? []) { const [pair] = c.split(';'); const i = pair!.indexOf('='); if (i > 0) jar.set(pair!.slice(0, i), pair!.slice(i + 1)) }
  let b: any = null; try { b = await res.json() } catch { /* */ }
  return { status: res.status, body: b }
}
const why = (r: any) => `${r.status} ${r.body?.error?.code ?? ''} ${r.body?.error?.message ?? ''}`
const settle = (ms: number) => new Promise(r => setTimeout(r, ms))
const PW = 'CorrectHorse1'

try {
  const dxb = await M.OrganizationModel.create({ name: 'Dubai Academy', slug: 'dubai', currency: 'AED', paymentGateway: 'abzer' })
  const blr = await M.OrganizationModel.create({ name: 'Bangalore Academy', slug: 'bangalore', currency: 'INR', paymentGateway: 'razorpay' })
  const hash = await hashPassword(PW)
  const mk = (tag: string, role: string, org?: any, extra: Record<string, unknown> = {}) => M.UserModel.create({ name: tag, email: `${tag.toLowerCase().replace(/\s+/g, '')}@bc.local`, passwordHash: hash, role, isActive: true, isVerified: true,
    ...(role === 'student' ? { enrollmentStatus: 'approved' } : {}), ...(org ? { organizationId: org._id } : {}), ...extra })
  const sa = await mk('SA', 'super_admin'), dAdmin = await mk('DAdmin', 'admin', dxb)
  const sub = await mk('Sub', 'sub_admin', dxb, { categoryScope: '4x-trading', program: 'forex' })
  const teacher = await mk('Teacher', 'instructor', dxb)
  const course = await M.CourseModel.create({ title: 'MBT Course', slug: 'mbt-course', description: 'A course description long enough.', instructorId: teacher._id, price: 0, isFree: true, status: 'published', language: 'English', organizationId: dxb._id, sharedAcademies: true })
  const sec1 = await M.SectionModel.create({ courseId: course._id, title: 'MBT 1', order: 1 })
  const sec2 = await M.SectionModel.create({ courseId: course._id, title: 'MBT 2', order: 2 })
  const stu = async (name: string, org: any, phone?: string, enrol: Record<string, unknown> = {}) => {
    const u = await mk(name, 'student', org, phone ? { enrollmentApplication: { phone } } : {})
    await M.EnrollmentModel.create({ userId: u._id, courseId: course._id, status: 'active', source: 'admin', ...enrol })
    return u
  }
  const anna = await stu('Anna Joseph', dxb, '+971501111111')
  await stu('Bilal Khan', dxb)                                                   // no phone
  await stu('Chitra Nair', dxb, '+971502222222', { blockedLessons: [sec2._id] }) // MBT 2 blocked
  const dev = await stu('Dev Rao', blr, '+919000000001')                        // Bangalore
  await stu('Gone Student', dxb, '+971503333333', { status: 'dropped' })
  void sec1

  const login = async (u: any) => { const j: Jar = new Map(); const r = await call('POST', '/admin/auth/login', j, { email: u.email, password: PW }); if (r.status !== 200) throw new Error('login ' + why(r)); return j }
  const SA = await login(sa), DA = await login(dAdmin), SUB = await login(sub)
  const courseBody = (over: object = {}) => ({ audience: 'course', courseId: String(course._id),
    whatsapp: { template: 'course_update_v1', values: ['{name}', '{course}', 'New notes are up, {name}.'] },
    email: { subject: 'Update for {course}', body: 'Hi {name},\n\nNew notes are up.' }, ...over })

  section('A · templates per audience')
  const tc = await call('GET', '/admin/messages/templates?audience=course', SA)
  check('course: course_update_v1 only', tc.status === 200 && tc.body?.data?.map((t: any) => t.name).join() === 'course_update_v1', JSON.stringify(tc.body?.data?.map((t: any) => t.name)))
  const ts = await call('GET', '/admin/messages/templates?audience=session', SA)
  check('session: class templates incl. join + update', ['class_update_v1', 'class_starts_in_5_min_v2', 'class_cancelled_v1'].every(n => ts.body?.data?.some((t: any) => t.name === n)))

  section('B · preview')
  const p1 = await call('POST', '/admin/messages/preview', SA, courseBody())
  check('super admin: 4 active students (dropped left out)', p1.status === 200 && p1.body?.data?.total === 4, why(p1) + JSON.stringify(p1.body?.data?.names))
  check('WhatsApp 3 / no phone 1; email 4', p1.body?.data?.whatsapp?.willSend === 3 && p1.body.data.whatsapp.noPhone === 1 && p1.body.data.email.willSend === 4)
  check('sample personalised', p1.body?.data?.sample?.whatsapp?.text?.includes("Hi Anna, there's an update about your course MBT Course") && p1.body.data.sample.email.subject === 'Update for MBT Course', JSON.stringify(p1.body?.data?.sample))
  const p2 = await call('POST', '/admin/messages/preview', DA, courseBody())
  check('Dubai admin: only Dubai students (3)', p2.body?.data?.total === 3, String(p2.body?.data?.total))
  const p3 = await call('POST', '/admin/messages/preview', SA, courseBody({ sectionId: String(sec2._id) }))
  check('module MBT 2 open only: Chitra left out (3)', p3.body?.data?.total === 3 && !p3.body.data.names.includes('Chitra Nair'))
  const p4 = await call('POST', '/admin/messages/preview', SA, courseBody({ organizationId: String(blr._id) }))
  check('super admin, Bangalore only: Dev', p4.body?.data?.total === 1 && p4.body.data.names[0] === 'Dev Rao')

  section('C · send')
  const s1 = await call('POST', '/admin/messages/send', SA, courseBody())
  check('answers at once with the counts', s1.status === 200 && s1.body?.data?.whatsapp === 3 && s1.body.data.email === 4, why(s1))
  let wa: any[] = []
  for (let i = 0; i < 40 && wa.length < 3; i++) { await settle(150); wa = await M.WhatsAppOutboxModel.find({ templateName: 'course_update_v1' }).lean() as any[] }
  await settle(400)
  wa = await M.WhatsAppOutboxModel.find({ templateName: 'course_update_v1' }).lean() as any[]
  check('3 WhatsApps queued', wa.length === 3, String(wa.length))
  const annaWa = wa.find(w => w.to.endsWith('501111111'))
  check("Anna's values personalised", JSON.stringify(annaWa?.params) === JSON.stringify(['Anna', 'MBT Course', 'New notes are up, Anna.']), JSON.stringify(annaWa?.params))
  const tok = await M.AuthTokenModel.findOne({ tokenHash: hashSigninCode(annaWa?.buttonParam ?? ''), purpose: 'signin-link' }).lean() as any
  check("…button = Anna's own sign-in link to the course page", String(tok?.userId) === String(anna._id) && tok?.nextPath === '/courses/mbt-course')
  const em = await M.EmailOutboxModel.find({ subject: 'Update for MBT Course' }).lean() as any[]
  check('4 emails queued, personalised, with a sign-in button', em.length === 4 && em.some(e => e.html.includes('Hi Anna,') && e.html.includes('https://lms.example.test/s/')), String(em.length))
  await settle(300)
  const au = await M.AuditLogModel.findOne({ action: 'message.send' }).lean() as any
  check('audited', !!au && au.entityId === String(course._id))

  section("D · a session's booked students")
  const live = await M.LiveClassModel.create({ title: 'MBT 2 · Live', courseId: course._id, instructorId: teacher._id, organizationId: dxb._id,
    scheduledStart: new Date('2099-10-09T13:00:00Z'), durationMins: 60, type: 'external', meetingUrl: 'https://meet.google.com/abc-defg-hij', isOnline: true, status: 'scheduled', sessionCapacity: 30, bookedCount: 2 })
  await M.ClassBookingModel.create({ userId: anna._id, liveClassId: live._id, status: 'booked' })
  await M.ClassBookingModel.create({ userId: dev._id, liveClassId: live._id, status: 'booked' })
  const sb = { audience: 'session', liveClassId: String(live._id), whatsapp: { template: 'class_starts_in_5_min_v2', values: ['{name}', '{class}', '{day}', '{time}'] } }
  const ps = await call('POST', '/admin/messages/preview', SA, sb)
  check('2 booked students; day/time filled', ps.body?.data?.total === 2 && /Fri, 9 Oct/.test(ps.body?.data?.sample?.whatsapp?.text ?? ''), JSON.stringify(ps.body?.data?.sample?.whatsapp?.text))
  await call('POST', '/admin/messages/send', SA, sb)
  let j: any[] = []
  for (let i = 0; i < 40 && j.length < 2; i++) { await settle(150); j = await M.WhatsAppOutboxModel.find({ templateName: 'class_starts_in_5_min_v2' }).lean() as any[] }
  const devRow = j.find(w => w.to.endsWith('9000000001'))
  check("Dev's time in IST (his academy)", devRow?.params?.[3]?.endsWith('IST'), JSON.stringify(devRow?.params))
  const jt = await M.AuthTokenModel.findOne({ tokenHash: hashJoinCode(devRow?.buttonParam ?? ''), purpose: 'join-link' }).lean() as any
  check('join template: button is his own join link for this class', String(jt?.liveClassId) === String(live._id) && String(jt?.userId) === String(dev._id))

  section('E · refused')
  const r1 = await call('POST', '/admin/messages/preview', SA, courseBody({ whatsapp: { template: 'course_update_v1', values: ['{name}', '{course}', ''] } }))
  check('empty value → 400 MISSING_VALUES', r1.status === 400 && r1.body?.error?.code === 'MISSING_VALUES', why(r1))
  const r2 = await call('POST', '/admin/messages/preview', SA, { ...sb, whatsapp: { template: 'course_update_v1', values: ['a', 'b', 'c'] } })
  check('course template on a session → INVALID_TEMPLATE', r2.status === 400 && r2.body?.error?.code === 'INVALID_TEMPLATE', why(r2))
  const r3 = await call('POST', '/admin/messages/preview', SUB, courseBody())
  check('sub_admin → 403', r3.status === 403, why(r3))

  section('F · attachments')
  const upload = async (jar: Jar, name: string, type: string, bytes: Uint8Array | string) => {
    const form = new FormData()
    form.append('file', new Blob([bytes as unknown as ArrayBuffer], { type }), name)
    const res = await fetch(`${BASE}/admin/messages/attachments`, { method: 'POST', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: form })
    let b: any = null; try { b = await res.json() } catch { /* */ }
    return { status: res.status, body: b }
  }
  const pdf = `%PDF-1.4\n${'x'.repeat(2000)}\n%%EOF`
  const up = await upload(SA, '../Notes: Week 1.pdf', 'application/pdf', pdf)
  const att = up.body?.data
  check('a PDF is stored: our key, a clean name, its size', up.status === 200 && /^message-attachments\/\d+-[a-f0-9]{16}\.pdf$/.test(att?.key ?? '') && att?.filename === 'Notes Week 1.pdf' && att?.size === pdf.length, `${why(up)} ${JSON.stringify(att)}`)
  const fake = await upload(SA, 'virus.pdf', 'application/pdf', 'MZ not a pdf at all')
  check('a file that is not what it says → INVALID_FILE', fake.status === 400 && fake.body?.error?.code === 'INVALID_FILE', why(fake))
  const exe = await upload(SA, 'tool.exe', 'application/x-msdownload', 'MZ')
  check('a type not allowed → UNSUPPORTED_TYPE', exe.status === 400 && exe.body?.error?.code === 'UNSUPPORTED_TYPE', why(exe))
  const big = await upload(SA, 'big.pdf', 'application/pdf', `%PDF${'x'.repeat(10 * 1024 * 1024 + 10)}`)
  check('more than 10 MB → TOO_LARGE', big.status === 400 && big.body?.error?.code === 'TOO_LARGE', why(big))
  const subUp = await upload(SUB, 'n.pdf', 'application/pdf', pdf)
  check('sub_admin cannot upload → 403', subUp.status === 403, why(subUp))
  const served = await fetch(`${BASE.replace(/\/api\/v1$/, '')}/uploads/${att?.key}`)
  check('never served from /uploads', served.status === 404, String(served.status))
  const docx = await upload(SA, 'Plan.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]))
  check('a Word file is accepted', docx.status === 200 && docx.body?.data?.filename === 'Plan.docx', why(docx))
  const page = await upload(SA, 'Timetable.htm', 'text/html', new TextEncoder().encode('\uFEFF<!DOCTYPE html><html><body><p>Week 1</p></body></html>'))
  check('an HTML page is accepted (as .html)', page.status === 200 && page.body?.data?.filename === 'Timetable.html' && /\.html$/.test(page.body?.data?.key ?? ''), why(page))
  const fakeHtml = await upload(SA, 'notes.html', 'text/html', new TextEncoder().encode('just some text, not a page'))
  check('text that is not an HTML page → INVALID_FILE', fakeHtml.status === 400 && fakeHtml.body?.error?.code === 'INVALID_FILE', why(fakeHtml))
  const binHtml = await upload(SA, 'x.html', 'text/html', new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0, 1, 2]))
  check('binary dressed as HTML → INVALID_FILE', binHtml.status === 400 && binHtml.body?.error?.code === 'INVALID_FILE', why(binHtml))

  const withFiles = (files: unknown[]) => courseBody({ whatsapp: undefined, email: { subject: 'Notes for {course}', body: 'Hi {name},\n\nNotes attached.', attachments: files } })
  const pv = await call('POST', '/admin/messages/preview', DA, withFiles([att]))
  check('preview lists the attachment with its real size', pv.status === 200 && pv.body?.data?.email?.attachments?.[0]?.filename === 'Notes Week 1.pdf' && pv.body?.data?.email?.attachments?.[0]?.size === pdf.length, `${why(pv)} ${JSON.stringify(pv.body?.data?.email)}`)
  const foreign = await call('POST', '/admin/messages/preview', DA, withFiles([{ key: 'kyc/passport.pdf', filename: 'x.pdf', contentType: 'application/pdf' }]))
  check('a key that is not ours → BAD_ATTACHMENT', foreign.status === 400 && foreign.body?.error?.code === 'BAD_ATTACHMENT', why(foreign))
  const gone = await call('POST', '/admin/messages/preview', DA, withFiles([{ key: 'message-attachments/1-0123456789abcdef.pdf', filename: 'Old.pdf', contentType: 'application/pdf' }]))
  check('one no longer stored → ATTACHMENT_GONE', gone.status === 400 && gone.body?.error?.code === 'ATTACHMENT_GONE', why(gone))
  const eleven = await call('POST', '/admin/messages/preview', DA, withFiles(Array(11).fill(att)))
  check('eleven files → refused (10 at most)', eleven.status === 400 || eleven.status === 422, why(eleven))
  const four = await call('POST', '/admin/messages/preview', DA, withFiles([att, docx.body?.data, page.body?.data]))
  check('more than 3 files are fine now', four.status === 200 && four.body?.data?.email?.attachments?.length === 3, why(four))
  const big1 = await upload(SA, 'a.pdf', 'application/pdf', `%PDF${'x'.repeat(8 * 1024 * 1024)}`)
  const big2 = await upload(SA, 'b.pdf', 'application/pdf', `%PDF${'y'.repeat(8 * 1024 * 1024)}`)
  const over = await call('POST', '/admin/messages/preview', DA, withFiles([big1.body?.data, big2.body?.data]))
  check('two 8 MB files (16 MB) → TOO_LARGE', big1.status === 200 && over.status === 400 && over.body?.error?.code === 'TOO_LARGE', why(over))
  const under = await call('POST', '/admin/messages/preview', DA, withFiles([big1.body?.data, att]))
  check('8 MB + a small file (under 15 MB) is fine', under.status === 200, why(under))

  const before = await M.EmailOutboxModel.countDocuments({})
  const sent = await call('POST', '/admin/messages/send', DA, withFiles([att, docx.body?.data]))
  check('sent to the academy\'s students with an email', sent.status === 200 && sent.body?.data?.email === 3, `${why(sent)} ${JSON.stringify(sent.body?.data)}`)
  let rows: any[] = []
  for (let i = 0; i < 40 && rows.length < 3; i++) { await settle(150); rows = await M.EmailOutboxModel.find({ subject: 'Notes for MBT Course' }).lean() as any[] }
  check('every queued email carries both files', rows.length === 3 && rows.every(r => r.attachments?.length === 2 && r.attachments[0].key === att.key && r.attachments[1].filename === 'Plan.docx'), JSON.stringify(rows.map(r => r.attachments)))
  check('…and went out', rows.every(r => r.status === 'sent'), JSON.stringify(rows.map(r => `${r.status} ${r.lastError ?? ''}`)))
  const { readdir, readFile } = await import('node:fs/promises')
  const mail = await Promise.all((await readdir(process.env.EMAIL_LOG_DIR!)).map(f => readFile(`${process.env.EMAIL_LOG_DIR}/${f}`, 'utf8')))
  check('the sent email has the attachments on it', mail.filter(m => /subject: Notes for MBT Course \| attachments: Notes Week 1\.pdf, Plan\.docx/.test(m)).length === 3)
  let audited: any = null
  for (let i = 0; i < 20 && !audited; i++) { await settle(100); audited = await M.AuditLogModel.findOne({ action: 'message.send', 'meta.attachments': 'Notes Week 1.pdf' }).lean() }
  check('the send is audited with the file names', !!audited)
  void before
} catch (err) { fail++; lines.push(`  FAIL  suite threw — ${(err as Error).message}\n${(err as Error).stack}`) }
finally {
  await mongoose.connection.dropDatabase(); await mongoose.disconnect(); server.close()
  const { rm } = await import('node:fs/promises')
  await rm(`${process.cwd()}/uploads/message-attachments`, { recursive: true, force: true }).catch(() => {})
  await rm(process.env.EMAIL_LOG_DIR!, { recursive: true, force: true }).catch(() => {})
}
console.log(lines.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail === 0 ? 0 : 1)
