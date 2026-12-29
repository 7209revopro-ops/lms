import { createHmac } from 'node:crypto'
import { rmSync } from 'node:fs'
import http, { type RequestListener } from 'node:http'
import http2 from 'node:http2'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'

/*
 * The demo's own copy of this server (2026-12-23, demo/inside.ts): loaded before any setting is read. In the live
 * server it does nothing. In the demo's process it refuses to go on with a database that is not the demo's own, and
 * refuses every connection that would leave this machine — so nothing a visitor presses can send an email or a
 * message, take a payment, open a meeting or reach another system, whatever the code behind the button does.
 */
export const isDemoChild = (): boolean => process.env['DEMO_CHILD'] === 'on'

const refused = (to: string) => Object.assign(new Error(`The demo reaches no other system (${to})`), { code: 'ECONNREFUSED' })

/** Its own database is the one place it may connect to: not even this machine's other servers. */
const dbPort = /^mongodb:\/\/127\.0\.0\.1:(\d+)\//.exec(process.env['DATABASE_URL'] ?? '')?.[1] ?? ''
const mayReach = (host: string, port: string) => !!dbPort && host === '127.0.0.1' && port === dbPort

/** The other Delta systems some pages read from: made-up answers from inside this process (demo/partners.ts). */
export const PARTNERS = 'http://partners.demo.invalid'
let partners: ((url: URL, init?: RequestInit) => Promise<Response>) | null = null
export const answerForPartners = (fn: typeof partners): void => { partners = fn }

/** Where a node http/https/net/tls call is going, from any of the shapes its arguments take. */
function goingTo(args: unknown[]): { host: string; port: string } {
  let host = '', port = ''
  const url = (u: URL) => { host = u.hostname; port = u.port }
  for (const a of args.flat()) {
    if (a instanceof URL) url(a)
    else if (typeof a === 'number') port ||= String(a)
    else if (typeof a === 'string') { if (/^[a-z]+:\/\//i.test(a)) { try { url(new URL(a)) } catch { host = '?' } } else if (/^\d+$/.test(a)) port ||= a; else host ||= a }
    else if (a && typeof a === 'object') {
      const o = a as { hostname?: unknown; host?: unknown; port?: unknown }
      if (typeof o.host === 'string' && o.host) host = o.host
      if (typeof o.hostname === 'string' && o.hostname) host = o.hostname
      if (o.port !== undefined && o.port !== null) port = String(o.port)
    }
  }
  return { host, port }
}

function closeTheWayOut(): void {
  const check = (to: { host: string; port: string }) => { if (!mayReach(to.host, to.port)) throw refused(to.host || '?') }
  globalThis.fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const to = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      let url: URL
      try { url = new URL(to) } catch { throw refused('?') }
      if (partners && url.origin === PARTNERS) return partners(url, init)
      throw refused(url.hostname)
    },
    { preconnect: () => undefined },
  ) as typeof fetch

  const guard = (owner: object, names: string[]) => {
    for (const name of names) {
      const o = owner as Record<string, (...a: unknown[]) => unknown>, real = o[name]!
      o[name] = function (this: unknown, ...args: unknown[]) { check(goingTo(args)); return real.apply(this, args) }
    }
  }
  guard(http, ['request', 'get']); guard(https, ['request', 'get']); guard(http2, ['connect'])
  guard(net, ['connect', 'createConnection']); guard(net.Socket.prototype, ['connect']); guard(tls, ['connect'])
  globalThis.WebSocket = new Proxy(globalThis.WebSocket, { construct(_t, args) { let h = '?'; try { h = new URL(String(args[0])).hostname } catch { /* not an address */ } throw refused(h) } })
}

/*
 * Its one door, on this machine alone. Taken before anything else loads, because the port is also the claim: of all
 * the live server's processes, the one whose demo gets it has THE demo and the others use that one (inside.ts). Until
 * the made-up data is in, it answers one question only: whether it is our demo, by a key an unrelated program lacks.
 */
let app: RequestListener | null = null, lastUsed = Date.now(), builtAt = Date.now()
const IDLE_MS = 30 * 60_000, QUIET_MS = 5 * 60_000, OLD_MS = 12 * 3_600_000
export const proofOf = (key: string, nonce: string, run: string, ready: boolean): string =>
  createHmac('sha256', key).update(`${nonce}|${run}|${ready}`).digest('hex')

function openTheDoor(): void {
  const run = process.env['DEMO_RUN'] ?? '', key = process.env['DEMO_PROOF_KEY'] ?? ''
  const server = http.createServer((req, res) => {
    const asked = /^\/demo-proof\?n=([a-f0-9]{32})$/.exec(req.url ?? '')
    if (asked) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ run, ready: !!app, proof: proofOf(key, asked[1]!, run, !!app) })); return }
    if (!app) { res.statusCode = 409; res.end(); return }
    if (!req.headers['x-demo-background']) lastUsed = Date.now()
    delete req.headers['x-demo-background']
    app(req, res)
  })
  // Taken by another process's demo: that one is the demo.
  server.once('error', () => process.exit(3))
  server.listen(Number(process.env['PORT']), '127.0.0.1')
  setInterval(() => {
    const idle = Date.now() - lastUsed
    // Nobody there; or yesterday's data and a quiet moment — the next visit gets today's.
    if (app && (idle > IDLE_MS || (idle > QUIET_MS && Date.now() - builtAt > OLD_MS))) process.exit(0)
  }, 30_000)
}
/** The made-up data is in: from here on the door answers with the app. */
export function demoReady(handler: RequestListener): void { app = handler; lastUsed = builtAt = Date.now() }

if (isDemoChild()) {
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/demo-lms$/.test(process.env['DATABASE_URL'] ?? '')) {
    console.error("Demo: not started — its database is not the demo's own")
    process.exit(1)
  }
  closeTheWayOut()
  // Started by a live server process and gone with it, however that ends: the line between them closes.
  process.stdin.resume()
  for (const ev of ['end', 'close', 'error']) process.stdin.once(ev, () => process.exit(0))
  // Its folder holds what visitors uploaded: that goes with it, also when nobody is left to clear up after it.
  const folder = process.cwd()
  if (/\/demo-lms-[^/]+$/.test(folder)) process.once('exit', () => { try { rmSync(folder, { recursive: true, force: true }) } catch { /* the system's own cleaning takes it */ } })
  process.once('SIGTERM', () => process.exit(0))
  if (process.env['DEMO_RUN']) openTheDoor()
}
