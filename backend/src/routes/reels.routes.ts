import { Router, type NextFunction, type Request, type Response } from 'express'
import multer, { type FileFilterCallback } from 'multer'
import { Types } from 'mongoose'
import { z } from 'zod'
import {
  authenticate, authenticateAdmin, requireAnyAdmin, requireEnrollmentApproval,
} from '@/middleware/auth.middleware.ts'
import { reelActionRateLimit } from '@/middleware/rateLimit.middleware.ts'
import { validate } from '@/middleware/validate.middleware.ts'
import {
  NotificationModel, ReelCommentModel, ReelLikeModel, ReelModel, ReelReportModel, UserModel,
  type IReel,
} from '@/models/schema.ts'
import { deleteFromR2, generatePresignedGetUrl, isR2Configured, makeKey, uploadFile } from '@/services/r2.service.ts'
import { env } from '@/config/env.ts'
import { sendError, sendSuccess } from '@/utils/response.ts'
import { logger } from '@/utils/logger.ts'

/* ─────────────────────────────────────────────────────────────
   Reels — short videos students post to their academy.

   Student (/reels, client session):
     GET    /feed?before=<id>        approved reels of my academy, newest first
     GET    /mine                    my reels, any status
     POST   /                        multipart: video (MP4/MOV ≤ 50 MB) + caption
     DELETE /:id                     my own reel
     POST   /:id/like · DELETE /:id/like
     GET    /:id/comments?before=    newest first
     POST   /:id/comments · DELETE /:id/comments/:commentId (mine)
     POST   /:id/report

   Admin (/admin/reels, admin session), within the admin's academy (a super
   admin sees every academy):
     GET    /?status=pending|approved|rejected|removed
     POST   /:id/approve · /:id/reject {reason} · /:id/remove {reason}

   A reel is visible to a student when it is theirs, or approved and of their
   academy. Anything else answers 404, so ids reveal nothing.
───────────────────────────────────────────────────────────── */

const MAX_BYTES  = 50 * 1024 * 1024
const DAILY_POSTS = 5
const PAGE = 10
const VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime'])

const reelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 5, fieldNameSize: 100, parts: 8 },
  fileFilter: (_req: Request, file, cb: FileFilterCallback) => {
    if (VIDEO_TYPES.has(file.mimetype)) cb(null, true)
    else cb(new Error('Only MP4 or MOV videos are allowed'))
  },
})

/** MP4 and MOV both open with an ISO-BMFF box: bytes 4–7 read "ftyp". */
function looksLikeVideo(buf: Buffer): boolean {
  return buf.length > 12 && buf.subarray(4, 8).toString('latin1') === 'ftyp'
}

const isId = (v: unknown): v is string => typeof v === 'string' && Types.ObjectId.isValid(v)
const oid = (v: string) => new Types.ObjectId(v)

/** A playable address for a stored reel: signed for R2, plain for local disk. */
async function videoUrl(key: string): Promise<string> {
  if (isR2Configured()) return generatePresignedGetUrl(key, env.R2_VIDEO_URL_TTL)
  return `${env.BACKEND_PUBLIC_URL.replace(/\/+$/, '')}/uploads/${key}`
}

type Author = { id: string; name: string; avatarUrl?: string }
async function authorsOf(ids: Types.ObjectId[]): Promise<Map<string, Author>> {
  const users = await UserModel.find({ _id: { $in: ids } }).select('name firstName lastName avatar avatarUrl').lean()
  return new Map(users.map(u => {
    const x = u as unknown as { _id: Types.ObjectId; name?: string; firstName?: string; lastName?: string; avatar?: string; avatarUrl?: string }
    const name = x.name || [x.firstName, x.lastName].filter(Boolean).join(' ') || 'Student'
    return [String(x._id), { id: String(x._id), name, avatarUrl: x.avatarUrl ?? x.avatar }]
  }))
}

/** The reels as the app shows them: author, counts, my like, a playable URL. */
async function present(reels: IReel[], viewer: string | null) {
  const authors = await authorsOf(reels.map(r => r.authorId))
  const liked = viewer
    ? new Set((await ReelLikeModel.find({ userId: oid(viewer), reelId: { $in: reels.map(r => r._id) } }).select('reelId').lean())
        .map(l => String(l.reelId)))
    : new Set<string>()
  return Promise.all(reels.map(async r => ({
    id:           String(r._id),
    caption:      r.caption,
    status:       r.status,
    rejectReason: r.status === 'rejected' ? r.rejectReason ?? '' : undefined,
    videoUrl:     await videoUrl(r.videoKey),
    likeCount:    r.likeCount,
    commentCount: r.commentCount,
    reportCount:  r.reportCount,
    likedByMe:    liked.has(String(r._id)),
    mine:         viewer ? String(r.authorId) === viewer : false,
    author:       authors.get(String(r.authorId)) ?? { id: String(r.authorId), name: 'Student' },
    createdAt:    r.createdAt,
  })))
}

/** The reel a student may see, or null (→ 404). */
async function visibleReel(req: Request): Promise<IReel | null> {
  const id = req.params['id']
  if (!isId(id)) return null
  const reel = await ReelModel.findById(id)
  if (!reel) return null
  const me = req.user!.id
  if (String(reel.authorId) === me && reel.status !== 'removed') return reel
  if (reel.status !== 'approved') return null
  const org = req.user!.organizationId
  if (String(reel.organizationId ?? '') !== String(org ?? '')) return null
  return reel
}

const notFound = (res: Response) => sendError(res, 'NOT_FOUND', 'Reel not found', 404)
/* An awaited handler's error goes to Express's error handler. */
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next) }

/* ═══ Student ═══════════════════════════════════════════════ */

const router = Router()
router.use(authenticate)

router.get('/feed', wrap(async (req, res) => {
  const before = req.query['before']
  const org = req.user!.organizationId
  const filter: Record<string, unknown> = {
    status: 'approved',
    organizationId: org && Types.ObjectId.isValid(org) ? oid(org) : { $exists: false },
  }
  if (isId(before)) filter['_id'] = { $lt: oid(before) }
  const reels = await ReelModel.find(filter).sort({ _id: -1 }).limit(PAGE + 1)
  const more = reels.length > PAGE
  const items = await present(reels.slice(0, PAGE), req.user!.id)
  sendSuccess(res, { items, next: more ? items[items.length - 1]!.id : null })
}))

router.get('/mine', wrap(async (req, res) => {
  const reels = await ReelModel.find({ authorId: oid(req.user!.id), status: { $ne: 'removed' } }).sort({ _id: -1 }).limit(50)
  sendSuccess(res, { items: await present(reels, req.user!.id) })
}))

router.post('/', requireEnrollmentApproval, (req: Request, res: Response, next: NextFunction) => {
  reelUpload.single('video')(req, res, err => {
    if (!err) { next(); return }
    const tooBig = (err as { code?: string }).code === 'LIMIT_FILE_SIZE'
    sendError(res, tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR', tooBig ? 'Videos can be up to 50 MB.' : (err as Error).message, 400)
  })
}, wrap(async (req, res) => {
  const file = req.file
  if (!file) return sendError(res, 'NO_FILE', 'Choose a video to post.', 400)
  if (!looksLikeVideo(file.buffer)) return sendError(res, 'INVALID_TYPE', 'That file is not an MP4 or MOV video.', 400)
  const caption = z.string().max(300).catch('').parse(String(req.body?.caption ?? '').trim())

  const me = oid(req.user!.id)
  const today = await ReelModel.countDocuments({ authorId: me, createdAt: { $gte: new Date(Date.now() - 86_400_000) } })
  if (today >= DAILY_POSTS) return sendError(res, 'DAILY_LIMIT', `You can post up to ${DAILY_POSTS} reels a day.`, 429)

  const ext = file.mimetype === 'video/quicktime' ? '.mov' : '.mp4'
  const key = makeKey(`reel${ext}`, 'reels')
  await uploadFile(file.buffer, key, file.mimetype)
  const org = req.user!.organizationId
  const reel = await ReelModel.create({
    authorId: me,
    ...(org && Types.ObjectId.isValid(org) ? { organizationId: oid(org) } : {}),
    videoKey: key, contentType: file.mimetype, sizeBytes: file.size, caption,
  })
  const [item] = await present([reel], req.user!.id)
  sendSuccess(res, { reel: item }, 'Sent for approval', 201)
}))

router.delete('/:id', wrap(async (req, res) => {
  const reel = await visibleReel(req)
  if (!reel || String(reel.authorId) !== req.user!.id) return notFound(res)
  reel.status = 'removed'
  await reel.save()
  void removeFile(reel.videoKey)
  sendSuccess(res, { removed: true })
}))

router.post('/:id/like', reelActionRateLimit, wrap(async (req, res) => {
  const reel = await visibleReel(req)
  if (!reel) return notFound(res)
  const r = await ReelLikeModel.updateOne(
    { reelId: reel._id, userId: oid(req.user!.id) },
    { $setOnInsert: { reelId: reel._id, userId: oid(req.user!.id) } },
    { upsert: true },
  ).catch(e => { if ((e as { code?: number }).code === 11000) return { upsertedCount: 0 }; throw e })
  const fresh = r.upsertedCount
    ? await ReelModel.findByIdAndUpdate(reel._id, { $inc: { likeCount: 1 } }, { new: true })
    : reel
  sendSuccess(res, { liked: true, likeCount: fresh?.likeCount ?? reel.likeCount })
}))

router.delete('/:id/like', reelActionRateLimit, wrap(async (req, res) => {
  const reel = await visibleReel(req)
  if (!reel) return notFound(res)
  const r = await ReelLikeModel.deleteOne({ reelId: reel._id, userId: oid(req.user!.id) })
  const fresh = r.deletedCount
    ? await ReelModel.findOneAndUpdate({ _id: reel._id, likeCount: { $gt: 0 } }, { $inc: { likeCount: -1 } }, { new: true })
    : reel
  sendSuccess(res, { liked: false, likeCount: fresh?.likeCount ?? 0 })
}))

router.get('/:id/comments', wrap(async (req, res) => {
  const reel = await visibleReel(req)
  if (!reel) return notFound(res)
  const before = req.query['before']
  const filter: Record<string, unknown> = { reelId: reel._id }
  if (isId(before)) filter['_id'] = { $lt: oid(before) }
  const rows = await ReelCommentModel.find(filter).sort({ _id: -1 }).limit(30 + 1).lean()
  const more = rows.length > 30
  const page = rows.slice(0, 30)
  const authors = await authorsOf(page.map(c => c.userId))
  const me = req.user!.id
  sendSuccess(res, {
    items: page.map(c => ({
      id: String(c._id), body: c.body, createdAt: c.createdAt, mine: String(c.userId) === me,
      author: authors.get(String(c.userId)) ?? { id: String(c.userId), name: 'Student' },
    })),
    next: more ? String(page[page.length - 1]!._id) : null,
  })
}))

const commentSchema = z.object({ body: z.string().trim().min(1, 'Write something first.').max(500) })
router.post('/:id/comments', reelActionRateLimit, requireEnrollmentApproval, validate(commentSchema), wrap(async (req, res) => {
  const reel = await visibleReel(req)
  if (!reel || reel.status !== 'approved') return notFound(res)
  const c = await ReelCommentModel.create({ reelId: reel._id, userId: oid(req.user!.id), body: req.body.body })
  const fresh = await ReelModel.findByIdAndUpdate(reel._id, { $inc: { commentCount: 1 } }, { new: true })
  const authors = await authorsOf([c.userId])
  sendSuccess(res, {
    comment: { id: String(c._id), body: c.body, createdAt: c.createdAt, mine: true, author: authors.get(String(c.userId)) },
    commentCount: fresh?.commentCount ?? reel.commentCount + 1,
  }, undefined, 201)
}))

router.delete('/:id/comments/:commentId', reelActionRateLimit, wrap(async (req, res) => {
  const reel = await visibleReel(req)
  const cid = req.params['commentId']
  if (!reel || !isId(cid)) return notFound(res)
  const r = await ReelCommentModel.deleteOne({ _id: oid(cid), reelId: reel._id, userId: oid(req.user!.id) })
  if (!r.deletedCount) return sendError(res, 'NOT_FOUND', 'Comment not found', 404)
  const fresh = await ReelModel.findOneAndUpdate({ _id: reel._id, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } }, { new: true })
  sendSuccess(res, { removed: true, commentCount: fresh?.commentCount ?? 0 })
}))

const reportSchema = z.object({ reason: z.string().trim().max(300).optional().default('') })
router.post('/:id/report', reelActionRateLimit, validate(reportSchema), wrap(async (req, res) => {
  const reel = await visibleReel(req)
  if (!reel || reel.status !== 'approved' || String(reel.authorId) === req.user!.id) return notFound(res)
  const r = await ReelReportModel.updateOne(
    { reelId: reel._id, userId: oid(req.user!.id) },
    { $setOnInsert: { reelId: reel._id, userId: oid(req.user!.id), reason: req.body.reason } },
    { upsert: true },
  ).catch(e => { if ((e as { code?: number }).code === 11000) return { upsertedCount: 0 }; throw e })
  if (r.upsertedCount) await ReelModel.updateOne({ _id: reel._id }, { $inc: { reportCount: 1 } })
  sendSuccess(res, { reported: true })
}))

async function removeFile(key: string): Promise<void> {
  try {
    if (isR2Configured()) await deleteFromR2(key)
    else {
      const { unlink } = await import('node:fs/promises')
      const path = await import('node:path')
      await unlink(path.join(process.cwd(), 'uploads', key))
    }
  } catch (err) {
    logger.warn({ err, key }, 'reel file not removed')
  }
}

export default router

/* ═══ Admin ═════════════════════════════════════════════════ */

export const reelAdminRoutes = Router()
reelAdminRoutes.use(authenticateAdmin, requireAnyAdmin)

/** The admin's academy, or none for a super admin (every academy). */
function adminScope(req: Request): Record<string, unknown> {
  const org = req.user!.organizationId
  return req.user!.role !== 'super_admin' && org && Types.ObjectId.isValid(org) ? { organizationId: oid(org) } : {}
}

reelAdminRoutes.get('/', wrap(async (req, res) => {
  const status = z.enum(['pending', 'approved', 'rejected', 'removed']).catch('pending').parse(req.query['status'])
  const reels = await ReelModel.find({ ...adminScope(req), status }).sort({ reportCount: -1, _id: status === 'pending' ? 1 : -1 }).limit(100)
  const counts = await ReelModel.aggregate<{ _id: string; n: number }>([
    { $match: adminScope(req) }, { $group: { _id: '$status', n: { $sum: 1 } } },
  ])
  sendSuccess(res, {
    items: await present(reels, null),
    counts: Object.fromEntries(counts.map(c => [c._id, c.n])),
  })
}))

async function review(req: Request, res: Response, to: 'approved' | 'rejected' | 'removed') {
  const id = req.params['id']
  if (!isId(id)) return notFound(res)
  const reel = await ReelModel.findOne({ _id: oid(id), ...adminScope(req) })
  if (!reel || reel.status === 'removed') return notFound(res)
  const reason = z.string().trim().max(300).catch('').parse(req.body?.reason ?? '')
  reel.status = to
  reel.reviewedBy = oid(req.user!.id)
  reel.reviewedAt = new Date()
  reel.rejectReason = to === 'approved' ? undefined : reason || undefined
  await reel.save()
  if (to === 'removed') void removeFile(reel.videoKey)
  await NotificationModel.create({
    userId: reel.authorId, kind: 'system',
    title: to === 'approved' ? 'Your reel is live' : to === 'rejected' ? 'Your reel was not approved' : 'Your reel was removed',
    ...(to !== 'approved' && reason ? { body: reason } : {}),
    link: '/reels',
  }).catch(err => logger.warn({ err }, 'reel review notification not sent'))
  sendSuccess(res, { id: String(reel._id), status: reel.status })
}

reelAdminRoutes.post('/:id/approve', wrap((req, res) => review(req, res, 'approved')))
reelAdminRoutes.post('/:id/reject', wrap((req, res) => review(req, res, 'rejected')))
reelAdminRoutes.post('/:id/remove', wrap((req, res) => review(req, res, 'removed')))
