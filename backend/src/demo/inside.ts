import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { accessSync, constants, mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { connect, createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Request, Response } from 'express'
import { jwtVerify } from 'jose'
import { isDemoChild, PARTNERS, proofOf } from './child.ts'
import { plainPath } from './session.ts'

/*
 * The demo inside this server (the user, 2026-12-23: "Use the real apps with demo data, as super admin … but demo
 * data only"). A Demo person in Root opens the LMS and gets the real admin app, signed in as Super Admin, on made-up
 * data. Same address, same website, nothing to set up.
 *
 * How: a second copy of this server, started here the first time a demo person opens it and stopped when nobody has
 * used it for a while. It listens on this machine alone, on a MongoDB of its own that is filled with invented people
 * at each start and thrown away with it. It is given only what demoEnv builds — no live database, no key, no other
 * system's address — and cannot connect to anything outside this machine (demo/child.ts). Everything under
 * /api/v1/in-demo is handed to it whole; nothing else ever is.
 *
 * One demo for all the server's processes (ecosystem.config.js may run several behind nginx, which hands them requests
 * in turn): the demo lives on one agreed port, whichever process asks first starts it, and the port itself decides
 * between two that ask together. Before anything is sent there, it proves it is ours. When the process that started it
 * goes, the demo goes, and the next request starts it from another.
 *
 * Who gets in: a pass Root's demo signs for one opening, with a key made from the secret Root and this server already
 * share. The live sign-in does not take that pass, and the demo does not take a live sign-in.
 *
 * DEMO_INSIDE=off switches it off. DEMO_INSIDE_PORT moves it, should something else on the machine use its port.
 */
type Env = Record<string, string | undefined>

export const DEMO_PREFIX = '/api/v1/in-demo'
const MONGO_VERSION = '8.0.4'
/** How long one request waits for the demo to start before the page is told to ask again: under the website's 15 s. */
const HOLD_MS = 11_000

const derive = (secret: string, what: string) => createHmac('sha256', secret).update(what).digest('hex')
const sharedSecret = (e: Env): string => (e['ROOT_ERP_SECRET'] ?? '').trim()
/** Root's demo makes the same key from its copy of the secret (root-sales-crm, lib/demoApps.ts). */
export const launchKey = (e: Env = process.env): string => derive(sharedSecret(e), 'root demo launch')
const accessKey = (e: Env) => derive(e['JWT_ACCESS_SECRET'] ?? '', 'demo inside: access')
const refreshKey = (e: Env) => derive(e['JWT_ACCESS_SECRET'] ?? '', 'demo inside: refresh')
const proofKey = (e: Env) => derive(e['JWT_ACCESS_SECRET'] ?? '', 'demo inside: proof')

export const demoAvailable = (e: Env = process.env): boolean =>
  !isDemoChild() && !!sharedSecret(e) && !!e['JWT_ACCESS_SECRET'] && (e['DEMO_INSIDE'] ?? '').trim().toLowerCase() !== 'off'
/** Below the ports a system hands out by itself, so a passing connection cannot be sitting on it. */
export const demoPort = (e: Env = process.env): number => Number(e['DEMO_INSIDE_PORT']) || 14719

/** Everything the demo's process is given, and nothing else is. */
export function demoEnv(port: number, dbPort: number, run: string, e: Env = process.env): Record<string, string> {
  // Nobody listens there: where a system's address has a default in the code, this stands in its place.
  const nowhere = 'http://127.0.0.1:9'
  const out: Record<string, string> = {
    DEMO_CHILD: 'on', DEMO_RUN: run, NODE_ENV: 'production', PORT: String(port),
    DATABASE_URL: `mongodb://127.0.0.1:${dbPort}/demo-lms`,
    JWT_ACCESS_SECRET: accessKey(e), JWT_REFRESH_SECRET: refreshKey(e), JWT_ACCESS_EXPIRES_IN: '2h', JWT_REFRESH_EXPIRES_IN: '12h',
    DEMO_LAUNCH_KEY: launchKey(e), DEMO_PROOF_KEY: proofKey(e),
    CLIENT_URL: e['CLIENT_URL'] || 'http://localhost:3000', ADMIN_URL: e['ADMIN_URL'] || 'http://localhost:3001',
    BACKEND_PUBLIC_URL: `${(e['BACKEND_PUBLIC_URL'] || 'http://localhost:4000').replace(/\/+$/, '')}${DEMO_PREFIX}`,
    ENABLE_CRON: 'false', LEGACY_COOKIE_DOMAIN: '', BCRYPT_ROUNDS: '10', LOG_LEVEL: 'warn',
    // Answered inside the demo with made-up data (demo/partners.ts): the HRMS, Root and the CS Portal pages.
    HRMS_API_URL: PARTNERS, HRMS_CLIENT_ID: 'demo', HRMS_INTEGRATION_SECRET: 'demo', HRMS_ORG_ID: 'demo',
    ROOT_ERP_API_URL: PARTNERS, ROOT_ERP_SECRET: 'demo', COMMISSION_API_URL: PARTNERS, COMMISSION_S2S_SECRET: 'demo',
    OLLAMA_BASE_URL: nowhere, TAMARA_BASE_URL: nowhere, ABZER_BASE_URL: nowhere, WHATSAPP_API_BASE_URL: nowhere, EXPO_PUSH_URL: nowhere,
    HTTP_PROXY: nowhere, HTTPS_PROXY: nowhere, http_proxy: nowhere, https_proxy: nowhere, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost',
  }
  // Every visitor comes from the same few addresses, and nothing here needs guarding from guessing.
  for (const k of ['AUTH', 'API', 'REFRESH', 'CHECKOUT', 'SIGNUP_UPLOAD', 'SEARCH', 'IMPERSONATION']) out[`RATE_LIMIT_${k}_MAX`] = '1000000'
  for (const k of ['PATH', 'HOME', 'TMPDIR']) if (e[k]) out[k] = e[k]!
  return out
}

// ─── Its database ─────────────────────────────────────────────────────────────

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = createServer(); s.once('error', reject)
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => resolve(p)) })
})
const wait = (ms: number) => new Promise<void>(r => { setTimeout(r, ms).unref() })
const answers = (port: number) => new Promise<boolean>(resolve => {
  const s = connect({ host: '127.0.0.1', port, timeout: 1000 })
  s.once('connect', () => { s.destroy(); resolve(true) })
  for (const ev of ['error', 'timeout']) s.once(ev, () => { s.destroy(); resolve(false) })
})

/** The machine's own mongod, else MongoDB's, fetched once and kept in ~/.cache/mongodb-binaries. */
async function mongod(): Promise<string> {
  for (const folder of (process.env['PATH'] ?? '').split(delimiter).filter(Boolean)) {
    try { accessSync(join(folder, 'mongod'), constants.X_OK); return join(folder, 'mongod') } catch { /* not there */ }
  }
  const { MongoBinary } = await import('mongodb-memory-server-core')
  return MongoBinary.getPath({ version: MONGO_VERSION, downloadDir: join(homedir(), '.cache', 'mongodb-binaries') })
}

/*
 * mongod runs under a small shell that stops it when the line to this server closes — however this server ends,
 * killed outright included — clears its folder away, and ends when the program does.
 */
const KEEPER = 'exec 3<&0; "$@" </dev/null 3<&- & p=$!; (cat <&3 >/dev/null; kill "$p" 2>/dev/null) & wait "$p"; rm -rf "$DEMO_DB_DIR"'

async function startDatabase(port: number): Promise<{ ended: Promise<void>; stop: () => void }> {
  const program = await mongod(), dir = mkdtempSync(join(tmpdir(), 'demo-db-'))
  const keeper = spawn('/bin/sh', ['-c', KEEPER, 'sh', program, '--dbpath', dir, '--port', String(port), '--bind_ip', '127.0.0.1', '--nounixsocket', '--wiredTigerCacheSizeGB', '0.25', '--setParameter', 'diagnosticDataCollectionEnabled=false', '--quiet'],
    { stdio: ['pipe', 'ignore', 'inherit'], env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', DEMO_DB_DIR: dir } })
  keeper.stdin!.on('error', () => undefined)
  let over = false
  const ended = new Promise<void>(r => {
    const done = () => { over = true; try { rmSync(dir, { recursive: true, force: true }) } catch { /* the system's own cleaning takes it */ } r() }
    keeper.once('exit', done); keeper.once('error', done)
  })
  const stop = () => { keeper.stdin!.end() }
  for (let i = 0; i < 120 && !over; i++) { if (await answers(port)) return { ended, stop }; await wait(250) }
  stop()
  throw new Error('its database program did not start')
}

// ─── Finding it, starting it ──────────────────────────────────────────────────

/** Who is on the demo's port: ours (and which one), nobody, or a program that is not ours — never sent anything. */
type Found = { run: string; ready: boolean } | 'nobody' | 'other'
async function look(): Promise<Found> {
  const nonce = randomBytes(16).toString('hex')
  try {
    const r = await fetch(`http://127.0.0.1:${demoPort()}/demo-proof?n=${nonce}`, { signal: AbortSignal.timeout(3000), redirect: 'error' })
    const a = await r.json() as { run?: unknown; ready?: unknown; proof?: unknown }
    if (typeof a.run === 'string' && a.proof === proofOf(proofKey(process.env), nonce, a.run, a.ready === true)) return { run: a.run, ready: a.ready === true }
    return 'other'
  } catch { return (await answers(demoPort())) ? 'other' : 'nobody' }
}
/** Proved ready within the last moment. */
let seenAt = 0
async function running(): Promise<boolean> {
  if (Date.now() - seenAt < 2000) return true
  const it = await look(), ok = typeof it === 'object' && it.ready
  seenAt = ok ? Date.now() : 0
  return ok
}

let entry = '', child: ChildProcess | null = null, starting: Promise<void> | null = null, failedAt = 0
/** Said once, by index.ts: the file this server was started from. */
export function demoEntry(file: string): void { entry = file }

/** Starts this process's own demo, and is done when it is ready — or when another process's turned out to have the port. */
async function startOurs(): Promise<void> {
  const run = randomBytes(8).toString('hex'), dbPort = await freePort()
  // An empty folder of its own and no .env read: the live settings cannot reach it that way either.
  const cwd = mkdtempSync(join(tmpdir(), 'demo-lms-'))
  const me = child = spawn(process.execPath, ['--no-env-file', entry], { cwd, env: demoEnv(demoPort(), dbPort, run), stdio: ['pipe', 'ignore', 'inherit'] })
  me.stdin!.on('error', () => undefined)
  let gone = false, taken = false, db: { ended: Promise<void>; stop: () => void } | null = null
  const over = (code?: number | null) => {
    if (gone) return
    gone = true; taken = code === 3; seenAt = 0
    if (child === me) child = null
    db?.stop(); try { rmSync(cwd, { recursive: true, force: true }) } catch { /* as above */ }
  }
  me.once('exit', over); me.once('error', () => over())
  try {
    for (let i = 0; i < 240 && !gone; i++) {
      const it = await look()
      if (typeof it === 'object' && it.run === run) {
        if (it.ready) { seenAt = Date.now(); console.log('Demo: started inside this server — made-up data only'); return }
        // The port is ours: now its database.
        if (!db) { db = await startDatabase(dbPort); void db.ended.then(() => me.kill()); if (gone) db.stop() }
      }
      await wait(150)
    }
    if (taken) return
    throw new Error('it did not start')
  } catch (err) { me.kill(); db?.stop(); throw err }
}

/** Running, or started now — one start however many ask, and a failed one is not tried again for half a minute. */
function ensure(): Promise<void> {
  if (starting) return starting
  if (Date.now() - failedAt < 30_000) return Promise.reject(new Error('it could not be started'))
  starting = (async () => {
    for (let i = 0; i < 1200; i++) {
      const it = await look()
      if (it === 'other') throw new Error(`port ${demoPort()} is used by another program (DEMO_INSIDE_PORT moves the demo)`)
      if (it === 'nobody') await startOurs()
      else if (it.ready) { seenAt = Date.now(); return }
      else await wait(250)
    }
    throw new Error('it did not start')
  })().catch((err: Error) => { failedAt = Date.now(); console.error(`Demo: ${err.message}`); throw err }).finally(() => { starting = null })
  return starting
}

process.once('exit', () => child?.kill())

// ─── The door ─────────────────────────────────────────────────────────────────

const signedBy = async (token: string | undefined, keys: string[]): Promise<boolean> => {
  if (!token) return false
  for (const k of keys) { try { await jwtVerify(token, new TextEncoder().encode(k), { algorithms: ['HS256'] }); return true } catch { /* not that one */ } }
  return false
}
/** The demo's own cookies; a live one never goes in, and nothing else ever comes out. */
const demoCookies = (header: string | undefined) => (header ?? '').split(/;\s*/).filter(c => /^lms_demo_[a-z]+=/.test(c))
/** A pass from Root's demo, or a sign-in the demo itself gave: only those may start it. */
async function known(req: Request, cookies: string[]): Promise<boolean> {
  return await signedBy(/^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1], [accessKey(process.env), launchKey()])
    || await signedBy(cookies.find(c => c.startsWith('lms_demo_rt='))?.slice(12), [refreshKey(process.env)])
}

/** What a page asks by itself while it sits open: it neither starts the demo nor keeps it going. */
const BACKGROUND = /^\/(notifications|chat\/(unread|conversations|staff)|public\/)/
/** Other systems' ways in: Root, the HRMS, the CS Portal, the sales CRM, the payment companies. None calls a demo. */
const NOT_HERE = /^\/(service|integrations|webhooks)(\/|$)/i
/** Headers with a meaning between the live website and the live server, or about this one connection. */
const STAYS = ['origin', 'connection', 'upgrade', 'x-lms-client-ip', 'x-lms-proxy-secret', 'x-demo-background', 'expect']

/**
 * Everything a demo person's app asks (/api/v1/in-demo/…): handed to the demo as it is, and its answer handed back.
 * Never answered 502, 503 or 504: nginx takes those for a dead server, asks the next one and rests this one
 * (nginx.lms.conf, proxy_next_upstream) — and no trouble of the demo's may touch the live site.
 */
export async function demoDoor(req: Request, res: Response): Promise<void> {
  const refuse = (status: number, code: string, message: string) => {
    if (res.headersSent) { res.destroy(); return }
    res.status(status).json({ success: false, error: { code, message } })
  }
  try {
    const path = `/${req.url.replace(/^\/+/, '')}`, plain = plainPath(path)
    if (!demoAvailable() || NOT_HERE.test(plain)) return refuse(404, 'NOT_FOUND', 'Route not found')
    const cookies = demoCookies(req.headers.cookie), mine = await known(req, cookies)
    const background = !mine || BACKGROUND.test(plain)
    if (!(await running())) {
      if (!mine) return refuse(401, 'DEMO_CLOSED', 'The demo has closed. Open it again from Root.')
      if (background) return refuse(409, 'DEMO_ASLEEP', 'The demo is asleep')
      try { await Promise.race([ensure(), wait(HOLD_MS)]) } catch { return refuse(424, 'DEMO_FAILED', 'The demo could not be started just now. Try again in a minute.') }
      if (!(await running())) return refuse(409, 'DEMO_STARTING', 'The demo is starting. Try again in a moment.')
    }
    const headers: Record<string, string | string[] | undefined> = { ...req.headers, host: `127.0.0.1:${demoPort()}`, 'x-forwarded-for': req.ip ?? '' }
    for (const h of STAYS) delete headers[h]
    if (cookies.length) headers['cookie'] = cookies.join('; '); else delete headers['cookie']
    if (background) headers['x-demo-background'] = '1'
    // What was uploaded in the demo lies outside /api/v1 there, as it does here.
    const to = req.method === 'GET' && /^\/uploads\//.test(plain) ? path : `/api/v1${path}`
    const up = httpRequest({ host: '127.0.0.1', port: demoPort(), method: req.method, path: to, headers, timeout: 45_000 }, r => {
      for (const [k, v] of Object.entries(r.headers)) {
        if (v === undefined || /^(access-control-|connection$|keep-alive$|transfer-encoding$)/.test(k)) continue
        if (k === 'set-cookie') { const own = [v].flat().filter(c => /^lms_demo_[a-z]+=/.test(c)); if (own.length) res.setHeader(k, own) } else res.setHeader(k, v)
      }
      const status = r.statusCode ?? 424
      res.status(status >= 502 && status <= 504 ? 424 : status); r.pipe(res); r.once('error', () => res.destroy())
    })
    up.once('timeout', () => up.destroy(new Error('timeout')))
    up.once('error', (err: Error & { code?: string }) => {
      seenAt = 0
      // It closed in between: nothing was done there, so the page may simply ask again.
      if (err.code === 'ECONNREFUSED' || /refused|unable to connect/i.test(err.message)) refuse(409, 'DEMO_STARTING', 'The demo is starting. Try again in a moment.')
      else refuse(424, 'DEMO_FAILED', 'The demo did not answer. Try again in a minute.')
    })
    res.once('close', () => { if (!res.writableFinished) up.destroy() })
    req.pipe(up)
  } catch { refuse(424, 'DEMO_FAILED', 'The demo did not answer. Try again in a minute.') }
}
