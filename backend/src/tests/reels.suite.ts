/* ─────────────────────────────────────────────────────────────
   Reels — students post short videos; an admin approves; the academy watches.

     A  posting: approved students only; real MP4/MOV only; five a day
     B  a pending reel is its author's alone, until an admin approves it
     C  one academy's feed: another academy never sees it, nor reviews it
     D  likes count once per person, both ways
     E  comments: post, list, count, delete only your own
     F  reports count once; you cannot report your own
     G  reject with a reason; delete your own; the file goes with it

   Run: bun run test:reels   (needs a throwaway mongod; DATABASE_URL below)
───────────────────────────────────────────────────────────── */
process.env.DATABASE_URL = process.env.REELS_SUITE_DB ?? 'mongodb://127.0.0.1:27017/lms_reels_suite'
process.env.NODE_ENV     = 'test'
process.env.PORT         = '0'
process.env.ENABLE_CRON  = 'false'
/* Nothing here may reach an outside service: dotenv fills only what is unset,
   so blank everything backend/.env could supply. Above all storage — uploads
   must land on local disk, never in the real bucket. */
for (const k of [
  'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_URL',
  'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM',
  'SMTP_BACKUP_HOST', 'SMTP_BACKUP_PORT', 'SMTP_BACKUP_USER', 'SMTP_BACKUP_PASS', 'SMTP_BACKUP_EMAIL_FROM',
  'MUX_TOKEN_ID', 'MUX_TOKEN_SECRET', 'MUX_WEBHOOK_SECRET',
  'COMMISSION_API_URL', 'COMMISSION_S2S_SECRET', 'CS_PORTAL_API', 'CS_PORTAL_TOKEN', 'FINANCE_S2S_SECRET', 'AI_ACADEMY_S2S_SECRET',
  'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
]) process.env[k] = ''
process.env.RATE_LIMIT_AUTH_MAX = '900'
process.env.RATE_LIMIT_REEL_MAX = '900'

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
const app = (await import('@/app.ts')).default
const { UserModel, OrganizationModel, NotificationModel, ReelModel, ReelLikeModel, ReelReportModel } = await import('@/models/schema.ts')
const { hashPassword } = await import('@/utils/hash.ts')
const { isR2Configured } = await import('@/services/r2.service.ts')
const fs = await import('node:fs/promises')
const path = await import('node:path')

if (isR2Configured()) { console.error('REFUSING TO RUN — cloud storage is configured'); process.exit(1) }
await mongoose.connect(process.env.DATABASE_URL!)
if (mongoose.connection.db!.databaseName !== 'lms_reels_suite') {
  console.error('REFUSING TO RUN — not the throwaway database'); process.exit(1)
}
await mongoose.connection.db!.dropDatabase()
/* One like / one report per person ARE indexes — build them. */
await ReelLikeModel.syncIndexes()
await ReelReportModel.syncIndexes()

const server = app.listen(0)
await new Promise<void>(r => server.once('listening', () => r()))
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`

type Jar = Map<string, string>
async function call(method: string, p: string, opts: { jar?: Jar; body?: unknown; form?: FormData } = {}) {
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  if (opts.jar?.size) headers['cookie'] = [...opts.jar].map(([k, v]) => `${k}=${v}`).join('; ')
  const res = await fetch(`${BASE}${p}`, {
    method, headers, body: opts.form ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
  })
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(';'); const i = pair!.indexOf('=')
    if (i > 0 && opts.jar) opts.jar.set(pair!.slice(0, i), pair!.slice(i + 1))
  }
  let body: any = null
  try { body = await res.json() } catch { /* empty */ }
  return { status: res.status, body }
}
const code = (r: { body: any }) => r.body?.error?.code

/** The first bytes of an MP4: a size, then "ftyp". Enough for the check. */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(64, 1)])
const form = (bytes: Buffer, type = 'video/mp4', caption = 'My first reel') => {
  const f = new FormData()
  f.append('video', new Blob([new Uint8Array(bytes)], { type }), type === 'video/quicktime' ? 'clip.mov' : 'clip.mp4')
  f.append('caption', caption)
  return f
}

const PW = 'CorrectHorse1'
let seq = 0
const written: string[] = []

try {
  const dubai = await OrganizationModel.create({ name: 'Dubai', slug: 'dubai', currency: 'AED', paymentGateway: 'abzer' })
  const blr   = await OrganizationModel.create({ name: 'Bangalore', slug: 'bangalore', currency: 'INR', paymentGateway: 'razorpay' })
  const hash  = await hashPassword(PW)
  const mk = (name: string, role: string, extra: Record<string, unknown> = {}) => UserModel.create({
    name, email: `u${seq++}@reels.local`, passwordHash: hash, role, isActive: true, isVerified: true,
    organizationId: dubai._id, ...extra,
  })
  const login = async (u: any, staff = false) => {
    const jar: Jar = new Map()
    const r = await call('POST', staff ? '/admin/auth/login' : '/auth/login', { jar, body: { email: u.email, password: PW } })
    if (r.status !== 200) throw new Error(`login ${u.name}: ${r.status} ${JSON.stringify(r.body)}`)
    return jar
  }
  const student = (name: string, extra: Record<string, unknown> = {}) => mk(name, 'student', { enrollmentStatus: 'approved', ...extra })

  const aisha = await student('Aisha'), omar = await student('Omar'), wait = await student('Waiting', { enrollmentStatus: 'pending' })
  const ravi  = await student('Ravi', { organizationId: blr._id })
  const AISHA = await login(aisha), OMAR = await login(omar), WAIT = await login(wait), RAVI = await login(ravi)
  const ADMIN = await login(await mk('Admin', 'admin'), true)
  const BLR_ADMIN = await login(await mk('Blr Admin', 'admin', { organizationId: blr._id }), true)

  /* ═══ A ═══ */
  section('A. Posting')
  const posted = await call('POST', '/reels', { jar: AISHA, form: form(MP4) })
  const reelId: string = posted.body?.data?.reel?.id
  check('A1 an approved student posts: 201, pending, caption kept', posted.status === 201 && posted.body?.data?.reel?.status === 'pending' && posted.body?.data?.reel?.caption === 'My first reel', `${posted.status} ${JSON.stringify(posted.body)}`)
  const stored = reelId ? await ReelModel.findById(reelId).lean() : null
  if (stored) written.push(stored.videoKey)
  check('A2 the video lands on local disk under reels/', !!stored && stored.videoKey.startsWith('reels/') &&
    await fs.stat(path.join(process.cwd(), 'uploads', stored.videoKey)).then(() => true, () => false))
  const pend = await call('POST', '/reels', { jar: WAIT, form: form(MP4) })
  check('A3 a student awaiting approval cannot post', pend.status === 403 && code(pend) === 'PENDING_APPROVAL', `${pend.status} ${code(pend)}`)
  const fake = await call('POST', '/reels', { jar: AISHA, form: form(Buffer.from('not a video at all, just text padding....')) })
  check('A4 bytes that are not a video are refused, whatever the label', fake.status === 400 && code(fake) === 'INVALID_TYPE', `${fake.status} ${code(fake)}`)
  const png = await call('POST', '/reels', { jar: AISHA, form: form(MP4, 'image/png') })
  check('A5 a non-video type is refused', png.status === 400 && code(png) === 'UPLOAD_ERROR', `${png.status} ${code(png)}`)
  const mov = await call('POST', '/reels', { jar: AISHA, form: form(MP4, 'video/quicktime', '') })
  check('A6 MOV is accepted too', mov.status === 201, String(mov.status))
  for (let i = 0; i < 3; i++) await call('POST', '/reels', { jar: AISHA, form: form(MP4) })
  const sixth = await call('POST', '/reels', { jar: AISHA, form: form(MP4) })
  check('A7 the sixth post in a day is refused', sixth.status === 429 && code(sixth) === 'DAILY_LIMIT', `${sixth.status} ${code(sixth)}`)
  const anon = await call('GET', '/reels/feed')
  check('A8 signed out: 401', anon.status === 401)
  for (const r of await ReelModel.find({ _id: { $ne: reelId } }).lean()) written.push(r.videoKey)

  /* ═══ B ═══ */
  section('B. Pending is private until approved')
  const feed0 = await call('GET', '/reels/feed', { jar: OMAR })
  check('B1 another student\'s feed has no pending reel', feed0.status === 200 && (feed0.body?.data?.items ?? []).length === 0)
  const mine = await call('GET', '/reels/mine', { jar: AISHA })
  check('B2 the author sees it under "mine", pending', (mine.body?.data?.items ?? []).some((r: any) => r.id === reelId && r.status === 'pending'))
  const early = await call('POST', `/reels/${reelId}/like`, { jar: OMAR })
  check('B3 nobody else can touch a pending reel (404)', early.status === 404)
  const queue = await call('GET', '/admin/reels?status=pending', { jar: ADMIN })
  check('B4 it waits in the admin queue', (queue.body?.data?.items ?? []).some((r: any) => r.id === reelId) && queue.body?.data?.counts?.pending === 5, JSON.stringify(queue.body?.data?.counts))
  const stu = await call('GET', '/admin/reels', { jar: AISHA })
  check('B5 a student session cannot open the admin queue', stu.status === 401 || stu.status === 403, String(stu.status))
  const ok = await call('POST', `/admin/reels/${reelId}/approve`, { jar: ADMIN })
  check('B6 the admin approves it', ok.status === 200 && ok.body?.data?.status === 'approved', `${ok.status} ${JSON.stringify(ok.body)}`)
  const feed1 = await call('GET', '/reels/feed', { jar: OMAR })
  const item = (feed1.body?.data?.items ?? [])[0]
  check('B7 now the academy sees it, with its author and a playable URL', item?.id === reelId && item?.author?.name === 'Aisha' && /\/uploads\/reels\//.test(item?.videoUrl ?? ''), JSON.stringify(item))
  const note = await NotificationModel.findOne({ userId: aisha._id, title: 'Your reel is live' }).lean()
  check('B8 the author is told it is live', !!note)

  /* ═══ C ═══ */
  section('C. One academy\'s feed')
  const other = await call('GET', '/reels/feed', { jar: RAVI })
  check('C1 another academy\'s student never sees it', other.status === 200 && (other.body?.data?.items ?? []).length === 0)
  const otherLike = await call('POST', `/reels/${reelId}/like`, { jar: RAVI })
  check('C2 nor can they like it by id (404)', otherLike.status === 404)
  const otherAdmin = await call('POST', `/admin/reels/${String(mov.body?.data?.reel?.id)}/approve`, { jar: BLR_ADMIN })
  check('C3 another academy\'s admin cannot review it (404)', otherAdmin.status === 404, String(otherAdmin.status))

  /* ═══ D ═══ */
  section('D. Likes')
  const l1 = await call('POST', `/reels/${reelId}/like`, { jar: OMAR })
  const l2 = await call('POST', `/reels/${reelId}/like`, { jar: OMAR })
  check('D1 liking twice counts once', l1.body?.data?.likeCount === 1 && l2.body?.data?.likeCount === 1, `${l1.body?.data?.likeCount} ${l2.body?.data?.likeCount}`)
  const seen = await call('GET', '/reels/feed', { jar: OMAR })
  check('D2 the feed says I liked it', seen.body?.data?.items?.[0]?.likedByMe === true)
  const u1 = await call('DELETE', `/reels/${reelId}/like`, { jar: OMAR })
  const u2 = await call('DELETE', `/reels/${reelId}/like`, { jar: OMAR })
  check('D3 unliking twice never goes below zero', u1.body?.data?.likeCount === 0 && u2.body?.data?.likeCount === 0)

  /* ═══ E ═══ */
  section('E. Comments')
  const c1 = await call('POST', `/reels/${reelId}/comments`, { jar: OMAR, body: { body: '  Great tips!  ' } })
  check('E1 a comment posts, trimmed, and the count rises', c1.status === 201 && c1.body?.data?.comment?.body === 'Great tips!' && c1.body?.data?.commentCount === 1, JSON.stringify(c1.body))
  const blank = await call('POST', `/reels/${reelId}/comments`, { jar: OMAR, body: { body: '   ' } })
  check('E2 an empty comment is refused (422)', blank.status === 422 && code(blank) === 'VALIDATION_ERROR', String(blank.status))
  const list = await call('GET', `/reels/${reelId}/comments`, { jar: AISHA })
  check('E3 the author reads it, with its writer', list.body?.data?.items?.[0]?.author?.name === 'Omar' && list.body?.data?.items?.[0]?.mine === false)
  const steal = await call('DELETE', `/reels/${reelId}/comments/${c1.body?.data?.comment?.id}`, { jar: AISHA })
  check('E4 nobody deletes another person\'s comment', steal.status === 404)
  const own = await call('DELETE', `/reels/${reelId}/comments/${c1.body?.data?.comment?.id}`, { jar: OMAR })
  check('E5 the writer deletes their own; the count falls', own.status === 200 && own.body?.data?.commentCount === 0)

  /* ═══ F ═══ */
  section('F. Reports')
  await call('POST', `/reels/${reelId}/report`, { jar: OMAR, body: { reason: 'spam' } })
  await call('POST', `/reels/${reelId}/report`, { jar: OMAR, body: { reason: 'spam again' } })
  check('F1 a report counts once per person', (await ReelModel.findById(reelId).lean())?.reportCount === 1)
  const self = await call('POST', `/reels/${reelId}/report`, { jar: AISHA, body: {} })
  check('F2 you cannot report your own reel', self.status === 404)

  /* ═══ G ═══ */
  section('G. Reject, delete')
  const movId = String(mov.body?.data?.reel?.id)
  const rej = await call('POST', `/admin/reels/${movId}/reject`, { jar: ADMIN, body: { reason: 'Too blurry' } })
  check('G1 a reel is rejected with a reason', rej.status === 200 && rej.body?.data?.status === 'rejected')
  const mine2 = await call('GET', '/reels/mine', { jar: AISHA })
  check('G2 its author sees the reason', (mine2.body?.data?.items ?? []).some((r: any) => r.id === movId && r.rejectReason === 'Too blurry'))
  const notYours = await call('DELETE', `/reels/${reelId}`, { jar: OMAR })
  check('G3 nobody deletes another person\'s reel', notYours.status === 404)
  const key = (await ReelModel.findById(reelId).lean())!.videoKey
  const del = await call('DELETE', `/reels/${reelId}`, { jar: AISHA })
  await new Promise(r => setTimeout(r, 100))
  const feed2 = await call('GET', '/reels/feed', { jar: OMAR })
  check('G4 the author deletes their own; it leaves the feed', del.status === 200 && (feed2.body?.data?.items ?? []).length === 0)
  check('G5 and its file is gone', !(await fs.stat(path.join(process.cwd(), 'uploads', key)).then(() => true, () => false)))
} catch (err) {
  check('suite ran to the end', false, (err as Error).stack ?? String(err))
} finally {
  for (const k of written) await fs.unlink(path.join(process.cwd(), 'uploads', k)).catch(() => {})
  await mongoose.connection.db!.dropDatabase().catch(() => {})
  server.close()
  await mongoose.disconnect()
  console.log(lines.join('\n'))
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
