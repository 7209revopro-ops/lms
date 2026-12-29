import type { NextFunction, Request, Response } from 'express'
import { jwtVerify } from 'jose'
import { RoleModel, UserModel } from '@/models/schema.ts'
import type { TokenPair } from '@/types/index.ts'
import { generateTokenPair, verifyRefreshToken } from '@/utils/jwt.ts'
import { sendError } from '@/utils/response.ts'
import { DEMO_ADMIN } from './people.ts'

/*
 * Signing in to the demo (demo/inside.ts) — used in the demo's own process only. Every visitor is the same made-up
 * Super Admin: they may add, change and delete as one, and it is all thrown away when the demo closes. What they may
 * not do is lock the next visitor out: that account, its password and the Super Admin role stay as they are.
 */
const spent = new Map<string, number>()

/** That account and its role exactly as seeded, whatever a visitor found a way to do to them. */
let asSeeded: { user: Record<string, unknown>; role: Record<string, unknown> } | null = null
export function keepAsSeeded(user: Record<string, unknown>, role: Record<string, unknown>): void { asSeeded = { user, role } }

async function session(): Promise<{ user: { id: string; email: string; name: string; role: 'super_admin' }; tokens: TokenPair } | null> {
  if (!asSeeded) return null
  await RoleModel.collection.replaceOne({ _id: asSeeded.role['_id'] as never }, asSeeded.role, { upsert: true })
  await UserModel.collection.replaceOne({ _id: asSeeded.user['_id'] as never }, { ...asSeeded.user, lastLoginAt: new Date() }, { upsert: true })
  const user = { id: DEMO_ADMIN.id, email: DEMO_ADMIN.email, name: DEMO_ADMIN.name, role: 'super_admin' as const }
  return { user, tokens: await generateTokenPair(user, 'admin') }
}

/** Root's pass for one opening → a session as the demo's Super Admin; null when the pass is not good. */
export async function demoSignIn(pass: string) {
  let jti = ''
  try {
    const key = new TextEncoder().encode(process.env['DEMO_LAUNCH_KEY'] || 'none')
    jti = (await jwtVerify(pass, key, { algorithms: ['HS256'], audience: 'portal-demo' })).payload.jti ?? ''
  } catch { return null }
  for (const [k, at] of spent) if (Date.now() - at > 600_000) spent.delete(k)
  if (!jti || spent.has(jti)) return null
  spent.set(jti, Date.now())
  return session()
}

/**
 * A refresh: the token itself is the proof. The live one keeps each refresh token in the database and swaps it at every
 * use; here everybody shares one account and the database is new at every start, so neither would hold.
 */
export async function demoRefresh(raw: string): Promise<TokenPair | null> {
  try { if ((await verifyRefreshToken(raw, 'admin')).sub !== DEMO_ADMIN.id) return null } catch { return null }
  return (await session())?.tokens ?? null
}

/** An address as the routes read it: without its question, %-codes undone, doubled slashes made one. */
export function plainPath(path: string): string {
  let p = path.split('?')[0]!
  try { p = decodeURIComponent(p) } catch { /* the routes refuse it too */ }
  return p.replace(/\/{2,}/g, '/')
}

/** Anything named after that account or that role; and every other way to a password or a sign-in. */
const KEPT = new RegExp(`/(${DEMO_ADMIN.id}|${DEMO_ADMIN.roleId})(/|$)|^/api/v1/(auth/|admin/auth/(login|forgot-password|reset-password))`, 'i')

export function demoGuard(req: Request, res: Response, next: NextFunction): void {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && KEPT.test(plainPath(req.path))) {
    sendError(res, 'DEMO', "The demo's own account stays as it is, so the next visitor can sign in. Everything else can be changed.", 403)
    return
  }
  next()
}
