/**
 * The demo inside this server, end to end (src/demo). Run by demo-check.sh; scratch database only.
 *
 *   1 only a pass from Root's demo opens it, once, and it never opens the live server;
 *   2 two server processes share one demo, and nothing of a live sign-in goes in or comes out;
 *   3 every address answers as the demo's Super Admin, and none of it is the live database's;
 *   4 changes stay in the demo and never reach the live database;
 *   5 the demo connects to nothing, is given no live setting, and goes when its server goes — another takes over.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { decodeJwt, SignJWT } from 'jose'
import mongoose from 'mongoose'
import { demoEnv, launchKey } from '../src/demo/inside.ts'
import { DEMO_ADMIN } from '../src/demo/people.ts'

const uri = process.env['DATABASE_URL'] ?? ''
if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/lms-scratch$/.test(uri)) { console.error('Refusing to run: not a scratch database'); process.exit(1) }
let failures = 0, checks = 0
const check = (label: string, ok: unknown, detail = '') => { checks++; if (ok) console.log(`  ✓ ${label}`); else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) } }
const section = (s: string) => console.log(`\n${s}`)
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

const MARK = 'LIVE-ONLY-MARK', MARK32 = `${MARK}-0123456789-0123456789-0123`
// A trap on this machine: anything the demo manages to call is counted here.
let trapped = 0
const trap = createServer((_q, s) => { trapped++; s.statusCode = 401; s.end('{}') }); await new Promise<void>(r => trap.listen(0, '127.0.0.1', r))
const trapPort = (trap.address() as { port: number }).port, trapUrl = `http://127.0.0.1:${trapPort}`
const FIRST = Number(process.env['DEMO_CHECK_PORT'] ?? 5441), DEMO_AT = FIRST + 4
const api = (n: number) => `http://127.0.0.1:${FIRST + n}/api/v1`, BASE = api(0), DEMO = `${BASE}/in-demo`, DEMO2 = `${api(1)}/in-demo`
const live: Record<string, string> = {
  PATH: process.env['PATH']!, HOME: process.env['HOME']!, TMPDIR: process.env['TMPDIR'] ?? '/tmp', NODE_ENV: 'production', PORT: String(FIRST), DATABASE_URL: uri, ENABLE_CRON: 'false', DEMO_INSIDE_PORT: String(DEMO_AT),
  JWT_ACCESS_SECRET: `${MARK32}-access`, JWT_REFRESH_SECRET: `${MARK32}-refresh`, ROOT_ERP_SECRET: `${MARK}-root`, ROOT_ERP_API_URL: trapUrl, CLIENT_URL: 'http://localhost:3441', ADMIN_URL: 'http://localhost:3442', BACKEND_PUBLIC_URL: `http://127.0.0.1:${FIRST}`,
  SALES_CRM_SECRET: MARK, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(trapPort), SMTP_USER: MARK, SMTP_PASS: MARK, EMAIL_FROM: 'live@real.example', WHATSAPP_API_BASE_URL: trapUrl, TAMARA_BASE_URL: trapUrl, ABZER_BASE_URL: trapUrl, OLLAMA_BASE_URL: trapUrl, EXPO_PUSH_URL: trapUrl,
  HRMS_API_URL: trapUrl, HRMS_CLIENT_ID: MARK, HRMS_INTEGRATION_SECRET: MARK, HRMS_ORG_ID: MARK, COMMISSION_API_URL: trapUrl, COMMISSION_S2S_SECRET: MARK, PROXY_SHARED_SECRET: MARK, RAZORPAY_KEY_ID: MARK, RAZORPAY_KEY_SECRET: MARK, MUX_TOKEN_ID: MARK, MUX_TOKEN_SECRET: MARK,
}

// ── The live database, with somebody and something of its own ──
await mongoose.connect(uri); const db = mongoose.connection.db!
const liveUser = await db.collection('users').insertOne({ name: MARK, email: 'live@real.example', role: 'super_admin', isActive: true, isVerified: true, createdAt: new Date() })
await db.collection('courses').insertOne({ title: MARK, slug: 'live-only', status: 'published', instructorId: liveUser.insertedId, createdAt: new Date() })
const counts = async () => { const out: Record<string, number> = {}; for (const c of await db.listCollections().toArray()) { const n = await db.collection(c.name).countDocuments(); if (n) out[c.name] = n } return JSON.stringify(Object.entries(out).sort()) }

const folders = () => readdirSync(tmpdir()).filter(f => /^demo-(db|lms)-/.test(f))
const before = new Set(folders())
const servers: ChildProcess[] = []
process.once('exit', () => servers.forEach(s => s.kill('SIGKILL')))
const boot = async (n: number, extra: Record<string, string> = {}) => {
  servers[n] = spawn(process.execPath, ['--no-env-file', 'src/index.ts'], { env: { ...live, NODE_APP_INSTANCE: String(n), ...extra }, stdio: ['ignore', process.env['SHOW'] ? 'inherit' : 'ignore', process.env['SHOW'] ? 'inherit' : 'ignore'] })
  for (let i = 0; i < 200; i++) { if (await fetch(`${api(n)}/health`, { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false)) return; await wait(150) }
  throw new Error('the server did not start')
}
const kids = (n: number) => spawnSync('pgrep', ['-P', String(servers[n]!.pid)]).stdout.toString().trim().split('\n').filter(Boolean)
const key = (k: string) => new TextEncoder().encode(k)
const pass = (o: { aud?: string; jti?: string; key?: string; exp?: string } = {}) => new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setAudience(o.aud ?? 'portal-demo').setJti(o.jti ?? randomUUID()).setIssuedAt().setExpirationTime(o.exp ?? '5m').sign(key(o.key ?? launchKey(live)))
interface Answer { status: number; text: string; json: any; cookies: string[]; type: string }
const ask = async (url: string, o: { method?: string; token?: string; body?: unknown; headers?: Record<string, string>; ms?: number } = {}): Promise<Answer> => {
  const r = await fetch(url, { signal: AbortSignal.timeout(o.ms ?? 20_000), redirect: 'manual', method: o.method ?? 'GET', headers: { 'content-type': 'application/json', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...o.headers }, ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}) })
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text) } catch { /* a file */ }
  return { status: r.status, text, json, cookies: r.headers.getSetCookie(), type: r.headers.get('content-type') ?? '' }
}
/** As the website does: asked again while the demo is starting. */
const patient = async (url: string, o: Parameters<typeof ask>[1] = {}) => { for (let i = 0; ; i++) { const a = await ask(url, o); if (a.json?.error?.code !== 'DEMO_STARTING' || i > 8) return a; await wait(700) } }
const signIn = async (door: string, p: string) => patient(`${door}/admin/auth/sso-login`, { method: 'POST', token: p, body: { token: p }, headers: { 'x-auth-mode': 'bearer' } })
const isDemo = (t: string | undefined) => { try { return decodeJwt(t ?? '')['demo'] === true } catch { return false } }

try {
  section('1 Who gets in')
  await boot(0); await boot(1)
  const start = await counts(), calm = trapped
  check('nothing runs until somebody asks', kids(0).length + kids(1).length === 0)
  check('no pass: refused', (await ask(`${DEMO}/admin/stats`)).status === 401)
  const wrongPass = await pass({ key: 'other' }), late = await pass({ exp: '-1m' })
  check('a pass signed with another key, or too old: refused', (await signIn(DEMO, wrongPass)).status === 401 && (await signIn(DEMO, late)).status === 401)
  const liveToken = await new SignJWT({ email: 'live@real.example', role: 'super_admin', type: 'access' }).setProtectedHeader({ alg: 'HS256' }).setSubject(String(liveUser.insertedId)).setAudience('admin').setIssuer('delta-lms').setIssuedAt().setExpirationTime('1h').sign(key(live['JWT_ACCESS_SECRET']!))
  check('the live sign-in used here is a good one', (await ask(`${BASE}/admin/stats`, { token: liveToken })).status === 200)
  check('a live sign-in does not start it, by header or by cookie', (await ask(`${DEMO}/admin/stats`, { token: liveToken })).status === 401 && (await ask(`${DEMO}/admin/stats`, { headers: { cookie: `lms_admin_at=${liveToken}; lms_demo_rt=${liveToken}` } })).status === 401)
  check('still nothing running', kids(0).length + kids(1).length === 0)
  // Two people, at the same moment, on two processes: one demo.
  const p = await pass(), t0 = Date.now(), [first, second] = await Promise.all([signIn(DEMO, p), signIn(DEMO2, await pass())])
  const token = first.json?.data?.access_token as string, refresh = first.cookies.find(c => c.startsWith('lms_demo_rt='))?.split(';')[0] ?? ''
  check(`a pass opens it (${((Date.now() - t0) / 1000).toFixed(1)} s from cold, two at once)`, first.status === 200 && second.status === 200 && token, `${first.status} ${second.status} ${first.text.slice(0, 200)}`)
  const me = await ask(`${DEMO}/admin/auth/me`, { token })
  check("as the demo's Super Admin", me.json?.data?.user?.id === DEMO_ADMIN.id && me.json?.data?.user?.role === 'super_admin', me.text.slice(0, 200))
  check("the sign-in says it is a demo's", isDemo(token))
  const again = await signIn(DEMO, p), again2 = await signIn(DEMO2, p)
  check('the same pass a second time: refused, by either process', again.status === 401 && again2.status === 401)
  check('a pass for something else: refused', (await signIn(DEMO, await pass({ aud: 'portal' }))).status === 401)
  check('the live server refuses a demo sign-in', (await ask(`${BASE}/admin/stats`, { token })).status === 401 && (await ask(`${BASE}/admin/auth/refresh`, { method: 'POST', headers: { cookie: refresh.replace('lms_demo_rt', 'lms_admin_rt') } })).status === 401)
  const liveTry = await ask(`${BASE}/admin/auth/sso-login`, { method: 'POST', body: { token: await pass() }, headers: { 'x-auth-mode': 'bearer' } })
  check('the live server refuses a demo pass', liveTry.status === 401 && !liveTry.cookies.some(c => /^lms_admin_(at|rt|s)=[^;]/.test(c)), `${liveTry.status} ${liveTry.cookies}`)
  check('the demo refuses a live sign-in', (await ask(`${DEMO}/admin/stats`, { token: liveToken })).status === 401 && (await ask(`${DEMO}/admin/stats`, { headers: { cookie: `lms_admin_at=${liveToken}` } })).status === 401)

  section('2 One demo, apart from the live sign-in')
  const pids = () => [kids(0), kids(1)], [a, b] = pids()
  check('one process has the demo, the other uses it', (a!.length >= 2) !== (b!.length >= 2) && Math.min(a!.length, b!.length) === 0, JSON.stringify([a, b]))
  const made = await ask(`${DEMO}/admin/categories`, { method: 'POST', token, body: { name: 'Seen By Both', slug: 'seen-by-both' } })
  check('what one adds the other shows', made.status === 201 && (await ask(`${DEMO2}/admin/categories`, { token })).text.includes('Seen By Both'), made.text.slice(0, 200))
  check("only the demo's own cookies come out, for its own address", first.cookies.length >= 2 && first.cookies.every(c => c.startsWith('lms_demo_')) && /Path=\/api\/v1\/in-demo\/admin\/auth/.test(first.cookies.find(c => c.startsWith('lms_demo_rt=')) ?? ''), first.cookies.join(' | '))
  const re = await ask(`${DEMO2}/admin/auth/refresh`, { method: 'POST', headers: { cookie: `lms_admin_rt=live; ${refresh}`, 'x-auth-mode': 'bearer' } })
  const re2 = await ask(`${DEMO}/admin/auth/refresh`, { method: 'POST', headers: { cookie: refresh, 'x-auth-mode': 'bearer' } })
  check('a refresh gives another demo sign-in, as often as asked', isDemo(re.json?.data?.access_token) && isDemo(re2.json?.data?.access_token) && re.cookies.every(c => c.startsWith('lms_demo_')), `${re.status} ${re2.status}`)
  for (const x of ['service/users', 'integrations/cs-portal/x', 'webhooks/tabby', '%73ervice/users', '/service//users', 'Webhooks/clt']) check(`/${x} is not there`, (await ask(`${DEMO}/${x}`, { token })).status === 404)

  section('3 What it shows')
  const day = (n: number) => new Date(Date.now() + 4 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10), month = day(0).slice(0, 7)
  const list = async (path: string) => { const j = (await ask(`${DEMO}${path}`, { token })).json?.data; return (Array.isArray(j) ? j : j?.items ?? j?.rows ?? j?.docs ?? j?.data ?? []) as any[] }
  const idOf = (x: any) => String(x?.id ?? x?._id ?? '')
  const dubai = idOf((await list('/admin/organizations')).find(o => o.slug === 'dubai'))
  const [courses, classes, students, mentors] = await Promise.all([list('/admin/courses?per_page=20'), list('/admin/live-classes?per_page=100'), list('/admin/users?role=student&per_page=20'), list('/admin/users?role=instructor&per_page=20')])
  const course = courses.find(c => /Market Mastery/.test(c.title)) ?? courses[0], outline = (await ask(`${DEMO}/admin/courses/${idOf(course)}/outline`, { token })).json?.data
  const lessons = (outline?.lessons ?? []) as any[], exam = (await list('/admin/exams'))[0], orders = await list('/admin/orders'), bookingsNow = await list('/admin/bookings'), roles = await list('/admin/roles'), quizLesson = lessons.find(l => l.type === 'quiz') ?? lessons[0]
  check('there are courses, classes, students, mentors, orders, bookings, exams', idOf(course) && classes.length && students.length && mentors.length && orders.length && bookingsNow.length && exam, JSON.stringify([courses, classes, students, mentors, orders, bookingsNow].map(x => x.length)))
  const stats = (await ask(`${DEMO}/admin/stats`, { token })).json?.data
  check('the dashboard counts them', stats?.totalStudents > 50 && stats?.totalCourses >= 9 && stats?.revenueEstimate > 0, JSON.stringify(stats))
  const calendar = (await ask(`${DEMO}/admin/mentor-calendar?from=${day(0)}&to=${day(1)}`, { token })).text
  check('today has classes and meetings', calendar.length > 500, calendar.slice(0, 200))
  const cs = async (action: string, body: object = {}) => (await ask(`${DEMO}/admin/cs-meetings/${action}`, { method: 'POST', token, body })).json?.data
  const [wallet, kpis, pods, req, done, comm, rep] = await Promise.all([ask(`${DEMO}/admin/wallet/me?month=${month}`, { token }), ask(`${DEMO}/admin/mentor-kpis/team?month=${month}`, { token }), ask(`${DEMO}/admin/pods?from=${day(0)}T00:00:00.000Z&to=${day(3)}T00:00:00.000Z`, { token }), cs('listMeetingRequests'), cs('getMeetingsDone', { from: day(-30), to: day(0), status: 'held', mentor: 'all' }), cs('getMeetingCommissions', { from: day(-30), to: day(0), mentor: 'all' }), cs('getCommissionReport', { period: 'month' })])
  check('the pages other systems feed are full too (wallet, KPIs, pods, meeting requests, meetings done, commission)', wallet.json?.data?.days?.length > 27 && kpis.json?.data?.mentors?.length > 5 && pods.json?.data?.bookings?.length && req?.requests?.length && done?.rows?.length && comm?.rows?.length && rep?.total?.count, [wallet.text.slice(0, 120), kpis.text.slice(0, 120), pods.text.slice(0, 160), req?.requests?.length, done?.rows?.length, comm?.rows?.length, rep?.total?.count].join(' | '))
  // Only for its list of addresses.
  const router = (await import('../src/routes/index.ts')).default as unknown as { stack: any[] }
  const paths: string[] = []
  const walk = (stack: any[], base: string) => { for (const l of stack) {
    if (l.route) { if (l.route.methods.get) for (const x of [l.route.path].flat()) paths.push(base + (x === '/' ? '' : x)) }
    else if (l.handle?.stack) walk(l.handle.stack, base + (/^\^\\\/\?\(\?=\\\/\|\$\)$/.test(l.regexp.source) ? '' : l.regexp.source.replace('^\\/', '/').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/')))
  } }
  walk(router.stack, '')
  const student = students[0], ofPath: Array<[RegExp, string]> = [
    [/^\/admin\/(users|enrollment-requests|express-members)|^\/documents|userId/, idOf(student)], [/mentors?\/|instructors?\//, idOf(mentors[0])], [/attempts\/:attemptId/, idOf(exam)], [/exams\/:/, idOf(exam)], [/\/quiz/, idOf(quizLesson)], [/lessons?\/:|lessonId/, idOf(lessons[0])], [/courses\/(by-id\/)?:|courseId/, idOf(course)],
    [/live-class|class-verification/, idOf(classes.find(c => c.status === 'ended') ?? classes[0])], [/roles/, idOf(roles[0])], [/orders/, idOf(orders[0])], [/bookings/, idOf(bookingsNow[0])],
  ]
  const slow: string[] = [], bad: string[] = []; let loaded = 0, studentsOnly = 0, leaked = ''
  const todo = [...new Set(paths)].filter(x => !/^\/(service|integrations|webhooks)\b/.test(x)), all = todo.length
  /** The first one its own list shows, for an address of one record. */
  const firsts = new Map<string, Promise<any>>(), LISTS: Record<string, string> = { '/support': '/support/admin', '/admin/mentor-calendar/classes': `/admin/live-classes?per_page=50`, '/admin/mentor-calendar/meetings': '/admin/mentor-calendar', '/public/programs': '/admin/programs' }
  const firstOf = (raw: string) => {
    const up = LISTS[raw.split('/:')[0]!] ?? raw.split('/:')[0]!
    if (!firsts.has(up)) firsts.set(up, ask(`${DEMO}${up.split('?')[0]}?org=${dubai}&per_page=50&from=${day(-7)}&to=${day(0)}`, { token }).then(a => {
      const d = a.status < 300 ? a.json?.data : null, rows = (Array.isArray(d) ? d : up.endsWith('calendar') ? d?.meetings : Object.values(d ?? {}).find(Array.isArray)) as any[] | undefined
      return rows?.find(x => idOf(x) && (!up.includes('live-classes') || String(x.organizationId?._id ?? x.organizationId ?? dubai) === dubai))
    }, () => null))
    return firsts.get(up)!
  }
  const one = async (raw: string) => {
    const mine = raw.includes('/:') ? await firstOf(raw) : null, own = idOf(mine)
    const path = raw.replace(/:(\w+)(\([^)]*\))?\??/g, (_m, name: string) => (/slug/i.test(name) ? mine?.slug ?? 'market-mastery' : name === 'code' || raw.startsWith('/public/programs') ? mine?.joinCode ?? own : /email/i.test(name) ? 'x@lms-demo.example' : /field/i.test(name) ? 'passport' : /attemptId/.test(name) ? idOf(exam) : ofPath.find(([rx]) => rx.test(raw))?.[1] || own || idOf(classes[0]))), t = Date.now()
    const x = await ask(`${DEMO}${path}?month=${month}&date=${day(0)}&from=${day(-7)}&to=${day(0)}&org=${dubai}&start=${day(1)}T10:00:00.000Z&durationMins=60&courseId=${idOf(course)}&ids=${idOf(students[0])},${idOf(students[1])}&q=ma&page=1&email=${encodeURIComponent(mentors[0]?.email ?? '')}`, { token }).catch((e: Error) => ({ status: 599, text: '', json: { message: e.message } }) as Answer)
    if (x.text.includes(MARK) || x.text.includes('live@real.example')) leaked = path
    if (Date.now() - t > 5000) slow.push(`${path} ${Date.now() - t} ms`)
    if (x.status === 401) studentsOnly++; else if (x.status < 300) loaded++; else bad.push(`${x.status} ${path} ${x.json?.error?.message ?? x.json?.message ?? ''}`)
  }
  await Promise.all(Array.from({ length: 6 }, async () => { for (let x = todo.pop(); x; x = todo.pop()) await one(x) }))
  check(`${loaded} of the ${all - studentsOnly} addresses for staff answer with data (another ${studentsOnly} are a student's own, and say so)`, loaded > (all - studentsOnly) * 0.85)
  check('none of it is from the live database', !leaked, leaked)
  console.log(bad.sort().map(x => `      ${x}`).join('\n'))
  check('nothing breaks or hangs', !bad.some(x => /^(500|599|424)/.test(x)) && !slow.length, slow.join(' '))
  const mail = await list('/email-logs')
  check('what it shows as sent went to made-up addresses only', mail.length > 0 && mail.every(m => /@lms-demo\.example$/.test(m.to)))

  section('4 What it changes')
  const person = { name: 'Added In Demo', email: 'added.in.demo@lms-demo.example', role: 'student', password: 'Demo-pass-123' }
  const added = await ask(`${DEMO}/admin/users`, { method: 'POST', token, body: { ...person, organizationId: dubai, categories: ['4x-trading'], category: '4x-trading' } })
  check('a student can be added', added.status === 201, `${added.status} ${added.text.slice(0, 300)}`)
  check('and is there afterwards', (await ask(`${DEMO2}/admin/users?role=student&search=Added%20In%20Demo`, { token })).text.includes(person.email))
  const lc = await ask(`${DEMO}/admin/live-classes`, { method: 'POST', token, body: { courseId: idOf(course), instructorId: idOf(mentors.find(m => m.name === course.instructor?.name) ?? { id: course.instructorId ?? course.instructor?.id }), title: 'Planned in the demo', scheduledStart: new Date(Date.now() + 30 * 86_400_000).toISOString(), durationMins: 60, type: 'external', meetingUrl: 'https://meet.google.com/abc-defg-hij', sessionCapacity: 20, language: 'English', isOnline: true } })
  check('a live class can be planned', lc.status === 201, `${lc.status} ${lc.text.slice(0, 300)}`)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  let url = '', upText = ''
  for (const field of ['file', 'image']) { const form = new FormData(); form.append(field, new Blob([png], { type: 'image/png' }), 'dot.png'); const r = await fetch(`${DEMO}/uploads/image`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form, signal: AbortSignal.timeout(15_000) }); upText = await r.text(); try { url = JSON.parse(upText).data?.url ?? '' } catch { /* not that */ } if (url) break }
  const back = url ? await fetch(url, { signal: AbortSignal.timeout(5000) }) : null
  check('a picture uploaded in the demo is kept there and shown from there', url.startsWith(`${live['BACKEND_PUBLIC_URL']}/api/v1/in-demo/uploads/`) && back?.status === 200 && (await fetch(url.replace('/api/v1/in-demo', ''), { signal: AbortSignal.timeout(5000) })).status === 404, `${url} ${upText.slice(0, 200)}`)
  const id = DEMO_ADMIN.id, kept = await Promise.all([
    ask(`${DEMO}/admin/users/${id}`, { method: 'PATCH', token, body: { isActive: false } }), ask(`${DEMO}/admin/users/%36${id.slice(1)}`, { method: 'PATCH', token, body: { isActive: false } }), ask(`${DEMO}//admin//users//${id}`, { method: 'PATCH', token, body: { isActive: false } }), ask(`${DEMO}/admin/users/${id.toUpperCase()}`, { method: 'DELETE', token }), ask(`${DEMO}/admin/express-members/${id}`, { method: 'DELETE', token }),
    ask(`${DEMO}/admin/users/${id}/set-password`, { method: 'POST', token, body: { password: 'Another-1' } }), ask(`${DEMO}/admin/users/${id}/assign-role`, { method: 'PATCH', token, body: { roleId: null } }), ask(`${DEMO}/admin/roles/${DEMO_ADMIN.roleId}`, { method: 'DELETE', token }), ask(`${DEMO}/admin/roles/${DEMO_ADMIN.roleId}/permissions`, { method: 'PATCH', token, body: { permissions: [] } }),
    ask(`${DEMO}/admin/auth/forgot-password`, { method: 'POST', token, body: { email: DEMO_ADMIN.email } }), ask(`${DEMO}/auth/change-password`, { method: 'POST', token, body: {} }), ask(`${DEMO}/auth/account`, { method: 'DELETE', token }),
  ])
  check("the demo's own account, password and role cannot be changed", kept.every(k => k.status === 403), kept.map(k => k.status).join(' '))
  const view = await ask(`${DEMO}/admin/users/${idOf(mentors[0])}/impersonate`, { method: 'POST', token }), viewToken = view.json?.data?.access_token ?? view.json?.data?.accessToken ?? view.json?.data?.token
  check('View as a mentor works, still in the demo', isDemo(viewToken) && (await ask(`${DEMO}/admin/auth/me`, { token: viewToken })).json?.data?.user?.id === idOf(mentors[0]), view.text.slice(0, 200))
  const send = await ask(`${DEMO}/admin/users/${idOf(student)}/login-link`, { method: 'POST', token })
  check('a link that would be sent is only made up', send.status < 500, `${send.status} ${send.text.slice(0, 160)}`)
  await wait(500)
  check('the live database is exactly as it was', (await counts()) === start, `${start}\n${await counts()}`)

  section('5 What it can reach, and how it ends')
  check('nothing was called', trapped === calm + 1, `${trapped} calls, of which 1 the live server asking Root about the pass above`)
  const given = demoEnv(DEMO_AT + 1, 2, 'x', live)
  check('it is given no live setting', !JSON.stringify(given).includes(MARK) && !JSON.stringify(given).includes(trapUrl))
  const probe = spawn(process.execPath, ['--no-env-file', '-e', `
    await import(${JSON.stringify(`${process.cwd()}/src/demo/child.ts`)});
    const out = [], t = ${JSON.stringify(trapUrl)}, port = ${trapPort};
    const http = (await import("http")).default, net = (await import("net")).default, tls = (await import("tls")).default, https = await import("https"), http2 = (await import("http2")).default, mail = (await import("nodemailer")).default;
    const { request } = await import("http"); const { Ollama } = await import("ollama"); const { S3Client, ListBucketsCommand } = await import("@aws-sdk/client-s3"); const { google } = await import("googleapis"); const Stripe = (await import("stripe")).default; const push = (await import("web-push")).default;
    const tries = { fetch: () => fetch(t), out: () => fetch("https://example.com"), http: () => new Promise((r, j) => http.get(t, r).on("error", j)), named: () => new Promise((r, j) => request(t, r).on("error", j).end()),
      https: () => new Promise((r, j) => https.get("https://example.com", r).on("error", j)), http2: () => new Promise((r, j) => http2.connect(t, r).on("error", j)), net: () => new Promise((r, j) => net.connect(port, "127.0.0.1", r).on("error", j)), socket: () => new Promise((r, j) => new net.Socket().connect({ port, host: "127.0.0.1" }, r).on("error", j)), tls: () => new Promise((r, j) => tls.connect(443, "example.com", r).on("error", j)), ws: () => new Promise((r, j) => { const w = new WebSocket(t.replace("http", "ws")); w.onopen = r; w.onerror = j; }),
      mail: () => mail.createTransport({ host: "127.0.0.1", port, connectionTimeout: 3000 }).sendMail({ from: "a@x.example", to: "b@x.example", text: "x" }), ollama: () => new Ollama({ host: t }).list(), s3: () => new S3Client({ region: "auto", endpoint: t, maxAttempts: 1, credentials: { accessKeyId: "x", secretAccessKey: "x" } }).send(new ListBucketsCommand({})), google: () => google.calendar({ version: "v3", auth: "x" }).calendarList.list(), stripe: () => new Stripe("sk_test_x", { host: "127.0.0.1", port, protocol: "http", maxNetworkRetries: 0 }).balance.retrieve() };
    void push; for (const [k, f] of Object.entries(tries)) { const n = await Promise.race([Promise.resolve().then(f).then(() => "WENT", () => "refused"), new Promise(r => setTimeout(() => r("HUNG"), 8000))]); out.push(k + "=" + n); }
    console.log(out.join(" ")); process.exit(0);`], { env: { ...given, DEMO_RUN: '' }, stdio: ['pipe', 'pipe', 'inherit'] })
  const seen = trapped, said = await new Promise<string>(r => { let out = ''; probe.stdout!.on('data', d => { out += d }); probe.once('exit', () => r(out.trim())); setTimeout(() => probe.kill(), 60_000).unref() })
  check(`every way of calling out is refused: ${said}`, said.split(' ').length === 15 && !/WENT|HUNG/.test(said) && trapped === seen, String(trapped - seen))
  check('given another database, it does not start', spawnSync(process.execPath, ['--no-env-file', 'src/index.ts'], { env: { ...given, DATABASE_URL: uri }, timeout: 15_000 }).status === 1)

  const owner = kids(0).length ? 0 : 1, other = 1 - owner, gone = kids(owner)
  servers[owner]!.kill('SIGKILL'); await wait(3500)
  check('its server killed outright: the demo and its database go too', gone.length >= 2 && gone.every(k => spawnSync('kill', ['-0', k]).status !== 0))
  check('and its data, and what was uploaded', !folders().some(f => !before.has(f)), folders().filter(f => !before.has(f)).join(' '))
  const from = Date.now(), after = await patient(`${api(other)}/in-demo/admin/stats`, { token })
  check(`the other process starts it again, and the sign-in still holds (${((Date.now() - from) / 1000).toFixed(1)} s)`, after.status === 200 && kids(other).length >= 2, `${after.status} ${after.text.slice(0, 200)}`)
  check('as it was at first', !(await ask(`${api(other)}/in-demo/admin/categories`, { token })).text.includes('Seen By Both'))
  check('the live server was not disturbed', (await ask(`${api(other)}/admin/stats`, { token: liveToken })).status === 200)
  const last = kids(other); servers[other]!.kill('SIGTERM'); await wait(4000)
  check('its server stopped the ordinary way: gone too', !folders().some(f => !before.has(f)) && last.length >= 2 && last.every(k => spawnSync('kill', ['-0', k]).status !== 0))

  // Something else sits on the demo's port: it is sent nothing, and the live server goes on.
  let told = ''; const squatter = createServer((q, s) => { told += JSON.stringify(q.headers) + q.url; s.end('{"run":"x","ready":true,"proof":"no"}') }); await new Promise<void>(r => squatter.listen(DEMO_AT, '127.0.0.1', r))
  await boot(0)
  const p2 = await pass(), blocked = await signIn(DEMO, p2)
  check("another program on the demo's port: refused, and told nothing", blocked.status === 424 && !told.includes(p2) && !/authorization|in-demo|sso/i.test(told) && (await ask(`${BASE}/health`)).status === 200, `${blocked.status} ${told.slice(0, 200)}`)
  squatter.close(); squatter.closeAllConnections(); servers[0]!.kill('SIGKILL'); await wait(300)
  await boot(0, { DEMO_INSIDE: 'off' })
  check('DEMO_INSIDE=off: not there', (await signIn(DEMO, await pass())).status === 404)
  check('the live database is still exactly as it was', (await counts()) === start)
} catch (err) { failures++; console.error(err) } finally { servers.forEach(s => s.kill('SIGKILL')); trap.close(); await mongoose.disconnect() }
console.log(`\n${checks - failures}/${checks} passed`)
process.exit(failures ? 1 : 0)
