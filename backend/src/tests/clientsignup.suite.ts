/* ─────────────────────────────────────────────────────────────
   A sales CRM's verified client → their student account
   (clientSignup.service.ts, POST /service/client-signup), through the real app.

   Run: bun --no-env-file src/tests/clientsignup.suite.ts
   (CLIENTSIGNUP_DATABASE_URL to point it at a throwaway mongod.)
───────────────────────────────────────────────────────────── */
import { mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
process.env.DATABASE_URL = process.env.CLIENTSIGNUP_DATABASE_URL ?? 'mongodb://localhost:27017/lms_clientsignup'
process.env.NODE_ENV = 'test'
for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_BACKUP_HOST', 'SMTP_BACKUP_USER', 'SMTP_BACKUP_PASS', 'EMAIL_FROM', 'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) process.env[k] = ''
process.env.DOTENV_CONFIG_PATH = '/nonexistent/clientsignup-suite.env'
process.env.JWT_ACCESS_SECRET  ??= 'clientsignup-suite-access-secret-0123456789'
process.env.JWT_REFRESH_SECRET ??= 'clientsignup-suite-refresh-secret-0123456789'
process.env.CLIENT_URL = 'https://lms.test'
const CRM = 'clientsignup-suite-crm-secret-0123456789', PORTAL = 'clientsignup-suite-portal-secret-0123456789'
process.env.SALES_CRM_SECRET = CRM
process.env.ROOT_ERP_SECRET = PORTAL

/* Scans go to ./uploads when there is no R2: a folder of our own. */
const here = mkdtempSync(path.join(tmpdir(), 'clientsignup-'))
const { default: app } = await import('@/app.ts')
process.chdir(here)

let pass = 0, fail = 0
function check(label: string, ok: unknown, detail: unknown = '') {
  if (ok) { pass++; console.log(`  \x1b[32m✓\x1b[0m ${label}`) }
  else { fail++; console.log(`  \x1b[31m✗ ${label} — ${JSON.stringify(detail)?.slice(0, 400)}\x1b[0m`) }
}

const mongoose = (await import('mongoose')).default
const { UserModel, CourseModel, OrganizationModel, EmailOutboxModel, EnrollmentModel } = await import('@/models/schema.ts')
const { OrderService } = await import('@/services/order.service.ts')
await mongoose.connect(process.env.DATABASE_URL!)
if (!['127.0.0.1', 'localhost'].includes(mongoose.connection.host) || mongoose.connection.db!.databaseName !== 'lms_clientsignup') {
  console.error('REFUSING TO RUN — not the throwaway database'); process.exit(1)
}
await mongoose.connection.dropDatabase()
await UserModel.init()
const server = app.listen(0, '127.0.0.1')
await new Promise<void>(r => server.once('listening', () => r()))
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)])
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40, 1)])
const good = { ref: 'form-0001-abcdef', email: 'Aisha@Client.test', name: 'Aisha Khan', phone: '+971501234567', gender: 'Female', dateOfBirth: '1998-02-14', nationality: 'Indian', idType: 'Emirates ID' }

try {
  const dubai = await OrganizationModel.create({ name: 'Dubai Academy', slug: 'dubai', currency: 'AED', paymentGateway: 'abzer' })
  const blr = await OrganizationModel.create({ name: 'Bangalore Academy', slug: 'bangalore', currency: 'INR', paymentGateway: 'razorpay' })
  const ask = async (over: Record<string, string | null> = {}, o: { file?: Buffer | null; secret?: string; org?: string | null } = {}) => {
    const f = new FormData()
    for (const [k, v] of Object.entries({ ...good, ...over })) if (v !== null) f.set(k, v)
    if (o.file !== null) f.set('idDoc', new Blob([new Uint8Array(o.file ?? PNG)], { type: 'image/png' }), 'id.png')
    const org = o.org === undefined ? String(dubai._id) : o.org
    const r = await fetch(`${BASE}/service/client-signup${org ? `?remoteOrgId=${org}` : ''}`, { method: 'POST', body: f, headers: { 'x-portal-secret': o.secret ?? CRM } })
    return { status: r.status, body: await r.json().catch(() => null) as any }
  }
  const user = (email: string) => UserModel.findOne({ email }).lean() as Promise<any>
  const stored = () => existsSync('uploads/kyc') ? readdirSync('uploads/kyc') : []
  const mails = () => EmailOutboxModel.find({}).lean() as Promise<any[]>

  console.log('\nWho may ask, and with what')
  check('a wrong secret: refused', (await ask({}, { secret: 'x' })).status === 401)
  check('the Root portal: not its business', (await ask({}, { secret: PORTAL })).status === 403)
  check('no academy named: refused', (await ask({}, { org: null })).status === 400)
  check('no ID: refused', (await ask({}, { file: null })).status === 422)
  check('a file that isn\'t a picture or PDF: refused', (await ask({}, { file: Buffer.from('<script>alert(1)</script>') })).status === 422)
  check('a missing detail: refused, naming it', await ask({ nationality: null }).then(r => r.status === 422 && /nationality/.test(r.body.error.message)))
  check('…and none of that made an account, kept a scan or sent an email', !(await UserModel.countDocuments()) && !stored().length && !(await mails()).length)

  console.log('\nA new client')
  let r = await ask()
  let u = await user('aisha@client.test')
  check('an account is made: a student, email verified', r.status === 200 && r.body.data.created === true && u?.role === 'student' && u.isVerified && u.isActive && u.signupType === 'full', r)
  check('no course opens by it: still pending, nothing enrolled', u.enrollmentStatus === 'pending' && !(await EnrollmentModel.countDocuments()))
  const a = u.enrollmentApplication
  check('the sign-up has their details', u.name === 'Aisha Khan' && a.phone === '+971501234567' && a.gender === 'Female' && a.dateOfBirth === '1998-02-14' && a.nationality === 'Indian' && a.idType === 'Emirates ID', a)
  check('the ID is in the private store, as an ID document', /^kyc\/crm-[0-9a-f]{40}\.png$/.test(a.idDocUrl) && !a.passportUrl && readFileSync(`uploads/${a.idDocUrl}`).equals(PNG), a)
  check('…and not served to anybody with its address', (await fetch(`${BASE.replace('/api/v1', '')}/uploads/${a.idDocUrl}`)).status >= 400)
  let m = await mails()
  check('one welcome email, in the LMS design, with a sign-in link', m.length === 1 && m[0].to === 'aisha@client.test' && /Welcome to Delta/.test(m[0].subject) && /logo-email\.png/.test(m[0].html) && /https:\/\/lms\.test\/continue\?token=[0-9a-f]{64}/.test(m[0].text), m.map(x => x.subject))
  const token = /token=([0-9a-f]{64})/.exec(m[0].text)![1]
  const signin = await fetch(`${BASE}/auth/login-link/redeem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })
  check('the link signs them in', signin.status === 200, signin.status)

  console.log('\nAsked again, and at once')
  r = await ask()
  check('the CRM asks again: the same account, no second email or scan', r.body.data.userId === String(u._id) && r.body.data.created && (await mails()).length === 1 && stored().length === 1, stored())
  r = await ask({ dateOfBirth: '1998-02-15', idType: 'Passport' }, { file: HEIC }); u = await user('aisha@client.test')
  check('corrected in the CRM: brought up to date; a passport fills both documents; HEIC taken', u.enrollmentApplication.dateOfBirth === '1998-02-15' && u.enrollmentApplication.passportUrl === u.enrollmentApplication.idDocUrl && /\.heic$/.test(u.enrollmentApplication.idDocUrl), u.enrollmentApplication)
  const many = await Promise.all([1, 2, 3, 4].map(() => ask({ ref: 'form-0002-abcdef', email: 'noor@client.test' })))
  check('four at once: one account, one email', many.every(x => x.status === 200) && await UserModel.countDocuments({ email: 'noor@client.test' }) === 1 && (await mails()).filter(x => x.to === 'noor@client.test').length === 1, many.map(x => [x.status, x.body]))

  console.log('\nSomebody already here')
  await UserModel.create({ name: 'Old Name', email: 'here@client.test', role: 'student', organizationId: blr._id, enrollmentStatus: 'approved', categories: ['ai'], enrollmentApplication: { phone: '1', occupation: 'Nurse' } })
  r = await ask({ ref: 'form-0003-abcdef', email: 'here@client.test' }); u = await user('here@client.test')
  check('their details are updated; status, academy and what the form doesn\'t ask stay', r.status === 200 && r.body.data.created === false && u.name === 'Aisha Khan' && u.enrollmentApplication.phone === '+971501234567' && u.enrollmentApplication.occupation === 'Nurse' && u.enrollmentStatus === 'approved' && String(u.organizationId) === String(blr._id), u)
  check('…and no welcome', !(await mails()).some(x => x.to === 'here@client.test'))
  const before = stored().length
  await UserModel.create({ name: 'Mentor', email: 'mentor@client.test', role: 'instructor', organizationId: dubai._id })
  await UserModel.create({ name: 'Gone', email: 'gone@client.test', role: 'student', isActive: false, organizationId: dubai._id })
  r = await ask({ email: 'mentor@client.test' }); u = await user('mentor@client.test')
  check('a staff email: refused, untouched', r.status === 409 && u.name === 'Mentor' && !u.enrollmentApplication, r)
  check('a closed account: refused', (await ask({ email: 'gone@client.test' })).status === 409)
  check('…and no scan kept for either', stored().length === before)

  console.log('\nThen the sale')
  const course = await CourseModel.create({ title: 'AI', slug: 'ai-1', program: 'ai', status: 'published', organizationId: dubai._id, instructorId: new mongoose.Types.ObjectId() } as any)
  const svc = new OrderService()
  const sale = (email: string, externalId: string, over: object = {}) => svc.provisionFinanceEnrolment({ email, courseSlug: 'ai-1', externalId, amountMinor: 100, ...over } as any)
  await sale('aisha@client.test', 'inv-1', { academy: 'bangalore' }); u = await user('aisha@client.test')
  check('sold for Bangalore: they go there, as a new student would, and are approved', String(u.organizationId) === String(blr._id) && u.enrollmentStatus === 'approved' && await EnrollmentModel.countDocuments({ userId: u._id }) === 1, u)
  check('their sign-up stays', u.enrollmentApplication.nationality === 'Indian' && !!u.enrollmentApplication.idDocUrl)
  await sale('aisha@client.test', 'inv-2', { academy: 'dubai' }); check('a second sale moves nobody', String((await user('aisha@client.test')).organizationId) === String(blr._id))
  await sale('noor@client.test', 'inv-3', { academy: 'dubai' }); check('sold for Dubai: Dubai', String((await user('noor@client.test')).organizationId) === String(dubai._id))
  await ask({ ref: 'form-0004-abcdef', email: 'set@client.test' }); await UserModel.updateOne({ email: 'set@client.test' }, { $set: { enrollmentStatus: 'approved' } })
  await sale('set@client.test', 'inv-4', { academy: 'bangalore' }); check('approved here by hand first: left where they are', String((await user('set@client.test')).organizationId) === String(dubai._id))
} catch (e) { fail++; console.error(e) }
rmSync(here, { recursive: true, force: true })
console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
