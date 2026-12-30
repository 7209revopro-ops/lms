import { teaches } from '@/utils/teaching.ts'
import { Router } from 'express'
import { recheckTetraCs, recheckTetraCsLater, TetraCsUnavailableError } from '@/services/tetraCsRecheck.service.ts'
import { resolveClassEntitlement } from '@/services/classEntitlement.service.ts'
/* Type-only, and aliased: every handler below binds its own `Types` value
   via `await import('mongoose')`, which would shadow the namespace. */
import type { Types as MongoTypes } from 'mongoose'
import * as documentRefs from '@/utils/documentRef.ts'
import { z } from 'zod'
import { AdminController } from '@/controllers/admin.controller.ts'
import { AuthController } from '@/controllers/auth.controller.ts'
import { LiveClassController } from '@/controllers/liveClass.controller.ts'
import { RolesController } from '@/controllers/roles.controller.ts'
import { authenticateAdmin, requireRole, requireAdmin, requireAnyAdmin, requireInstructor, requireCourseAuthor, injectCategoryScope, requirePermission, requirePagePermission } from '@/middleware/auth.middleware.ts'
import { issueClassHandoff } from '@/controllers/classHandoff.controller.ts'
import { validate } from '@/middleware/validate.middleware.ts'
import { env } from '@/config/env.ts'
import { authRateLimit, impersonationRateLimit } from '@/middleware/rateLimit.middleware.ts'
import { QuizService } from '@/services/quiz.service.ts'
import { AdminExamService } from '@/services/admin-exam.service.ts'
import { AssignmentService } from '@/services/assignment.service.ts'
import { SectionService } from '@/services/section.service.ts'
import { OrderService } from '@/services/order.service.ts'
import { CouponService } from '@/services/coupon.service.ts'
import { ClassImportService } from '@/services/classImport.service.ts'
import { AnnouncementService } from '@/services/announcement.service.ts'
import {
  requireSameOrgUser, requireImpersonableStudent, requireBorrowedInstructorUnchanged,
  callerMayAccess, instructorOwnsSession, callerOrgForRead,
  servedClassFilter, classServesOrg, andFilter,
} from '@/utils/tenancy.ts'
import {
  callerDepartment, isDepartmentScoped, mayAccessDepartment, mayAccessLiveClass,
  courseIdClause, departmentCourseIds, studentReachClause, mayAccessStudent, liveClassClause,
  requireDepartmentApplicant, requireDepartmentBooking, requireDepartmentLiveClass, requireDepartmentMember,
} from '@/utils/departmentScope.ts'
import { CROSS_ORG_CLASSES_ENABLED } from '@/utils/featureFlags.ts'
import { reserveSeat, releaseSeat, seatStampFrom } from '@/services/seatPool.service.ts'
import { ensureOrgSlugs, orgSlugFor } from '@/utils/orgSlugs.ts'
import { academyClock } from '@/utils/academyClock.ts'
import { documentRef } from '@/utils/documentRef.ts'
import { wrongAcademyCopy, wrongAcademyMessage } from '@/utils/academyCourseCopy.ts'
import { UserService } from '@/services/user.service.ts'
import { adminListDevices, adminApproveDevice, adminRevokeDevice } from '@/services/device.service.ts'
import { deviceLimitMeta, setDeviceLimitEnabled, financeCheckMeta, setFinanceCheckEnabled, isFinanceCheckEnabled } from '@/services/settings.service.ts'
import { sendSuccess, buildPaginationMeta, pageAsked, parsePagination } from '@/utils/response.ts'
import { toSafeUser } from '@/models/types.ts'
import { audit } from '@/middleware/audit.middleware.ts'
import type { Request, Response, NextFunction } from 'express'
import { SCHEDULE_LINK, liveClassWatchUrl } from '@/utils/clientLinks.ts'

const router     = Router()
const ctrl       = new AdminController()
const live       = new LiveClassController()
const authCtrl   = new AuthController()
const roleCtrl   = new RolesController()
const quizSvc    = new QuizService()
const examSvc    = new AdminExamService()
const assignSvc  = new AssignmentService()
const sectionSvc = new SectionService()
const orderSvc   = new OrderService()
const couponSvc  = new CouponService()
const announcementSvc = new AnnouncementService()
const userSvc    = new UserService()

/* ── Admin-portal auth routes (public — no cookie guard) ──────────────
   These use lms_admin_at / lms_admin_rt so the admin session is fully
   independent from the client-portal session (lms_at / lms_rt).
─────────────────────────────────────────────────────────────────────── */
const adminLoginSchema = z.object({
  email:    z.string().trim().email().toLowerCase(),
  password: z.string().min(1, 'Password is required'),
})

/* What the portal hands over: one opaque single-use token, nothing else. */
const adminSsoLoginSchema = z.object({
  token: z.string().min(16, 'Invalid sign-in token'),
})

/* Second login step for admin accounts with 2FA enabled — the challenge
   handed back by /auth/login plus the 6-digit authenticator code. */
const adminLoginTwoFactorSchema = z.object({
  challengeToken: z.string().min(20, 'Challenge token is required'),
  code:           z.string().trim().length(6, 'Code must be 6 digits').regex(/^\d+$/, 'Code must be 6 digits'),
})

/* Forgot / reset password for the admin portal. forgot-password mails a link
   into the ADMIN app (staff accounts only, enumeration-safe); reset-password
   shares the client controller since the token is portal-agnostic. */
const adminForgotSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
})
const adminResetSchema = z.object({
  token:    z.string().min(32),
  password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Must contain an uppercase letter')
    .regex(/[0-9]/, 'Must contain a number'),
})

router.post('/auth/login',   authRateLimit, validate(adminLoginSchema), authCtrl.adminLogin)
/* Arriving from the Root portal. Rate limited like every other sign-in here:
   the token is single-use and short-lived, but guessing at one should cost the
   same as guessing at a password. */
router.post('/auth/sso-login', authRateLimit, validate(adminSsoLoginSchema), authCtrl.adminSsoLogin)
router.post('/auth/login/2fa', authRateLimit, validate(adminLoginTwoFactorSchema), authCtrl.adminLoginTwoFactor)
router.post('/auth/forgot-password', authRateLimit, validate(adminForgotSchema), authCtrl.adminForgotPassword)
router.post('/auth/reset-password',  authRateLimit, validate(adminResetSchema),  authCtrl.resetPassword)
router.post('/auth/refresh', authCtrl.adminRefresh)   // no limit since 2026-11-27: see routes/index.ts
router.post('/auth/logout',  authRateLimit, authCtrl.adminLogout)
router.get ('/auth/me',      authenticateAdmin, authCtrl.me)

/* Admin routes are open to admins and instructors. Per-resource
   ownership checks inside the controllers reject instructors who
   try to mutate courses they don't own. */
router.use(authenticateAdmin, requireRole('super_admin', 'admin', 'sub_admin', 'support', 'instructor'), injectCategoryScope)

/* ─── Custom-role page permissions (2026-10-17) ─────────
   The admin pages that never had a per-route requirePermission, each guarded
   once in front of the routes ONLY that page uses (GET reads; POST creates;
   PATCH/PUT updates; DELETE deletes — requirePagePermission). Inert for super
   admins and anyone without a custom role. Shared routes (course lists, users,
   a class's details) are left to their own guards. */
router.use('/enrollment-requests',     requirePagePermission('enrollment-requests'))
router.use('/settings/finance-check',  requirePagePermission('enrollment-requests'))
router.use('/devices',                 requirePagePermission('devices'))
router.use('/settings/device-limit',   requirePagePermission('devices'))
router.use('/programs',                requirePagePermission('programs'))
/* The mentor list itself (GET /mentor-calendar) also feeds the Programs form: either page's Read lets it through. */
router.use('/mentor-calendar', (req: Request, res: Response, next: NextFunction) =>
  (req.path === '/' || req.path === '' ? requirePagePermission('mentor-calendar', 'programs') : requirePagePermission('mentor-calendar'))(req, res, next))
router.use('/class-verification',      requirePagePermission('class-verification'))
router.use('/live-classes/no-shows',   requirePagePermission('instructor-attendance'))
router.use('/recordings',              requirePagePermission('recordings'))
router.use('/exams',                   requirePagePermission('exams'))
router.use('/courses/:courseId/exam',  requirePagePermission('exams'))
router.use('/messages',                requirePagePermission('send-message'))

/* ─── Own email-notification preferences ───────────────
   Self-service for every admin-side role: the router.use above already proves
   an admin-portal session and a staff role, and a user may only ever change
   their OWN preferences (the id comes from the session, never the body).
   Partial by design — send just the keys you want to change. */
const emailPrefsSchema = z.object({
  masterEnabled: z.boolean().optional(),
  categories: z.object({
    enrollmentRequest:   z.boolean().optional(),
    deviceApproval:      z.boolean().optional(),
    classScheduled:      z.boolean().optional(),
    classReminder:       z.boolean().optional(),
    assignmentSubmitted: z.boolean().optional(),
    dailySchedule:       z.boolean().optional(),
  }).strict().optional(),
}).strict()

router.patch('/auth/me/email-preferences', validate(emailPrefsSchema), authCtrl.updateMyEmailPrefs)

/* ─── Schemas ─────────────────────────────────────── */
const courseCreateSchema = z.object({
  title:        z.string().min(3).max(255).trim(),
  slug:         z.string().min(2).max(255).regex(/^[a-z0-9-]+$/, 'Only lowercase letters, numbers and hyphens'),
  description:  z.string().min(20).optional(),
  thumbnailUrl: z.string().url().or(z.literal('')).optional(),
  previewUrl:   z.string().url().or(z.literal('')).optional(),
  price:        z.coerce.number().min(0),
  /* Per-currency overrides (B-01). Blank means "use the conversion rate",
     which is what every course did before these were storable. */
  priceAED:     z.coerce.number().min(0).optional(),
  priceINR:     z.coerce.number().min(0).optional(),
  isFree:       z.boolean(),
  status:       z.enum(['draft', 'published', 'archived']),
  level:        z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  language:     z.string().min(1).default('English'),
  tags:         z.union([z.string(), z.array(z.string())]).optional(),
  categoryId:   z.string().optional(),
  instructorId: z.string().optional(),
  program:      z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']).optional(),
  /* Which academy the course belongs to. Super admins only — see the resolver
     in createCourse; everyone else's is their own. */
  organizationId: z.string().optional(),
  /* Serve both academies. Super admins only — dropped for anyone else. */
  sharedAcademies: z.boolean().optional(),
  /* Level in its programme's journey; null clears it. */
  programOrder:   z.coerce.number().int().min(0).max(999).nullable().optional(),
})

const courseUpdateSchema = courseCreateSchema.partial().extend({
  /* On update, level may be cleared with empty string */
  level: z.enum(['beginner', 'intermediate', 'advanced', '']).optional(),
})

const categoryCreateSchema = z.object({
  name:        z.string().min(2).max(100).trim(),
  slug:        z.string().min(2).max(120).regex(/^[a-z0-9-]+$/).optional(),
  description: z.string().max(500).optional(),
  icon:        z.string().max(40).optional(),
})

const categoryUpdateSchema = categoryCreateSchema.partial()

/* After a student is created or edited here, ask the CS Portal who
   looks after them — in the background, once the save has answered. The id is
   the route's (an edit) or the one the save answers with (a create). */
function recheckCsAfter(idOf?: (r: Request) => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    // sendSuccess answers with res.send and a JSON string (utils/response.ts).
    const send = res.send.bind(res)
    let done = false
    res.send = ((body?: unknown) => {
      if (!done && res.statusCode < 300) {
        done = true
        let id = idOf ? idOf(req) : ''
        if (!id) {
          try {
            const parsed = (typeof body === 'string' ? JSON.parse(body) : body) as { success?: boolean; data?: { _id?: unknown; id?: unknown } }
            if (parsed?.success !== false) id = String(parsed?.data?._id ?? parsed?.data?.id ?? '')
          } catch { /* not JSON: nothing to ask about */ }
        }
        recheckTetraCsLater(id)
      }
      return send(body)
    }) as typeof res.send
    next()
  }
}

const usersQuerySchema = z.object({
  page:              z.coerce.number().int().min(1).default(1),
  per_page:          z.coerce.number().int().min(1).max(500).default(20),
  role:              z.enum(['student', 'instructor', 'admin', 'sub_admin', 'support', 'super_admin']).optional(),
  search:            z.string().trim().optional(),
  category:          z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']).optional(),
  status:            z.enum(['active', 'inactive']).optional(),
  exclude_students:  z.coerce.boolean().optional(),
  enrollmentStatus:  z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
  /* Only students with no phone number, on their account or their application. */
  no_phone:          z.enum(['true', 'false']).optional(),
  /* Onboarded in CS Portal: yes, no (there but not yet), none (not there). */
  onboarded:         z.enum(['yes', 'no', 'none']).optional(),
})

/* The rate the CHECKOUT actually uses, handed out so the admin panel shows
   the number a student will really be charged rather than re-deriving it and
   drifting. Same env values order.service.ts converts with. */
const rateFor = (currency: string): number =>
  currency === 'AED' ? env.UAE_EXCHANGE_RATE : env.INR_EXCHANGE_RATE

/* ─── Organizations ─────────────────────────────────
   A super admin sees every academy because only they can switch between
   them. An org-scoped admin cannot switch, but needs this same list to name
   a GUEST academy when sharing a class or lending an instructor — both are
   already an admin's call (sharedAcrossOrgs on instructor creation has never
   required super_admin), and the cross-org class guard below is the same
   rule. sub_admin and support get their own via /my-organization, not this. */
router.get('/organizations', requireRole('super_admin', 'admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { OrganizationModel } = await import('@/models/schema.ts')
    const orgs = await OrganizationModel.find().select('name slug currency').lean()
    sendSuccess(res, orgs.map(o => ({
      id: (o._id as any).toString(), name: o.name, slug: o.slug,
      currency: o.currency, exchangeRate: rateFor(o.currency),
    })))
  } catch (err) { next(err) }
})

/* ─── The caller's own academy ─────────────────────
   Every admin needs to know which currency their panel works in, but
   /organizations above is super_admin-only — so a Bangalore admin had no way
   to learn they are an INR academy, and the UI fell back to showing the USD
   base price to everyone. This returns exactly one org: the caller's.

   No org on the account (super admins have none) returns null rather than an
   error, and the panel falls back to the base currency. */
/* requireInstructor (= any admin OR instructor): instructors need their academy
   too — the panel derives its display timezone (Dubai vs Bangalore) and
   currency from this. Response is the caller's own org only; nothing scoped. */
router.get('/my-organization', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user?.organizationId
    if (!orgId) { sendSuccess(res, null); return }
    const { OrganizationModel } = await import('@/models/schema.ts')
    const org = await OrganizationModel.findById(orgId).select('name slug currency').lean()
    if (!org) { sendSuccess(res, null); return }
    sendSuccess(res, {
      id: (org._id as any).toString(), name: org.name, slug: org.slug,
      currency: org.currency, exchangeRate: rateFor(org.currency),
    })
  } catch (err) { next(err) }
})

/* ─── Dashboard ──────────────────────────────────── */
router.get('/stats',                       requireAnyAdmin, ctrl.stats)
router.get('/analytics/enrollments',       requireAnyAdmin, ctrl.enrollmentsTimeseries)
router.get('/analytics/top-courses',       requireAnyAdmin, ctrl.topCourses)
router.get('/analytics/completion',        requireAnyAdmin, ctrl.completionStats)

/* ─── Bulk course operations (8.12) ──────────────── */
const bulkSchema = z.object({
  ids:    z.array(z.string().min(1)).min(1).max(100),
  action: z.enum(['publish', 'archive', 'delete']),
})
router.post(
  '/courses/bulk',
  requireAdmin,
  validate(bulkSchema),
  audit('bulk.publish', 'Course', undefined, r => ({ action: r.body.action, ids: r.body.ids })),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ids, action } = req.body as z.infer<typeof bulkSchema>
      const CourseModel = (await import('@/models/schema.ts')).CourseModel
      const { Types } = await import('mongoose')
      const objectIds = ids.filter(id => Types.ObjectId.isValid(id)).map(id => new Types.ObjectId(id))
      if (objectIds.length === 0) { sendSuccess(res, { affected: 0 }); return }

      /* Tenancy — a bulk action must never reach another org's courses.
         super_admin is unrestricted; courses that predate organizationId
         stay in scope so legacy data is still manageable. */
      const filter: Record<string, unknown> = { _id: { $in: objectIds } }
      const orgId = req.user!.organizationId
      if (req.user!.role !== 'super_admin' && orgId && Types.ObjectId.isValid(orgId)) {
        filter['$or'] = [
          { organizationId: new Types.ObjectId(orgId) },
          { organizationId: null },
          { organizationId: { $exists: false } },
        ]
      }

      let affected: number
      if (action === 'delete') {
        const result = await CourseModel.deleteMany(filter)
        affected = result.deletedCount ?? 0
      } else {
        const status = action === 'publish' ? 'published' : 'archived'
        const result = await CourseModel.updateMany(filter, { $set: { status } })
        affected = result.matchedCount ?? 0
      }
      sendSuccess(res, { affected })
    } catch (err) { next(err) }
  },
)

/* ─── Courses ─────────────────────────────────────── */
router.get   ('/courses', requirePermission('courses','list'),        ctrl.listCourses)
router.get   ('/courses/:id',    ctrl.getCourse)
router.post  ('/courses', requirePermission('courses','create'),        requireCourseAuthor, validate(courseCreateSchema), audit('course.create', 'Course'), ctrl.createCourse)
router.patch ('/courses/:id', requirePermission('courses','update'),    validate(courseUpdateSchema), audit('course.update', 'Course', r => String(r.params['id'] ?? '')), ctrl.updateCourse)
/* Deleting stays with admins and a course's own instructor — not sub admins, who may otherwise manage their department's courses. */
router.delete('/courses/:id', requirePermission('courses','delete'),    requireRole('super_admin', 'admin', 'instructor'), audit('course.delete', 'Course', r => String(r.params['id'] ?? '')), ctrl.deleteCourse)

/* ─── Categories (admin-only writes) ──────────────── */
router.get   ('/categories',     ctrl.listCategories)
router.post  ('/categories', requirePermission('categories','create'),     requireAdmin, validate(categoryCreateSchema), audit('category.create', 'Category'), ctrl.createCategory)
router.patch ('/categories/:id', requirePermission('categories','update'), requireAdmin, validate(categoryUpdateSchema), audit('category.update', 'Category', r => String(r.params['id'] ?? '')), ctrl.updateCategory)
router.delete('/categories/:id', requirePermission('categories','delete'), requireAdmin, audit('category.delete', 'Category', r => String(r.params['id'] ?? '')), ctrl.deleteCategory)

/* ─── Users (admin-only) ──────────────────────────── */

/* A department's sub admin edits ITS students (2026-11-24) — the Students page's Edit and Block. Admins and super
   admins pass as before; every other role is refused, as requireAdmin did. For a sub admin:
     · the account must be a student their department reaches — the Students list's own rule (mayAccessStudent);
       anyone else answers 404, as the department guards do;
     · only these fields: name, email, phone, photo, and whether they can sign in;
     · programmes: they may add or remove THEIR department only — another department's stays as it is. */
const SUB_ADMIN_STUDENT_FIELDS = new Set(['name', 'email', 'phone', 'avatarUrl', 'isActive', 'categories', 'category'])
async function requireAdminOrDepartmentStudentEdit(req: Request, res: Response, next: NextFunction): Promise<void> {
  const role = req.user?.role
  if (role === 'super_admin' || role === 'admin') { next(); return }
  const refuse = (status: number, code: string, message: string) => { res.status(status).json({ success: false, error: { code, message } }) }
  if (role !== 'sub_admin') { refuse(403, 'FORBIDDEN', 'Access denied.'); return }
  try {
    const body = (req.body ?? {}) as Record<string, unknown>
    const extra = Object.keys(body).filter(k => !SUB_ADMIN_STUDENT_FIELDS.has(k))
    if (extra.length) {
      refuse(403, 'FORBIDDEN', "You can change a student's name, email, phone, photo, programme and whether they can sign in — not " + extra.join(', ') + '.')
      return
    }
    const id = String(req.params['id'] ?? '')
    const { Types } = await import('mongoose')
    const { UserModel } = await import('@/models/schema.ts')
    if (!Types.ObjectId.isValid(id)) { refuse(404, 'NOT_FOUND', 'User not found.'); return }
    const target = await UserModel.findById(id)
      .select('role category categories enrollmentStatus enrollmentApplication.programs')
      .lean<{ _id: unknown; role?: string; category?: string; categories?: string[]; enrollmentStatus?: string; enrollmentApplication?: { programs?: unknown[] } }>()
    if (!target || target.role !== 'student' || !(await mayAccessStudent(req, target))) { refuse(404, 'NOT_FOUND', 'User not found.'); return }
    if (body['categories'] !== undefined || body['category'] !== undefined) {
      const dept = callerDepartment(req)
      const before = new Set([...(target.categories ?? []), ...(target.category ? [target.category] : [])])
      const after = new Set(Array.isArray(body['categories']) ? (body['categories'] as unknown[]).map(String) : body['category'] ? [String(body['category'])] : [])
      const changed = [...before].filter(c => !after.has(c)).concat([...after].filter(c => !before.has(c)))
      if (changed.some(c => c !== dept)) {
        refuse(403, 'FORBIDDEN', 'You can only add or remove your own department — another department\'s programme stays as it is.')
        return
      }
    }
    next()
  } catch (err) { next(err) }
}

const userUpdateSchema = z.object({
  role:       z.enum(['student', 'instructor', 'admin', 'sub_admin', 'support', 'super_admin']).optional(),
  isActive:   z.boolean().optional(),
  isVerified: z.boolean().optional(),
  name:       z.string().min(2).max(100).trim().optional(),
  email:      z.string().trim().email().optional(),
  /* The Google account they join Meet with, when not their login email —
     see IUser.meetEmail. '' clears it. */
  meetEmail:  z.string().trim().email().or(z.literal('')).optional(),
  category:   z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']).nullable().optional(),
  categories: z.array(z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma'])).optional(),
  /* A SUB-ADMIN'S PROGRAMME. userCreateSchema has always carried this; this
     one did not, and validate() strips what a schema does not name — so the
     Edit User modal, which requires a programme before it will let you save a
     sub_admin, sent `program` and had it silently dropped. The user came back
     with role sub_admin and no programme, and injectCategoryScope derives
     categoryScope from exactly this field: no programme, no scope. Every
     programme-scoped guard then reads undefined, including the impersonation
     one, which now fails closed — so promoting someone to sub_admin through
     the modal produced an account that could open nobody. */
  program:    z.enum(['ai', 'digital_marketing', 'forex', 'jura', 'cma']).optional(),
  avatarUrl:  z.string().url().or(z.literal('')).optional(),
  headline:   z.string().max(255).optional(),
  bio:        z.string().max(2000).optional(),
  /* Staff contact number — same one doubles as their WhatsApp number, e.g.
     for a new-support-ticket alert. '' clears it, same convention as
     avatarUrl above. */
  phone:      z.string().trim().max(30).or(z.literal('')).optional(),
  /* Lend this instructor to the other academy. Who may SET it is enforced in
     the route, not here — a schema cannot see the caller's role. */
  sharedAcrossOrgs: z.boolean().optional(),
  /* A sub admin who also teaches classes (utils/teaching.ts). Refused on any
     other role by adminUpdate. This route is requireAdmin. */
  alsoTeaches: z.boolean().optional(),
}).refine(d => Object.keys(d).length > 0, { message: 'Provide at least one field' })

const userCreateSchema = z.object({
  name:       z.string().min(2).max(100).trim(),
  /* .trim() BEFORE .email(): admins paste addresses out of spreadsheets and
     chat messages, and those arrive with whitespace attached. Without the
     trim the address is rejected as "Invalid email", which points at the
     address rather than at the space that is actually wrong. The schema
     stores it lowercased and trimmed anyway, so accepting it here only makes
     the form agree with the database. */
  email:      z.string().trim().email(),
  /* Google account for Meet, when not the login email — see userUpdateSchema. */
  meetEmail:  z.string().trim().email().or(z.literal('')).optional(),
  password:   z.string().min(8, 'Password must be at least 8 characters'),
  role:       z.enum(['student', 'instructor', 'admin', 'sub_admin', 'support', 'super_admin']).default('instructor'),
  bio:        z.string().max(2000).optional(),
  headline:   z.string().max(255).optional(),
  category:   z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']).optional(),
  categories: z.array(z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma'])).optional(),
  avatarUrl:  z.string().url().or(z.literal('')).optional(),
  program:    z.enum(['ai', 'digital_marketing', 'forex', 'jura', 'cma']).optional(),
  /* Staff contact number — see userUpdateSchema. */
  phone:      z.string().trim().max(30).optional(),
  /* Lend this instructor to the other academy — see userUpdateSchema. */
  sharedAcrossOrgs: z.boolean().optional(),
  /* A sub admin who also teaches — see userUpdateSchema. */
  alsoTeaches: z.boolean().optional(),
  courses:    z.array(z.object({
    courseId:       z.string().min(1),
    blockedLessons: z.array(z.string()).default([]),
  })).optional(),
  /* Which academy the new account belongs to. Only a super_admin may set it;
     for everyone else it is their own, and naming someone else's is refused
     rather than ignored. Resolved in the create handler below. */
  organizationId: z.string().optional(),
})

router.get  ('/users', requirePermission('users','list'),
  validate(usersQuerySchema, 'query'),
  (req: Request, res: Response, next: NextFunction) => {
    /* An instructor (the user, 2026-11-10: "every forex student can see by the mentors"): the Students page only —
       every Forex student of their own academy, to read (listUsers forces the programme and trims each row to what
       the table shows). Any other list — instructors, staff, everyone — stays refused. */
    if (req.user!.role === 'instructor' && (req.query as Record<string, unknown>)['role'] !== 'student') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } })
      return
    }
    next()
  },
  ctrl.listUsers)
router.post ('/users', requirePermission('users','create'),          validate(userCreateSchema), audit('user.create', 'User'), recheckCsAfter(),
  async (req, res, next) => {
    const role       = req.user!.role
    const targetRole = (req.body as { role?: string }).role ?? 'instructor'
    if (role === 'instructor') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Instructors cannot create accounts.' } })
      return
    }
    /* A department's sub admin creates its instructors and — since 2026-11-24 — its students. Either way the
       account is stamped with their department below, and any enrolment must be into its own courses. */
    if (role === 'sub_admin' && targetRole !== 'instructor' && targetRole !== 'student') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only create student and instructor accounts.' } })
      return
    }
    if (role === 'support' && !['student', 'instructor'].includes(targetRole)) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Support staff can only create student or instructor accounts.' } })
      return
    }
    if ((role === 'admin' || role === 'sub_admin' || role === 'support') && targetRole === 'super_admin') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only super admins can create super admin accounts.' } })
      return
    }
    /* A programme-scoped creator stamps their own programme onto the account
       they create, so a scoped admin cannot mint staff outside their programme.
       Reads the RESOLVED scope rather than the role name: the three legacy
       roles that used to be listed here were only ever sub_admin with the
       programme baked into the role, and injectCategoryScope now derives the
       same value from `program`. */
    if (req.user!.categoryScope) (req.body as any).category = req.user!.categoryScope
    /* `categories` too (plan.md §10): adminCreateUser prefers it over
       `category`, so stamping only `category` let a scoped creator put the new
       account in any department by sending `categories` alongside. And no
       enrolment outside the department through `courses[]`. */
    const createDept = callerDepartment(req)
    if (typeof createDept === 'string') {
      ;(req.body as any).categories = [createDept]
      const wanted = ((req.body as { courses?: Array<{ courseId?: string }> }).courses ?? []).map(c => String(c.courseId ?? ''))
      if (wanted.length) {
        let ours: Set<string>
        try { ours = new Set(((await departmentCourseIds(req)) ?? []).map(String)) }
        catch (err) { next(err); return }
        if (wanted.some(id => !ours.has(id))) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only enrol into your own department\'s courses.' } })
          return
        }
      }
    }

    /* Lending an instructor to the other academy is an admin decision.
       REJECTED, not silently dropped: a sub-admin who ticks the box and gets a
       quiet success would believe the instructor is shared when they are not,
       and only find out when the other academy cannot see them. */
    const body = req.body as { sharedAcrossOrgs?: boolean; role?: string }
    if (body.sharedAcrossOrgs) {
      if (role !== 'admin' && role !== 'super_admin') {
        res.status(403).json({ success: false, error: {
          code: 'FORBIDDEN',
          message: 'Only an admin or super admin can make an instructor available to both organizations.',
        } }); return
      }
      if ((body.role ?? 'instructor') !== 'instructor') {
        res.status(400).json({ success: false, error: {
          code: 'INVALID_SHARED_ROLE',
          message: 'Only instructors can be shared between organizations.',
        } }); return
      }
    }

    /* A student made here is approved the moment they exist (approvedBy is set
       below), so it is the same decision as Approve and the same rule holds:
       finance must know them — while the finance check is on. */
    if (targetRole === 'student') {
      const { financeRefusal } = await import('@/services/financeCustomerCheck.service.ts')
      const refusal = await financeRefusal(String((req.body as { email?: string }).email ?? ''))
      if (refusal) {
        res.status(refusal.status).json({ success: false, error: { code: refusal.code, message: refusal.message } }); return
      }
    }
    next()
  },
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      /* Build DTO without the courses field (handled separately) */
      const { courses, organizationId: bodyOrg, ...userDto } = req.body as z.infer<typeof userCreateSchema>

      /* ── Which academy does this account belong to? ──────────────────────
         It used to be whatever `req.user.organizationId` happened to be, which
         for a super_admin is the org switcher in the topbar — and the
         switcher's default is "All Orgs", which sends no header at all. So
         creating a student from that position produced an account belonging to
         NO academy: a 201, no warning, and a person who never appears in any
         academy's student list again.

         A super_admin now says explicitly which academy, falling back to the
         switcher when one is selected. Anyone else gets their own and may not
         name another — that is a cross-tenant write, so it is refused rather
         than quietly dropped. */
      const isSuper   = req.user!.role === 'super_admin'
      const callerOrg = req.user!.organizationId

      if (!isSuper && bodyOrg && bodyOrg !== callerOrg) {
        res.status(403).json({ success: false, error: {
          code: 'FORBIDDEN', message: 'You can only create accounts in your own academy.',
        } })
        return
      }

      /* `||` not `??`: an unselected picker sends an empty string, which is
         "not chosen", not "chosen as empty" — it should still fall back to
         the switcher rather than skipping past it into the refusal below.

         EXCEPT for a new super_admin. The org switcher's choice rides on
         X-Organization-Id on every admin request, including this one, so a
         super admin creating another super admin while the switcher sits on
         Dubai would otherwise stamp Dubai onto an account the product treats
         as belonging to none — invisible from Bangalore, and gone from the
         list the moment the switcher moves off Dubai. The one deliberate
         signal for "no academy" is the target role itself. */
      const orgId = userDto.role === 'super_admin' ? undefined : isSuper ? (bodyOrg || callerOrg) : callerOrg

      /* super_admin is the one role that legitimately belongs to no single
         academy. Everyone else must have one, or they are invisible to every
         scoped list in the product. */
      if (!orgId && userDto.role !== 'super_admin') {
        res.status(400).json({ success: false, error: {
          code: 'ORGANIZATION_REQUIRED', message: 'Select an academy for this account.',
        } })
        return
      }

      if (orgId) {
        const { Types } = await import('mongoose')
        const { OrganizationModel } = await import('@/models/schema.ts')
        if (!Types.ObjectId.isValid(orgId)) {
          res.status(400).json({ success: false, error: {
            code: 'INVALID_ORGANIZATION', message: 'That is not a valid academy id.',
          } })
          return
        }
        if (!(await OrganizationModel.exists({ _id: orgId }))) {
          res.status(404).json({ success: false, error: {
            code: 'ORGANIZATION_NOT_FOUND', message: 'That academy does not exist.',
          } })
          return
        }
      }

      /* No enrolling the new account in the OTHER academy's copy of a course
         its own academy runs — checked before the account exists, so a
         refusal leaves nothing half-made. */
      if (orgId && userDto.role === 'student' && courses?.length) {
        for (const c of courses as Array<{ courseId: string }>) {
          const own = await wrongAcademyCopy(orgId, String(c.courseId ?? ''))
          if (own) {
            res.status(409).json({ success: false, error: { code: 'WRONG_ACADEMY_COPY', message: wrongAcademyMessage(own) } })
            return
          }
        }
      }

      const user = await userSvc.adminCreateUser({
        ...userDto,
        approvedBy:     req.user!.id,
        organizationId: orgId,
      })

      /* Enroll the new student into the requested courses */
      if (courses && courses.length > 0) {
        const { EnrollmentModel, CourseModel } = await import('@/models/schema.ts')
        const { Types } = await import('mongoose')
        await Promise.all(
          courses.map(async (c: { courseId: string; blockedLessons: string[] }) => {
            try {
              const blockedObjectIds = (c.blockedLessons ?? [])
                .filter((id: string) => Types.ObjectId.isValid(id))
                .map((id: string) => new Types.ObjectId(id))
              const enrollDoc: Record<string, unknown> = {
                userId:         new Types.ObjectId(user.id),
                courseId:       new Types.ObjectId(c.courseId),
                blockedLessons: blockedObjectIds,
                source:         'admin' as const,
              }
              /* The new account's academy, not the caller's — for a super
                 admin creating into Dubai from "All Orgs" those differ. */
              if (orgId && Types.ObjectId.isValid(orgId)) {
                enrollDoc['organizationId'] = new Types.ObjectId(orgId)
              }
              await EnrollmentModel.create(enrollDoc)
              await CourseModel.updateOne(
                { _id: new Types.ObjectId(c.courseId) }, { $inc: { enrolledCount: 1 } },
              )
            } catch (_) { /* skip duplicate enrollments silently */ }
          })
        )
      }

      /* toSafeUser, not the raw document.

         passwordHash is declared `select: false`, which hides it from QUERIES
         -- but this document was just created, so it still carries the hash
         that was written to it, and sending it raw put the bcrypt hash of the
         new account's password in the API response. Every other route that
         returns a user already goes through this allowlist; this one did not.
         The field list is opt-in, so anything added to the schema later stays
         out of responses until somebody decides it belongs there. */
      sendSuccess(res, toSafeUser(user), 'User created', 201)
    } catch (err) { next(err) }
  },
)
router.patch ('/users/:id', requirePermission('users','update'),
  requireAdminOrDepartmentStudentEdit,
  requireSameOrgUser('id'),
  /* requireSameOrgUser lets EITHER academy's admin through for a lent
     instructor. This says what that does not extend to — see the guard. */
  requireBorrowedInstructorUnchanged('id'),
  (req: Request, res: Response, next: NextFunction) => {
    if (req.user!.role === 'admin' && (req.body as any).role === 'super_admin') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only super admins can grant super admin access.' } })
      return
    }
    /* Same rule as on create. This route is already requireAdmin, so a
       sub-admin cannot reach it at all — the check is kept explicit so the
       rule reads the same in both places and survives someone loosening the
       route guard later. */
    const patch = req.body as { sharedAcrossOrgs?: boolean }
    if (patch.sharedAcrossOrgs !== undefined
        && req.user!.role !== 'admin' && req.user!.role !== 'super_admin') {
      res.status(403).json({ success: false, error: {
        code: 'FORBIDDEN',
        message: 'Only an admin or super admin can change cross-organization availability.',
      } }); return
    }
    next()
  },
  validate(userUpdateSchema),
  audit('user.roleChange', 'User', r => String(r.params['id'] ?? '')),
  recheckCsAfter(r => String(r.params['id'] ?? '')),
  ctrl.updateUser,
)

/* Recheck the CS Portal — the Students table's "…" menu: asks CS
   Portal now who looks after this student, and keeps the answer
   (services/tetraCsRecheck.service.ts). Anyone who may edit the student. */
router.post('/users/:id/recheck-cs', requirePermission('users','update'), requireSameOrgUser('id'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const answer = await recheckTetraCs(String(req.params['id'] ?? ''))
      sendSuccess(res, answer)
    } catch (err) {
      if (err instanceof TetraCsUnavailableError) {
        res.status(err.message === 'Not a student' ? 400 : 503).json({ success: false, error: { code: 'COMMISSION_UNAVAILABLE', message: err.message } })
        return
      }
      next(err)
    }
  })
router.delete('/users/:id', requirePermission('users','delete'),           requireAdmin, requireSameOrgUser('id'), audit('user.delete', 'User', r => String(r.params['id'] ?? '')), ctrl.deleteUser)

/* POST /admin/users/:id/set-password — set a STUDENT's password (2026-10-17). Admins and super admins for any
   student of their academy; a sub_admin only for students of its own programme (mayAccessStudent, as for devices).
   Every session is ended and the student is emailed the new password. Audited (never the password itself). */
const setPasswordSchema = z.object({
  password: z.string().min(8, 'At least 8 characters').max(128, 'At most 128 characters'),
})
router.post('/users/:id/set-password', requireRole('super_admin', 'admin', 'sub_admin'), requireSameOrgUser('id'),
  validate(setPasswordSchema),
  audit('user.setPassword', 'User', r => String(r.params['id'] ?? '')),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params['id'] ?? '')
      if (isDepartmentScoped(req)) {
        const { UserModel } = await import('@/models/schema.ts')
        const target = await UserModel.findById(id)
          .select('category categories enrollmentStatus enrollmentApplication.programs').lean<Parameters<typeof mayAccessStudent>[1]>()
        if (!(await mayAccessStudent(req, target))) {
          res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Student not found' } })
          return
        }
      }
      const { UserService } = await import('@/services/user.service.ts')
      const r = await new UserService().adminSetStudentPassword(id, String((req.body as { password: string }).password))
      sendSuccess(res, { email: r.email }, 'Password set — the student is signed out everywhere and has been emailed the new password.')
    } catch (err) { next(err) }
  })

/* PATCH /admin/users/:id/academy — move a STUDENT to another academy
   (2026-11-03). Super admins only: an academy admin sees one academy and
   could only hand a student away, never check where they landed. One student
   at a time; their courses stay as they are (UserService.adminMoveStudentAcademy).
   Audited with where they came from and went to. */
const moveAcademySchema = z.object({ organizationId: z.string().trim().min(1, 'Pick an academy') })
router.patch('/users/:id/academy', requireRole('super_admin'), validate(moveAcademySchema),
  audit('user.moveAcademy', 'User', r => String(r.params['id'] ?? ''), r => (r as Request & { academyMove?: Record<string, unknown> }).academyMove ?? {}),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { UserService } = await import('@/services/user.service.ts')
      const r = await new UserService().adminMoveStudentAcademy(String(req.params['id'] ?? ''), (req.body as { organizationId: string }).organizationId)
      ;(req as Request & { academyMove?: Record<string, unknown> }).academyMove = {
        fromAcademy: r.from?.name ?? null, fromOrganizationId: r.from?.id ?? null,
        toAcademy: r.to.name, toOrganizationId: r.to.id, enrollments: r.enrollments,
      }
      sendSuccess(res, r, `Moved to ${r.to.name}.`)
    } catch (err) { next(err) }
  })

/* ─── Duplicate student accounts (2026-11-03) ──────────
   One student with two accounts — found by a shared phone number, merged into
   one by a SUPER ADMIN (services/accountMerge.service.ts): only they see every
   academy, and the two accounts may sit in different ones. */
type ReqWithMerge = Request & { mergeAudit?: Record<string, unknown> }
const pickSide = z.enum(['primary', 'secondary'])
const picksSchema = z.object({
  name: pickSide, phone: pickSide, photo: pickSide, registration: pickSide, academy: pickSide, approval: pickSide,
}).partial().optional()
const mergePairSchema = z.object({
  primaryId:   z.string().trim().min(1),
  secondaryId: z.string().trim().min(1),
  picks:       picksSchema,
})
const mergeSchema = mergePairSchema.extend({
  confirmEmail:       z.string().trim().min(1, 'Type the email of the account being closed'),
  keepSecondaryEmail: z.boolean().optional(),
  /* CS Portal (2026-11-12): whose CS keeps the student there, and the other as a Common CS. */
  csFrom:             pickSide.optional(),
  otherCsAsCommon:    z.boolean().optional(),
})
const dismissSchema = z.object({ userIds: z.array(z.string().trim().min(1)).min(2).max(20) })

router.get('/duplicates', requireRole('super_admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { findDuplicateGroups } = await import('@/services/accountMerge.service.ts')
    const org = typeof req.query['organizationId'] === 'string' ? req.query['organizationId'] : undefined
    const r = await findDuplicateGroups({ ...(org ? { organizationId: org } : {}), includeDismissed: req.query['dismissed'] === '1' })
    sendSuccess(res, r)
  } catch (err) { next(err) }
})

/* Any two accounts, picked by hand (2026-11-25): student accounts in any state, by name, email or phone. */
router.get('/duplicates/search', requireRole('super_admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { searchMergeCandidates } = await import('@/services/accountMerge.service.ts')
    sendSuccess(res, await searchMergeCandidates(String(req.query['q'] ?? '')))
  } catch (err) { next(err) }
})

router.get('/duplicates/compare', requireRole('super_admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { compareAccounts } = await import('@/services/accountMerge.service.ts')
    const ids = String(req.query['ids'] ?? '').split(',').map(x => x.trim()).filter(Boolean)
    sendSuccess(res, await compareAccounts(ids))
  } catch (err) { next(err) }
})

router.post('/duplicates/preview', requireRole('super_admin'), validate(mergePairSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { previewMerge } = await import('@/services/accountMerge.service.ts')
    const b = req.body as z.infer<typeof mergePairSchema>
    sendSuccess(res, await previewMerge(b.primaryId, b.secondaryId, b.picks))
  } catch (err) { next(err) }
})

/* Who the two accounts are in CS Portal, and what merging them does there — the pop-up's CS choice (services/csPortalMerge.service.ts). */
router.post('/duplicates/cs-portal', requireRole('super_admin'), validate(mergePairSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { csPortalPreview } = await import('@/services/csPortalMerge.service.ts')
    const b = req.body as z.infer<typeof mergePairSchema>
    sendSuccess(res, await csPortalPreview(b.primaryId, b.secondaryId))
  } catch (err) { next(err) }
})

router.post('/duplicates/merge', requireRole('super_admin'), validate(mergeSchema),
  audit('user.merge', 'User', r => String((r.body as { primaryId?: string }).primaryId ?? ''), r => (r as ReqWithMerge).mergeAudit ?? {}),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { mergeAccounts } = await import('@/services/accountMerge.service.ts')
      const b = req.body as z.infer<typeof mergeSchema>
      const r = await mergeAccounts({ ...b, csPortal: { csFrom: b.csFrom, otherCsAsCommon: b.otherCsAsCommon }, by: { id: req.user!.id, email: req.user!.email } })
      ;(req as ReqWithMerge).mergeAudit = {
        mergeId: r.mergeId, kept: r.primaryId, closed: b.secondaryId, closedEmail: r.secondaryEmail, keptSecondaryEmail: r.keptSecondaryEmail,
        moved: r.items.map(i => `${i.label}: ${i.moved} moved, ${i.dropped} dropped`),
      }
      sendSuccess(res, r, 'Accounts merged.')
    } catch (err) { next(err) }
  })

router.post('/duplicates/dismiss', requireRole('super_admin'), validate(dismissSchema),
  audit('user.duplicateDismiss', 'User', r => String((r.body as { userIds?: string[] }).userIds?.[0] ?? ''), r => ({ userIds: (r.body as { userIds?: string[] }).userIds })),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { dismissGroup } = await import('@/services/accountMerge.service.ts')
      sendSuccess(res, await dismissGroup((req.body as { userIds: string[] }).userIds, req.user!.id), 'Marked as not a duplicate.')
    } catch (err) { next(err) }
  })

router.delete('/duplicates/dismiss/:key', requireRole('super_admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { undismissGroup } = await import('@/services/accountMerge.service.ts')
    await undismissGroup(String(req.params['key'] ?? ''))
    sendSuccess(res, { key: req.params['key'] }, 'Shown again.')
  } catch (err) { next(err) }
})

router.get('/duplicates/merges', requireRole('super_admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { listMerges } = await import('@/services/accountMerge.service.ts')
    const { page, per_page } = parsePagination(req.query as Record<string, unknown>)
    const r = await listMerges({ page, perPage: per_page })
    sendSuccess(res, r.docs, undefined, 200, buildPaginationMeta(r.total, page, per_page))
  } catch (err) { next(err) }
})

router.post('/duplicates/merges/:id/undo', requireRole('super_admin'),
  audit('user.mergeUndo', 'AccountMerge', r => String(r.params['id'] ?? ''), r => ({ notes: (r as ReqWithMerge).mergeAudit?.['notes'] ?? [] })),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { undoMerge } = await import('@/services/accountMerge.service.ts')
      const r = await undoMerge(String(req.params['id'] ?? ''), req.user!.id)
      ;(req as ReqWithMerge).mergeAudit = { notes: r.notes }
      sendSuccess(res, r, r.notes.length ? 'Undone, with notes.' : 'Merge undone.')
    } catch (err) { next(err) }
  })

/* POST /admin/users/:id/login-link — a one-time login link for a student
   (the user, 2026-10-29): {CLIENT_URL}/s/<code>, signs the student in ONCE
   within 24 hours with no password, then opens their class schedule. The
   admin copies it and sends it themselves. Super admin, or an academy admin
   for a student of their own academy (requireImpersonableStudent — 404
   outside it); sub_admins cannot. Making a new one cancels the student's
   earlier hand-made links still waiting. Audited. Device approval still
   applies when the student opens it. */
router.post('/users/:id/login-link', requireRole('super_admin', 'admin'), requireImpersonableStudent('id'),
  audit('user.loginLink', 'User', r => String(r.params['id'] ?? '')),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params['id'] ?? '')
      const { Types } = await import('mongoose')
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid user id' } }); return
      }
      const { UserModel } = await import('@/models/schema.ts')
      const target = await UserModel.findById(id).select('role isActive name').lean() as { role?: string; isActive?: boolean; name?: string } | null
      if (!target || target.role !== 'student') {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Student not found' } }); return
      }
      if (target.isActive === false) {
        res.status(400).json({ success: false, error: { code: 'STUDENT_BLOCKED', message: 'This student is deactivated — activate them before sending a login link.' } }); return
      }
      const { mintAdminLoginLink } = await import('@/services/signinLink.service.ts')
      const link = await mintAdminLoginLink(id, req.user!.id)
      sendSuccess(res, { ...link, maxSignIns: 1 }, 'Login link made — it signs in once, within 24 hours.')
    } catch (err) { next(err) }
  })

/* POST /admin/users/:id/reset-2fa — clear a user's second factor.
   For the lost-device case. Nothing else in the codebase could write
   twoFactorEnabled, so a user who lost their authenticator had no route back
   short of database surgery (NEW-01). Tenancy-scoped and audited; this hands
   back the ability to sign in with a password alone, so it is a real
   privilege and treated as one. */
router.post('/users/:id/reset-2fa', requireAdmin, requireSameOrgUser('id'),
  audit('user.reset2fa', 'User', r => String(r.params['id'] ?? '')),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { TotpService } = await import('@/services/totp.service.ts')
      await new TotpService().adminReset(String(req.params['id'] ?? ''))
      sendSuccess(res, null, 'Two-factor authentication reset for this user.')
    } catch (err) { next(err) }
  })
router.post  ('/users/:id/impersonate', impersonationRateLimit, requirePermission('users','impersonate'), requireRole('super_admin'), audit('user.impersonate', 'User', r => String(r.params['id'] ?? '')), ctrl.impersonateUser)

/* Client-portal impersonation — separate action from the one above so the
   audit trail distinguishes "acted inside the admin panel as them" from
   "browsed the student app as them".

   OPEN TO ADMINS AND SUB-ADMINS, unlike the admin-panel route. This is the
   half of impersonation that is safe to widen, and the asymmetry is the
   point:

     · the session it creates is READ-ONLY — denyImpersonatedWrite refuses
       every non-GET — so an admin sees what the student sees and cannot act
       as them;
     · it already refuses any target that is not an active student, so it
       cannot be turned on staff;
     · requireImpersonableStudent adds what was missing the moment a
       per-academy role could reach it: the target must be in the caller's own
       academy, and a sub_admin's must be inside its programme.

   The admin-panel route above is not read-only and exists to impersonate
   STAFF, which is why it stays super_admin only. */
router.post  ('/users/:id/impersonate-client', impersonationRateLimit, requirePermission('users','impersonate'), requireRole('super_admin', 'admin', 'sub_admin'), requireImpersonableStudent('id'), audit('user.impersonate.client', 'User', r => String(r.params['id'] ?? '')), ctrl.impersonateClient)

/* ── Impersonation sessions (M-04) ────────────────────────────────────
   Impersonation is a session record now, not a bare token, so it can be
   listed and stopped.

   Three different widths, on purpose:
     · STARTING one — super_admin for the admin panel, plus admin and
       sub_admin for the read-only client view (above).
     · READING the trail — an academy's admins read their academy; everyone
       else reads the rows they are the actor of. It is a supervisory view.
     · STOPPING one — whoever may read it may stop it. A power you can begin
       and not end is a bad shape, and revoking is the only thing that cuts
       off every holder of a token at once.
──────────────────────────────────────────────────────────────────────── */
router.get('/impersonation-sessions', requireAnyAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ImpersonationSessionModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const { page, per_page } = parsePagination(req.query as Record<string, unknown>)

    /* Scoped like every other admin listing: an org admin sees their own
       academy's sessions, super_admin sees all.

       A SUB-ADMIN SEES ONLY ITS OWN. It can start a session now, so it has to
       be able to find and end one — a power you can begin and not stop is a
       bad shape, and the whole point of the session row is that revoking it
       cuts every holder off at once. But reading the trail is a supervisory
       act: "who has been inside which account" is for the people who
       supervise the academy, not for everyone who can open a support view. So
       it gets exactly the rows it is answerable for. */
    const filter: Record<string, unknown> = {}
    const orgId = req.user!.organizationId
    /* Keyed off orgId being SET, not off role: a super_admin switched to one
       academy via the topbar (X-Organization-Id, authenticateAdmin) must be
       scoped to it here too. The old `role !== 'super_admin'` unconditionally
       skipped this for every super_admin, leaking every academy's actor/
       target emails, IP and user agent into a switcher-scoped view — the
       exact class of listing the comment above says must never go unscoped. */
    if (orgId && Types.ObjectId.isValid(orgId)) {
      filter['organizationId'] = new Types.ObjectId(orgId)
    }
    /* Narrowed to your own rows for everyone below a full admin — and ALSO
       for a full admin whose org filter did not apply, because an admin with
       no organizationId would otherwise read every impersonation in both
       academies, with actor and target emails, ip and user agent. An unscoped
       reader is the one case a supervisory listing must not have. */
    const belowFullAdmin = req.user!.role === 'sub_admin' || req.user!.role === 'support' || req.user!.role === 'instructor'
    const unscoped       = filter['organizationId'] === undefined
    if (req.user!.role !== 'super_admin' && (belowFullAdmin || unscoped)) {
      filter['actorId'] = new Types.ObjectId(req.user!.id)
    }
    if (req.query['active'] === 'true') {
      filter['revokedAt'] = { $exists: false }
      filter['expiresAt'] = { $gt: new Date() }
    }

    const [docs, totalCount] = await Promise.all([
      ImpersonationSessionModel.find(filter).sort({ createdAt: -1 })
        .skip((page - 1) * per_page).limit(per_page).lean({ virtuals: true }),
      ImpersonationSessionModel.countDocuments(filter),
    ])
    sendSuccess(res, (docs as any[]).map(d => ({ ...d, id: d.id ?? String(d._id) })),
      undefined, 200, buildPaginationMeta(totalCount, page, per_page))
  } catch (err) { next(err) }
})

/* Ends ONE session. Idempotent — revoking an already-revoked session is not
   an error, because the useful outcome is "it is off", not "I was first". */
router.delete('/impersonation-sessions/:id', requireAnyAdmin,
  audit('user.impersonate.revoke', 'ImpersonationSession', r => String(r.params['id'] ?? '')),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ImpersonationSessionModel } = await import('@/models/schema.ts')
      const { Types } = await import('mongoose')
      const id = String(req.params['id'] ?? '')
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid session id' } }); return
      }
      const existing = await ImpersonationSessionModel
        .findById(id).select('_id actorId organizationId').lean() as
          { _id: unknown; actorId?: unknown; organizationId?: unknown } | null
      if (!existing) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
      }

      /* WHO MAY END ONE. super_admin ends anything, as before. An academy
         admin ends anything in their own academy — the supervisory role they
         already have over the listing. Anyone else ends only what they
         themselves started, which is what makes starting one safe to grant.

         The row carries no org for a cross-academy super_admin session (the
         actor had no academy selected), so an undefined organizationId is
         never treated as "matches mine". 404, not 403: a session outside your
         reach should not be confirmed to exist. */
      const role = req.user!.role
      if (role !== 'super_admin') {
        const mine    = String(existing.actorId ?? '') === String(req.user!.id)
        const sameOrg = !!existing.organizationId && !!req.user!.organizationId
          && String(existing.organizationId) === String(req.user!.organizationId)
        const mayEnd  = mine || (role === 'admin' && sameOrg)
        if (!mayEnd) {
          res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
        }
      }
      await ImpersonationSessionModel.updateOne(
        { _id: id, revokedAt: { $exists: false } },
        { $set: { revokedAt: new Date(), revokedBy: req.user!.id } },
      )
      sendSuccess(res, null, 'Impersonation session ended')
    } catch (err) { next(err) }
  })

/* The kill switch. Ends every live impersonation session at once — the thing
   you reach for when you do not yet know which one is the problem. */
router.post('/impersonation-sessions/revoke-all', requireRole('super_admin'),
  audit('user.impersonate.revoke', 'ImpersonationSession'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ImpersonationSessionModel } = await import('@/models/schema.ts')
      const result = await ImpersonationSessionModel.updateMany(
        { revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
        { $set: { revokedAt: new Date(), revokedBy: req.user!.id } },
      )
      sendSuccess(res, { revoked: result.modifiedCount }, 'All impersonation sessions ended')
    } catch (err) { next(err) }
  })

/* ── Device whitelist (two-device limit) ─────────────────────────────────
   Students are capped at two devices (enforced in auth.service at login and
   refresh). This is the approval side: list a student's devices, approve a
   pending second device, or revoke one to free a slot. Org admins see and act
   on their own academy only; super_admin sees all. */
const DEVICE_STATUSES = ['pending', 'approved', 'revoked'] as const

/* ─── The switch itself ──────────────────────────────────────────

   READ is open to any admin: the Devices page has to be able to say whether
   the queue it is showing is actually enforcing anything. An org admin
   looking at a list of pending requests that cannot block anyone needs to
   know that.

   WRITE is super_admin only, and deliberately not a permission an org admin
   can be granted. This is one global switch across every academy — a Dubai
   admin turning it off would be turning it off for Bangalore too — and it
   disables a security control, so it belongs to whoever owns the platform
   rather than to whoever owns an academy. */
router.get('/settings/device-limit', requireAnyAdmin, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    sendSuccess(res, await deviceLimitMeta())
  } catch (err) { next(err) }
})

const deviceLimitSchema = z.object({ enabled: z.boolean() })

router.patch('/settings/device-limit',
  requireRole('super_admin'),
  validate(deviceLimitSchema),
  audit('settings.device-limit', 'SystemSetting', undefined, r => ({ enabled: r.body.enabled })),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const enabled = await setDeviceLimitEnabled(Boolean(req.body.enabled), req.user!.id)
      sendSuccess(res, await deviceLimitMeta(),
        enabled
          ? 'Device limit is now enforced'
          : 'Device limit is now off — students can sign in on any device')
    } catch (err) { next(err) }
  })

router.get('/devices', requireAnyAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const statusRaw = String(req.query['status'] ?? '')
    const status = DEVICE_STATUSES.find(s => s === statusRaw)
    const orgId = req.user!.role === 'super_admin' ? undefined : req.user!.organizationId
    /* A department's sub_admin: its own students' devices only (plan.md §10),
       resolved to owner ids first so the list joins nothing else. */
    const reach = await studentReachClause(req)
    let ownerIds: MongoTypes.ObjectId[] | undefined
    if (reach) {
      const { UserModel } = await import('@/models/schema.ts')
      ownerIds = await UserModel.distinct('_id', reach) as unknown as MongoTypes.ObjectId[]
    }
    const paged = pageAsked(req.query)
    const { devices, total } = await adminListDevices({ status, organizationId: orgId ?? undefined, ownerIds, paged })
    sendSuccess(res, devices, undefined, 200, paged && buildPaginationMeta(total ?? 0, paged.page, paged.per_page))
  } catch (err) { next(err) }
})

/* A department's sub_admin approves and revokes its own students' devices
   only — another department's answers 404, like another academy's. */
async function deviceOwnerReachable(req: Request, deviceId: string): Promise<boolean> {
  if (!isDepartmentScoped(req)) return true
  const { Types } = await import('mongoose')
  if (!Types.ObjectId.isValid(deviceId)) return false
  const { DeviceModel, UserModel } = await import('@/models/schema.ts')
  const device = await DeviceModel.findById(deviceId).select('userId').lean<{ userId?: unknown }>()
  if (!device?.userId) return false
  const owner = await UserModel.findById(String(device.userId))
    .select('category categories enrollmentStatus enrollmentApplication.programs').lean<Parameters<typeof mayAccessStudent>[1]>()
  return mayAccessStudent(req, owner)
}

router.patch('/devices/:id/approve', requireAnyAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!(await deviceOwnerReachable(req, String(req.params['id'] ?? '')))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Device not found' } })
      return
    }
    const orgId = req.user!.role === 'super_admin' ? undefined : req.user!.organizationId
    const result = await adminApproveDevice(String(req.params['id'] ?? ''), req.user!.id, orgId ?? undefined)
    if (!result.ok) {
      if (result.reason === 'limit') {
        res.status(409).json({ success: false, error: { code: 'DEVICE_LIMIT', message: 'This student already has two approved devices. Revoke one first.' } })
        return
      }
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Device not found' } })
      return
    }
    sendSuccess(res, null, 'Device approved')
  } catch (err) { next(err) }
})

router.patch('/devices/:id/revoke', requireAnyAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!(await deviceOwnerReachable(req, String(req.params['id'] ?? '')))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Device not found' } })
      return
    }
    const orgId = req.user!.role === 'super_admin' ? undefined : req.user!.organizationId
    const result = await adminRevokeDevice(String(req.params['id'] ?? ''), orgId ?? undefined)
    if (!result.ok) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Device not found' } })
      return
    }
    sendSuccess(res, null, 'Device revoked')
  } catch (err) { next(err) }
})

/* ── Enrollment requests (student approval workflow) ─────────────────────
   a programme-scoped sub_admin approves or cancels student signups
   for their program. super_admin / admin manage all.
──────────────────────────────────────────────────────────────────────── */
const enrollmentRequestQuerySchema = z.object({
  status:   z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('pending'),
  category: z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']).optional(),
  page:     z.coerce.number().min(1).default(1),
  per_page: z.coerce.number().min(1).max(100).default(20),
  /* Where the student's enrolment stands in finance (2026-10-13): none raised,
     waiting for approval, sent back, approved. */
  finance:  z.enum(['none', 'pending', 'returned', 'approved']).optional(),
  /* A name, an email or a phone; and whether they may sign in. */
  search:   z.string().trim().max(100).optional(),
  blocked:  z.enum(['yes', 'no']).optional(),
})

const salesStatusSchema = z.object({ ids: z.array(z.string()).min(1).max(100) })

const approveEnrollmentSchema = z.object({
  categories: z.array(z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma'])).optional(),
})

const rejectEnrollmentSchema = z.object({
  reason: z.string().min(5, 'Please provide a reason (min 5 characters)').max(1000),
})

router.get ('/enrollment-requests',
  requireAnyAdmin,
  validate(enrollmentRequestQuerySchema, 'query'),
  ctrl.listEnrollmentRequests,
)
/* Which sales CRM has each of these students as a lead, and their enrolment in
   finance (2026-10-13) — a page of Enrollment Requests at a time. Read-only. */
router.post('/enrollment-requests/sales-status',
  requireAnyAdmin,
  validate(salesStatusSchema),
  ctrl.enrollmentRequestsSalesStatus,
)
/* ─── The finance check's switch ─────────────────────────────────
   Whether approving by hand asks finance first. Off by default. Read by any
   admin, so Enrollment Requests can say whether it is on; flipped only by a
   super admin — one switch for every academy, like the device limit. */
router.get('/settings/finance-check', requireAnyAdmin, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    sendSuccess(res, await financeCheckMeta())
  } catch (err) { next(err) }
})

const financeCheckSwitchSchema = z.object({ enabled: z.boolean() })

router.patch('/settings/finance-check',
  requireRole('super_admin'),
  validate(financeCheckSwitchSchema),
  audit('settings.finance-check', 'SystemSetting', undefined, r => ({ enabled: r.body.enabled })),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const enabled = await setFinanceCheckEnabled(Boolean(req.body.enabled), req.user!.id)
      sendSuccess(res, await financeCheckMeta(),
        enabled
          ? 'Finance check is on — a student is approved only when finance knows their email'
          : 'Finance check is off — approving no longer asks finance')
    } catch (err) { next(err) }
  })

/* What finance says about a student, for the Approve dialog to show before
   anybody clicks. Only a preview: approving asks finance again. While the
   check is off finance is not asked: `enforced: false`, and no answer. */
router.get('/enrollment-requests/:userId/finance-check', requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { UserModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const userId = String(req.params['userId'] ?? '')
    if (!Types.ObjectId.isValid(userId)) {
      res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid user ID' } }); return
    }
    const user = await UserModel.findById(userId).select('email').lean()
    if (!user) { res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User not found' } }); return }
    if (!(await isFinanceCheckEnabled())) {
      sendSuccess(res, { enforced: false, exists: null, organizations: [] }); return
    }
    const { checkFinanceCustomer, financeCheckFailure } = await import('@/services/financeCustomerCheck.service.ts')
    try {
      sendSuccess(res, { enforced: true, ...await checkFinanceCustomer(String(user.email ?? '')) })
    } catch (err) {
      const failure = financeCheckFailure(err)
      res.status(failure.status).json({ success: false, error: { code: failure.code, message: failure.message } })
    }
  } catch (err) { next(err) }
})
router.patch('/enrollment-requests/:userId/approve',         requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), validate(approveEnrollmentSchema), ctrl.approveEnrollment)
router.patch('/enrollment-requests/:userId/reject',          requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), validate(rejectEnrollmentSchema),  ctrl.rejectEnrollment)
router.patch('/enrollment-requests/:userId/cancel',          requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), validate(rejectEnrollmentSchema),  ctrl.rejectEnrollment)
router.patch('/enrollment-requests/:userId/revoke-to-viewer', requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), ctrl.revokeToViewer)

const removeCategorySchema = z.object({
  category: z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']),
})
router.patch('/enrollment-requests/:userId/remove-category', requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), validate(removeCategorySchema), ctrl.removeEnrollmentCategory)

/* Identity scans arrive as a `kyc/` key (H-11), the photo as a URL on our own
   storage. `z.string().url()` here rejected every key the upload endpoint
   returns, so admin re-uploads answered 422. See utils/documentRef.ts. */
const enrollmentDocsAdminSchema = z.object({
  passportUrl: documentRef,
  idDocUrl:    documentRef,
  photoUrl:    documentRef,
})
router.patch('/enrollment-requests/:userId/docs', requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), validate(enrollmentDocsAdminSchema), ctrl.updateStudentDocs)

/* ─── Express Members ─────────────────────────────── */
const expressMembersQuerySchema = z.object({
  page:     z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(500).default(20),
  status:   z.enum(['all', 'active', 'blocked']).default('all'),
  search:   z.string().trim().optional(),
})
router.get   ('/express-members',            requireAnyAdmin, validate(expressMembersQuerySchema, 'query'), ctrl.listExpressMembers)
router.patch ('/express-members/:userId/block', requireAnyAdmin, requireSameOrgUser('userId'), requireDepartmentApplicant('userId'), ctrl.blockExpressMember)
router.delete('/express-members/:userId',    requireAdmin,    requireSameOrgUser('userId'), ctrl.deleteExpressMember)

/* ── Category-scope guards for enrollment management ──────────────
   Full admins (super_admin/admin) are unrestricted. Category-scoped
   callers (sub_admin, whose programme comes from `program`) may only
   touch students and courses within their own program — mirrors the pattern already used by rejectEnrollment
   (this file) and SectionService.assertCourseEditable. Always compare
   against req.user.categoryScope (already normalized to the hyphenated
   '4x-trading'|'digital-marketing'|'ai' form), never req.user.program
   directly — program uses a different naming scheme. */
function isFullAdmin(role: string): boolean {
  return role === 'super_admin' || role === 'admin'
}

async function courseMatchesScope(courseId: string, scope: string): Promise<boolean> {
  const { CourseModel } = await import('@/models/schema.ts')
  const course = await CourseModel.findById(courseId).select('program').lean()
  return !!course && (course as any).program === scope
}

async function studentMatchesScope(studentId: string, scope: string): Promise<boolean> {
  const { UserModel } = await import('@/models/schema.ts')
  const student = await UserModel.findById(studentId).select('category categories').lean()
  const cats: string[] = (student as any)?.categories?.length
    ? (student as any).categories
    : ((student as any)?.category ? [(student as any).category] : [])
  return cats.includes(scope)
}

/* ── May this caller act on this live session? ────────────────────
   The same two gates LiveClassController.#canManage applies, in the same
   order — academy first for everyone below super_admin, then ownership for
   instructors — reachable from the routes in THIS file that address a session
   indirectly (a booking id, a feedback id). Those routes had no check at all,
   so any instructor or staff account in either academy could rewrite another
   academy's attendance or read its feedback (P-05, P-12).

   The session's own instructorId is the sole authority; the parent course's
   owner is consulted only when the session names nobody, which is legacy data
   from before the field was populated (N-10). */
async function callerMayManageSession(req: Request, liveClassId: unknown): Promise<boolean> {
  if (req.user!.role === 'super_admin') return true

  const { LiveClassModel, CourseModel } = await import('@/models/schema.ts')
  const { Types } = await import('mongoose')

  const id = String(liveClassId ?? '')
  if (!Types.ObjectId.isValid(id)) return false

  const live = await LiveClassModel.findById(id)
    .select('instructorId courseId organizationId').lean()
  if (!live) return false

  /* Assignment first. For the instructor this session NAMES, the academy wall
     is asking the wrong question — a LENT instructor's borrowed-academy
     sessions sit on the far side of their own academy by design, so checking
     tenancy first refused attendance, cancellation and feedback on exactly the
     classes lending them exists to create. See instructorOwnsSession in
     utils/tenancy.ts. Anyone who is NOT the assigned instructor, including an
     instructor holding a colleague's session id, still meets the wall. */
  const owns = await instructorOwnsSession(req, live)

  if (!owns && !(await callerMayAccess(req, (live as { organizationId?: unknown }).organizationId))) {
    return false
  }

  if (req.user!.role !== 'instructor') return true
  return owns
}

/* ── May this caller act on THIS SEAT? ─────────────────────────────────────
   A narrower sibling of callerMayManageSession, and deliberately the ONLY
   write carve-out this feature adds.

   Managing the CLASS stays with the academy that owns it: editing, moving,
   cancelling and deleting all still route through the untouched funnels and
   still answer 404 across the wall. But a guest academy with forty of its own
   students in a shared room has to be able to mark them present and release a
   seat somebody took by mistake. Refusing that means their staff can see their
   students on the class and do nothing about them, which is not a tenable
   product answer.

   NARROW IN THREE INDEPENDENT WAYS:
     · the class must actually SERVE the caller's academy — owner or named
       guest cohort;
     · the SEAT must be stamped with the caller's academy, so a Bangalore admin
       can only touch Bangalore's seats on that class;
     · everything that is not one of the three seat routes still goes through
       callerMayManageSession, untouched.

   The seat stamp is read, never re-derived. A student's entitlement can change
   after they book, and re-deriving would hand one academy authority over the
   other's seat. */
async function callerMayManageSeat(
  req:     Request,
  booking: { liveClassId?: unknown; seatOrganizationId?: unknown },
): Promise<boolean> {
  if (await callerMayManageSession(req, booking.liveClassId)) return true

  const caller = await callerOrgForRead(req)
  if (caller.gone || !caller.org) return false
  if (!booking.seatOrganizationId) return false
  if (String(booking.seatOrganizationId) !== String(caller.org)) return false

  const { LiveClassModel } = await import('@/models/schema.ts')
  const live = await LiveClassModel.findById(String(booking.liveClassId ?? ''))
    .select('organizationId guestCohorts').lean()
  return classServesOrg(live as never, caller.org)
}

/* ── May this caller act on this student's records? ───────────────
   Wraps callerMayAccess for the routes that reach a user indirectly (via an
   enrolment, a booking). requireSameOrgUser already covers the routes that
   take a user id in the path. */
async function callerMayAccessUser(req: Request, userId: unknown): Promise<boolean> {
  const { UserModel } = await import('@/models/schema.ts')
  const { Types } = await import('mongoose')

  const id = String(userId ?? '')
  if (!Types.ObjectId.isValid(id)) return false

  const target = await UserModel.findById(id).select('organizationId').lean()
  if (!target) return false
  return callerMayAccess(req, (target as { organizationId?: unknown }).organizationId)
}

/* GET /admin/users/:id/enrollments — list a student's course enrollments */
router.get('/users/:id/enrollments', requireAnyAdmin, requireSameOrgUser('id'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { EnrollmentModel } = await import('@/models/schema.ts')
      const { Types } = await import('mongoose')
      const studentId = req.params['id'] as string
      if (!Types.ObjectId.isValid(studentId)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid user ID' } })
        return
      }
      if (!isFullAdmin(req.user!.role)) {
        const scope = req.user!.categoryScope
        if (!scope || !(await studentMatchesScope(studentId, scope))) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only view students in your own program.' } })
          return
        }
      }
      /* A student in two departments shows a sub_admin only their own
         department's courses (plan.md §10): the student is reachable, the
         other department's enrolments are not. */
      const enrolFilter: Record<string, unknown> = { userId: new Types.ObjectId(studentId) }
      andFilter(enrolFilter, await courseIdClause(req))
      const enrollments = await EnrollmentModel.find(enrolFilter)
        .populate('courseId', 'id title thumbnailUrl')
        .lean({ virtuals: true })
      /* What an enrolment cost, what was paid and the receipt are money, and
         money here is for the people who may see a student's orders
         (requireAdmin on /users/:id/orders) — not for every admin role that can
         see which courses somebody is on. */
      sendSuccess(res, isFullAdmin(req.user!.role) ? enrollments : enrollments.map(({ feeSummary: _fees, ...rest }) => rest))
    } catch (err) { next(err) }
  },
)

/* ────────────────────────────────────────────────────────────────────────────
   GET /admin/courses/:id/students — who is in this course, and how they got in
   ────────────────────────────────────────────────────────────────────────────
   The reverse of /users/:id/enrollments, which was the only direction that
   existed: enrolments could be listed per student but never per course, so
   "who is on this course" had no answer short of a database query.

   `source` is read from the enrolment, not recomputed here. Deriving it at
   read time would mean re-guessing on every request the thing that is only
   knowable at write time — and would quietly disagree with the stored value
   the moment the two rules drifted. Rows written before the field exists read
   as 'unknown' until scripts/backfill-enrollment-source.ts has run.
──────────────────────────────────────────────────────────────────────────── */
router.get('/courses/:id/students', requireAnyAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { EnrollmentModel, CourseModel } = await import('@/models/schema.ts')
      const { Types } = await import('mongoose')

      const courseId = String(req.params['id'] ?? '')
      if (!Types.ObjectId.isValid(courseId)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid course ID' } })
        return
      }

      /* Tenancy first: a course belonging to another academy must not leak its
         roster, and the roster is the part that names real people. */
      const course = await CourseModel.findById(courseId)
        .select('title organizationId program sharedAcademies').lean() as
          { title?: string; organizationId?: unknown; program?: string; sharedAcademies?: boolean } | null
      if (!course) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Course not found' } })
        return
      }
      /* Every role below super_admin — an academy `admin` included. This used
         to be skipped for `admin`, so one academy's admin could read the
         other's course rosters. */
      if (req.user!.role !== 'super_admin') {
        const sameOrg = !course.organizationId
          || (course as { sharedAcademies?: boolean }).sharedAcademies === true
          || String(course.organizationId) === String(req.user!.organizationId ?? '')
        if (!sameOrg) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'This course belongs to another academy.' } })
          return
        }
      }
      /* Department next (plan.md §10): another department's roster is as
         private as another academy's — and answers 404, never confirming it. */
      if (!mayAccessDepartment(req, course.program)) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Course not found' } })
        return
      }

      const page    = Math.max(1, parseInt(String(req.query['page'] ?? '1'), 10) || 1)
      const perPage = Math.min(100, Math.max(1, parseInt(String(req.query['per_page'] ?? '25'), 10) || 25))
      const search  = String(req.query['search'] ?? '').trim()
      const source  = String(req.query['source'] ?? '').trim()

      const match: Record<string, unknown> = { courseId: new Types.ObjectId(courseId) }
      if (source && source !== 'all') match['source'] = source

      const pipeline: import('mongoose').PipelineStage[] = [
        { $match: match },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'student' } },
        /* An enrolment whose user has been deleted has nothing to show, so it
           cannot appear as a row — but it is still counted by the course's
           enrolledCount, and dropping it silently would make the list
           disagree with the tile above it with no explanation. It is counted
           separately instead and reported as `orphaned`. */
        { $unwind: { path: '$student', preserveNullAndEmptyArrays: true } },
      ]

      /* A course shared by both academies: the OTHER academy's staff see only
         their own students on it — the home academy's roster stays private. */
      if (req.user!.role !== 'super_admin' && course.organizationId && req.user!.organizationId
          && String(course.organizationId) !== String(req.user!.organizationId)) {
        pipeline.push({ $match: { 'student.organizationId': new Types.ObjectId(String(req.user!.organizationId)) } })
      }

      /* Search runs after the join because it looks at the student, not the
         enrolment. */
      if (search) {
        const rx = search.slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        pipeline.push({ $match: { $or: [
          { 'student.name':  { $regex: rx, $options: 'i' } },
          { 'student.email': { $regex: rx, $options: 'i' } },
        ] } })
      }

      pipeline.push(
        { $sort: { enrolledAt: -1 } },
        { $facet: {
          rows: [
            { $match: { student: { $ne: null } } },
            { $skip: (page - 1) * perPage },
            { $limit: perPage },
            { $project: {
              _id: 1, source: 1, status: 1, enrolledAt: 1,
              /* The sales CRM that sold it, where finance enrolled them. */
              salesCrm: 1,
              /* Older rows pre-date the field and would otherwise reach the
                 UI as undefined. */
              progressPercent: { $ifNull: ['$progressPercent', 0] },
              student: {
                id: '$student._id', name: '$student.name', email: '$student.email',
                phone: '$student.phone', avatarUrl: '$student.avatarUrl',
                enrollmentStatus: '$student.enrollmentStatus', isActive: '$student.isActive',
                /* Their CS and CS team in CS Portal. */
                tetraCs: '$student.tetraCs',
              },
            } },
          ],
          total: [{ $match: { student: { $ne: null } } }, { $count: 'n' }],
        } },
      )

      /* ── The chip counts and the orphan tally describe the COURSE, so they
            run on their own pipeline rather than inside the facet above.

            Sharing the facet meant they inherited `source` and `search`, and
            the chips are what you click to CHANGE the source: filtering to
            Purchased rebuilt the row as "All 2 · Purchased 2", the Unknown
            chip vanished, and there was no way back to it. "All" also stopped
            meaning all. The orphan notice disappeared for the same reason,
            which is worse than it sounds — it is the explanation for why the
            list is shorter than the tile. ─────────────────────────────── */
      const overview: import('mongoose').PipelineStage[] = [
        { $match: { courseId: new Types.ObjectId(courseId) } },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'student' } },
        { $unwind: { path: '$student', preserveNullAndEmptyArrays: true } },
        { $facet: {
          orphaned: [{ $match: { student: null } }, { $count: 'n' }],
          bySource: [
            { $match: { student: { $ne: null } } },
            { $group: { _id: '$source', n: { $sum: 1 } } },
          ],
        } },
      ]

      const [[agg], [counts]] = await Promise.all([
        EnrollmentModel.aggregate(pipeline),
        EnrollmentModel.aggregate(overview),
      ])
      const total = agg?.total?.[0]?.n ?? 0
      const bySource = Object.fromEntries(
        (counts?.bySource ?? []).map((b: { _id: string | null; n: number }) => [b._id ?? 'unknown', b.n]),
      )

      const totalPages = Math.max(1, Math.ceil(total / perPage))
      sendSuccess(res, {
        courseTitle: course.title ?? '',
        rows: agg?.rows ?? [],
        bySource,
        /* Enrolments pointing at deleted accounts. Surfaced rather than
           swallowed: they are why this list can be shorter than the
           course's enrolled count. */
        orphaned: counts?.orphaned?.[0]?.n ?? 0,
      }, undefined, 200, {
        total_count: total,
        page,
        per_page:    perPage,
        total_pages: totalPages,
        has_next:    page < totalPages,
        has_prev:    page > 1,
      })
    } catch (err) { next(err) }
  },
)

/* GET /admin/users/:id/orders — list a student's purchase history */
/* Tenancy is enforced by requireSameOrgUser — previously hand-rolled here,
   which made it a fifth copy of the same rule and one that missed the
   deleted-account case. */
router.get('/users/:id/orders', requireAdmin, requireSameOrgUser('id'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orders = await orderSvc.listForUser(String(req.params['id'] ?? ''))
      sendSuccess(res, orders)
    } catch (err) { next(err) }
  },
)

/* POST /admin/users/:id/enrollments — enroll student in a course */
const enrollCreateSchema = z.object({ courseId: z.string().min(1) })

router.post('/users/:id/enrollments', requireAnyAdmin, requireSameOrgUser('id'), validate(enrollCreateSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { EnrollmentModel, CourseModel } = await import('@/models/schema.ts')
      const { Types } = await import('mongoose')
      const userId   = req.params['id'] as string
      const courseId = (req.body as { courseId: string }).courseId
      if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(courseId)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid ID' } })
        return
      }
      if (!isFullAdmin(req.user!.role)) {
        const scope = req.user!.categoryScope
        const ok = !!scope && await courseMatchesScope(courseId, scope) && await studentMatchesScope(userId, scope)
        if (!ok) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only enroll students who are in your own program into courses within your own program.' } })
          return
        }
      }
      /* The OTHER academy's copy of a course the student's own academy runs. */
      {
        const { UserModel } = await import('@/models/schema.ts')
        const student = await UserModel.findById(userId).select('organizationId role').lean<{ organizationId?: unknown; role?: string }>()
        const own = student?.role === 'student' ? await wrongAcademyCopy(student.organizationId, courseId) : null
        if (own) {
          res.status(409).json({ success: false, error: { code: 'WRONG_ACADEMY_COPY', message: wrongAcademyMessage(own) } })
          return
        }
      }
      /* Admin override — bypass published/paid checks; idempotent */
      const existing = await EnrollmentModel.findOne({
        userId:   new Types.ObjectId(userId),
        courseId: new Types.ObjectId(courseId),
      }).populate('courseId', 'id title thumbnailUrl').lean({ virtuals: true })
      if (existing) {
        sendSuccess(res, existing, 'Already enrolled')
        return
      }
      const doc = await EnrollmentModel.create({
        userId:   new Types.ObjectId(userId),
        courseId: new Types.ObjectId(courseId),
        source:   'admin',
      })
      /* Keep the denormalised counter in step. It is maintained on the
         self-enrol and purchase paths but was never touched here, so every
         admin enrolment left the catalogue's student count one short. */
      await CourseModel.updateOne({ _id: new Types.ObjectId(courseId) }, { $inc: { enrolledCount: 1 } })
      const populated = await EnrollmentModel.findById(doc._id)
        .populate('courseId', 'id title thumbnailUrl')
        .lean({ virtuals: true })
      sendSuccess(res, populated, 'Enrolled', 201)
    } catch (err) { next(err) }
  },
)

/* DELETE /admin/enrollments/:id — remove an enrollment */
router.delete('/enrollments/:id', requireAnyAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { EnrollmentModel, CourseModel } = await import('@/models/schema.ts')
      const existing = await EnrollmentModel.findById(req.params['id']).select('courseId userId').lean()
      if (!existing) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Enrollment not found' } })
        return
      }
      /* TENANCY FIRST (P-11). The programme check below is skipped entirely by
         isFullAdmin — which includes the org-scoped `admin` role — so without
         this a Dubai admin could revoke a Bangalore student's paid access by
         id. Same shape as N-11: a guard that exempts `admin` before academy is
         ever considered. */
      if (!(await callerMayAccessUser(req, existing.userId))) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Enrollment not found' } })
        return
      }
      if (!isFullAdmin(req.user!.role)) {
        const scope = req.user!.categoryScope
        const ok = !!scope
          && await courseMatchesScope(String(existing.courseId), scope)
          && await studentMatchesScope(String(existing.userId), scope)
        if (!ok) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only manage enrollments within your own program.' } })
          return
        }
      }
      await EnrollmentModel.findByIdAndDelete(req.params['id'])
      /* Down as well as up: nothing decremented this counter anywhere, so it
         could only ever grow. `existing` was already loaded above for the
         scope check, so the course id costs nothing here. */
      if (existing?.courseId) {
        await CourseModel.updateOne({ _id: existing.courseId }, { $inc: { enrolledCount: -1 } })
      }
      sendSuccess(res, null, 'Enrollment removed')
    } catch (err) { next(err) }
  },
)

/* PATCH /admin/enrollments/:id — update blocked lessons for one enrollment */
const enrollmentUpdateSchema = z.object({
  blockedLessons: z.array(z.string()),
})

router.patch('/enrollments/:id', requireAnyAdmin, validate(enrollmentUpdateSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { EnrollmentModel } = await import('@/models/schema.ts')
      const { Types } = await import('mongoose')
      const existing = await EnrollmentModel.findById(req.params['id']).select('courseId userId').lean()
      if (!existing) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Enrollment not found' } })
        return
      }
      /* TENANCY FIRST (P-11) — see the DELETE route above. blockedLessons is
         what gates module-level access, so this is a write to another
         academy's access control, not just to a record. */
      if (!(await callerMayAccessUser(req, existing.userId))) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Enrollment not found' } })
        return
      }
      if (!isFullAdmin(req.user!.role)) {
        const scope = req.user!.categoryScope
        const ok = !!scope
          && await courseMatchesScope(String(existing.courseId), scope)
          && await studentMatchesScope(String(existing.userId), scope)
        if (!ok) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only manage enrollments within your own program.' } })
          return
        }
      }
      const { blockedLessons } = req.body as { blockedLessons: string[] }
      const blockedObjectIds = blockedLessons
        .filter((id: string) => Types.ObjectId.isValid(id))
        .map((id: string) => new Types.ObjectId(id))
      const enrollment = await EnrollmentModel.findByIdAndUpdate(
        req.params['id'],
        { blockedLessons: blockedObjectIds },
        { new: true },
      ).populate('courseId', 'id title thumbnailUrl').lean({ virtuals: true })
      sendSuccess(res, enrollment)
    } catch (err) { next(err) }
  },
)

/* ─── Reviews (admin-only) ────────────────────────── */
router.get   ('/reviews', requirePermission('reviews','list'),     requireAdmin, ctrl.listReviews)
router.delete('/reviews/:id', requirePermission('reviews','delete'), requireAdmin, audit('review.delete', 'Review', r => String(r.params['id'] ?? '')), ctrl.deleteReview)

/* Who may reach a class recording.
   
   A recording IS the class, after the fact — and watching it is arguably the
   more sensitive of the two, because it is reviewable at leisure. So the gate
   is the SAME set that decides who may enter the live room, imported rather
   than restated so the two cannot drift apart.
   
   That deliberately excludes `support`: support staff handle tickets in the
   LMS, while their meeting-side duties live in the meeting platform under its
   own customer_service tier. A role that may not walk into a classroom has no
   business reviewing the tape of one. */
async function requireClassroomAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { ADMIN_OBSERVER_ROLES } = await import('@/services/liveClassJoin.service.ts')
  if (!ADMIN_OBSERVER_ROLES.has(req.user!.role)) {
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: 'Class recordings are not available for your role.' },
    })
    return
  }
  next()
}

/* Recordings for instructors too (the user, 2026-12-04: "recording page access give to the instructor also" — every
   recording of their own academy, watch only). An instructor with no academy is refused rather than shown all. */
async function requireRecordingsAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.user!.role === 'instructor') {
    if (!req.user!.organizationId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Your account has no academy, so there are no recordings to show.' } })
      return
    }
    next(); return
  }
  return requireClassroomAccess(req, res, next)
}

/* ─── Class recordings ────────────────────────────────────────────────────
   Every recorded live class in one place. super_admin sees all academies;
   everyone else is scoped to their own, matching every other admin listing.

   The URL is NOT stored — see cltWebhook.service.ts. A separate call mints a
   short-lived link at play time, so a stale presign can never be served.
──────────────────────────────────────────────────────────────────────────── */
/* Which recorded classes this admin may see: the listing's rules, shared with the filter choices below so a dropdown
   never offers a course or mentor whose recordings the list would then refuse. */
async function recordingsScopeFilter(req: Request): Promise<Record<string, unknown>> {
  const { Types } = await import('mongoose')
  const filter: Record<string, unknown> = {}
  andFilter(filter, { $or: [{ cltRecordingId: { $exists: true } }, { recordingUrl: { $exists: true, $nin: [null, ''] } }] })
  const orgId = req.user!.organizationId
  /* Keyed off orgId being SET, not off role: a super_admin who has picked
     an academy via the topbar's org switcher (X-Organization-Id, read by
     authenticateAdmin) must be scoped to it exactly like anybody else —
     the comment two lines up already said so, but `role !== 'super_admin'`
     here unconditionally skipped this branch for every super_admin
     regardless of what the switcher sent, leaking every academy's
     recordings into a switcher-scoped view. Same bug class already fixed
     in classAssignment.service.ts's #reach()/#reviewable(). */
  if (orgId && Types.ObjectId.isValid(orgId)) {
    /* CLASSES THIS ACADEMY IS SERVED BY, not only the ones it owns — the
       same widening the console list, the calendar and the bookings roster
       already carry. Strict ownership meant a guest academy could send its
       students into a shared class, mark their attendance, and then not be
       able to review the recording of the hour they sat in. The recording is
       the class; whoever may see the class may see it. */
    andFilter(filter, servedClassFilter(orgId))
  }

  /* Programme scope, mirroring assertAdminMayObserve: a sub_admin who may not
     ENTER a JURA class must not be able to WATCH it afterwards either. The
     recording is the class. Scope lives on the course, so this resolves the
     caller's programme to a course id set first. */
  const scope = req.user!.categoryScope
  if (isDepartmentScoped(req)) {
    /* A department's sub_admin: the shared rule, both arms tied to the
       caller's own academy (plan.md §10). The guest arm below matched a
       guest cohort course from ANY academy. */
    andFilter(filter, await liveClassClause(req))
  } else if (scope) {
    const { CourseModel } = await import('@/models/schema.ts')
    const scoped = await CourseModel.find({ program: scope }).select('_id').lean()
    const ids = scoped.map(c => c._id)
    /* The guest door's course counts as "this programme" here too, for the
       reason set out on the same narrowing in liveClass.repository.ts: a
       guest academy's programme-scoped admin holds their OWN course and never
       the host's, so asking only about `courseId` hid every shared class from
       them. Composed under $and, because `title` search and the status terms
       are assigned above and an assignment to $or would drop them. */
    andFilter(filter, CROSS_ORG_CLASSES_ENABLED
      ? { $or: [{ courseId: { $in: ids } }, { 'guestCohorts.courseId': { $in: ids } }] }
      : { courseId: { $in: ids } })
  }

  return filter
}

router.get('/recordings', requireInstructor, requireRecordingsAccess, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { LiveClassModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const { page, per_page } = parsePagination(req.query as Record<string, unknown>)

    /* The classroom's own recordings (cltRecordingId, played through CLT below) and, since 2026-11-18, every other
       class with a recording link saved on it — a Google Meet recording in Drive (reminders.job.ts
       runRecordingPoller) or the in-app stream's. Those open their link instead. */
    const filter = await recordingsScopeFilter(req)
    /* Escaped and capped: typed text, not a pattern — "(" used to answer 500,
       and a crafted pattern could tie the database up. */
    const search = String((req.query as Record<string, string>)['search'] ?? '').trim().slice(0, 100)
    if (search) filter['title'] = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
    /* The page's filters (2026-11-27: "module based, course based, language based, instructor based and date range").
       Ids are checked before they reach a query; a date is a Dubai day, the 'to' day included whole. */
    const q = req.query as Record<string, string | undefined>
    const idOf = (v: string | undefined) => (v && Types.ObjectId.isValid(v) ? new Types.ObjectId(v) : null)
    const courseId = idOf(q['courseId']), sectionId = idOf(q['sectionId']), instructorId = idOf(q['instructorId'])
    if (courseId)     andFilter(filter, { courseId })
    if (sectionId)    andFilter(filter, { sectionId })
    if (instructorId) andFilter(filter, { instructorId })
    const language = String(q['language'] ?? '').trim().slice(0, 40)
    if (language) andFilter(filter, language === 'English'
      ? { $or: [{ language: 'English' }, { language: { $exists: false } }, { language: null }, { language: '' }] }
      : { language })
    const day = (v: string | undefined) => {
      if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
      const d = new Date(`${v}T00:00:00+04:00`)
      return Number.isNaN(d.getTime()) ? null : d          // 2026-13-99 has the shape and is still not a day
    }
    const from = day(q['from']), toDay = day(q['to'])
    if (from || toDay) andFilter(filter, { scheduledStart: {
      ...(from ? { $gte: from } : {}), ...(toDay ? { $lt: new Date(toDay.getTime() + 86_400_000) } : {}) } })

    const [docs, totalCount] = await Promise.all([
      LiveClassModel.find(filter)
        .sort({ endedAt: -1, scheduledStart: -1 })
        .skip((page - 1) * per_page).limit(per_page)
        .populate('instructorId', 'name email')
        .populate('courseId', 'title slug')
        .populate('sectionId', 'title')
        .lean(),
      LiveClassModel.countDocuments(filter),
    ])

    const rows = (docs as any[]).map(d => ({
      id:              String(d._id),
      title:           d.title,
      scheduledStart:  d.scheduledStart,
      endedAt:         d.endedAt ?? null,
      durationMins:    d.durationMins,
      recordingSecs:   d.recordingDurationSecs ?? null,
      cltRecordingId:  d.cltRecordingId ?? null,
      /* Opened as it is when there is no classroom recording to mint a playback link for. A classroom recording
         never carries one — its link is minted on play. */
      ...(d.cltRecordingId ? {} : { recordingUrl: d.recordingUrl || null }),
      course:          d.courseId ? { id: String(d.courseId._id), title: d.courseId.title } : null,
      instructor:      d.instructorId ? { id: String(d.instructorId._id), name: d.instructorId.name } : null,
      section:         d.sectionId?._id ? { id: String(d.sectionId._id), title: d.sectionId.title } : null,
      language:        d.language || 'English',
      organizationId:  d.organizationId ? String(d.organizationId) : null,
    }))
    sendSuccess(res, rows, undefined, 200, buildPaginationMeta(totalCount, page, per_page))
  } catch (err) { next(err) }
})

/* The choices for the Recordings page's filters: only courses, modules, mentors and languages that have a recording
   this admin may see. Modules only for the course asked about (?courseId=). */
router.get('/recordings/filters', requireInstructor, requireRecordingsAccess, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { LiveClassModel, CourseModel, UserModel, SectionModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const filter = await recordingsScopeFilter(req)
    const [courseIds, instructorIds, languages] = await Promise.all([
      LiveClassModel.distinct('courseId', filter),
      LiveClassModel.distinct('instructorId', filter),
      LiveClassModel.distinct('language', filter),
    ])
    const courseQ = String((req.query as Record<string, string>)['courseId'] ?? '')
    const [courses, instructors, sectionIds] = await Promise.all([
      CourseModel.find({ _id: { $in: courseIds } }).select('title').sort({ title: 1 }).lean() as Promise<any[]>,
      UserModel.find({ _id: { $in: instructorIds } }).select('name').sort({ name: 1 }).lean() as Promise<any[]>,
      Types.ObjectId.isValid(courseQ)
        ? LiveClassModel.distinct('sectionId', { $and: [filter, { courseId: new Types.ObjectId(courseQ) }] })
        : Promise.resolve([]),
    ])
    const sections = sectionIds.length
      ? await SectionModel.find({ _id: { $in: sectionIds } }).select('title order').sort({ order: 1, title: 1 }).lean() as any[]
      : []
    const langs = [...new Set((languages as unknown[]).map(l => (typeof l === 'string' && l.trim() ? l.trim() : 'English')))].sort()
    sendSuccess(res, {
      courses:     courses.map(c => ({ id: String(c._id), title: c.title })),
      instructors: instructors.map(u => ({ id: String(u._id), name: u.name })),
      sections:    sections.map(x => ({ id: String(x._id), title: x.title })),
      languages:   langs,
    })
  } catch (err) { next(err) }
})

/* "Check for new recordings": run the 15-minute recording job now (reminders.job.ts runRecordingPoller — Meet
   classes ended in the last 48 h with no recording yet). It runs in the background, so a slow Google never times
   the page out; the page refreshes its list a minute later. Shares the job's lock, so it never runs twice at once. */
router.post('/recordings/refresh', requireAnyAdmin, requireClassroomAccess, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { runRecordingPoller, countRecordingCandidates, isJobRunning, exclusive } = await import('@/jobs/reminders.job.ts')
    if (isJobRunning('recording-poller')) { sendSuccess(res, { started: false, running: true, classes: 0 }); return }
    const classes = await countRecordingCandidates()
    if (classes > 0) void exclusive('recording-poller', runRecordingPoller)()
    sendSuccess(res, { started: classes > 0, running: false, classes })
  } catch (err) { next(err) }
})

/* Mint a short-lived playback URL. Authorisation happens HERE — reaching CLT
   at all means this LMS admin was allowed to watch. */
router.post('/recordings/:id/playback', requireInstructor, requireRecordingsAccess,
  /* Audited: who watched which class recording is worth being able to answer. */
  audit('recording.view', 'LiveClass', r => String(r.params['id'] ?? '')),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { LiveClassModel } = await import('@/models/schema.ts')
      const { Types } = await import('mongoose')
      const id = String(req.params['id'] ?? '')
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid id' } }); return
      }
      const live = await LiveClassModel.findById(id).lean() as any
      if (!live?.cltRecordingId) {
        res.status(404).json({ success: false, error: { code: 'NO_RECORDING', message: 'This class has no recording.' } }); return
      }
      /* Org scoping, same rule as the listing: a non-super admin must not pull
         a recording from another academy by guessing an id. */
      const orgId = req.user!.organizationId
      if (req.user!.role !== 'super_admin' && orgId && live.organizationId
          && String(live.organizationId) !== String(orgId)) {
        res.status(403).json({ success: false, error: { code: 'WRONG_ACADEMY', message: 'That class belongs to another academy.' } }); return
      }

      /* And the programme wall. Without it the listing hid other programmes
         while this endpoint still served them to anyone who guessed an id —
         a filter is not a permission. */
      const scope = req.user!.categoryScope
      if (isDepartmentScoped(req)) {
        /* A sub_admin: the shared department rule, which also refuses a class
           with no course at all — the check below skipped those (plan.md §10). */
        if (!(await mayAccessLiveClass(req, live as Parameters<typeof mayAccessLiveClass>[1]))) {
          res.status(403).json({ success: false, error: { code: 'OUT_OF_SCOPE', message: 'That class belongs to another programme.' } }); return
        }
      } else if (scope && live.courseId) {
        const { CourseModel } = await import('@/models/schema.ts')
        const course = await CourseModel.findById(String(live.courseId)).select('program').lean()
        if (!course || (course as { program?: string }).program !== scope) {
          res.status(403).json({ success: false, error: { code: 'OUT_OF_SCOPE', message: 'That class belongs to another programme.' } }); return
        }
      }

      const { requestPlaybackUrl } = await import('@/services/clt.service.ts')
      try {
        const out = await requestPlaybackUrl(live.cltRecordingId)
        sendSuccess(res, out, 'Playback link issued')
      } catch (err: any) {
        res.status(503).json({ success: false, error: { code: 'CLT_UNAVAILABLE', message: err?.message ?? 'Could not reach the meeting platform.' } })
      }
    } catch (err) { next(err) }
  })

/* ─── Sections + Lessons (admin + own-course instructor) ─── */
const sectionCreateSchema = z.object({
  title:       z.string().min(1).max(255).trim(),
  description: z.string().max(1000).optional(),
})
const sectionUpdateSchema = z.object({
  title:       z.string().min(1).max(255).trim().optional(),
  description: z.string().max(1000).optional(),
  order:       z.coerce.number().int().min(0).optional(),
})
const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
})

const lessonCreateSchema = z.object({
  sectionId:    z.string().min(1),
  title:        z.string().min(1).max(255).trim(),
  type:         z.enum(['video', 'article', 'quiz']).optional(),
  contentUrl:   z.string().url().or(z.literal('')).optional(),
  contentBody:  z.string().max(20000).optional(),
  durationMins: z.coerce.number().int().min(0).max(60 * 60).optional(),
  isFree:       z.boolean().optional(),
})
const lessonUpdateSchema = lessonCreateSchema
  .omit({ sectionId: true })
  .partial()
  .extend({ order: z.coerce.number().int().min(0).optional() })
const lessonMoveSchema = z.object({
  sectionId: z.string().min(1),
})

router.get   ('/courses/:id/outline',                     ctrl.getOutline)
router.get   ('/courses/:courseId/sections',              ctrl.listSections)
router.post  ('/courses/:courseId/sections',              validate(sectionCreateSchema),  ctrl.createSection)
router.patch ('/sections/:id',                            validate(sectionUpdateSchema),  ctrl.updateSection)
router.delete('/sections/:id',                            ctrl.deleteSection)
router.put   ('/courses/:courseId/sections/reorder',      validate(reorderSchema),        ctrl.reorderSections)

router.post  ('/lessons',                                 validate(lessonCreateSchema),   ctrl.createLesson)
router.patch ('/lessons/:id',                             validate(lessonUpdateSchema),   ctrl.updateLesson)
router.delete('/lessons/:id',                             ctrl.deleteLesson)
router.post  ('/lessons/:id/move',                        validate(lessonMoveSchema),     ctrl.moveLesson)
router.put   ('/sections/:sectionId/lessons/reorder',     validate(reorderSchema),        ctrl.reorderLessons)

/* ─── Live classes ────────────────────────────────── */
/* THE LANGUAGES A CLASS MAY BE TAUGHT IN — and the gate, not a suggestion:
   both the create and update validators below are z.enum over this, so a
   value missing from here cannot be saved however many pickers offer it.

   Tamil is new here and was overdue: admin/src/lib/languages.ts and the
   offline-class modal have both offered it for a while, so choosing Tamil
   produced a 400 from a dropdown that showed it as a normal option.

   "Hindi/English" is a bilingual class rather than a third language. It is
   one stored value on purpose — a class is delivered one way and a student
   filtering for it wants that one thing. The slash is safe: language is
   never a path segment anywhere, and the one key it is joined into
   (groupKeyOf in the client) separates on '|'. */
const LIVE_LANGUAGES = [
  'English', 'Hindi/English', 'Hindi', 'Malayalam', 'Tamil', 'Arabic', 'Urdu',
] as const
/* ── CROSS-ACADEMY COHORTS ──────────────────────────────────────────────
   One class, more than one academy. Each entry is a DOOR: the academy whose
   students may come in, the course of THEIRS they must be enrolled in, and
   optionally the module of that course. Entitlement never compares a value
   from one door against a value from another.

   These two fields were missing from this schema for the whole of phase 2, and
   validate() assigns result.data over the body on a NON-STRICT object — so zod
   STRIPPED them and the route answered 201 having quietly created a
   single-academy class. No error, no log, and four green suites, because every
   one of them authored cohorts through the service or the model rather than
   over HTTP.

   Only SHAPE is checked here. Everything that needs the database — does the
   academy exist, is that course really its course, is that module really that
   course's, is this cohort secretly the host's own academy — lives in
   #assertCohortsUsable in liveClass.service.ts, which zod cannot reach. */
const guestCohortSchema = z.object({
  organizationId: z.string().min(1),
  courseId:       z.string().min(1),
  sectionId:      z.string().optional(),
  /* Coerced like durationMins and sessionCapacity below, because a number
     input hands back a string. .int().min(0) still refuses -1 and 2.9 —
     coercion widens what is ACCEPTED, not what is ALLOWED. */
  seatFloor:      z.coerce.number().int().min(0).max(500),
})

/* Ten is not a technical limit, it is a sanity bound: a class shared with more
   academies than that is a data-entry accident, not a timetable. */
const cohortsField  = z.array(guestCohortSchema).max(10).optional()
const overflowField = z.coerce.number().int().min(0).max(500).optional()

/* The two rules that have to see more than one field at once, so cannot sit on
   a single member. Applied to create AND update — a rule enforced in only one
   of the two is a rule that holds until the first edit. */
const withCohortRules = (o: z.ZodTypeAny) => o
  /* An overflow with nobody to share it with is a number that reaches the
     service and is dropped: create() only enters the allocation branch when
     there is at least one cohort. Refusing it beats repeating the exact
     silent-discard bug this change exists to fix. */
  .refine((v: any) => !(v.overflowSeats != null && !(v.guestCohorts ?? []).length),
    { path: ['overflowSeats'],
      message: 'Overflow seats need at least one guest academy to share them with' })
  /* An in-person class is a room in a building. Admitting another academy's
     students to it is not something anyone chose, so it is refused rather than
     assumed. */
  .refine((v: any) => !(v.isOnline === false && (v.guestCohorts ?? []).length),
    { path: ['guestCohorts'],
      message: 'An in-person class cannot be shared with another academy' })
  .refine((v: any) => !(v.isOnline === false && v.bothAcademies === true),
    { path: ['bothAcademies'],
      message: 'An in-person class cannot be shared with another academy' })

const liveCreateSchema = withCohortRules(z.object({
  courseId:        z.string().min(1),
  title:           z.string().min(3).max(255).trim(),
  description:     z.string().max(2000).optional(),
  scheduledStart:  z.string().datetime().or(z.string().refine(s => !isNaN(Date.parse(s)), 'Invalid date')),
  durationMins:    z.coerce.number().int().min(5).max(600),
  type:            z.enum(['external', 'internal']).default('external'),
  /* Which in-app engine backs an `internal` class. Omitted means 'mux', so
     every existing caller keeps its current behaviour. */
  provider:        z.enum(['mux', 'livekit']).optional(),
  /* meetingUrl is now auto-generated for external sessions — omit from create requests */
  instructorId:    z.string().optional(),
  sectionId:       z.string().optional(),
  /* 500 is the schema's own ceiling (schema.ts sessionCapacity max). Accepting
     10000 here only pushed the refusal down into Mongoose, where it surfaced as
     a validation error rather than a field-level message. */
  sessionCapacity: z.coerce.number().int().min(1).max(500).optional(),
  language:        z.enum(LIVE_LANGUAGES).default('English'),
  /* Offline / in-person support */
  isOnline:        z.boolean().optional(),
  location:        z.string().max(500).optional(),
  room:            z.string().max(100).optional(),
  guestCohorts:    cohortsField,
  overflowSeats:   overflowField,
  /* Course shared by both academies: open the class to the other one too. */
  bothAcademies:   z.boolean().optional(),
  /* Hybrid class (plan.md §12): with isOnline:false, also create a linked
     online twin. Only meaningful for an in-person class — the controller
     refuses it on anything else. */
  alsoOnline:      z.object({
    type:            z.enum(['external', 'internal']),
    provider:        z.enum(['mux', 'livekit']).optional(),
    sessionCapacity: z.coerce.number().int().min(1).max(500).optional(),
  }).strict().optional(),
}))
const liveUpdateSchema = withCohortRules(z.object({
  title:           z.string().min(3).max(255).trim().optional(),
  description:     z.string().max(2000).optional(),
  scheduledStart:  z.string().refine(s => !isNaN(Date.parse(s)), 'Invalid date').optional(),
  durationMins:    z.coerce.number().int().min(5).max(600).optional(),
  meetingUrl:      z.string().url().max(2048).optional(),
  recordingUrl:    z.string().url().max(2048).optional().or(z.literal('')),
  status:          z.enum(['scheduled', 'live', 'ended', 'cancelled']).optional(),
  /* 500 is the schema's own ceiling (schema.ts sessionCapacity max). Accepting
     10000 here only pushed the refusal down into Mongoose, where it surfaced as
     a validation error rather than a field-level message. */
  sessionCapacity: z.coerce.number().int().min(1).max(500).optional(),
  mentorNotes:     z.string().max(5000).optional(),
  courseId:        z.string().optional(),
  sectionId:       z.string().optional(),
  instructorId:    z.string().optional(),
  language:          z.enum(LIVE_LANGUAGES).optional(),
  /* Offline / in-person support */
  isOnline:          z.boolean().optional(),
  location:          z.string().max(500).optional(),
  room:              z.string().max(100).optional(),
  rescheduleReason:  z.string().max(2000).optional(),
  /* Required by the controller when this edit cancels the class. */
  cancelReason:      z.string().trim().max(500).optional(),
  /* Who caused it — required with the reason (2026-11-09, mentor KPIs). */
  cancelCause:       z.enum(['mentor', 'student', 'admin', 'system']).optional(),
  guestCohorts:      cohortsField,
  overflowSeats:     overflowField,
  bothAcademies:     z.boolean().optional(),
  /* Cancelling one half of an online + offline pair: false cancels only this half (its students move to the
     other); anything else cancels both (2026-12-17). */
  cancelPair:        z.boolean().optional(),
}))

router.get   ('/courses/:courseId/live-classes',          live.adminListForCourse)
router.get   ('/live-classes',                            live.adminListAll)
/* The academy's whole timetable, READ-ONLY — so a mentor can see the other
   mentors' classes (Timetable → All mentors). Their own list above stays
   narrowed to the classes they teach. Only what a timetable needs: never a
   meeting or backup link, a stream key, or a student. The caller's academy;
   cancelled classes left out. ?from=&to= (YYYY-MM-DD), default 5 weeks back
   to 10 weeks ahead. */
/* ── Mentor Calendar, for instructors too (CS Portal's user, 2026-10-08) ──────────────────────
   Every mentor's free hours, classes and booked sessions — the same answer the portals' Mentor Calendar
   reads (/service/mentors) — and sessions booked here by whoever is signed in. Booking, clashes, Meet
   links and the emails are the portal path's own (services/portal.service.ts); the caller's academy is
   the organization, and an instructor changes or cancels only what they booked (an admin anything). */
async function mentorCalendarOrg(req: Request): Promise<string> {
  const caller = await callerOrgForRead(req)
  const { ProgramError } = await import('@/services/program.service.ts')
  if (caller.gone) throw new ProgramError('Your account is gone', 401)
  if (caller.org) return String(caller.org)
  const asked = typeof req.query['org'] === 'string' ? req.query['org'] : ''
  if (asked) return asked
  const { OrganizationModel } = await import('@/models/schema.ts')
  /* A demo visitor has picked none yet: the first one's, rather than an empty page. */
  if (process.env['DEMO_CHILD'] === 'on') return String((await OrganizationModel.findOne({ slug: 'dubai' }).select('_id').lean() as any)?._id)
  const orgs = await OrganizationModel.find().select('_id').limit(2).lean() as any[]
  if (orgs.length === 1) return String(orgs[0]._id)
  throw new ProgramError('Say which academy (?org=)', 400)
}
const actorOf = (req: Request) => ({ actorEmail: String(req.user?.email ?? ''), actorIsRootAdmin: req.user?.role !== 'instructor' })

router.get('/mentor-calendar', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { listMentorsForPortal } = await import('@/services/portal.service.ts')
    const q = req.query as Record<string, string | undefined>
    /* Time off with its reason for an admin; an instructor reads their own only (2026-10-23). */
    const timeOffReasonsFor = req.user?.role === 'instructor' ? String(req.user?.email ?? '') : 'all'
    /* ?allAcademies=1 — both academies' mentors, for the Staff meeting dialog (the user, 2026-11-24: "show every mentor
       including Bangalore and Dubai"); only for whoever may book one (an admin, a Chief Mentor), else this academy's. */
    const askedAll = q['allAcademies'] === '1' || q['allAcademies'] === 'true'
    const allAcademies = askedAll && (await staffMeetingReach(req)).may
    sendSuccess(res, await listMentorsForPortal({ remoteOrgId: await mentorCalendarOrg(req), from: q['from'], to: q['to'], timeOffReasonsFor, allAcademies }))
  } catch (err) { next(err) }
})

/* One class on the calendar, with its Info — who booked, joined and reviewed (the user, 2026-10-09). The academy's own;
   the other academy's for a super admin and for the mentor teaching it (the user, 2026-12-29: every session opens). */
router.get('/mentor-calendar/classes/:id', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { getClassForPortal } = await import('@/services/portal.service.ts')
    sendSuccess(res, await getClassForPortal({
      remoteOrgId: await mentorCalendarOrg(req), classId: String(req.params['id'] ?? ''),
      anyAcademy: req.user?.role === 'super_admin', viewerId: String(req.user?.id ?? ''),
    }))
  } catch (err) { next(err) }
})

/* A Senior, Junior or Sub-junior Mentor asks for a student meeting (Meeting requests) rather than booking it here, as
   in the CS Portal (2026-11-10) — the student's CS picks the time and approves. Instructors only; an admin books as
   before. If the CS Portal can't say, booking goes on. */
async function refuseStudentBooking(req: Request, res: Response, kind: unknown): Promise<boolean> {
  if (req.user?.role !== 'instructor' || String(kind ?? '') !== 'student') return false
  const { mustAskForStudentMeetings, ASK_INSTEAD_MESSAGE } = await import('@/services/csPortalMeetings.service.ts')
  if (!(await mustAskForStudentMeetings(req.user?.email))) return false
  const { sendError } = await import('@/utils/response.ts')
  sendError(res, 'ASK_FOR_STUDENT_MEETINGS', ASK_INSTEAD_MESSAGE, 403)
  return true
}

/* A staff meeting with several mentors in it (2026-11-14), from the Mentor Calendar here: an admin with anyone; an
   instructor who is a Chief Mentor in the CS Portal with whoever it says (csPortalMeetings.service.ts) — anyone of
   either academy since 2026-11-24; a `team` list, if it ever sends one, still holds. */
async function staffMeetingReach(req: Request) {
  if (req.user?.role !== 'instructor') return { may: true, team: null as string[] | null }
  const { staffMeetingReachFor } = await import('@/services/csPortalMeetings.service.ts')
  return staffMeetingReachFor(req.user?.email)
}
/** Refused (sent) when mentors are named for a meeting this person may not put them in. */
async function refuseStaff(req: Request, res: Response, staffEmails: unknown, alsoEmail: unknown, kind: unknown): Promise<boolean> {
  const named = (Array.isArray(staffEmails) ? staffEmails : []).map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean)
  if (!named.length) return false
  const { sendError } = await import('@/utils/response.ts')
  if (kind !== undefined && String(kind) !== 'staff') { sendError(res, 'STAFF_MEETING_ONLY', 'A staff meeting is a meeting with staff', 400); return true }
  const reach = await staffMeetingReach(req)
  if (!reach.may) { sendError(res, 'NOT_A_CHIEF', reach.reason || 'Only a Chief Mentor books a staff meeting', 403); return true }
  if (reach.team) {
    const team = new Set(reach.team)
    const outside = [...new Set([String(alsoEmail ?? '').trim().toLowerCase(), ...named])].filter((e) => e && !team.has(e))
    if (outside.length) { sendError(res, 'NOT_IN_TEAM', `Not in your team: ${outside.join(', ')}`, 403); return true }
  }
  return false
}

/* Whether the signed-in person books a staff meeting here, and with whom — the page's Staff meeting button. */
router.get('/mentor-calendar/staff-meeting', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try { sendSuccess(res, await staffMeetingReach(req)) } catch (err) { next(err) }
})

router.post('/mentor-calendar/meetings', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { createMentorMeetingForPortal } = await import('@/services/portal.service.ts')
    const body = (req.body ?? {}) as Record<string, unknown>
    if (await refuseStudentBooking(req, res, body['kind'])) return
    if (await refuseStaff(req, res, body['staffEmails'], body['mentorEmail'], body['kind'])) return
    sendSuccess(res, await createMentorMeetingForPortal({ ...body, remoteOrgId: await mentorCalendarOrg(req), bookedByEmail: String(req.user?.email ?? ''), bookedVia: 'lms' } as any), 'Meeting booked')
  } catch (err) { next(err) }
})

router.get('/mentor-calendar/meetings/:id', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { getMentorMeetingForPortal } = await import('@/services/portal.service.ts')
    sendSuccess(res, await getMentorMeetingForPortal({ remoteOrgId: await mentorCalendarOrg(req), meetingId: String(req.params['id'] ?? ''), ...actorOf(req), anyAcademy: req.user?.role === 'super_admin' }))
  } catch (err) { next(err) }
})

router.patch('/mentor-calendar/meetings/:id', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { updateMentorMeetingForPortal } = await import('@/services/portal.service.ts')
    const body = (req.body ?? {}) as Record<string, unknown>
    /* Mentors put in it: the same as booking a staff meeting (an empty list takes them all off, as anybody may). */
    if (await refuseStaff(req, res, body['staffEmails'], '', undefined)) return
    /* Made into a student meeting by an edit: the same as booking one. */
    if (body['kind'] === 'student' && req.user?.role === 'instructor') {
      const { MentorMeetingModel } = await import('@/models/schema.ts')
      const was = await MentorMeetingModel.findById(String(req.params['id'] ?? '')).select('kind').lean().catch(() => null) as { kind?: string } | null
      if (was && was.kind !== 'student' && await refuseStudentBooking(req, res, 'student')) return
    }
    sendSuccess(res, await updateMentorMeetingForPortal({ ...body, remoteOrgId: await mentorCalendarOrg(req), meetingId: String(req.params['id'] ?? ''), ...actorOf(req) } as any), 'Meeting updated')
  } catch (err) { next(err) }
})

router.post('/mentor-calendar/meetings/:id/cancel', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { cancelMentorMeetingForPortal } = await import('@/services/portal.service.ts')
    sendSuccess(res, await cancelMentorMeetingForPortal({ remoteOrgId: await mentorCalendarOrg(req), meetingId: String(req.params['id'] ?? ''), ...actorOf(req) }), 'Meeting cancelled')
  } catch (err) { next(err) }
})

/* How a student meeting went (2026-10-27, meetingOutcome.service.ts): the signed-in mentor's meetings waiting for it,
   the form's lists, and filling one. The pop-up on every page (MeetingOutcomeGate) asks until each is filled. */
router.get('/meeting-outcomes/pending', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { pendingOutcomesForUser } = await import('@/services/meetingOutcome.service.ts')
    sendSuccess(res, { meetings: await pendingOutcomesForUser(String(req.user?.id ?? '')) })
  } catch (err) { next(err) }
})

router.get('/meeting-outcomes/options', requireInstructor, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { outcomeOptions } = await import('@/services/meetingOutcome.service.ts')
    sendSuccess(res, await outcomeOptions())
  } catch (err) { next(err) }
})

router.post('/meeting-outcomes/:id', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { saveOutcomeForUser } = await import('@/services/meetingOutcome.service.ts')
    sendSuccess(res, await saveOutcomeForUser({ id: String(req.user?.id ?? ''), email: String(req.user?.email ?? '') }, req.params['id'], (req.body ?? {}) as Record<string, unknown>), 'Outcome saved')
  } catch (err) { next(err) }
})

/* "Did the class end?" (2026-11-18, classOutcome.service.ts): the signed-in mentor's classes waiting for it — 30
   minutes after each starts — and their answer. The pop-up on every page (ClassOutcomeGate) asks until each is
   answered. Only a class's own mentor; anyone else gets nothing to answer. */
const classOutcomeSchema = z.union([
  z.object({ stillRunning: z.literal(true) }),
  z.object({
    stillRunning: z.literal(false).optional(),
    endedAt: z.string().refine(s => !Number.isNaN(Date.parse(s)), 'Invalid date').optional(),
    rating:  z.number().int().min(1).max(5),
    topics:  z.string().trim().min(3).max(2000),
    issues:  z.string().trim().max(2000).optional(),
    summary: z.string().trim().max(3000).optional(),
  }),
])
router.get('/class-outcomes/pending', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    /* A mentor — including a sub admin who also teaches (utils/teaching.ts). */
    if (!teaches(req.user)) { sendSuccess(res, { classes: [], next: null }); return }
    const { pendingClassOutcomes } = await import('@/services/classOutcome.service.ts')
    sendSuccess(res, await pendingClassOutcomes(String(req.user!.id)))
  } catch (err) { next(err) }
})
router.post('/class-outcomes/:id', requireInstructor, validate(classOutcomeSchema),
  audit('class.outcome', 'LiveClass', r => String(r.params['id'] ?? ''), r => ({ stillRunning: r.body.stillRunning === true, rating: r.body.rating })),
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { answerClassOutcome, ClassOutcomeError } = await import('@/services/classOutcome.service.ts')
    try {
      const r = await answerClassOutcome(String(req.user?.id ?? ''), String(req.params['id'] ?? ''), req.body)
      sendSuccess(res, r, r.stillRunning ? 'We will ask again later' : 'Class review saved')
    } catch (err) {
      if (err instanceof ClassOutcomeError) {
        const { sendError } = await import('@/utils/response.ts')
        sendError(res, err.code, err.message, err.status); return
      }
      throw err
    }
  } catch (err) { next(err) }
})

/* ── Programs (CS Portal's user, 2026-10-09) ──────────────────────────────────────────────────────
   A live class that repeats weekly or monthly until an end date, for the students picked for it only
   (services/program.service.ts). Instructors make and manage their own; admins any in their academy. */
const programActor = async (req: Request) => ({
  id: req.user?.id, email: String(req.user?.email ?? ''), name: String((req.user as any)?.name ?? ''), role: String(req.user?.role ?? ''),
  organizationId: await mentorCalendarOrg(req),
})

router.get('/programs', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { listPrograms, pageOfPrograms } = await import('@/services/program.service.ts')
    const paged = pageAsked(req.query)
    if (!paged) { sendSuccess(res, await listPrograms(await programActor(req))); return }
    const { docs, total } = await pageOfPrograms(await programActor(req), paged, req.query['status'] === 'active')
    sendSuccess(res, docs, undefined, 200, buildPaginationMeta(total, paged.page, paged.per_page))
  } catch (err) { next(err) }
})

/* The commission teams and CS of this academy, with their student counts — the program form's pickers. */
router.get('/programs/audiences', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { programAudiences } = await import('@/services/program.service.ts')
    sendSuccess(res, await programAudiences(await mentorCalendarOrg(req)))
  } catch (err) { next(err) }
})

/* Students to pick from — by name or email; or a whole commission team (?team=), one CS (?cs=, ?team= too
   when two teams share a CS name), or everyone (?all=1). This academy's only. */
router.get('/programs/students', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { UserModel } = await import('@/models/schema.ts')
    const team = String(req.query['team'] ?? '').trim(), cs = String(req.query['cs'] ?? '').trim()
    if (team || cs || req.query['all'] === '1') {
      const { programAudienceStudents } = await import('@/services/program.service.ts')
      sendSuccess(res, await programAudienceStudents(await mentorCalendarOrg(req), { team: team || undefined, cs: cs || undefined, all: req.query['all'] === '1' }))
      return
    }
    const q = String(req.query['q'] ?? '').trim()
    if (q.length < 2) { sendSuccess(res, []); return }
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    const org = await mentorCalendarOrg(req)
    /* Not an account merged into another — it is closed; its person is the other one. */
    const rows = await UserModel.find({ role: 'student', mergedInto: { $exists: false }, $or: [{ name: rx }, { email: rx }], ...(org ? { organizationId: org } : {}) })
      .select('name email').limit(20).lean() as any[]
    sendSuccess(res, rows.map(u => ({ id: String(u._id), name: u.name, email: u.email })))
  } catch (err) { next(err) }
})

router.post('/programs', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { createProgram } = await import('@/services/program.service.ts')
    sendSuccess(res, await createProgram((req.body ?? {}) as Record<string, any>, await programActor(req)), 'Program created')
  } catch (err) { next(err) }
})

router.get('/programs/:id', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { getProgram } = await import('@/services/program.service.ts')
    sendSuccess(res, await getProgram(String(req.params['id'] ?? ''), await programActor(req)))
  } catch (err) { next(err) }
})

/* Who filled in the programme link's form (people without an LMS account). */
router.get('/programs/:id/guests', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { listProgramGuests } = await import('@/services/program.service.ts')
    sendSuccess(res, await listProgramGuests(String(req.params['id'] ?? ''), await programActor(req)))
  } catch (err) { next(err) }
})

router.post('/programs/:id/students', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { changeStudents } = await import('@/services/program.service.ts')
    sendSuccess(res, await changeStudents(String(req.params['id'] ?? ''), (req.body ?? {}) as any, await programActor(req)), 'Students changed')
  } catch (err) { next(err) }
})

router.patch('/programs/:id', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rescheduleProgram } = await import('@/services/program.service.ts')
    sendSuccess(res, await rescheduleProgram(String(req.params['id'] ?? ''), (req.body ?? {}) as any, await programActor(req)), 'Program changed')
  } catch (err) { next(err) }
})

router.post('/programs/:id/stop', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { stopProgram } = await import('@/services/program.service.ts')
    sendSuccess(res, await stopProgram(String(req.params['id'] ?? ''), await programActor(req)), 'Program stopped')
  } catch (err) { next(err) }
})

/* The HRMS meeting pods online classes are given (2026-10-18, services/classPod.service.ts) and who has each
   over a stretch — staff meetings too — for the mentors' Pods page. At most 31 days at a time. */
/* Mentor KPIs (2026-11-09): planned, approved and worked out in Root, shown here view only — an instructor their own
   month, an admin or sub-admin their academy's mentors, a super admin every mentor; a correction to a frozen month can
   be asked for (a root admin decides in Root). Root answers once a root admin has opened it. */
const kpiViewer = (req: Request) => ({ id: String(req.user?.id ?? ''), email: req.user?.email, role: String(req.user?.role ?? ''), organizationId: req.user?.organizationId })
const kpiRoute = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    sendSuccess(res, await fn(req))
  } catch (err) {
    const { KpiError } = await import('@/services/mentorKpis.service.ts')
    if (err instanceof KpiError) { res.status(err.status).json({ success: false, error: { code: 'MENTOR_KPIS', message: err.message } }); return }
    next(err)
  }
}
router.get('/mentor-kpis/me', requireInstructor, kpiRoute(async (req) =>
  (await import('@/services/mentorKpis.service.ts')).myKpis(kpiViewer(req), req.query['month'])))
router.get('/mentor-kpis/team', requireInstructor, kpiRoute(async (req) =>
  (await import('@/services/mentorKpis.service.ts')).teamKpis(kpiViewer(req), req.query['month'])))
router.get('/mentor-kpis/mentor', requireInstructor, kpiRoute(async (req) =>
  (await import('@/services/mentorKpis.service.ts')).mentorKpis(kpiViewer(req), req.query['email'], req.query['month'])))
router.post('/mentor-kpis/corrections', requireInstructor, kpiRoute(async (req) =>
  (await import('@/services/mentorKpis.service.ts')).askKpiCorrection(kpiViewer(req), (req.body ?? {}) as Record<string, unknown>)))

/* Meeting requests and Meetings done (the user, 2026-11-10: "do same as the commission portal also in the lms admin"):
   kept in the CS Portal and asked of it as the instructor signed in here — their own address, never one the page sends
   (services/csPortalMeetings.service.ts). A Junior / Senior / Sub-junior Mentor asks for student meetings, sees and
   takes back their own, and sees their Meeting mentor commission; a Chief their team's meetings and commission. The CS
   Portal decides what each may do; nobody approves from here. Admins too (the user, 2026-11-10: "show in the sidebar
   the meeting done and meeting request"): what their own CS Portal account (same address) may read — a Super Admin's
   or CS Manager's requests and meetings, never deciding or asking. Support staff: no. */
router.post('/cs-meetings/:action', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  const { askCsPortal, CsMeetingsError } = await import('@/services/csPortalMeetings.service.ts')
  const { sendError } = await import('@/utils/response.ts')
  try {
    if (!['instructor', 'super_admin', 'admin', 'sub_admin'].includes(String(req.user?.role))) { sendError(res, 'FOR_MENTORS', 'This is for mentors and admins', 403); return }
    sendSuccess(res, await askCsPortal(req.user?.email, String(req.params['action'] ?? ''), req.body ?? {}))
  } catch (err) {
    if (err instanceof CsMeetingsError) { sendError(res, 'CS_PORTAL', err.message, err.status); return }
    next(err)
  }
})

router.get('/pods', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { podsView } = await import('@/services/classPod.service.ts')
    const q = req.query as Record<string, string | undefined>
    const at = (v?: string) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null }
    const from = at(q['from']) ?? new Date(new Date().setHours(0, 0, 0, 0))
    const to = at(q['to']) ?? new Date(from.getTime() + 864e5)
    if (!(to > from) || to.getTime() - from.getTime() > 31 * 864e5) {
      res.status(400).json({ success: false, message: 'from and to: to after from, at most 31 days' }); return
    }
    sendSuccess(res, await podsView(from, to, String(req.user?.id ?? '')))
  } catch (err) { next(err) }
})

/* Which offline class rooms are free for a class's time — the room picker in the offline class modals (2026-10-19). */
router.get('/pods/rooms', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { roomAvailability } = await import('@/services/classPod.service.ts')
    const q = req.query as Record<string, string | undefined>
    const start = q['start'] ? new Date(q['start']) : null
    const mins = Number(q['durationMins'] ?? 0)
    if (!start || Number.isNaN(start.getTime()) || !(mins > 0) || mins > 24 * 60) {
      res.status(400).json({ success: false, message: 'start and durationMins (1–1440) are required' }); return
    }
    const classId = q['classId'] && /^[a-f0-9]{24}$/i.test(q['classId']) ? q['classId'] : undefined
    sendSuccess(res, await roomAvailability(start, new Date(start.getTime() + mins * 60_000), classId))
  } catch (err) { next(err) }
})

router.get('/live-classes/academy-schedule', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { LiveClassModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const caller = await callerOrgForRead(req)
    if (caller.gone || !caller.org) { sendSuccess(res, []); return }
    const q = req.query as Record<string, string | undefined>
    const day = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null)
    const from = day(q['from']) ?? new Date(Date.now() - 35 * 864e5)
    const to   = day(q['to'])   ?? new Date(Date.now() + 70 * 864e5)
    await ensureOrgSlugs()
    const rows = await LiveClassModel.find({
      organizationId: new Types.ObjectId(String(caller.org)),
      status: { $ne: 'cancelled' },
      scheduledStart: { $gte: from, $lt: to },
    })
      .select('title scheduledStart durationMins status type isOnline location room language instructorId courseId sectionId bookedCount sessionCapacity organizationId pod')
      .populate('instructorId', 'name').populate('courseId', 'title').populate('sectionId', 'title')
      .sort({ scheduledStart: 1 }).limit(3000).lean() as any[]
    sendSuccess(res, rows.map(c => ({
      id: String(c._id), title: c.title, scheduledStart: c.scheduledStart, durationMins: c.durationMins,
      status: c.status, type: c.type, isOnline: c.isOnline !== false, location: c.location ?? undefined, room: c.room ?? undefined,
      /* Its HRMS meeting pod (2026-10-18) — every mentor's, as the timetable's "All mentors" view shows them. */
      pod: c.pod?.state ? { state: c.pod.state, roomName: c.pod.roomName } : undefined,
      language: c.language ?? 'English',
      instructorId: c.instructorId ? String(c.instructorId._id) : '', instructor: c.instructorId ? { id: String(c.instructorId._id), name: c.instructorId.name } : undefined,
      courseId: c.courseId ? String(c.courseId._id) : '', course: c.courseId ? { id: String(c.courseId._id), title: c.courseId.title } : undefined,
      sectionId: c.sectionId ? { id: String(c.sectionId._id), title: c.sectionId.title } : undefined,
      bookedCount: c.bookedCount ?? 0, sessionCapacity: c.sessionCapacity ?? 0,
      organizationSlug: orgSlugFor(c.organizationId) ?? null,
      readOnly: true,
    })))
  } catch (err) { next(err) }
})
/* Registered BEFORE /live-classes/:id — Express matches routes in
   declaration order, and "no-shows" would otherwise be swallowed as an :id
   value by the dynamic route below. Gated to admin+ (not instructor): the
   people this alerts are exactly the people this page is for. */
router.get('/live-classes/no-shows', requireAnyAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, per_page } = parsePagination(req.query as Record<string, unknown>)
    const { LiveClassModel } = await import('@/models/schema.ts')

    const filter: Record<string, unknown> = { mentorNoShowAlertSent: true }
    /* Same tenancy shape as adminListAll just above: super_admin unscoped,
       everyone else pinned to their own academy. */
    if (req.user?.role !== 'super_admin' && req.user?.organizationId) {
      filter['organizationId'] = req.user.organizationId
    }
    /* And a department's sub_admin sees its own department's no-shows only
       (plan.md §10). This page used to show them the whole academy on the
       grounds that it was their alert inbox — but the escalation itself
       (reminders.job.ts runMentorNoShowEscalation) only ever alerts the
       CLASS's department's sub_admins, so the inbox was never academy-wide. */
    andFilter(filter, await liveClassClause(req))

    const [docs, totalCount] = await Promise.all([
      LiveClassModel.find(filter)
        .sort({ scheduledStart: -1 })
        .skip((page - 1) * per_page).limit(per_page)
        .populate('instructorId', 'name email')
        .populate('courseId', 'title')
        .lean({ virtuals: true }),
      LiveClassModel.countDocuments(filter),
    ])

    sendSuccess(res, docs.map((d: any) => ({
      id:                 d.id ?? String(d._id),
      title:              d.title,
      scheduledStart:     d.scheduledStart,
      type:               d.type,
      status:             d.status,
      instructor:         d.instructorId ? { id: String(d.instructorId._id ?? d.instructorId), name: d.instructorId.name, email: d.instructorId.email } : null,
      course:             d.courseId ? { title: d.courseId.title } : null,
      /* Set if the mentor eventually joined AFTER the alert already fired —
         a late join, not a resolved mystery. Surfacing it here rather than
         dropping the row once joined keeps the page an honest record of
         "this alert fired," not a live-only queue that erases its own history. */
      instructorJoinedAt: d.instructorJoinedAt ?? null,
    })), undefined, 200, buildPaginationMeta(totalCount, page, per_page))
  } catch (err) { next(err) }
})
/* ─── Timetable import (services/classImport.service.ts) ─────────────────
   Upload a weekly timetable → preview every class it would create → import.
   Registered BEFORE '/live-classes/:id' so "import" is never read as a class id.
   Admin-side roles only — an instructor schedules their own classes from the form. */
const classImportSvc = new ClassImportService()
const IMPORT_ROLES = requireRole('super_admin', 'admin', 'sub_admin')
const importBodySchema = z.object({
  settings: z.object({
    courseId:        z.string().min(1),
    startDate:       z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a start date'),
    weeks:           z.coerce.number().int().min(1).max(52),
    capacity:        z.coerce.number().int().min(1).max(500),
    language:        z.enum(LIVE_LANGUAGES),
    titleLabel:      z.string().max(60).optional(),
    location:        z.string().max(500).optional(),
    room:            z.string().max(100).optional(),
    defaultPlatform: z.enum(['meet', 'inapp']),
  }),
  /* header → cell text, exactly as the spreadsheet had it */
  rows:      z.array(z.record(z.string().max(100), z.string().max(500).optional())).min(1).max(500),
  overrides: z.record(z.string(), z.object({
    include:      z.boolean().optional(),
    platform:     z.enum(['meet', 'inapp']).optional(),
    instructorId: z.string().max(40).optional(),
  })).optional(),
  fileName:  z.string().max(255).optional(),
})
const importActor = (req: Request) => ({
  id: req.user!.id, role: req.user!.role,
  organizationId: req.user!.organizationId ? String(req.user!.organizationId) : undefined,
  categoryScope:  req.user!.categoryScope ? String(req.user!.categoryScope) : undefined,
})
const importOverrides = (o?: Record<string, { include?: boolean; platform?: 'meet' | 'inapp'; instructorId?: string }>) =>
  Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [Number(k), v]))

router.post('/live-classes/import/preview', IMPORT_ROLES, requirePermission('live-classes', 'create'), validate(importBodySchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const b = req.body as z.infer<typeof importBodySchema>
    sendSuccess(res, await classImportSvc.preview(b.settings, b.rows, importActor(req), importOverrides(b.overrides)))
  } catch (err) { next(err) }
})
router.post('/live-classes/import', IMPORT_ROLES, requirePermission('live-classes', 'create'), validate(importBodySchema),
  audit('liveclass.import', 'ClassImport', undefined, r => ({ rows: r.body.rows?.length, fileName: r.body.fileName, courseId: r.body.settings?.courseId })),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b = req.body as z.infer<typeof importBodySchema>
      const data = await classImportSvc.start(b.settings, b.rows, importActor(req), importOverrides(b.overrides), b.fileName)
      sendSuccess(res, data, 'Import started', 202)
    } catch (err) { next(err) }
  })
router.get('/live-classes/import', IMPORT_ROLES, async (req: Request, res: Response, next: NextFunction) => {
  try { sendSuccess(res, await classImportSvc.list(importActor(req))) } catch (err) { next(err) }
})
router.get('/live-classes/import/:jobId', IMPORT_ROLES, async (req: Request, res: Response, next: NextFunction) => {
  try { sendSuccess(res, await classImportSvc.status(String(req.params['jobId'] ?? ''), importActor(req))) } catch (err) { next(err) }
})
router.post('/live-classes/import/:jobId/resume', IMPORT_ROLES, requirePermission('live-classes', 'create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params['jobId'] ?? '')
    await classImportSvc.resume(id, importActor(req))
    sendSuccess(res, await classImportSvc.status(id, importActor(req)), 'Import resumed')
  } catch (err) { next(err) }
})
router.post('/live-classes/import/:jobId/undo', IMPORT_ROLES, requirePermission('live-classes', 'delete'),
  audit('liveclass.import.undo', 'ClassImport', r => String(r.params['jobId'] ?? '')),
  async (req: Request, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await classImportSvc.undo(String(req.params['jobId'] ?? ''), importActor(req)), 'Import undone') } catch (err) { next(err) }
  })

router.get   ('/live-classes/:id',                        live.adminGetById)
router.post  ('/live-classes', requirePermission('live-classes','create'),                            validate(liveCreateSchema), audit('liveclass.create', 'LiveClass', undefined, r => ({ title: r.body.title, scheduledStart: r.body.scheduledStart })), live.adminCreate)
const liveRepeatSchema = z.object({ weeks: z.coerce.number().int().min(1).max(52) })
/* Repeat MINTS CLASSES, so it needs the same permission as create. It carried
   only validate() while its three siblings above and below all carry the
   matrix guard, so a custom role explicitly DENIED live-class creation could
   still produce up to 52 of them by repeating one it was allowed to see. */
router.post  ('/live-classes/:id/repeat',                 requireDepartmentLiveClass('id'), requirePermission('live-classes','create'), validate(liveRepeatSchema), audit('liveclass.repeat', 'LiveClass', r => String(r.params['id'] ?? ''), r => ({ weeks: r.body.weeks })), live.adminRepeat)
router.patch ('/live-classes/:id', requirePermission('live-classes','update'),                        validate(liveUpdateSchema), audit('liveclass.update', 'LiveClass', r => String(r.params['id'] ?? ''),
  r => r.body?.status === 'cancelled' && r.body?.cancelReason ? { cancelled: true, reason: String(r.body.cancelReason).slice(0, 500) } : {}), live.adminUpdate)
router.delete('/live-classes/:id', requirePermission('live-classes','delete'),                        audit('liveclass.delete', 'LiveClass', r => String(r.params['id'] ?? '')), live.adminDelete)
/* Backup link — the instructor cannot get into the class's room: swap in a
   fresh Google Meet (instructor co-host) or a pasted link. Same permission as
   editing the class. See LiveClassService.switchToBackupLink. */
const backupLinkSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('generate') }),
  z.object({ mode: z.literal('paste'), url: z.string().trim().min(1, 'Paste the meeting link').max(2048) }),
])
router.get ('/live-classes/:id/backup-link', requirePermission('live-classes','update'), live.adminBackupLinkInfo)
router.post('/live-classes/:id/backup-link', requirePermission('live-classes','update'), validate(backupLinkSchema),
  audit('liveclass.backup-link', 'LiveClass', r => String(r.params['id'] ?? ''),
    r => ({ mode: r.body?.mode, ...(r.body?.url ? { url: String(r.body.url).slice(0, 500) } : {}) })), live.adminBackupLink)
router.post  ('/live-classes/:id/start',                  requireDepartmentLiveClass('id'), live.adminStart)
router.post  ('/live-classes/:id/end',                    requireDepartmentLiveClass('id'), live.adminEnd)
router.post  ('/live-classes/:id/recreate',               requireDepartmentLiveClass('id'), live.adminRecreate)
router.get   ('/live-classes/:id/stream-credentials',     requireDepartmentLiveClass('id'), ctrl.guardStreamCredentials, live.adminGetStreamCredentials)

/* POST /admin/live-classes/:id/handoff — the ADMIN portal's door into a class.

   The same handler the student router mounts, but reached through this
   router's `authenticateAdmin`, so it resolves the admin/instructor session.
   Splitting it by mount is what stops the two portals' cookies competing —
   see the handler. */
router.post ('/live-classes/:id/handoff',                 requireDepartmentLiveClass('id'), issueClassHandoff)

/* ─── Admin book-for-student (offline classes only) ──── */
const bookForStudentSchema = z.object({
  liveClassId: z.string().min(1),
  studentId:   z.string().min(1),
})

router.post('/bookings/book-for-student', requireAnyAdmin, validate(bookForStudentSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassBookingModel, LiveClassModel, UserModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const { NotificationService } = await import('@/services/notification.service.ts')

    const { liveClassId, studentId } = req.body as { liveClassId: string; studentId: string }

    if (!Types.ObjectId.isValid(liveClassId) || !Types.ObjectId.isValid(studentId)) {
      res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid liveClassId or studentId' } }); return
    }

    const session = await LiveClassModel.findById(liveClassId).lean()
    if (!session) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }

    /* Tenancy on BOTH sides (P-14) — the session and the student. Without it a
       Dubai admin could consume a seat in a Bangalore class and email a
       student in an academy they do not administer. */
    if (!(await callerMayManageSession(req, liveClassId))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }
    /* And department on both sides (plan.md §10): a sub_admin books its own
       department's class, for its own department's student. */
    if (!(await mayAccessLiveClass(req, session as Parameters<typeof mayAccessLiveClass>[1]))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }

    if (session.status === 'cancelled' || session.status === 'ended') {
      res.status(400).json({ success: false, error: { code: 'SESSION_UNAVAILABLE', message: 'Session is no longer available for booking' } }); return
    }

    if (new Date(session.scheduledStart) <= new Date()) {
      res.status(400).json({ success: false, error: { code: 'BOOKING_CLOSED', message: 'Booking is closed — this class has already started' } }); return
    }

    const student = await UserModel.findById(studentId).lean()
    if (!student || (student as any).role !== 'student') {
      res.status(404).json({ success: false, error: { code: 'STUDENT_NOT_FOUND', message: 'Student not found' } }); return
    }
    if (!(await callerMayAccessUser(req, studentId))) {
      res.status(404).json({ success: false, error: { code: 'STUDENT_NOT_FOUND', message: 'Student not found' } }); return
    }
    if (!(await mayAccessStudent(req, student as Parameters<typeof mayAccessStudent>[1]))) {
      res.status(404).json({ success: false, error: { code: 'STUDENT_NOT_FOUND', message: 'Student not found' } }); return
    }

    /* ENROLMENT AND MODULE, ASKED OF ONE DOOR — the same helper the student's
       own booking route uses, so an admin booking on someone's behalf can never
       admit a student their own request would have been refused. Note the
       subject is the STUDENT, not the admin: it is the student's enrolment and
       the student's blocked modules that decide. */
    /* THE STUDENT'S academy, not the admin's — an admin of one academy can book
       a seat for a student of another on a shared class, and it is the student
       who has to be entitled. Same reasoning as the student's own route: with
       more than one door, the academy is what selects it, and without it the
       resolver would admit them through whichever door happened to yield an
       enrolment first. */
    const entitlement = await resolveClassEntitlement(
      session, studentId,
      (student as { organizationId?: unknown }).organizationId
        ? String((student as { organizationId?: unknown }).organizationId) : null,
      'active',
    )
    if (!entitlement.ok) {
      const refusal = entitlement.code === 'MODULE_BLOCKED'
        ? { code: 'MODULE_BLOCKED', message: 'Student does not have access to this module' }
        : { code: 'NOT_ENROLLED', message: 'Student is not enrolled in this course' }
      res.status(403).json({ success: false, error: refusal }); return
    }

    /* Capacity fast-check — the authoritative check is the atomic seat
       reservation below, which is what actually enforces the cap. */
    if (session.bookedCount >= session.sessionCapacity) {
      res.status(400).json({ success: false, error: { code: 'SESSION_FULL', message: 'This session is fully booked' } }); return
    }

    const existing = await ClassBookingModel.findOne({
      userId:      new Types.ObjectId(studentId),
      liveClassId: new Types.ObjectId(liveClassId),
    }).lean()

    let bookingDoc
    if (existing) {
      if (existing.status === 'cancelled') {
        /* Reserve the seat atomically — the cap is re-evaluated inside the
           filter, so concurrent bookings can never oversell the session. */
        const reserved = await reserveSeat(liveClassId, entitlement.door?.organizationId ?? null)
        if (reserved === null) {
          res.status(400).json({ success: false, error: { code: 'SESSION_FULL', message: 'This session is fully booked' } }); return
        }
        /* The status:'cancelled' term makes the transition conditional, so
           two concurrent re-books cannot both succeed and leak a seat. */
        let rebooked
        try {
          rebooked = await ClassBookingModel.updateOne({ _id: existing._id, status: 'cancelled' }, {
            status: 'booked', bookedAt: new Date(), cancelledAt: undefined,
            ...seatStampFrom(reserved, entitlement.door),
            reminderDayBeforeSent: false, reminderDayOfSent: false,
            reminderPreSessionSent: false, reminder5MinSent: false, reminderAtTimeSent: false,
          })
        } catch (err) {
          /* Re-book failed — give the reserved seat back, to the pool it came from */
          await releaseSeat({ liveClassId, ...seatStampFrom(reserved, entitlement.door) })
          throw err
        }
        if (rebooked.modifiedCount === 0) {
          /* Another request re-booked it first — give the seat back */
          await releaseSeat({ liveClassId, ...seatStampFrom(reserved, entitlement.door) })
          res.status(409).json({ success: false, error: { code: 'ALREADY_BOOKED', message: 'Student already has a booking for this session' } }); return
        }
        bookingDoc = await ClassBookingModel.findById(existing._id).lean({ virtuals: true })
      } else {
        res.status(409).json({ success: false, error: { code: 'ALREADY_BOOKED', message: 'Student already has a booking for this session' } }); return
      }
    } else {
      /* Reserve the seat atomically — the cap is re-evaluated inside the
         filter, so concurrent bookings can never oversell the session. */
      const reserved = await reserveSeat(liveClassId, entitlement.door?.organizationId ?? null)
      if (reserved === null) {
        res.status(400).json({ success: false, error: { code: 'SESSION_FULL', message: 'This session is fully booked' } }); return
      }

      let booking
      try {
        booking = await ClassBookingModel.create({
          userId:      new Types.ObjectId(studentId),
          liveClassId: new Types.ObjectId(liveClassId),
          status:      'booked',
          bookedAt:    new Date(),
          ...seatStampFrom(reserved, entitlement.door),
        })
      } catch (err) {
        /* Booking row not created — give the reserved seat back */
        await releaseSeat({ liveClassId, ...seatStampFrom(reserved, entitlement.door) })
        throw err
      }

      bookingDoc = await booking.populate([
        { path: 'liveClassId', select: 'id title scheduledStart durationMins meetingUrl type' },
      ])
    }

    sendSuccess(res, bookingDoc, 'Booking created for student', 201)

    /* Post-booking: notify + email student (fire-and-forget) */
    const notifSvc = new NotificationService()
    /* Awaited, and the STUDENT's academy. This was a bare toLocaleString: no
       timeZone, so it took the server's (Asia/Dubai, pinned in
       config/timezone.ts), and no tag, so nothing said which clock it meant.
       An admin of one academy can book a seat for a student of another on a
       shared class, so the reader is routinely not in the server's zone. The
       warm has to be awaited here too — orgSlugFor is synchronous and a
       fire-and-forget warm loses the race on the first request after boot. */
    await ensureOrgSlugs()
    const dateLabel = academyClock(session.scheduledStart,
      orgSlugFor((student as { organizationId?: unknown }).organizationId)).full
    const joinUrl = (session as any).meetingUrl ?? liveClassWatchUrl(liveClassId)

    notifSvc.create(studentId, {
      kind: 'booking-confirmed', title: `Booking confirmed: ${session.title}`,
      body: `Your seat is confirmed for ${session.title} on ${dateLabel}.`, link: SCHEDULE_LINK,
    }).catch(() => {/* non-fatal */})

    import('@/services/whatsapp.service.ts').then(({ sendBookingConfirmedWhatsApp }) => {
      const { date: dateStr, time: timeStr } = academyClock(session.scheduledStart,
        orgSlugFor((student as { organizationId?: unknown }).organizationId))
      sendBookingConfirmedWhatsApp(
        (student as { enrollmentApplication?: { phone?: string } }).enrollmentApplication?.phone,
        (student as any).name, session.title, dateStr, timeStr,
      ).catch(() => {/* non-fatal */})
    }).catch(() => {/* non-fatal */})

    import('@/services/email.service.ts').then(({ sendBookingConfirmation }) => {
      sendBookingConfirmation(
        (student as any).email, (student as any).name, session.title, session.scheduledStart,
        /* The STUDENT's academy, not the admin's: an admin of one academy can
           book a seat for a student of another on a shared class. */
        orgSlugFor((student as any).organizationId),
      )
        .catch(() => {/* non-fatal */})
    }).catch(() => {/* non-fatal */})

  } catch (err: any) {
    if (err.code === 11000) {
      res.status(409).json({ success: false, error: { code: 'ALREADY_BOOKED', message: 'Student already has a booking for this session' } }); return
    }
    next(err)
  }
})

/* ─── Quiz management (admin + own-course instructor) ─── */
const quizUpsertSchema = z.object({
  passPercent: z.coerce.number().int().min(0).max(100).optional(),
  timeLimit:   z.coerce.number().int().min(1).optional(),
  questions:   z.array(z.object({
    text:          z.string().min(1).max(2000).trim(),
    type:          z.enum(['mcq', 'true_false', 'short']),
    choices:       z.array(z.string().max(500)).default([]),
    correctAnswer: z.string().min(1),
    points:        z.coerce.number().int().min(1).optional(),
    explanation:   z.string().max(2000).optional(),
  })).min(1),
})

const assignUpsertSchema = z.object({
  title:        z.string().min(1).max(255).trim(),
  instructions: z.string().min(1).max(20000),
  dueDate:      z.string().datetime().optional(),
  maxScore:     z.coerce.number().int().min(1).optional(),
})

const gradeSchema = z.object({
  grade:    z.coerce.number().min(0),
  feedback: z.string().max(5000).optional(),
})

/* GET quiz for a lesson */
router.get('/lessons/:lessonId/quiz', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lessonId = String(req.params['lessonId'] ?? '')
    await sectionSvc.assertLessonEditable(lessonId, req.user!.id, req.user!.role)
    const quiz = await quizSvc.getByLesson(lessonId)
    sendSuccess(res, quiz ?? null)
  } catch (err) { next(err) }
})

/* PUT (upsert) quiz for a lesson */
router.put('/lessons/:lessonId/quiz', validate(quizUpsertSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lessonId = String(req.params['lessonId'] ?? '')
    await sectionSvc.assertLessonEditable(lessonId, req.user!.id, req.user!.role)
    const quiz = await quizSvc.upsert(lessonId, req.body)
    sendSuccess(res, quiz, 'Quiz saved', 200)
  } catch (err) { next(err) }
})

/* DELETE quiz for a lesson */
router.delete('/lessons/:lessonId/quiz', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lessonId = String(req.params['lessonId'] ?? '')
    await sectionSvc.assertLessonEditable(lessonId, req.user!.id, req.user!.role)
    await quizSvc.deleteByLesson(lessonId)
    sendSuccess(res, null, 'Quiz deleted')
  } catch (err) { next(err) }
})

/* Quiz analytics per course */
router.get('/courses/:courseId/quiz-analytics', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const courseId = String(req.params['courseId'] ?? '')
    const data = await quizSvc.analyticsForCourse(courseId)
    sendSuccess(res, data)
  } catch (err) { next(err) }
})

/* ─── Exam management (admin + own-course instructor) ───
   One proctored, timed exam per course. Authorization reuses the same
   course-editable check as quizzes/sections, so it inherits org + ownership
   scoping. Answer keys are visible here (unlike the student routes). */
const examQuestionSchema = z.object({
  id:            z.string().optional(),
  text:          z.string().min(1).max(4000).trim(),
  type:          z.enum(['mcq', 'true_false', 'short', 'essay']),
  choices:       z.array(z.string().max(1000)).optional(),
  correctAnswer: z.string().max(1000).optional(),
  order:         z.coerce.number().int().min(0),
  maxMarks:      z.coerce.number().min(0).max(1000),
  explanation:   z.string().max(2000).optional(),
})

const examUpsertSchema = z.object({
  title:           z.string().min(1).max(200).trim(),
  instructions:    z.string().max(4000).optional(),
  durationMinutes: z.coerce.number().int().min(1).max(1440),
  passPercent:     z.coerce.number().int().min(0).max(100),
  availableFrom:   z.string().datetime().nullable().optional(),
  availableTo:     z.string().datetime().nullable().optional(),
  maxViolations:   z.coerce.number().int().min(1).max(100),
  antiCheat: z.object({
    blockCopyPaste:    z.boolean(),
    blockRightClick:   z.boolean(),
    screenshotSuspend: z.boolean(),
    tabSwitchSuspend:  z.boolean(),
  }),
  isPublished:     z.boolean(),
  questions:       z.array(examQuestionSchema).min(1),
})

/* GET the exam for a course (admin view — with answer keys). null if none. */
router.get('/courses/:courseId/exam', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const courseId = String(req.params['courseId'] ?? '')
    await sectionSvc.assertCourseEditable(courseId, req.user!.id, req.user!.role, req.user!.categoryScope)
    const exam = await examSvc.getForCourse(courseId)
    sendSuccess(res, exam ?? null)
  } catch (err) { next(err) }
})

/* PUT (create or replace) the exam for a course. */
router.put('/courses/:courseId/exam', validate(examUpsertSchema), audit('exam.upsert', 'Exam'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const courseId = String(req.params['courseId'] ?? '')
    await sectionSvc.assertCourseEditable(courseId, req.user!.id, req.user!.role, req.user!.categoryScope)
    const exam = await examSvc.upsertForCourse(courseId, req.body)
    sendSuccess(res, exam, 'Exam saved', 200)
  } catch (err) { next(err) }
})

/* DELETE the exam for a course (and its attempts + proctor logs). */
router.delete('/courses/:courseId/exam', audit('exam.delete', 'Exam'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const courseId = String(req.params['courseId'] ?? '')
    await sectionSvc.assertCourseEditable(courseId, req.user!.id, req.user!.role, req.user!.categoryScope)
    await examSvc.deleteForCourse(courseId)
    sendSuccess(res, null, 'Exam deleted')
  } catch (err) { next(err) }
})

/* GET every exam (the Exams page, 2026-11-09): its course, size, published or not, and how its attempts stand —
   submitted, passed, failed, waiting for a grade, started and not submitted. The caller's academy and department only. */
router.get('/exams', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ExamModel, ExamAttemptModel, CourseModel } = await import('@/models/schema.ts')
    const exams = await ExamModel.find({}).select('courseId title durationMinutes passPercent isPublished questions updatedAt').lean()
    const courseFilter: Record<string, unknown> = { _id: { $in: exams.map((e) => e.courseId) } }
    if (req.user!.organizationId) courseFilter['$or'] = [{ organizationId: req.user!.organizationId }, { sharedAcademies: true }]
    if (req.user!.categoryScope) courseFilter['program'] = req.user!.categoryScope
    const courses = await CourseModel.find(courseFilter).select('title programId').lean()
    const courseOf = new Map(courses.map((c) => [String(c._id), c]))
    const mine = exams.filter((e) => courseOf.has(String(e.courseId)))
    const stats = await ExamAttemptModel.aggregate([
      { $match: { examId: { $in: mine.map((e) => e._id) } } },
      { $group: {
        _id: '$examId',
        submitted:  { $sum: { $cond: [{ $eq: ['$status', 'submitted'] }, 1, 0] } },
        passed:     { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'submitted'] }, { $eq: ['$passed', true] }] }, 1, 0] } },
        failed:     { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'submitted'] }, { $eq: ['$passed', false] }] }, 1, 0] } },
        inProgress: { $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] } },
        suspended:  { $sum: { $cond: [{ $eq: ['$status', 'suspended'] }, 1, 0] } },
        lastSubmittedAt: { $max: '$submittedAt' },
      } },
    ])
    const statOf = new Map(stats.map((x: any) => [String(x._id), x]))
    sendSuccess(res, mine.map((e) => {
      const c: any = courseOf.get(String(e.courseId))
      const st: any = statOf.get(String(e._id)) ?? {}
      const submitted = st.submitted ?? 0, passed = st.passed ?? 0, failed = st.failed ?? 0
      return {
        id: String(e._id), courseId: String(e.courseId), courseTitle: c?.title ?? '', isProgram: !!c?.programId,
        title: e.title, questions: (e.questions ?? []).length, durationMinutes: e.durationMinutes, passPercent: e.passPercent,
        isPublished: !!e.isPublished, updatedAt: e.updatedAt,
        attempts: { submitted, passed, failed, needsGrading: Math.max(0, submitted - passed - failed), inProgress: st.inProgress ?? 0, suspended: st.suspended ?? 0, lastSubmittedAt: st.lastSubmittedAt ?? null },
      }
    }).sort((a, b) => a.courseTitle.localeCompare(b.courseTitle)))
  } catch (err) { next(err) }
})

/* GET every student's attempt on an exam (attempts table / grading queue). */
router.get('/exams/:examId/attempts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const examId = String(req.params['examId'] ?? '')
    const exam = await examSvc.getRaw(examId)
    await sectionSvc.assertCourseEditable(String(exam.courseId), req.user!.id, req.user!.role, req.user!.categoryScope)
    const attempts = await examSvc.listAttempts(examId)
    sendSuccess(res, attempts)
  } catch (err) { next(err) }
})

/* GET one attempt in full — answers vs. the key + the proctoring activity log. */
router.get('/exams/:examId/attempts/:attemptId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const examId = String(req.params['examId'] ?? '')
    const exam = await examSvc.getRaw(examId)
    await sectionSvc.assertCourseEditable(String(exam.courseId), req.user!.id, req.user!.role, req.user!.categoryScope)
    const detail = await examSvc.getAttemptDetail(examId, String(req.params['attemptId'] ?? ''))
    sendSuccess(res, detail)
  } catch (err) { next(err) }
})

const examGradeSchema = z.object({
  grades: z.array(z.object({
    questionId:   z.string().min(1),
    marksAwarded: z.coerce.number().min(0).max(1000),
    feedback:     z.string().max(2000).optional(),
  })).min(1),
})

/* POST per-question marks + feedback; recomputes total + pass. */
router.post('/exams/:examId/attempts/:attemptId/grade', validate(examGradeSchema), audit('exam.grade', 'ExamAttempt'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const examId = String(req.params['examId'] ?? '')
    const exam = await examSvc.getRaw(examId)
    await sectionSvc.assertCourseEditable(String(exam.courseId), req.user!.id, req.user!.role, req.user!.categoryScope)
    const result = await examSvc.gradeAttempt(examId, String(req.params['attemptId'] ?? ''), req.body.grades, req.user!.id)
    sendSuccess(res, result, 'Grades saved')
  } catch (err) { next(err) }
})

/* POST reset — deletes the attempt + its logs so the student can retake. */
router.post('/exams/:examId/attempts/:attemptId/reset', audit('exam.reset', 'ExamAttempt'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const examId = String(req.params['examId'] ?? '')
    const exam = await examSvc.getRaw(examId)
    await sectionSvc.assertCourseEditable(String(exam.courseId), req.user!.id, req.user!.role, req.user!.categoryScope)
    await examSvc.resetAttempt(examId, String(req.params['attemptId'] ?? ''))
    sendSuccess(res, null, 'Attempt reset')
  } catch (err) { next(err) }
})

/* ─── Assignment management ────────────────────────── */
router.get('/lessons/:lessonId/assignment', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lessonId = String(req.params['lessonId'] ?? '')
    await sectionSvc.assertLessonEditable(lessonId, req.user!.id, req.user!.role)
    const assignment = await assignSvc.getByLesson(lessonId)
    sendSuccess(res, assignment ?? null)
  } catch (err) { next(err) }
})

router.put('/lessons/:lessonId/assignment', validate(assignUpsertSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lessonId = String(req.params['lessonId'] ?? '')
    await sectionSvc.assertLessonEditable(lessonId, req.user!.id, req.user!.role)
    const assignment = await assignSvc.upsert(lessonId, {
      ...req.body,
      dueDate: req.body.dueDate ? new Date(req.body.dueDate) : undefined,
    })
    sendSuccess(res, assignment, 'Assignment saved', 200)
  } catch (err) { next(err) }
})

/* List submissions for grading */
router.get('/lessons/:lessonId/assignment/submissions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lessonId = String(req.params['lessonId'] ?? '')
    await sectionSvc.assertLessonEditable(lessonId, req.user!.id, req.user!.role)
    const submissions = await assignSvc.listSubmissions(lessonId)
    sendSuccess(res, submissions)
  } catch (err) { next(err) }
})

/* Grade a submission */
router.patch('/submissions/:id/grade', validate(gradeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { AssignmentSubmissionModel } = await import('@/models/schema.ts')
    const submissionId = String(req.params['id'] ?? '')
    const existing = await AssignmentSubmissionModel.findById(submissionId).select('courseId').lean()
    if (!existing) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Submission not found' } }); return
    }
    await sectionSvc.assertCourseEditable(String(existing.courseId), req.user!.id, req.user!.role, req.user!.categoryScope)
    const submission = await assignSvc.grade(
      submissionId,
      req.user!.id,
      req.body as { grade: number; feedback?: string },
    )
    sendSuccess(res, submission, 'Submission graded')
  } catch (err) { next(err) }
})

/* ─── Revenue analytics (admin-only) ──────────────── */
const revenueQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(365).default(30),
})

router.get('/analytics/revenue', requireAdmin, validate(revenueQuerySchema, 'query'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const days = Number(req.query['days'] ?? 30)
    const series = await orderSvc.revenueTimeseries(days, req.user!.organizationId)
    sendSuccess(res, series)
  } catch (err) { next(err) }
})

/* ─── Orders (admin-only) ──────────────────────────── */
const ordersQuerySchema = z.object({
  page:     z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
  status:   z.enum(['pending', 'paid', 'refunded', 'cancelled', 'all']).default('all'),
  /* Pinned to the Order schema's own enum so an unknown value is refused here
     rather than quietly matching nothing and reading as "this gateway has
     recorded no orders" — the exact wrong answer for this screen. */
  gateway:  z.enum(['stripe', 'razorpay', 'tabby', 'abzer', 'tamara', 'all']).default('all'),
  /* Student name / email, order id, or a gateway reference (order.repository scopeFilter). */
  q:        z.string().trim().max(120).optional(),
})

router.get('/orders', requireAdmin, requirePermission('orders','list'), validate(ordersQuerySchema, 'query'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, per_page, status, gateway, q } = req.query as any
    const { docs, totalCount } = await orderSvc.adminList(
      Number(page ?? 1), Number(per_page ?? 20), String(status ?? 'all'),
      req.user!.organizationId, String(gateway ?? 'all'), q ? String(q) : undefined,
    )
    sendSuccess(res, docs, undefined, 200, buildPaginationMeta(totalCount, Number(page ?? 1), Number(per_page ?? 20)))
  } catch (err) { next(err) }
})

/* Which gateways have recorded orders, and what each took.

   Declared BEFORE /orders/:id/refund so 'by-gateway' cannot be read as an
   order id. */
router.get('/orders/by-gateway', requireAdmin, requirePermission('orders','list'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await orderSvc.gatewayBreakdown(req.user!.organizationId))
    } catch (err) { next(err) }
  })

router.post('/orders/:id/refund', requireAdmin, requirePermission('orders','update'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { Types } = await import('mongoose')
    const orderId   = String(req.params['id'] ?? '')
    if (!Types.ObjectId.isValid(orderId)) {
      res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid order ID' } }); return
    }
    /* Tenancy — a real gateway refund must never be issued against another
       org's order. super_admin is unrestricted; orders that predate
       organizationId stay refundable. */
    const orgId = req.user!.organizationId
    if (req.user!.role !== 'super_admin' && orgId && Types.ObjectId.isValid(orgId)) {
      const { OrderModel } = await import('@/models/schema.ts')
      const owned = await OrderModel.findOne({
        _id: new Types.ObjectId(orderId),
        $or: [
          { organizationId: new Types.ObjectId(orgId) },
          { organizationId: null },
          { organizationId: { $exists: false } },
        ],
      }).select('_id').lean()
      if (!owned) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } }); return
      }
    }
    await orderSvc.refund(orderId)
    sendSuccess(res, null, 'Order refunded')
  } catch (err) { next(err) }
})

/* ─── Coupons (admin-only) ──────────────────────────── */
const couponCreateSchema = z.object({
  code:          z.string().min(2).max(50).trim(),
  discountType:  z.enum(['percent', 'fixed']),
  discountValue: z.coerce.number().positive(),
  maxUses:       z.coerce.number().int().min(0).default(0),
  expiresAt:     z.string().datetime().optional(),
  appliesTo:     z.array(z.string()).default([]),
})
const couponUpdateSchema = couponCreateSchema.partial().extend({
  isActive:  z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
})

router.get('/coupons', requireAdmin, requirePermission('coupons','list'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, per_page } = parsePagination(req.query as Record<string, unknown>)
    const { docs, totalCount } = await couponSvc.list(page, per_page, req.user!.organizationId)
    sendSuccess(res, docs, undefined, 200, buildPaginationMeta(totalCount, page, per_page))
  } catch (err) { next(err) }
})

router.post('/coupons', requireAdmin, requirePermission('coupons','create'), validate(couponCreateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const coupon = await couponSvc.create({ ...req.body, organizationId: req.user!.organizationId })
    sendSuccess(res, coupon, 'Coupon created', 201)
  } catch (err) { next(err) }
})

router.patch('/coupons/:id', requireAdmin, requirePermission('coupons','update'), validate(couponUpdateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const coupon = await couponSvc.update(String(req.params['id'] ?? ''), req.body, req.user!.organizationId)
    sendSuccess(res, coupon, 'Coupon updated')
  } catch (err) { next(err) }
})

router.delete('/coupons/:id', requireAdmin, requirePermission('coupons','delete'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    await couponSvc.remove(String(req.params['id'] ?? ''), req.user!.organizationId)
    sendSuccess(res, null, 'Coupon deleted')
  } catch (err) { next(err) }
})

/* Validate a coupon code (student-facing, no auth required — just info) */
router.get('/coupons/validate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const code     = String(req.query['code']     ?? '')
    const courseId = String(req.query['courseId'] ?? '')
    const coupon   = await couponSvc.validate(code, courseId)
    /* Return only non-sensitive fields */
    sendSuccess(res, {
      code:          coupon.code,
      discountType:  coupon.discountType,
      discountValue: coupon.discountValue,
    })
  } catch (err) { next(err) }
})

/* ─── Announcements (super_admin + admin only) ──────────────────────
   Who may CREATE one at all is requireAdmin — sub_admin and support cannot,
   the same rank cross-academy class sharing and instructor lending already
   draw the line at. Which academy a row belongs to is resolved below,
   because a schema/service call cannot see the caller's role. */
/* ── Send message: a WhatsApp template and/or an email to a course's students
   or a live session's booked students (services/broadcast.service.ts).
   Admin and super admin only; below super admin, their own academy's
   students. Preview first, then send — the send is audited. */
const broadcastSchema = z.object({
  audience:       z.enum(['course', 'session']),
  courseId:       z.string().optional(),
  liveClassId:    z.string().optional(),
  organizationId: z.string().optional(),
  sectionId:      z.string().optional(),
  whatsapp:       z.object({ template: z.string().max(80), values: z.array(z.string().max(1000)).max(10) }).optional(),
  email:          z.object({
    subject: z.string().max(200), body: z.string().max(10000),
    /* Up to 3 files uploaded with POST /messages/attachments (2026-12-07); checked again in broadcast.service. */
    attachments: z.array(z.object({ key: z.string().max(200), filename: z.string().max(200), contentType: z.string().max(120) })).max(10).optional(),
  }).optional(),
})
const broadcastCaller = (req: Request) => ({ id: req.user!.id, role: req.user!.role, organizationId: req.user!.organizationId ?? null })
const broadcastFail = (err: unknown, res: Response, next: NextFunction) => {
  const e = err as { name?: string; code?: string; statusCode?: number; message?: string }
  if (e && e.constructor?.name === 'BroadcastError') {
    res.status(e.statusCode ?? 400).json({ success: false, error: { code: e.code, message: e.message } }); return
  }
  next(err)
}
router.get('/messages/templates', requireRole('super_admin', 'admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { BroadcastService } = await import('@/services/broadcast.service.ts')
    const audience = req.query['audience'] === 'session' ? 'session' : 'course'
    sendSuccess(res, new BroadcastService().templatesFor(audience))
  } catch (err) { next(err) }
})
/* An attachment for Send message's email (2026-12-07): one file a request, stored privately; the page keeps what this
   answers and sends it back with the message (services/messageAttachments.service.ts). */
router.post('/messages/attachments', requireRole('super_admin', 'admin'), async (req: Request, res: Response, next: NextFunction) => {
  const multer = (await import('multer')).default
  const { MAX_ATTACHMENT_BYTES, storeAttachment, AttachmentError } = await import('@/services/messageAttachments.service.ts')
  multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 5 } }).single('file')(req, res, async (err: unknown) => {
    try {
      if (err) {
        const tooBig = (err as { code?: string }).code === 'LIMIT_FILE_SIZE'
        res.status(400).json({ success: false, error: { code: tooBig ? 'TOO_LARGE' : 'UPLOAD_FAILED', message: tooBig ? 'Attachments can be 10 MB at most.' : 'The file could not be uploaded.' } }); return
      }
      const file = (req as Request & { file?: { buffer: Buffer; mimetype: string; originalname: string } }).file
      if (!file) { res.status(400).json({ success: false, error: { code: 'NO_FILE', message: 'Choose a file to attach.' } }); return }
      sendSuccess(res, await storeAttachment(file.buffer, file.mimetype, file.originalname), 'Attached')
    } catch (e) {
      if (e instanceof AttachmentError) { res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } }); return }
      next(e)
    }
  })
})
router.post('/messages/preview', requireRole('super_admin', 'admin'), validate(broadcastSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { BroadcastService } = await import('@/services/broadcast.service.ts')
    sendSuccess(res, await new BroadcastService().preview(req.body, broadcastCaller(req)))
  } catch (err) { broadcastFail(err, res, next) }
})
router.post('/messages/send', requireRole('super_admin', 'admin'), validate(broadcastSchema),
  audit('message.send', 'Message', r => String((r.body as any)?.liveClassId ?? (r.body as any)?.courseId ?? ''),
    r => ({ audience: (r.body as any)?.audience, template: (r.body as any)?.whatsapp?.template ?? null, email: !!(r.body as any)?.email, subject: (r.body as any)?.email?.subject ?? null,
      attachments: ((r.body as any)?.email?.attachments ?? []).map((a: { filename?: string }) => a.filename ?? '') })),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { BroadcastService } = await import('@/services/broadcast.service.ts')
      sendSuccess(res, await new BroadcastService().send(req.body, broadcastCaller(req)), 'Sending')
    } catch (err) { broadcastFail(err, res, next) }
  })

const announcementCreateSchema = z.object({
  title:           z.string().min(3).max(150).trim(),
  description:     z.string().min(1).max(3000).trim(),
  mediaUrl:        z.string().url().optional().or(z.literal('')),
  startDate:       z.string().refine(s => !isNaN(Date.parse(s)), 'Invalid start date'),
  endDate:         z.string().refine(s => !isNaN(Date.parse(s)), 'Invalid end date'),
  /* Present + null is a super_admin's deliberate "every academy". Present +
     a real id targets one academy. Absent falls back to the caller's own
     academy (or the org switcher, for a super_admin) — see the route. */
  organizationId:  z.string().nullable().optional(),
})
const announcementUpdateSchema = announcementCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
})

router.get('/announcements', requireAdmin, requirePermission('announcements','list'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, per_page } = parsePagination(req.query as Record<string, unknown>)
    /* Keyed off req.user!.organizationId being SET, not off role — that field
       is already undefined for a super_admin on "All Orgs" and set from the
       topbar's X-Organization-Id switcher otherwise (authenticateAdmin), so
       passing it straight through scopes a switcher-selected super_admin
       exactly like an org admin. Mirrors Coupons' list scoping exactly (see
       /coupons just below) — the old `role === 'super_admin' ? undefined`
       here was an extra bypass Coupons never had, and it meant a super_admin
       saw every academy's announcements even with one academy selected. */
    const { docs, totalCount } = await announcementSvc.list(page, per_page, req.user!.organizationId)
    sendSuccess(res, docs, undefined, 200, buildPaginationMeta(totalCount, page, per_page))
  } catch (err) { next(err) }
})

router.post('/announcements', requireAdmin, requirePermission('announcements','create'), validate(announcementCreateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isSuper = req.user!.role === 'super_admin'
    const body = req.body as { organizationId?: string | null }
    const orgKeyPresent = Object.prototype.hasOwnProperty.call(body, 'organizationId')

    /* An org admin may not name another academy, or "every academy" — that
       is a cross-tenant write, refused rather than silently redirected to
       their own academy, same rule as everywhere else in this codebase. */
    if (!isSuper && orgKeyPresent && body.organizationId && body.organizationId !== req.user!.organizationId) {
      res.status(403).json({ success: false, error: {
        code: 'FORBIDDEN', message: 'You can only create announcements for your own academy.',
      } })
      return
    }
    if (!isSuper && orgKeyPresent && body.organizationId === null) {
      res.status(403).json({ success: false, error: {
        code: 'FORBIDDEN', message: 'Only a super admin can create an announcement for every academy.',
      } })
      return
    }

    /* A super_admin who sent the key — even an explicit null — meant it: that
       is how "All Academies" is chosen. One who did not is deferred to the
       org switcher, same fallback the class-creation and user-creation
       routes already use. An org admin always gets their own academy,
       whatever the body said. */
    const organizationId = isSuper
      ? (orgKeyPresent ? body.organizationId : (req.user!.organizationId ?? null))
      : req.user!.organizationId

    const { organizationId: _bodyOrg, ...announcementDto } = req.body as z.infer<typeof announcementCreateSchema>
    const announcement = await announcementSvc.create({
      ...announcementDto,
      organizationId,
      createdBy: req.user!.id,
    })
    sendSuccess(res, announcement, 'Announcement created', 201)
  } catch (err) { next(err) }
})

router.patch('/announcements/:id', requireAdmin, requirePermission('announcements','update'), validate(announcementUpdateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isSuper = req.user!.role === 'super_admin'
    const body = req.body as { organizationId?: string | null }
    const orgKeyPresent = Object.prototype.hasOwnProperty.call(body, 'organizationId')
    if (!isSuper && orgKeyPresent) {
      res.status(403).json({ success: false, error: {
        code: 'FORBIDDEN', message: 'Only a super admin can change which academy an announcement belongs to.',
      } })
      return
    }
    const announcement = await announcementSvc.update(
      String(req.params['id'] ?? ''),
      req.body as never,
      isSuper ? undefined : req.user!.organizationId,
    )
    sendSuccess(res, announcement, 'Announcement updated')
  } catch (err) { next(err) }
})

router.delete('/announcements/:id', requireAdmin, requirePermission('announcements','delete'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isSuper = req.user!.role === 'super_admin'
    await announcementSvc.remove(String(req.params['id'] ?? ''), isSuper ? undefined : req.user!.organizationId)
    sendSuccess(res, null, 'Announcement deleted')
  } catch (err) { next(err) }
})


/* ─────────────────────────────────────────────────────
   MENTOR AVAILABILITY
   GET  /admin/mentors/:id/availability  — fetch slots
   PUT  /admin/mentors/:id/availability  — replace all slots
─────────────────────────────────────────────────────── */
const availabilitySlotSchema = z.object({
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Expected HH:MM'),
  endTime:   z.string().regex(/^\d{2}:\d{2}$/, 'Expected HH:MM'),
}).refine(d => d.startTime < d.endTime, { message: 'startTime must be before endTime', path: ['endTime'] })

const availabilityUpdateSchema = z.object({
  slots: z.array(availabilitySlotSchema).max(21, 'Max 3 slots per day (7 days × 3)'),
}).refine(data => {
  const counts: Record<number, number> = {}
  for (const s of data.slots) {
    counts[s.dayOfWeek] = (counts[s.dayOfWeek] ?? 0) + 1
    if ((counts[s.dayOfWeek] as number) > 3) return false
  }
  return true
}, { message: 'Maximum 3 slots per day of week' })

router.get('/mentors/:id/availability', requireInstructor, requireDepartmentMember('id'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { MentorAvailabilityModel } = await import('@/models/schema.ts')
    const mentorId = String(req.params['id'] ?? '')
    // Instructors can only read their own availability
    if (req.user!.role === 'instructor' && req.user!.id !== mentorId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Cannot view another mentor\'s availability' } }); return
    }
    /* The self-check above only binds instructors — every other staff role
       fell through to any mentor in either academy (P-17). */
    if (req.user!.id !== mentorId && !(await callerMayAccessUser(req, mentorId))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Mentor not found' } }); return
    }
    const avail = await MentorAvailabilityModel.findOne({ mentorId }).lean({ virtuals: true })
    sendSuccess(res, avail ?? { mentorId, slots: [] })
  } catch (err) { next(err) }
})

/* GET /admin/mentors/:id/meetings — what has been booked with this mentor.

   Guarded exactly like the availability routes beside it: an instructor sees
   their own and nobody else's, and any other staff role is held to whichever
   academies they may reach. A meeting names an outside client by name and
   email, which is somebody's contact detail and not a thing to leave open to
   whoever guesses an id.

   These are booked from the Root portal, so without this an instructor would
   learn about their own week only from the email they were sent. */
router.get('/mentors/:id/meetings', requireInstructor, requireDepartmentMember('id'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { MentorMeetingModel } = await import('@/models/schema.ts')
    const mentorId = String(req.params['id'] ?? '')
    if (req.user!.role === 'instructor' && req.user!.id !== mentorId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Cannot view another mentor\'s meetings' } }); return
    }
    if (req.user!.id !== mentorId && !(await callerMayAccessUser(req, mentorId))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Mentor not found' } }); return
    }

    /* Defaults to what is still to come. A mentor opening this wants to know
       what is in front of them; the past is a different question. */
    const from = typeof req.query['from'] === 'string' ? new Date(req.query['from']) : new Date()
    const to = typeof req.query['to'] === 'string'
      ? new Date(req.query['to'])
      : new Date(Date.now() + 60 * 864e5)

    const meetings = await MentorMeetingModel.find({
      /* Theirs, or a staff meeting they are in (2026-11-14). */
      $or: [{ mentorId }, { staffIds: mentorId }],
      scheduledStart: { $gte: from, $lte: to },
      cancelledAt: null,
    }).sort({ scheduledStart: 1 }).lean()

    sendSuccess(res, meetings.map(m => ({
      id: String(m._id),
      title: m.title,
      kind: m.kind,
      startsAt: new Date(m.scheduledStart).toISOString(),
      durationMins: m.durationMins,
      /* The mentor's own view, so the full list with addresses: they are the
         one person who may need to reach the people they are meeting. */
      attendees: (m.attendees ?? []).map(a => ({ name: a.name, email: a.email ?? '' })),
      meetingUrl: m.meetingUrl ?? '',
      notes: m.notes ?? '',
      bookedByEmail: m.bookedByEmail,
    })))
  } catch (err) { next(err) }
})

router.put('/mentors/:id/availability', requireInstructor, requireDepartmentMember('id'), validate(availabilityUpdateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { MentorAvailabilityModel } = await import('@/models/schema.ts')
    const mentorId = String(req.params['id'] ?? '')
    // Instructors can only update their own availability
    if (req.user!.role === 'instructor' && req.user!.id !== mentorId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Cannot edit another mentor\'s availability' } }); return
    }
    /* PUT REPLACES the whole schedule, so an unscoped staff role could wipe a
       neighbouring academy's mentor calendar with no undo (P-17). */
    if (req.user!.id !== mentorId && !(await callerMayAccessUser(req, mentorId))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Mentor not found' } }); return
    }
    const { slots } = req.body as { slots: Array<{ dayOfWeek: number; startTime: string; endTime: string }> }
    const avail = await MentorAvailabilityModel.findOneAndUpdate(
      { mentorId },
      { mentorId, slots },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean({ virtuals: true })
    sendSuccess(res, avail, 'Availability updated')
  } catch (err) { next(err) }
})

/* Own availability — instructor shortcut (GET/PUT /availability/me) */
/* These are registered on the instructor sub-router in instructor.routes.ts if it exists,
   but we also expose them here so admin portal can use the same endpoints */
router.get('/availability/me', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { MentorAvailabilityModel } = await import('@/models/schema.ts')
    const mentorId = req.user!.id
    const avail = await MentorAvailabilityModel.findOne({ mentorId }).lean({ virtuals: true })
    sendSuccess(res, avail ?? { mentorId, slots: [] })
  } catch (err) { next(err) }
})

router.put('/availability/me', requireInstructor, validate(availabilityUpdateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { MentorAvailabilityModel } = await import('@/models/schema.ts')
    const mentorId = req.user!.id
    const { slots } = req.body as { slots: Array<{ dayOfWeek: number; startTime: string; endTime: string }> }
    const avail = await MentorAvailabilityModel.findOneAndUpdate(
      { mentorId },
      { mentorId, slots },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean({ virtuals: true })
    sendSuccess(res, avail, 'Availability updated')
  } catch (err) { next(err) }
})

/* ─────────────────────────────────────────────────────
   MENTOR TIME OFF (2026-10-23) — "not available" from one moment to another; nothing is booked with the mentor
   inside it, from any portal (services/mentorTimeOff.service.ts).
   GET    /admin/time-off/me              — the caller's own, from now on
   POST   /admin/time-off/me              — mark some
   DELETE /admin/time-off/me/:timeOffId   — take one away
   …and the same under /admin/mentors/:id/time-off for an admin, about any mentor they reach.
─────────────────────────────────────────────────────── */
const timeOffSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt:   z.string().datetime({ offset: true }),
  allDay:   z.boolean().optional(),
  reason:   z.string().max(300).optional(),
})

async function timeOffRoute(res: Response, next: NextFunction, fn: () => Promise<void>) {
  try { await fn() } catch (err: any) {
    if (err?.name === 'TimeOffError') { res.status(err.statusCode).json({ success: false, error: { code: err.code, message: err.message } }); return }
    next(err)
  }
}

/** The mentor a /mentors/:id/time-off call is about — refused like the availability routes beside it. */
async function timeOffMentor(req: Request, res: Response): Promise<string | null> {
  const mentorId = String(req.params['id'] ?? '')
  if (req.user!.role === 'instructor' && req.user!.id !== mentorId) {
    res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only your own time off' } }); return null
  }
  if (req.user!.id !== mentorId && !(await callerMayAccessUser(req, mentorId))) {
    res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Mentor not found' } }); return null
  }
  return mentorId
}

const listTimeOffOf = async (mentorId: string) => {
  const { listTimeOff, timeOffDTO } = await import('@/services/mentorTimeOff.service.ts')
  return (await listTimeOff(mentorId)).map(b => timeOffDTO(b, true))
}
const addTimeOffFor = async (req: Request, mentorId: string) => {
  const { addTimeOff } = await import('@/services/mentorTimeOff.service.ts')
  const { UserModel } = await import('@/models/schema.ts')
  const me = await UserModel.findById(req.user!.id).select('name email').lean<{ name?: string; email?: string }>()
  return addTimeOff({ mentorId, ...(req.body as object), byEmail: me?.email ?? String(req.user?.email ?? ''), byName: me?.name ?? '' })
}

/* ─── My Wallet (2026-11-04) ─────────────────────────────
   GET /admin/wallet/me?month=YYYY-MM — the caller's own wallet from the HRMS
   (this month when none is given). Every staff role; while impersonating, the
   impersonated person's (2026-11-04: "show it when impersonating also"). */
router.get('/wallet/me', async (req: Request, res: Response, next: NextFunction) => {
  const { walletOf, WalletError } = await import('@/services/wallet.service.ts')
  const { sendError } = await import('@/utils/response.ts')
  try {
    sendSuccess(res, await walletOf(req.user!.id, typeof req.query['month'] === 'string' ? req.query['month'] : undefined))
  } catch (err) {
    if (err instanceof WalletError) { sendError(res, err.code, err.message, err.status); return }
    next(err)
  }
})

router.get('/time-off/me', requireInstructor, (req, res, next) => timeOffRoute(res, next, async () => {
  sendSuccess(res, await listTimeOffOf(req.user!.id))
}))
router.post('/time-off/me', requireInstructor, validate(timeOffSchema), (req, res, next) => timeOffRoute(res, next, async () => {
  sendSuccess(res, await addTimeOffFor(req, req.user!.id), 'Time off marked', 201)
}))
router.delete('/time-off/me/:timeOffId', requireInstructor, (req, res, next) => timeOffRoute(res, next, async () => {
  const { removeTimeOff } = await import('@/services/mentorTimeOff.service.ts')
  await removeTimeOff(req.user!.id, String(req.params['timeOffId'] ?? ''))
  sendSuccess(res, { removed: true }, 'Time off removed')
}))

router.get('/mentors/:id/time-off', requireInstructor, requireDepartmentMember('id'), (req, res, next) => timeOffRoute(res, next, async () => {
  const mentorId = await timeOffMentor(req, res); if (!mentorId) return
  sendSuccess(res, await listTimeOffOf(mentorId))
}))
router.post('/mentors/:id/time-off', requireInstructor, requireDepartmentMember('id'), validate(timeOffSchema), (req, res, next) => timeOffRoute(res, next, async () => {
  const mentorId = await timeOffMentor(req, res); if (!mentorId) return
  sendSuccess(res, await addTimeOffFor(req, mentorId), 'Time off marked', 201)
}))
router.delete('/mentors/:id/time-off/:timeOffId', requireInstructor, requireDepartmentMember('id'), (req, res, next) => timeOffRoute(res, next, async () => {
  const mentorId = await timeOffMentor(req, res); if (!mentorId) return
  const { removeTimeOff } = await import('@/services/mentorTimeOff.service.ts')
  await removeTimeOff(mentorId, String(req.params['timeOffId'] ?? ''))
  sendSuccess(res, { removed: true }, 'Time off removed')
}))

/* ─────────────────────────────────────────────────────
   ADMIN BOOKING ROSTER
   GET  /admin/bookings — list all bookings (filter by liveClassId, userId)
   PATCH /admin/bookings/:id/attendance — mark attended/missed
─────────────────────────────────────────────────────── */
const bookingQuerySchema = z.object({
  liveClassId:  z.string().optional(),
  userId:       z.string().optional(),
  status:       z.enum(['booked', 'attended', 'missed', 'cancelled']).optional(),
  instructorId: z.string().optional(),
  courseId:     z.string().optional(),
  language:     z.string().optional(),
  /* Parseable dates only. These are handed straight to `new Date()` and then
     into a Mongo range query; an unparseable string becomes an Invalid Date,
     which Mongoose rejects with a CastError, which is not a registered error
     class — so `?dateFrom=notadate` answered 500 "An unexpected error
     occurred" instead of telling the caller the date was wrong. */
  dateFrom:     z.string().refine(s => !Number.isNaN(Date.parse(s)), 'Invalid date').optional(),
  dateTo:       z.string().refine(s => !Number.isNaN(Date.parse(s)), 'Invalid date').optional(),
  /* Free-text across the student (name/email) and the session title. Used to
     live only in the browser, over the ONE page already loaded — so searching a
     student whose booking sat on page 2 answered "No bookings found" for a
     booking that plainly exists. */
  q:            z.string().trim().min(2).max(120).optional(),
  /* The actionable slice of `booked`: sessions that have already run and were
     never marked. Deliberately NOT a member of the status enum — it is a
     status AND a tense, and no single stored field carries both. */
  needsMarking: z.enum(['true']).optional(),
  /* Delivery. Same story as `q`: the toggle filtered the loaded page only.
     In-person is isOnline === false; online is anything else, because older
     rows predate the field. */
  isOnline:     z.enum(['true', 'false']).optional(),
  /* scheduledStart lives on LiveClass, not on the booking, so ordering by it
     needs an aggregate — see the two paths in GET /bookings. It matters because
     the console GROUPS BY SESSION DAY: ordered by bookedAt, a day's seats are
     scattered across pages, so the same date heading appears on page 1 and
     page 3 with a different count each time. */
  sort:         z.enum(['-bookedAt', 'bookedAt', 'status', 'scheduledStart', '-scheduledStart']).default('-bookedAt'),
  page:         z.coerce.number().int().min(1).default(1),
  per_page:     z.coerce.number().int().min(1).max(200).default(50),
})

/* Both ends of a day range, built the same way.

   dateFrom went through `new Date('2026-09-17')` — UTC midnight — while dateTo
   used setHours(23,59,59,999), which is the SERVER's local midnight. East of
   UTC the two boundaries disagreed by the offset, so early-morning classes fell
   through the gap between one day's end and the next day's start. */
function dayRangeBounds(from?: string, to?: string): { $gte?: Date; $lte?: Date } {
  const out: { $gte?: Date; $lte?: Date } = {}
  const dateOnly = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)
  if (from) out.$gte = dateOnly(from) ? new Date(`${from}T00:00:00.000Z`) : new Date(from)
  if (to)   out.$lte = dateOnly(to)   ? new Date(`${to}T23:59:59.999Z`)   : new Date(to)
  return out
}

/* A user-supplied string going into a RegExp is a wildcard until it is escaped:
   ".*" would match every student on the platform. */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/* The ONE place the bookings scope is computed.

   The list and the stats endpoint must apply IDENTICAL organisation,
   instructor and programme scoping. A second hand-rolled copy is exactly how
   the courseId bypass got in, so there is deliberately only one.

   Returns null when the caller asked for something outside their scope; both
   routes answer that as an empty result rather than a 403, which would confirm
   the resource exists. */
async function buildBookingFilter(
  req: Request,
  q: z.infer<typeof bookingQuerySchema>,
): Promise<Record<string, any> | null> {
  const { LiveClassModel, UserModel } = await import('@/models/schema.ts')
  const { Types } = await import('mongoose')

  /* ── Step 1: Build live-class filter (instructor scope + date + courseId) ── */
  const lcFilter: Record<string, any> = {}

  // Instructors only see their own classes
  const isInstructor = req.user!.role === 'instructor'
  if (isInstructor) {
    lcFilter['instructorId'] = new Types.ObjectId(req.user!.id)
  } else if (q.instructorId && Types.ObjectId.isValid(q.instructorId)) {
    lcFilter['instructorId'] = new Types.ObjectId(q.instructorId)
  }

  /* Org isolation — scoped users only see their own academy's classes.

     NOT stacked on top of the instructor clause above. That clause already
     narrows to sessions naming the caller, and assignment is narrower than the
     academy, so adding this one can only subtract rows that are genuinely
     theirs — which emptied the roster, the stats strip and the CSV export for
     a LENT instructor's borrowing-academy class. See instructorOwnsSession in
     utils/tenancy.ts.

     Kept for every other role, including when an admin filters by some other
     instructor via q.instructorId: there the academy is still the only wall.

     RESOLVED, NOT READ BLIND. This used to read req.user!.organizationId
     directly, and when that field was absent it added NO org clause at all —
     handing the caller an unscoped roster of BOTH academies, with names and
     emails, through the list, the stats strip and the CSV export. That is the
     literal N-07 shape. A caller with no record is refused outright; a caller
     genuinely without an academy stays unscoped, which is rule 3b and
     deliberate. */
  let callerOrgId: string | null = null
  if (!isInstructor) {
    const caller = await callerOrgForRead(req)
    if (caller.gone) return null
    callerOrgId = caller.org
    if (caller.org && Types.ObjectId.isValid(caller.org)) {
      /* WIDEN: classes this academy OWNS, plus shared classes that name it as a
         guest cohort. Composed under $and, never by assigning $or — the
         free-text search below assigns filter.$or and the status buckets in
         liveClass.repository.ts assign query.$or, and a second assignment
         silently deletes the first. That is the P-04 shape. */
      andFilter(lcFilter, servedClassFilter(caller.org))
    }
  }

  /* A COURSE IS JUDGED AGAINST THE CALLER'S OWN DOOR, NEVER THE HOST'S.

     Both course clauses below used to be written straight onto
     `lcFilter.courseId`, which is the class's HOST course — the one belonging
     to the academy that scheduled it. A guest academy reaches the same class
     through its OWN course, named in `guestCohorts[].courseId`, and nothing
     requires the two to share a programme (liveClass.service.ts says so in as
     many words: the cohort course's programme "is a hint for the picker and
     can never be the check"). So the class was widened into scope at :2124 and
     then dropped again one clause later, and a Bangalore admin who picked
     their own course from the dropdown — or who is simply programme-scoped —
     got an empty roster, a zero stats strip and an empty CSV for a class their
     own students are sitting in, with no way to mark that cohort present.

     Same two-arm shape as liveClass.repository.ts's categoryCourseFilter, and
     the guest arm carries the same feature gate for the same reason: with the
     switch off a guest academy must not reach the class at all, and a filter
     that widens while entitlement refuses produces a row that is visible and
     unbookable. An instructor caller keeps callerOrgId === null and so keeps
     today's host-only behaviour byte for byte. */
  const courseDoorFilter = (clause: unknown): Record<string, unknown> =>
    CROSS_ORG_CLASSES_ENABLED && callerOrgId && Types.ObjectId.isValid(callerOrgId)
      ? { $or: [
          { courseId: clause },
          { guestCohorts: { $elemMatch: {
            organizationId: new Types.ObjectId(callerOrgId),
            courseId: clause,
          } } },
        ] }
      : { courseId: clause }

  /* Programme-scoped admins (sub_admin) only see their program's bookings —
     NOT instructors. categoryScope is set for both roles (injectCategoryScope,
     auth.middleware.ts), but an instructor's comes from their OWN profile
     category, which does not have to match every class they are assigned to
     teach — the exact "JURA-tagged instructor assigned to a 4x-trading
     session" case adminGetById's own comment already documents and fixes a
     few hundred lines up. This endpoint had the identical bug: `instructorId`
     above already proved this class is genuinely the caller's own, and then
     this intersected it with a course-programme filter anyway, emptying the
     roster, the stats strip and the CSV export for their own class the
     moment their profile category disagreed with what they'd been assigned
     to teach. */
  const scope = req.user?.role === 'instructor' ? undefined : ((req.user as any)?.categoryScope as string | undefined)
  let scopedCourseIds: MongoTypes.ObjectId[] | null = null
  if (scope) {
    const { CourseModel } = await import('@/models/schema.ts')
    const scopedCourses = await CourseModel.find({ program: scope }, '_id').lean()
    scopedCourseIds = scopedCourses.map((c: any) => c._id)
    /* The department rule from utils/departmentScope.ts (plan.md §10): the
       host arm counts only for the caller's own academy's classes. Through
       courseDoorFilter it matched the host course for ANY academy, so a guest
       academy's sub_admin saw — and could mark — seats on a class whose host
       course was their department while their own cohort course was not. */
    andFilter(lcFilter, await liveClassClause(req))
  }

  /* Narrow to one course — but INTERSECT with the programme scope, never
     replace it. This used to apply the scope only `if (!q.courseId)` and then
     assign straight over `lcFilter.courseId`, so a programme-scoped sub_admin
     who passed another programme's course id got that course's full roster,
     with every student's name and email. Same rule as the liveClassId guard
     below (P-04): "more specific" has to mean narrower, never wider. */
  if (q.courseId && Types.ObjectId.isValid(q.courseId)) {
    const requested = new Types.ObjectId(q.courseId)
    const inScope   = !scopedCourseIds || scopedCourseIds.some(id => String(id) === String(requested))
    if (!inScope) return null   // out of scope → caller sees an empty result
    /* Composed under $and rather than assigned over the programme clause, which
       is what keeps "more specific means narrower" true now that both clauses
       are $or shapes: assigning would delete the programme scope outright. The
       inScope guard above has already proved the request is inside it, so the
       intersection is the same set it was, one door wider. */
    andFilter(lcFilter, courseDoorFilter(requested))
  }

  if (q.language) {
    lcFilter['language'] = q.language
  }

  /* In-person is isOnline === false. Online is "not false" rather than true,
     because rows created before the field existed have it unset. */
  if (q.isOnline === 'false')     lcFilter['isOnline'] = false
  else if (q.isOnline === 'true') lcFilter['isOnline'] = { $ne: false }

  // For cancelled bookings the date range applies to cancelledAt (not scheduledStart)
  if ((q.dateFrom || q.dateTo) && q.status !== 'cancelled') {
    lcFilter['scheduledStart'] = dayRangeBounds(q.dateFrom, q.dateTo)
  }

  /* Spread the existing bound rather than assigning over it: both this and the
     date range above write `scheduledStart`, and an overwrite would silently
     drop whichever ran first — widening the result instead of narrowing it. */
  if (q.needsMarking === 'true') {
    lcFilter['scheduledStart'] = { ...(lcFilter['scheduledStart'] as object ?? {}), $lt: new Date() }
  }

  /* ── Step 2: Resolve live-class IDs if needed ── */
  const filter: Record<string, any> = {}
  /* organizationId comes back too, so the seat narrowing below can tell a class
     the caller OWNS from one they are merely a guest on. An unstamped seat
     belongs to the host, and only the host may see it. */
  let ownedLcIds: unknown[] = []
  if (Object.keys(lcFilter).length > 0) {
    const matchingLcs = await LiveClassModel.find(lcFilter, '_id organizationId').lean()
    filter['liveClassId'] = { $in: matchingLcs.map((l: any) => l._id) }
    if (callerOrgId) {
      ownedLcIds = matchingLcs
        .filter((l: any) => String(l.organizationId ?? '') === String(callerOrgId))
        .map((l: any) => l._id)
    }
  }

  /* Narrow to one session — but INTERSECT with the scoped set, never replace
     it (P-04). This used to assign straight over `filter['liveClassId']`,
     discarding the organisation and instructor scoping resolved above, so
     passing another academy's session id returned its full roster with every
     student's name and email. "More specific" has to mean narrower. */
  if (q.liveClassId && Types.ObjectId.isValid(q.liveClassId)) {
    const requested = new Types.ObjectId(q.liveClassId)
    const scoped    = filter['liveClassId'] as { $in?: unknown[] } | undefined
    const inScope   = !scoped?.$in || scoped.$in.some(id => String(id) === String(requested))
    if (!inScope) return null   // out of scope → caller sees an empty result
    filter['liveClassId'] = requested
  }
  /* NARROW: on a shared class, each academy sees ONLY ITS OWN SEATS — and that
     includes the academy that owns the class.

     Without this, the feature reintroduces N-07 verbatim. The booking query has
     no organisation term of its own, it populates name, email and avatar, and
     it feeds the list, the stats strip AND the CSV export. One shared class
     would put every guest academy's student, by name and email, into the host's
     roster and download in a single request.

     Strictly narrower than today and a no-op on every existing row: no foreign
     student can hold a seat yet, and an unstamped seat is the host's own.

     THE ASSIGNED INSTRUCTOR IS THE ONE EXCEPTION, and they are excluded above
     by isInstructor — they already see the whole room through
     instructorOwnsSession, because assignment is narrower than the academy.
     Somebody has to be able to see everyone in the class they are running. It
     is the only cross-academy PII flow this feature accepts, it is one person
     per class, and it is a judgement call rather than a derivation. */
  if (!isInstructor && callerOrgId && Types.ObjectId.isValid(callerOrgId)) {
    const oid = new Types.ObjectId(callerOrgId)
    filter['$and'] = [
      ...((filter['$and'] as unknown[]) ?? []),
      { $or: [
        /* Seats explicitly stamped with this academy's door. */
        { seatOrganizationId: oid },
        /* An UNSTAMPED seat is the host's: it was taken before the class was
           ever shared, or on a class that has no allocation at all — which is
           every booking that exists today. So it is visible only on classes
           this caller OWNS. Matching it unconditionally would have shown a
           guest academy's admin the host's entire legacy roster, which is the
           leak this narrowing exists to prevent, reintroduced by the fix. */
        { seatOrganizationId: { $exists: false }, liveClassId: { $in: ownedLcIds } },
      ] },
    ]
  }

  if (q.userId && Types.ObjectId.isValid(q.userId)) filter['userId'] = new Types.ObjectId(q.userId)
  if (q.status) filter['status'] = q.status

  /* needsMarking IS `booked`, narrowed to the past by the lcFilter above.
     Pairing it with any other status is a contradiction, so answer empty
     rather than letting one of the two quietly win. */
  if (q.needsMarking === 'true') {
    if (q.status && q.status !== 'booked') return null
    filter['status'] = 'booked'
  }

  // Cancelled bookings: apply date range to cancelledAt instead of scheduledStart
  if (q.status === 'cancelled' && (q.dateFrom || q.dateTo)) {
    filter['cancelledAt'] = dayRangeBounds(q.dateFrom, q.dateTo)
  }

  /* Free-text search, server-side so it sees the whole result set and not
     just the page the browser happens to hold. Matches the student's name or
     email, OR the session title. The title arm is intersected with lcFilter
     first, so a search can only ever narrow what the caller may already see —
     it can never reach outside their organisation or programme scope. */
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i')
    const [people, titled] = await Promise.all([
      UserModel.find({ $or: [{ name: rx }, { email: rx }] }, '_id').limit(1000).lean(),
      LiveClassModel.find({ ...lcFilter, title: rx }, '_id').lean(),
    ])
    filter['$or'] = [
      { userId:      { $in: people.map((u: any) => u._id) } },
      { liveClassId: { $in: titled.map((l: any) => l._id) } },
    ]
  }

  return filter
}

router.get('/bookings', requireInstructor, requirePermission('bookings','list'), validate(bookingQuerySchema, 'query'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassBookingModel } = await import('@/models/schema.ts')
    const q = req.query as unknown as z.infer<typeof bookingQuerySchema>

    const filter = await buildBookingFilter(req, q)
    if (!filter) {
      sendSuccess(res, [], undefined, 200,
        buildPaginationMeta(0, Number(q.page) || 1, Number(q.per_page) || 50))
      return
    }

    /* ── Step 3: Fetch bookings with rich populate ── */
    const page     = Number(q.page)     || 1
    const per_page = Number(q.per_page) || 50
    const skip     = (page - 1) * per_page

    /* One spec, used by both ordering paths below, so they can never drift into
       returning differently-shaped rows. */
    const POPULATE = [
      { path: 'userId', select: 'id name email avatarUrl tetraCs' },
      {
        path:     'liveClassId',
        select:   'id title scheduledStart durationMins language courseId sectionId instructorId isOnline location room',
        populate: [
          { path: 'courseId',     select: 'id title' },
          { path: 'sectionId',    select: 'id title' },
          { path: 'instructorId', select: 'id name avatarUrl' },
        ],
      },
    ] as any

    const byStart = q.sort === 'scheduledStart' || q.sort === '-scheduledStart'

    let docs: any[]
    let total: number

    if (byStart) {
      /* scheduledStart is on the joined class, so the ordering has to happen in
         an aggregate. Only ids are ordered and paged here; the rows themselves
         are fetched through the same populate spec as the ordinary path, rather
         than rebuilding that projection out of $lookup stages. */
      const dir = q.sort === 'scheduledStart' ? 1 : -1
      const ordered = await ClassBookingModel.aggregate([
        { $match: filter },
        { $lookup: {
            from:     'liveclasses',
            let:      { lc: '$liveClassId' },
            pipeline: [
              { $match: { $expr: { $eq: ['$_id', '$$lc'] } } },
              { $project: { scheduledStart: 1 } },
            ],
            as: 'lc',
        } },
        { $addFields: { _start: { $first: '$lc.scheduledStart' } } },
        /* _id breaks ties. Two seats on the SAME session share a start time, so
           without it Mongo may order them differently between one page and the
           next — which silently drops some rows from a paginated walk and
           repeats others. The CSV export walks every page, so that would have
           produced a file with duplicates and holes. */
        { $sort: { _start: dir, _id: 1 } },
        { $skip: skip }, { $limit: per_page },
        { $project: { _id: 1 } },
      ])

      const ids = ordered.map((o: any) => o._id)
      const fetched = ids.length
        ? await ClassBookingModel.find({ _id: { $in: ids } }).populate(POPULATE).lean({ virtuals: true })
        : []
      /* $in does not preserve the order it was given, so restore the one the
         aggregate decided. */
      const byId = new Map(fetched.map((d: any) => [String(d._id), d]))
      docs  = ids.map((i: any) => byId.get(String(i))).filter(Boolean)
      total = await ClassBookingModel.countDocuments(filter)
    } else {
      const [rows, count] = await Promise.all([
        ClassBookingModel.find(filter)
          .populate(POPULATE)
          .sort(q.sort === 'bookedAt' ? { bookedAt: 1 } : q.sort === 'status' ? { status: 1, bookedAt: -1 } : { bookedAt: -1 })
          .skip(skip).limit(per_page)
          .lean({ virtuals: true }),
        ClassBookingModel.countDocuments(filter),
      ])
      docs  = rows
      total = count
    }

    const withId = (d: any) => ({ ...d, id: d.id ?? String(d._id) })
    /* sendSuccess, not res.json.

       The populate above pulls avatarUrl for the student AND for the session's
       instructor. Those are stored as pub-*.r2.dev URLs, and that bucket is
       private now, so the browser gets a 401 and the avatar falls back to an
       initial. sendSuccess is what rewrites them onto the /assets proxy; a raw
       res.json skips it and the failure is silent -- the JSON looks right and
       only the picture is missing. */
    /* buildPaginationMeta rather than a hand-rolled object: the raw res.json
       this replaces omitted has_next / has_prev, so this endpoint was quietly
       returning a different meta shape from every paginated route beside it.
       The type checker only noticed once it went through the typed helper. */
    sendSuccess(res, docs.map(withId), undefined, 200, buildPaginationMeta(total, page, per_page))
  } catch (err) { next(err) }
})

/* ── Stats for the CURRENT filter, not the current page ───
   The console's stats strip, its row counter and its CSV were all computed from
   the array the browser held — one page, capped at per_page — so a filter
   matching 2,340 bookings proudly reported "150", and paging forward reported
   "150" again. total_count was already in the response meta and simply never
   read. This returns the real figures for the whole filtered set in one $group,
   using the SAME scope builder as the list so the two can never disagree. */
/* ── Mentor meetings on the Bookings page (2026-10-24) ────────────────────────
   GET /admin/meetings — the 1:1 / group meetings booked with mentors (from the CS Portal, or LMS
   admin's Mentor Calendar): who is in each, who booked it and from where, the link or place. Read only.
   A mentor sees their own; anyone else their academy's (the Bookings page's own rule), optionally one
   mentor. ?dateFrom&dateTo (days, as the Bookings page sends), ?bucket=upcoming|today|portal|completed|
   cancelled (the stats cards), ?search= title / participant / booker. Answers the page and the counts of
   every bucket for the same range, so the cards and the list always agree. */
const meetingQuerySchema = z.object({
  dateFrom:     z.string().refine(s => !Number.isNaN(Date.parse(s)), 'Invalid date').optional(),
  dateTo:       z.string().refine(s => !Number.isNaN(Date.parse(s)), 'Invalid date').optional(),
  instructorId: z.string().optional(),
  bucket:       z.enum(['all', 'upcoming', 'today', 'portal', 'completed', 'cancelled']).optional(),
  search:       z.string().trim().max(80).optional(),
  page:         z.coerce.number().int().min(1).max(1000).optional(),
  per_page:     z.coerce.number().int().min(1).max(200).optional(),
})
router.get('/meetings', requireInstructor, requirePermission('bookings', 'list'), validate(meetingQuerySchema, 'query'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { MentorMeetingModel, UserModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const q = req.query as unknown as z.infer<typeof meetingQuerySchema>
    const page = q.page ?? 1, perPage = q.per_page ?? 50
    const empty = { items: [], stats: { all: 0, upcoming: 0, today: 0, portal: 0, completed: 0, cancelled: 0 } }

    const base: Record<string, any> = {}
    if (req.user!.role === 'instructor') base['mentorId'] = new Types.ObjectId(req.user!.id)
    else {
      const caller = await callerOrgForRead(req)
      if (caller.gone) { sendSuccess(res, empty, undefined, 200, buildPaginationMeta(0, page, perPage)); return }
      if (caller.org && Types.ObjectId.isValid(caller.org)) base['organizationId'] = new Types.ObjectId(caller.org)
      if (q.instructorId && Types.ObjectId.isValid(q.instructorId)) base['mentorId'] = new Types.ObjectId(q.instructorId)
    }
    if (q.dateFrom || q.dateTo) base['scheduledStart'] = dayRangeBounds(q.dateFrom, q.dateTo)
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), 'i')
      base['$or'] = [{ title: rx }, { 'attendees.name': rx }, { 'attendees.email': rx }, { bookedByEmail: rx }]
    }

    /* "From the portal": recorded for new meetings; for older ones, booked by someone with no LMS staff account. */
    const bookers = await MentorMeetingModel.distinct('bookedByEmail', { ...base, bookedVia: { $exists: false } }) as string[]
    const staff = bookers.length
      ? (await UserModel.find({ email: { $in: bookers }, role: { $in: ['super_admin', 'admin', 'sub_admin', 'instructor', 'support'] } }).select('email').lean() as Array<{ email: string }>).map(u => u.email)
      : []
    const fromPortal = { $or: [{ bookedVia: 'portal' }, { bookedVia: { $exists: false }, bookedByEmail: { $nin: staff } }] }

    const now = new Date()
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0)      // the server's day — Dubai (config/timezone.ts)
    const dayEnd = new Date(dayStart.getTime() + 864e5 - 1)
    const live = { cancelledAt: null }
    const buckets: Record<string, Record<string, unknown>> = {
      all:       {},
      upcoming:  { ...live, scheduledStart: { ...(base['scheduledStart'] ?? {}), $gt: now } },
      today:     { ...live, scheduledStart: { $gte: dayStart, $lte: dayEnd } },
      portal:    fromPortal,
      /* Over: started before now (and not cancelled) — the end is checked below, it needs the length. */
      completed: { ...live, scheduledStart: { ...(base['scheduledStart'] ?? {}), $lte: now } },
      cancelled: { cancelledAt: { $ne: null } },
    }
    const and = (extra: Record<string, unknown>) => ({ $and: [base, extra] })
    const counts = await Promise.all(Object.entries(buckets).map(async ([k, f]) => [k, await MentorMeetingModel.countDocuments(and(f))] as const))
    const stats = Object.fromEntries(counts) as Record<string, number>

    const filter = and(buckets[q.bucket ?? 'all'] ?? {})
    const total = await MentorMeetingModel.countDocuments(filter)
    const rows = await MentorMeetingModel.find(filter)
      .sort({ scheduledStart: q.bucket === 'upcoming' || q.bucket === 'today' ? 1 : -1 })
      .skip((page - 1) * perPage).limit(perPage)
      .populate('mentorId', 'name email avatarUrl')
      .lean() as any[]
    const staffSet = new Set(staff)
    const items = rows.map(m => {
      const end = new Date(m.scheduledStart).getTime() + (m.durationMins ?? 30) * 60_000
      return {
        id: String(m._id), title: m.title, kind: m.kind,
        scheduledStart: m.scheduledStart, durationMins: m.durationMins,
        mentor: m.mentorId ? { id: String(m.mentorId._id), name: m.mentorId.name, email: m.mentorId.email, avatarUrl: m.mentorId.avatarUrl } : null,
        attendees: (m.attendees ?? []).map((a: any) => ({ name: a.name, email: a.email || null })),
        bookedByEmail: m.bookedByEmail,
        bookedVia: m.bookedVia ?? (staffSet.has(m.bookedByEmail) ? 'lms' : 'portal'),
        isOnline: m.isOnline !== false, meetingUrl: m.meetingUrl || null, location: m.location || null,
        recordingUrl: m.recordingUrl || null,
        notes: m.notes || null,
        status: m.cancelledAt ? 'cancelled' : end <= now.getTime() ? 'completed' : new Date(m.scheduledStart).getTime() <= now.getTime() ? 'live' : 'upcoming',
      }
    })
    sendSuccess(res, { items, stats }, undefined, 200, buildPaginationMeta(total, page, perPage))
  } catch (err) { next(err) }
})

router.get('/bookings/stats', requireInstructor, requirePermission('bookings', 'list'),
  validate(bookingQuerySchema, 'query'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassBookingModel } = await import('@/models/schema.ts')
    const q = req.query as unknown as z.infer<typeof bookingQuerySchema>

    const empty = { total: 0, booked: 0, upcoming: 0, unmarked: 0, attended: 0, missed: 0, cancelled: 0, attendanceRate: 0 }
    const filter = await buildBookingFilter(req, q)
    if (!filter) { sendSuccess(res, empty); return }

    /* `booked` is a status, not a tense: a seat stays `booked` forever if nobody
       ever marks attendance. Counting all of them as "upcoming" made a console
       full of un-marked past sessions look perfectly healthy, which is exactly
       backwards — those are the rows that need an admin. So split the bucket on
       the session's own start time. `scheduledStart` lives on the class, not the
       booking, so join it in; the projection keeps that join to one field. */
    const now = new Date()
    const grouped = await ClassBookingModel.aggregate([
      { $match: filter },
      { $lookup: {
          from:     'liveclasses',
          let:      { lc: '$liveClassId' },
          pipeline: [
            { $match: { $expr: { $eq: ['$_id', '$$lc'] } } },
            { $project: { scheduledStart: 1 } },
          ],
          as: 'lc',
      } },
      /* $gt against a missing start date is false, so a class row without one
         lands in the past bucket rather than escaping both. (A booking whose
         class was deleted outright never reaches here — buildBookingFilter
         resolves class ids up front, so it is already out of the filter.) */
      { $group: {
          _id: {
            status: '$status',
            future: { $gt: [{ $first: '$lc.scheduledStart' }, now] },
          },
          n: { $sum: 1 },
      } },
    ])

    const sum = (pred: (id: any) => boolean) =>
      grouped.reduce((acc: number, g: any) => acc + (pred(g._id) ? g.n : 0), 0)

    const by       = (s: string) => sum(id => id.status === s)
    const attended = by('attended')
    const missed   = by('missed')
    /* Of the seats whose outcome is actually known. Dividing by `total` would
       drag the rate down with every future booking that simply has not happened
       yet, which reads as a collapsing attendance rate. */
    const decided  = attended + missed
    sendSuccess(res, {
      total:     grouped.reduce((s: number, g: any) => s + g.n, 0),
      booked:    by('booked'),
      /* booked === upcoming + unmarked, always. */
      upcoming:  sum(id => id.status === 'booked' && id.future === true),
      unmarked:  sum(id => id.status === 'booked' && id.future !== true),
      attended,
      missed,
      cancelled: by('cancelled'),
      attendanceRate: decided ? Math.round((attended / decided) * 100) : 0,
    })
  } catch (err) { next(err) }
})

/* ── Cancel a booking on a student's behalf ───────────────
   There was no admin path to cancel a booking anywhere in the product: the
   only cancel is DELETE /bookings/:id, which is student-only and matches on
   {_id, userId}. So a seat taken by mistake, or by a student who has since lost
   access, could never be released and the session stayed full.

   Mirrors the student route exactly — atomic booked→cancelled so a repeated
   cancel releases the seat once, then a floor-guarded decrement — and reuses
   the attendance route's tenancy rule (404 across an academy boundary, never a
   403 that would confirm the id exists elsewhere). */
router.patch('/bookings/:id/cancel', requireInstructor, requireDepartmentBooking('id'), requirePermission('bookings', 'update'),
  audit('booking.cancel', 'ClassBooking', r => String(r.params['id'] ?? '')),
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassBookingModel, LiveClassModel, UserModel } = await import('@/models/schema.ts')
    const id = String(req.params['id'] ?? '')

    const existing = await ClassBookingModel.findById(id)
      .select('liveClassId userId status seatPoolKind seatOrganizationId').lean()
    /* The seat guard, not the session guard: a guest academy must be able to
       release its OWN student's seat on a shared class. Managing the class
       itself stays with the owner. */
    if (!existing || !(await callerMayManageSeat(req, existing))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Booking not found' } }); return
    }
    if (existing.status !== 'booked') {
      res.status(400).json({ success: false, error: { code: 'CANNOT_CANCEL', message: 'Only active bookings can be cancelled' } }); return
    }

    const cancelled = await ClassBookingModel.updateOne(
      { _id: id, status: 'booked' },
      { status: 'cancelled', cancelledAt: new Date() },
    )
    if (cancelled.modifiedCount === 0) {
      res.status(400).json({ success: false, error: { code: 'CANNOT_CANCEL', message: 'Only active bookings can be cancelled' } }); return
    }

    /* Back to the pool the seat was TAKEN from, read off the booking row —
       never re-derived, because the student's door may have changed since. */
    await releaseSeat(existing as any)

    sendSuccess(res, null, 'Booking cancelled')

    /* Tell the student, non-blocking — an admin cancelling silently is how a
       student turns up to a class they no longer hold a seat for. */
    void (async () => {
      try {
        const [student, lc] = await Promise.all([
          /* organizationId, or the academy clock below has nothing to resolve
             and silently renders in the server's zone — the cache warmed a few
             lines down was being queried for a field that never arrived. */
          UserModel.findById(existing.userId).select('name email organizationId').lean(),
          LiveClassModel.findById(existing.liveClassId).select('title scheduledStart').lean(),
        ])
        const title = (lc as any)?.title ?? 'Session'
        const start = (lc as any)?.scheduledStart ? new Date((lc as any).scheduledStart) : null
        /* Warmed BEFORE the first orgSlugFor read below, not after it.
           orgSlugFor is synchronous and answers undefined from a cold cache,
           so a warm that runs later in the handler leaves the bell rendering
           in the default zone on the first request after every boot — and the
           mail two lines further on rendering correctly, disagreeing with it. */
        await ensureOrgSlugs()

        /* In-app notification FIRST, and unconditionally. The student path
           (afterBookingCancelled in bookings.routes.ts) always creates one, and
           this path created none at all — so a seat released by an admin left no
           trace in the bell, and a student with no working mailbox had no way to
           learn about it. It also does not depend on a mail server being up. */
        const dateLabel = start
          /* The STUDENT's academy, not the server's. This was pinned to Dubai
             with timeStyle 'short', which emits no zone at all, so a Bangalore
             student read a Dubai time and nothing said so. */
          ? academyClock(start, orgSlugFor((student as { organizationId?: unknown }).organizationId)).full
          : 'its scheduled date'
        const { NotificationService: NotifSvc } = await import('@/services/notification.service.ts')
        await new NotifSvc().create(String(existing.userId), {
          kind:  'booking-cancelled',
          title: `Booking cancelled: ${title}`,
          body:  `Your booking for ${title} on ${dateLabel} has been cancelled.`,
          link:  SCHEDULE_LINK,
        }).catch(() => { /* non-fatal */ })

        if (!student || !(student as any).email) return
        const { sendCancelledNotification } = await import('@/services/email.service.ts')
        /* The raw Date, NOT a formatted string. This argument is typed
           `Date | string` and the template re-parses it with new Date()
           (email.service.ts:1238). A localized label like "Thursday, September
           17, 2026 at 10:00 PM" is not a parseable date, so the mail went out
           reading "your scheduled class on Invalid Date at Invalid Date has
           been cancelled". The type accepted it; only the output showed it. */
        await sendCancelledNotification(
          (student as any).email,
          (student as any).name ?? '',
          title,
          start ?? new Date(),
          orgSlugFor((student as any).organizationId),
        )
      } catch {
        /* Non-fatal: the seat is already released and the caller already has
           its 200. A failed courtesy email must not undo a completed cancel. */
      }
    })()
  } catch (err) { next(err) }
})

const attendanceUpdateSchema = z.object({
  status: z.enum(['attended', 'missed']),
})

/* ── Has this class happened yet? ───────────────────────
   Attendance records a class that took place. Before its start time there is
   nothing to record, and a cancelled class never took place at all — yet both
   could be marked, and both reached students. A seat marked 'attended' the day
   before its class showed "Attended" on a class still on their calendar; one
   marked on a class that was later cancelled kept saying "Attended" instead of
   "Class cancelled", because cancelling a class leaves its seats alone. Found
   in production: five seats across four classes, Sep–Oct 2026.

   'live' and 'ended' count as started whatever the clock says — a mentor can
   open the room a few minutes early, and that class has begun. */
function attendanceRefusal(
  live: { scheduledStart?: Date | string; status?: string } | null,
  now = Date.now(),
): { code: string; message: string } | null {
  if (!live) return { code: 'CLASS_NOT_FOUND', message: 'This class no longer exists.' }
  if (live.status === 'cancelled') {
    return { code: 'CLASS_CANCELLED', message: 'This class was cancelled, so there is no attendance to mark.' }
  }
  const started = live.status === 'live' || live.status === 'ended'
    || (live.scheduledStart != null && new Date(live.scheduledStart).getTime() <= now)
  if (!started) {
    return { code: 'CLASS_NOT_STARTED', message: 'This class has not started yet. Attendance can be marked once it starts.' }
  }
  return null
}

/* Who marked which seat. Both attendance routes log under the one action, so
   "who marked this seat?" is a single query on meta.bookingIds — single marks
   used to leave no trace at all, which is why the five seats above could not be
   traced to anyone. The handler stashes what it actually wrote; the audit
   middleware reads it once the response is sent. */
const attendanceAuditMeta = (r: Request) =>
  (r.res?.locals['attendanceMarked'] ?? {}) as Record<string, unknown>

/* ── Mark a whole selection at once ─────────────────────
   Attendance could only be set one seat at a time, so a session that ran with
   thirty students meant thirty clicks — which is why so many past sessions were
   simply never marked (see the `unmarked` bucket in /bookings/stats).

   Not a loop over the single-seat route: that would re-run the tenancy check
   per booking, and a partial failure halfway through would leave the roster
   split between marked and unmarked with no way to tell where it stopped. */
const bulkAttendanceSchema = z.object({
  /* Capped so one request cannot be turned into an unbounded scan. The UI
     selects at most a page. */
  ids:    z.array(z.string()).min(1).max(200),
  status: z.enum(['attended', 'missed']),
})

router.patch('/bookings/bulk-attendance', requireInstructor, requirePermission('bookings', 'update'),
  validate(bulkAttendanceSchema),
  audit('booking.bulkAttendance', 'ClassBooking', () => 'bulk', attendanceAuditMeta),
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassBookingModel, LiveClassModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const { ids, status } = req.body as { ids: string[]; status: 'attended' | 'missed' }

    const valid = [...new Set(ids)].filter(i => Types.ObjectId.isValid(i)).map(i => new Types.ObjectId(i))
    if (valid.length === 0) { sendSuccess(res, { updated: 0, skipped: ids.length }, 'Nothing to update'); return }

    const docs = await ClassBookingModel.find(
      { _id: { $in: valid } },
      '_id liveClassId status seatOrganizationId',
    ).lean()

    /* Memoise per (SESSION, SEAT ACADEMY), not per session.

       Keying on the session alone was correct while one class had one roster.
       On a shared class it decides once for the first row it happens to see and
       applies that answer to every other row of the same class — so one
       academy's admin would sweep the OTHER academy's students into attendance
       on the strength of a permission they never had for those seats. The key
       has to carry everything the decision depends on. */
    const bySeatScope = new Map<string, boolean>()
    for (const d of docs) {
      const key = `${String((d as any).liveClassId ?? '')}:${String((d as any).seatOrganizationId ?? '')}`
      if (!bySeatScope.has(key)) bySeatScope.set(key, await callerMayManageSeat(req, d as never))
    }

    /* Only seats that are still undecided. Sweeping a CANCELLED seat back to
       'attended' would resurrect a booking the student released and re-consume
       the capacity that was given back — and 'attended' feeds the 2x-attendance
       cap, so it can lock them out of a class they never took. Out-of-scope ids
       are skipped rather than refused, matching the 404-not-403 rule: the
       response must not confirm that an id exists in another academy. */
    /* Nor a class that has not started or was cancelled (attendanceRefusal).
       Skipped, not refused, like every other seat this route cannot touch: a
       selection can span classes, and one still on the calendar must not stop
       the rest being marked. */
    const classIds = [...new Set(docs.map(d => String((d as any).liveClassId ?? '')))]
      .filter(i => Types.ObjectId.isValid(i))
    /* Another department's class is not markable either — skipped, like
       another academy's seat (plan.md §10). */
    const classFilter: Record<string, unknown> = { _id: { $in: classIds } }
    andFilter(classFilter, await liveClassClause(req))
    const classes = await LiveClassModel.find(classFilter)
      .select('scheduledStart status').lean()
    const markable = new Set(classes.filter(c => !attendanceRefusal(c)).map(c => String(c._id)))

    const allowed = docs
      .filter(d => bySeatScope.get(
        `${String((d as any).liveClassId ?? '')}:${String((d as any).seatOrganizationId ?? '')}`,
      ) === true && (d as any).status === 'booked'
        && markable.has(String((d as any).liveClassId ?? '')))
      .map(d => (d as any)._id)

    /* `status: 'booked'` repeated in the filter, so a seat cancelled between
       the read above and this write is still not swept up. */
    const result = allowed.length
      ? await ClassBookingModel.updateMany({ _id: { $in: allowed }, status: 'booked' }, { status })
      : { modifiedCount: 0 }
    const updated = result.modifiedCount ?? 0
    res.locals['attendanceMarked'] = { status, from: 'booked', bookingIds: allowed.map(String) }

    sendSuccess(res, { updated, skipped: ids.length - updated },
      updated === 0 ? 'Nothing to update' : `Marked ${updated} ${status}`)
  } catch (err) { next(err) }
})

router.patch('/bookings/:id/attendance', requireInstructor, requireDepartmentBooking('id'), requirePermission('bookings','update'), validate(attendanceUpdateSchema),
  audit('booking.bulkAttendance', 'ClassBooking', r => String(r.params['id'] ?? ''), attendanceAuditMeta),
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassBookingModel, LiveClassModel } = await import('@/models/schema.ts')
    const id = String(req.params['id'] ?? '')
    const { status } = req.body as { status: 'attended' | 'missed' }

    /* Tenancy + ownership before the write (P-05). Attendance is not cosmetic:
       'attended' feeds the 2×-attendance cap in POST /bookings, so a forged
       mark can lock a student out of a class they never took — and the
       response carries their name and email. Answers 404 across an academy
       boundary so the endpoint never confirms the id exists elsewhere. */
    const existing = await ClassBookingModel.findById(id)
      .select('liveClassId seatOrganizationId status').lean()
    /* The seat guard: a guest academy marks its own students present. */
    if (!existing || !(await callerMayManageSeat(req, existing))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Booking not found' } }); return
    }

    /* Not before the class starts, and never on a cancelled one. */
    const live = await LiveClassModel.findById(existing.liveClassId).select('scheduledStart status').lean()
    const refusal = attendanceRefusal(live)
    if (refusal) { res.status(400).json({ success: false, error: refusal }); return }

    /* status: 'booked' IN THE FILTER, the guard the bulk sibling already has.
       Without it, marking a CANCELLED seat 'attended' resurrects a booking the
       student released — the seat was given back at cancel, and this hands it
       out again without taking it from any pool, so the room ends up holding
       more seats than it has. 'attended' also feeds the attendance history, so
       it can credit a class the student never took. */
    /* findOneAndUpdate, NOT findByIdAndUpdate. This was written as
       findByIdAndUpdate with the filter object passed where the ID goes, forced
       past the compiler with `as never` — and mongoose pulls `_id` out of that
       object and DISCARDS everything else, so the status clause above was never
       applied. Measured: a seat stored as 'cancelled' came back as a document
       and was written to 'attended'. The `as never` is the tell; a cast whose
       only job is to silence an argument-type error is usually silencing the
       bug as well.

       Everything the comment above describes therefore happened: a released
       seat was resurrected without being taken from any pool, so the room held
       more seats than it has, and the student was credited with a class they
       never took — which then counts against the 2x-attendance cap on their
       next booking. */
    const booking = await ClassBookingModel.findOneAndUpdate(
      { _id: id, status: { $in: ['booked', 'attended', 'missed'] } },
      { status },
      { new: true },
    ).populate('userId', 'id name email tetraCs').lean({ virtuals: true })
    if (!booking) {
      res.status(400).json({
        success: false,
        error: { code: 'CANNOT_MARK', message: 'Only a live booking can be marked. This seat was cancelled.' },
      }); return
    }
    res.locals['attendanceMarked'] = { status, from: existing.status, bookingIds: [id] }
    sendSuccess(res, { ...(booking as any), id: (booking as any).id ?? String((booking as any)._id) }, 'Attendance updated')
  } catch (err) { next(err) }
})

/* ─────────────────────────────────────────────────────
   CLASS VERIFICATION — the mentor's attendance check and class review after
   every class (reminders.job.ts runMentorVerification asks for it).
     GET  /admin/class-verification          list (mentor: their own classes)
     GET  /admin/class-verification/:id      one class: students, CS, attendance, review
     POST /admin/class-verification/:id      submit marks + review → verified
   Status: verified (verifiedAt) · overdue (the 9 AM-next-day reminder went out)
   · pending (asked, not yet overdue).
─────────────────────────────────────────────────────── */
const verifyStatusOf = (c: { verifiedAt?: unknown; verifyFinalReminderAt?: unknown }) =>
  c.verifiedAt ? 'verified' : c.verifyFinalReminderAt ? 'overdue' : 'pending'

router.get('/class-verification', requireInstructor, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { LiveClassModel, ClassBookingModel, CourseModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const q = req.query as Record<string, string | undefined>
    const base: Record<string, unknown> = { verifyRequestedAt: { $exists: true }, status: { $ne: 'cancelled' } }
    if (req.user!.role === 'instructor') base['instructorId'] = new Types.ObjectId(req.user!.id)
    else {
      if (req.user!.organizationId && Types.ObjectId.isValid(req.user!.organizationId)) base['organizationId'] = new Types.ObjectId(req.user!.organizationId)
      if (q['mentorId'] && Types.ObjectId.isValid(q['mentorId'])) base['instructorId'] = new Types.ObjectId(q['mentorId'])
      if (req.user!.categoryScope) {
        const ids = (await CourseModel.find({ program: req.user!.categoryScope }).select('_id').lean()).map(c => c._id)
        base['courseId'] = { $in: ids }
      }
    }
    const day = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null)
    const from = day(q['from']), to = day(q['to'])
    if (from || to) base['scheduledStart'] = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: new Date(to.getTime() + 864e5) } : {}) }

    const byStatus: Record<string, Record<string, unknown>> = {
      verified: { verifiedAt: { $exists: true } },
      overdue:  { verifiedAt: { $exists: false }, verifyFinalReminderAt: { $exists: true } },
      pending:  { verifiedAt: { $exists: false }, verifyFinalReminderAt: { $exists: false } },
    }
    const [pending, overdue, verified] = await Promise.all(['pending', 'overdue', 'verified'].map(k => LiveClassModel.countDocuments({ ...base, ...byStatus[k] })))
    const status = q['status'] && byStatus[q['status']] ? q['status'] : 'pending'
    /* The page reads its total from `counts`. */
    const paged = pageAsked(req.query)
    const classes = await LiveClassModel.find({ ...base, ...byStatus[status] })
      .select('title scheduledStart durationMins isOnline language instructorId courseId verifyRequestedAt verifyFinalReminderAt verifiedAt verifiedBy mentorReview')
      .populate('instructorId', 'name').populate('courseId', 'title').populate('verifiedBy', 'name')
      .sort({ scheduledStart: status === 'verified' ? -1 : 1, _id: 1 }).skip(paged?.offset ?? 0).limit(paged?.per_page ?? 300).lean() as any[]
    const tallies = await ClassBookingModel.aggregate([
      { $match: { liveClassId: { $in: classes.map(c => c._id) }, status: { $in: ['booked', 'attended', 'missed'] } } },
      { $group: { _id: { c: '$liveClassId', s: '$status' }, n: { $sum: 1 } } },
    ]) as { _id: { c: unknown; s: string }; n: number }[]
    const tally = (id: unknown, st: string) => tallies.filter(t => String(t._id.c) === String(id) && (st === 'all' || t._id.s === st)).reduce((a, t) => a + t.n, 0)
    sendSuccess(res, {
      counts: { pending, overdue, verified },
      rows: classes.map(c => ({
        id: String(c._id), title: c.title, scheduledStart: c.scheduledStart, durationMins: c.durationMins,
        isOnline: c.isOnline !== false, language: c.language ?? null,
        mentor: c.instructorId ? { id: String(c.instructorId._id), name: c.instructorId.name } : null,
        course: c.courseId ? { id: String(c.courseId._id), title: c.courseId.title } : null,
        status: verifyStatusOf(c), verifiedAt: c.verifiedAt ?? null, verifiedBy: c.verifiedBy?.name ?? null,
        rating: c.mentorReview?.rating ?? null,
        screenshots: c.mentorReview?.screenshots?.length ?? 0,
        hasSummary: !!c.mentorReview?.summary,
        students: tally(c._id, 'all'), attended: tally(c._id, 'attended'), missed: tally(c._id, 'missed'),
      })),
    })
  } catch (err) { next(err) }
})

router.get('/class-verification/:id', requireInstructor, requireDepartmentLiveClass('id'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params['id'] ?? '')
    if (!(await callerMayManageSession(req, id))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Class not found' } }); return
    }
    const { LiveClassModel, ClassBookingModel } = await import('@/models/schema.ts')
    const c = await LiveClassModel.findById(id)
      .select('title scheduledStart durationMins isOnline language location room status instructorId courseId verifyRequestedAt verifyFinalReminderAt verifiedAt verifiedBy mentorReview')
      .populate('instructorId', 'name').populate('courseId', 'title').populate('verifiedBy', 'name').lean() as any
    if (!c) { res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Class not found' } }); return }
    const seats = await ClassBookingModel.find({ liveClassId: c._id, status: { $in: ['booked', 'attended', 'missed'] } })
      .select('userId status attendedAt attendanceSource mentorNote')
      .populate('userId', 'name email enrollmentApplication.phone commissionSync.mentorName commissionSync.team commissionSync.studentCode tetraCs')
      .lean() as any[]
    const endMs = new Date(c.scheduledStart).getTime() + (c.durationMins ?? 60) * 60_000
    sendSuccess(res, {
      id: String(c._id), title: c.title, scheduledStart: c.scheduledStart, durationMins: c.durationMins,
      isOnline: c.isOnline !== false, language: c.language ?? null, location: c.location ?? null, room: c.room ?? null,
      mentor: c.instructorId ? { id: String(c.instructorId._id), name: c.instructorId.name } : null,
      course: c.courseId ? { id: String(c.courseId._id), title: c.courseId.title } : null,
      ended: Date.now() >= endMs,
      status: c.verifyRequestedAt ? verifyStatusOf(c) : (c.verifiedAt ? 'verified' : 'pending'),
      verifiedAt: c.verifiedAt ?? null, verifiedBy: c.verifiedBy?.name ?? null,
      review: {
        rating: c.mentorReview?.rating ?? null, topics: c.mentorReview?.topics ?? '', issues: c.mentorReview?.issues ?? '',
        summary: c.mentorReview?.summary ?? '',
        /* Keys only — the page shows each through the signed-in route below. */
        screenshots: (c.mentorReview?.screenshots ?? []) as string[],
      },
      students: seats
        .map(b => ({
          bookingId: String(b._id),
          name: b.userId?.name ?? '(deleted student)', email: b.userId?.email ?? null,
          phone: b.userId?.enrollmentApplication?.phone ?? null,
          /* As CS Portal says now (tetraCs, kept current by it), else what it
             answered when this LMS first sent them — before it has said. */
          cs: (b.userId?.tetraCs ? b.userId.tetraCs.name : b.userId?.commissionSync?.mentorName) || null,
          team: (b.userId?.tetraCs ? b.userId.tetraCs.team : b.userId?.commissionSync?.team) || null,
          csOpen: b.userId?.tetraCs?.open === true,
          studentCode: b.userId?.tetraCs?.code || b.userId?.commissionSync?.studentCode || null,
          status: b.status, joinedAt: b.attendedAt ?? null, joinedVia: b.attendanceSource ?? null,
          note: b.mentorNote ?? '',
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    })
  } catch (err) { next(err) }
})

/* Declared before verifySubmitSchema, which reads it. Both are module-level
   consts evaluated at import time, so declaring it *after* the schema left it
   in the temporal dead zone and threw "Cannot access 'MAX_CLASS_SCREENSHOTS'
   before initialization" — and this module failing to import takes the whole
   API down with it, not just this route. */
const MAX_CLASS_SCREENSHOTS = 6

const verifySubmitSchema = z.object({
  marks:  z.array(z.object({
    bookingId: z.string().regex(/^[0-9a-f]{24}$/i),
    status:    z.enum(['attended', 'missed']),
    note:      z.string().trim().max(500).optional(),
  })).max(500),
  rating: z.number().int().min(1).max(5),
  topics: z.string().trim().max(2000).optional(),
  issues: z.string().trim().max(2000).optional(),
  /* "How did the class go?" and the students-on-screen screenshots — keys
     from POST /class-verification/:id/screenshot; the handler checks each
     belongs to THIS class. Both optional. */
  summary:     z.string().trim().max(3000).optional(),
  screenshots: z.array(z.string().regex(/^kyc\/class-reports\/[0-9a-f]{24}\/[\w.-]+$/)).max(MAX_CLASS_SCREENSHOTS).optional(),
})

router.post('/class-verification/:id', requireInstructor, requireDepartmentLiveClass('id'), validate(verifySubmitSchema),
  audit('class.verify', 'LiveClass', r => String(r.params['id'] ?? ''), r => ({ marks: (r.body.marks ?? []).length, rating: r.body.rating })),
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params['id'] ?? '')
    if (!(await callerMayManageSession(req, id))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Class not found' } }); return
    }
    const { LiveClassModel, ClassBookingModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const c = await LiveClassModel.findById(id).select('scheduledStart durationMins status verifyRequestedAt').lean() as any
    if (!c || c.status === 'cancelled') {
      res.status(400).json({ success: false, error: { code: 'CLASS_CANCELLED', message: 'This class was cancelled — there is nothing to verify.' } }); return
    }
    if (Date.now() < new Date(c.scheduledStart).getTime() + (c.durationMins ?? 60) * 60_000) {
      res.status(400).json({ success: false, error: { code: 'CLASS_NOT_ENDED', message: 'Attendance can be verified once the class has ended.' } }); return
    }
    const body = req.body as z.infer<typeof verifySubmitSchema>
    const shots = [...new Set(body.screenshots ?? [])]
    if (shots.some(k => !k.startsWith(`kyc/class-reports/${String(c._id)}/`))) {
      res.status(400).json({ success: false, error: { code: 'INVALID_SCREENSHOT', message: 'A screenshot belongs to another class — upload it again here.' } }); return
    }
    let updated = 0
    for (const m of body.marks) {
      /* Only this class's live seats — never a cancelled one (the attendance route's own rule). */
      const r = await ClassBookingModel.updateOne(
        { _id: new Types.ObjectId(m.bookingId), liveClassId: c._id, status: { $in: ['booked', 'attended', 'missed'] } },
        { $set: { status: m.status, mentorNote: m.note ?? '' } },
      )
      updated += r.matchedCount
    }
    await LiveClassModel.updateOne({ _id: c._id }, { $set: {
      verifiedAt: new Date(), verifiedBy: new Types.ObjectId(req.user!.id),
      mentorReview: { rating: body.rating, topics: body.topics ?? '', issues: body.issues ?? '', summary: body.summary ?? '', screenshots: shots },
      verifyRequestedAt: c.verifyRequestedAt ?? new Date(),
    } })
    sendSuccess(res, { verified: true, marked: updated }, 'Attendance verified')
  } catch (err) { next(err) }
})

/* ── Class report screenshots ─────────────────────────
   Students on screen, so PRIVATE: stored under kyc/ (never served publicly —
   app.ts blocks /uploads/kyc, and on R2 it is the KYC bucket), read back only
   through the signed-in route below by whoever may open this class's
   verification. Uploaded one at a time BEFORE submitting; the submit saves
   the list. A screenshot uploaded and then removed stays as an orphan object
   nothing points at — harmless, and unreadable through the route (it only
   serves keys saved on the class). */

router.post('/class-verification/:id/screenshot', requireInstructor, requireDepartmentLiveClass('id'),
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params['id'] ?? '')
    if (!(await callerMayManageSession(req, id))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Class not found' } }); return
    }
    const { imageUpload, verifyFileSignature, safeUploadName } = await import('@/middleware/upload.middleware.ts')
    await new Promise<void>((resolve, reject) => imageUpload.single('file')(req, res, (err: unknown) => err ? reject(err) : resolve()))
      .catch((err: Error) => { res.status(400).json({ success: false, error: { code: 'UPLOAD_ERROR', message: err.message } }) })
    if (res.headersSent) return
    const file = (req as Request & { file?: { buffer: Buffer; mimetype: string; size: number } }).file
    if (!file) { res.status(400).json({ success: false, error: { code: 'NO_FILE', message: 'No file provided. Use the "file" field.' } }); return }
    if (!verifyFileSignature(file.buffer, file.mimetype)) {
      res.status(400).json({ success: false, error: { code: 'UPLOAD_ERROR', message: 'That file is not the image it says it is.' } }); return
    }
    const { makeKey, uploadKycFile } = await import('@/services/r2.service.ts')
    const key = await uploadKycFile(file.buffer, makeKey(safeUploadName(file.mimetype), `kyc/class-reports/${id}`), file.mimetype)
    sendSuccess(res, { key, size: file.size }, undefined, 201)
  } catch (err) { next(err) }
})

router.get('/class-verification/:id/screenshot', requireInstructor, requireDepartmentLiveClass('id'),
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id  = String(req.params['id'] ?? '')
    const key = String(req.query['key'] ?? '')
    const notFound = () => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Screenshot not found' } })
    if (!(await callerMayManageSession(req, id))) { notFound(); return }
    const { LiveClassModel } = await import('@/models/schema.ts')
    const c = await LiveClassModel.findById(id).select('mentorReview.screenshots').lean() as any
    /* Only a key SAVED on this class — never an arbitrary storage path. */
    if (!c || !(c.mentorReview?.screenshots ?? []).includes(key)) { notFound(); return }
    const { isR2Configured, generatePresignedGetUrl } = await import('@/services/r2.service.ts')
    res.setHeader('Cache-Control', 'private, no-store')
    if (isR2Configured()) { res.redirect(302, await generatePresignedGetUrl(key, 300)); return }
    const pathMod = await import('path'), fsMod = await import('fs')
    const root = pathMod.join(process.cwd(), 'uploads')
    const abs  = pathMod.join(root, key)
    if (!abs.startsWith(root + pathMod.sep) || !fsMod.existsSync(abs)) { notFound(); return }
    res.sendFile(abs)
  } catch (err) { next(err) }
})

/* ─────────────────────────────────────────────────────
   REPORTS
   GET /admin/reports/attendance?from=&to=
─────────────────────────────────────────────────────── */
router.get('/reports/attendance', requireInstructor, requirePermission('reports','read'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassBookingModel, LiveClassModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const { from, to } = req.query as Record<string, string>
    const filter: Record<string, any> = {}
    if (from || to) {
      filter['bookedAt'] = {}
      if (from) filter['bookedAt']['$gte'] = new Date(from)
      if (to)   filter['bookedAt']['$lte'] = new Date(to)
    }
    /* Resolved ONCE, above both scopes. The class scope below used to read
       req.user!.organizationId blind while the row scope resolved the same
       academy through callerOrgForRead, so on a token minted without the field
       the two disagreed: the class set went unscoped while the rows did not.
       One resolution, one answer. */
    const reportCaller = await callerOrgForRead(req)
    if (reportCaller.gone) { sendSuccess(res, []); return }

    /* Scope the sessions this caller may report on, then resolve to ids.
       Org isolation was here; the INSTRUCTOR scope was not (P-13), so an
       instructor received every student's attendance across the whole academy
       — name, email and per-session counts — where /admin/bookings correctly
       narrows them to their own classes. Reports is admin-only in the sidebar,
       so this closes the direct-API path without changing any screen. */
    const lcScope: Record<string, unknown> = {}
    const reportingInstructor = req.user!.role === 'instructor'
    if (reportingInstructor) {
      lcScope['instructorId'] = new Types.ObjectId(req.user!.id)
    }
    /* Same reasoning as buildBookingFilter: the instructor clause above is
       already the narrower of the two, so stacking the academy on top only
       drops a LENT instructor's own borrowing-academy sessions and silently
       under-reports their students. Every other role keeps the academy.

       WIDEN to classes this academy owns OR is named a guest cohort on — the
       widen half of the split buildBookingFilter does at :2124, which the
       comment below already claimed to match while implementing only the
       narrow half. Owner equality alone meant a shared class was not in the
       candidate set at all for the guest academy, and the per-seat clause
       below is composed under $and so it can only subtract: it could never
       re-admit a class this line had already removed. The guest academy's own
       attendance on every shared class was silently missing from its own
       report and its CSV, with the rate computed off the short total.

       servedClassFilter is called WITHOUT includeUnowned, so classes with no
       academy stay excluded exactly as owner equality excluded them, and its
       guest arm is gated on the feature switch — off means byte-identical. */
    if (!reportingInstructor) {
      andFilter(lcScope, servedClassFilter(reportCaller.org))
      /* A department's sub_admin reports on its own department's classes
         (plan.md §10) — this report names every student and offers a CSV. */
      andFilter(lcScope, await liveClassClause(req))
    }
    if (Object.keys(lcScope).length > 0) {
      const scopedClassIds = await LiveClassModel.find(lcScope, '_id').lean()
      filter['liveClassId'] = { $in: scopedClassIds.map((l: any) => l._id) }
    }

    /* NARROW THE ROWS, not only the classes — the same split buildBookingFilter
       applies, and for the same reason. This report returns student names and
       emails and offers a CSV, so on a shared class it would hand the host
       academy every guest academy's student. Scoping the CLASS set is not
       enough once one class has two rosters.

       An unstamped seat is the host's, so it is only included for a caller who
       owns the class — the same rule, and the same reason: matching it
       unconditionally would show a guest academy the host's legacy roster.
       `owned` therefore stays strict owner equality even though the class
       scope above is now the wider "serves this academy" set. */
    if (!reportingInstructor && reportCaller.org && Types.ObjectId.isValid(reportCaller.org)) {
      const oid = new Types.ObjectId(reportCaller.org)
      const owned = await LiveClassModel.find({ organizationId: oid }, '_id').lean()
      filter['$and'] = [
        ...((filter['$and'] as unknown[]) ?? []),
        { $or: [
          { seatOrganizationId: oid },
          { seatOrganizationId: { $exists: false }, liveClassId: { $in: owned.map((l: any) => l._id) } },
        ] },
      ]
    }
    const bookings = await ClassBookingModel.find(filter)
      .populate('userId', 'id name email tetraCs')
      .populate('liveClassId', 'id title scheduledStart')
      .lean({ virtuals: true })
    // Aggregate per student
    const byStudent: Record<string, { user: any; total: number; attended: number; missed: number; booked: number }> = {}
    for (const b of bookings) {
      const u = b.userId as any
      /* populate() resolves a dangling ref to null rather than throwing — the
         student account was deleted after the booking was made. /admin/bookings
         already treats this as a row to hide rather than a row to crash on
         (see its "N hidden (deleted class or student)" count); this report
         must skip it the same way instead of throwing on `u.id`. */
      if (!u) continue
      const uid = String(u.id ?? u._id)
      if (!byStudent[uid]) byStudent[uid] = { user: { ...u, id: uid }, total: 0, attended: 0, missed: 0, booked: 0 }
      byStudent[uid].total++
      if (b.status === 'attended') byStudent[uid].attended++
      else if (b.status === 'missed') byStudent[uid].missed++
      else if (b.status === 'booked') byStudent[uid].booked++
    }
    const students = Object.values(byStudent), paged = pageAsked(req.query)
    if (!paged) { sendSuccess(res, students); return }
    /* A fixed order, or a student could be on two pages: the bookings above come in none. */
    students.sort((a, b) => String(a.user.name ?? '').localeCompare(String(b.user.name ?? '')) || a.user.id.localeCompare(b.user.id))
    sendSuccess(res, students.slice(paged.offset, paged.offset + paged.per_page), undefined, 200, buildPaginationMeta(students.length, paged.page, paged.per_page))
  } catch (err) { next(err) }
})


/* ─────────────────────────────────────────────────────
   REPORTS — Mentor Schedule
   GET /admin/reports/mentor-schedule?from=&to=&mentorId=
─────────────────────────────────────────────────────── */
router.get('/reports/mentor-schedule', requireInstructor, requirePermission('reports','read'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { LiveClassModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const { from, to, mentorId } = req.query as Record<string, string>

    const filter: Record<string, any> = {}
    if (req.user!.organizationId && Types.ObjectId.isValid(req.user!.organizationId)) {
      filter['organizationId'] = new Types.ObjectId(req.user!.organizationId)
    }
    if (from || to) {
      filter['scheduledStart'] = {}
      if (from) filter['scheduledStart']['$gte'] = new Date(from)
      if (to)   filter['scheduledStart']['$lte'] = new Date(to)
    }
    if (mentorId && Types.ObjectId.isValid(mentorId)) {
      filter['instructorId'] = new Types.ObjectId(mentorId)
    }
    /* A department's sub_admin sees its own department's sessions (plan.md §10). */
    andFilter(filter, await liveClassClause(req))

    const sessions = await LiveClassModel.find(filter)
      .populate('instructorId', 'id name email')
      .lean({ virtuals: true })

    // Group by instructor
    const mentorMap = new Map<string, {
      mentor: { id: string; name: string; email: string }
      assigned: number
      conducted: number
      cancelled: number
      completionPct: number
    }>()

    for (const s of sessions) {
      const inst = s.instructorId as any
      if (!inst) continue
      const key = String(inst._id ?? inst.id)
      if (!mentorMap.has(key)) {
        mentorMap.set(key, { mentor: { id: key, name: inst.name, email: inst.email }, assigned: 0, conducted: 0, cancelled: 0, completionPct: 0 })
      }
      const row = mentorMap.get(key)!
      row.assigned++
      if (s.status === 'ended') row.conducted++
      if (s.status === 'cancelled') row.cancelled++
    }

    const results = Array.from(mentorMap.values()).map(row => ({
      ...row,
      completionPct: row.assigned > 0 ? Math.round((row.conducted / row.assigned) * 100) : 0,
    }))

    sendSuccess(res, results)
  } catch (err) { next(err) }
})

/* ─────────────────────────────────────────────────────
   HOMEWORK — Session homework for live classes
   POST   /admin/live-classes/:id/homework       — create homework
   GET    /admin/live-classes/:id/homework       — list homework for session
   GET    /admin/live-classes/:id/homework/submissions — all submissions
   PATCH  /admin/homework/:id                    — update homework
   DELETE /admin/homework/:id                    — delete homework
   PATCH  /admin/homework-submissions/:id/grade  — grade a submission
─────────────────────────────────────────────────────── */
const homeworkCreateSchema = z.object({
  title:       z.string().min(1).max(200),
  description: z.string().max(5000).default(''),
  dueDate:     z.string().datetime().optional(),
})

const homeworkUpdateSchema = homeworkCreateSchema.partial()

const gradeHomeworkSchema = z.object({
  grade:    z.number().min(0).max(100),
  feedback: z.string().max(2000).optional(),
})

/* Ownership: the session's own mentor manages its homework; everyone else
   falls back to the course-level check (full admins pass, instructors must
   own the course). Returns false when the session cannot be resolved so the
   caller can answer 404. */
async function assertLiveClassEditable(liveClassId: string, req: Request): Promise<boolean> {
  const { LiveClassModel } = await import('@/models/schema.ts')
  const { Types }          = await import('mongoose')
  if (!Types.ObjectId.isValid(liveClassId)) return false
  const session = await LiveClassModel.findById(liveClassId).select('courseId instructorId organizationId').lean()
  if (!session) return false
  if (String(session.instructorId) === req.user!.id) return true
  /* Staff of the class's OWN academy manage it even when its course is a
     shared one owned by the other academy (Course.sharedAcademies) — for an
     ordinary class the course check below gives them the same answer. */
  if (req.user!.role !== 'instructor' && session.organizationId && req.user!.organizationId
      && String(session.organizationId) === String(req.user!.organizationId)) return true
  await sectionSvc.assertCourseEditable(String(session.courseId), req.user!.id, req.user!.role, req.user!.categoryScope)
  return true
}

/* ─────────────────────────────────────────────────────
   seatScopedUserIds(req, liveClassId)
   ─────────────────────────────────────────────────────
   WHOSE STUDENTS MAY THIS CALLER SEE IN THIS ROOM?

   On a shared class one room has two rosters, so scoping the CLASS is no
   longer enough — the three sibling surfaces that return student PII on a
   live class each narrow per SEAT for exactly that reason: the roster
   (buildBookingFilter), the attendance report, and the feedback route below.
   This is that one narrowing, extracted, so the fourth surface cannot drift
   away from the other three the way it already did once.

   Homework carries no academy of its own — HomeworkSubmission is homeworkId,
   userId and the submission fields, and nothing else — so the cohort has to be
   resolved through the seat the student holds on this class. A student with no
   seat row could not have attended, and an unstamped seat is the host's: it
   was taken before the class was ever shared, so it is matched only for the
   academy that OWNS the room.

   The surface this was missing from leaked the opposite way from the rest of
   this feature's bugs. `assertLiveClassEditable` resolves tenancy through the
   HOST course, and a host-academy `admin` passes that unconditionally, so
   GET /live-classes/:id/homework/submissions handed the host every guest
   academy's student by name and email.

   Returns null when no narrowing applies: super_admin is never scoped (rule
   1), a caller with no academy on record is unscoped (rule 3b), and the
   instructor sees the whole room by design — it is the one cross-academy PII
   flow this feature accepts, because somebody has to be able to see everyone
   in the class they are running. The instructor escape is `role ===
   'instructor'` rather than `instructorOwnsSession` purely to match the
   feedback route exactly; both are broader than assignment, and tightening
   the pair together belongs in its own pass. */
async function seatScopedUserIds(
  req: Request,
  liveClassId: string,
): Promise<{ gone: true } | { gone: false; userIds: unknown[] | null }> {
  const { LiveClassModel, ClassBookingModel } = await import('@/models/schema.ts')
  const { Types } = await import('mongoose')

  const caller = await callerOrgForRead(req)
  if (caller.gone) return { gone: true }
  if (req.user!.role === 'super_admin' || req.user!.role === 'instructor') return { gone: false, userIds: null }
  if (!caller.org || !Types.ObjectId.isValid(caller.org)) return { gone: false, userIds: null }
  if (!Types.ObjectId.isValid(liveClassId)) return { gone: false, userIds: [] }

  const oid  = new Types.ObjectId(caller.org)
  const lcId = new Types.ObjectId(liveClassId)
  const cls  = await LiveClassModel.findById(lcId).select('organizationId').lean()
  const ownsClass = String((cls as { organizationId?: unknown } | null)?.organizationId ?? '') === String(oid)
  const mine = await ClassBookingModel.find(
    ownsClass
      ? { liveClassId: lcId, $or: [{ seatOrganizationId: oid }, { seatOrganizationId: { $exists: false } }] }
      : { liveClassId: lcId, seatOrganizationId: oid },
    'userId',
  ).lean()
  return { gone: false, userIds: mine.map((b: any) => b.userId) }
}

/* Same check, resolved through a homework document → live class → course. */
async function assertHomeworkEditable(homeworkId: string, req: Request): Promise<boolean> {
  const { SessionHomeworkModel } = await import('@/models/schema.ts')
  const { Types }                = await import('mongoose')
  if (!Types.ObjectId.isValid(homeworkId)) return false
  const hw = await SessionHomeworkModel.findById(homeworkId).select('liveClassId').lean()
  if (!hw) return false
  return assertLiveClassEditable(String(hw.liveClassId), req)
}

/* Study materials of a class (services/afterClass.service.ts): files uploaded through /uploads/document
   (a URL on our own storage) or a link to a page elsewhere. Students get them once the class has ended. */
const materialSchema = z.object({
  title:     z.string().trim().min(1).max(200),
  kind:      z.enum(['notes', 'slides', 'file', 'link']),
  url:       z.string().trim().min(1).max(2048),
  name:      z.string().trim().max(255).optional(),
  mimeType:  z.string().trim().max(100).optional(),
  sizeBytes: z.coerce.number().int().min(0).max(10 * 1024 * 1024).optional(),
}).superRefine((m, ctx) => {
  const { isValidDocumentRef } = documentRefs
  const ok = m.kind === 'link' ? /^https:\/\/[^\s]+$/i.test(m.url) : /^https?:\/\//i.test(m.url) && isValidDocumentRef(m.url)
  if (!ok) ctx.addIssue({ code: 'custom', path: ['url'], message: m.kind === 'link' ? 'A link must start with https://' : 'Upload the file here first' })
})
const materialsSchema = z.object({ materials: z.array(materialSchema).max(20) })

router.get('/live-classes/:id/materials', requireRole('super_admin', 'admin', 'instructor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const liveClassId = String(req.params['id'] ?? '')
    if (!(await assertLiveClassEditable(liveClassId, req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }
    const { AfterClassService } = await import('@/services/afterClass.service.ts')
    sendSuccess(res, await new AfterClassService().materials(liveClassId))
  } catch (err) { next(err) }
})

router.put('/live-classes/:id/materials', requireRole('super_admin', 'admin', 'instructor'), validate(materialsSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const liveClassId = String(req.params['id'] ?? '')
    if (!(await assertLiveClassEditable(liveClassId, req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }
    const { AfterClassService } = await import('@/services/afterClass.service.ts')
    sendSuccess(res, await new AfterClassService().setMaterials(liveClassId, (req.body as z.infer<typeof materialsSchema>).materials), 'Study materials saved')
  } catch (err) { next(err) }
})

router.post('/live-classes/:id/homework', requireRole('super_admin', 'admin', 'instructor'), validate(homeworkCreateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { SessionHomeworkModel } = await import('@/models/schema.ts')
    const liveClassId = String(req.params['id'] ?? '')
    if (!(await assertLiveClassEditable(liveClassId, req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }
    const { title, description, dueDate } = req.body as { title: string; description: string; dueDate?: string }
    const hw = await SessionHomeworkModel.create({
      liveClassId,
      assignedBy: req.user!.id,
      title,
      description,
      dueDate: dueDate ? new Date(dueDate) : undefined,
    })
    sendSuccess(res, hw, 'Homework created', 201)
  } catch (err) { next(err) }
})

router.get('/live-classes/:id/homework', requireRole('super_admin', 'admin', 'instructor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { SessionHomeworkModel } = await import('@/models/schema.ts')
    const liveClassId = String(req.params['id'] ?? '')
    if (!(await assertLiveClassEditable(liveClassId, req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }
    const list = await SessionHomeworkModel.find({ liveClassId }).populate('assignedBy', 'id name').lean({ virtuals: true })
    sendSuccess(res, (list as any[]).map(d => ({ ...d, id: d.id ?? String(d._id) })))
  } catch (err) { next(err) }
})

router.get('/live-classes/:id/homework/submissions', requireRole('super_admin', 'admin', 'instructor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { SessionHomeworkModel, HomeworkSubmissionModel } = await import('@/models/schema.ts')
    const liveClassId = String(req.params['id'] ?? '')
    if (!(await assertLiveClassEditable(liveClassId, req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }
    const homeworks = await SessionHomeworkModel.find({ liveClassId }).lean({ virtuals: true })
    const hwIds = homeworks.map(h => h._id)
    /* NARROWED PER SEAT, like the roster, the attendance report and the
       feedback route. These rows are populated with the student's name and
       email, and the gate above resolves tenancy through the HOST course — so
       on a shared class this handed the host academy's admin every guest
       academy's student. */
    const seats = await seatScopedUserIds(req, liveClassId)
    if (seats.gone) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Session not found' } }); return
    }
    const subFilter: Record<string, unknown> = { homeworkId: { $in: hwIds } }
    if (seats.userIds) subFilter['userId'] = { $in: seats.userIds }
    const submissions = await HomeworkSubmissionModel.find(subFilter)
      .populate('userId', 'id name email tetraCs')
      .populate('homeworkId', 'id title')
      .populate('gradedBy', 'id name')
      .lean({ virtuals: true })
    sendSuccess(res, (submissions as any[]).map(d => ({ ...d, id: d.id ?? String(d._id) })))
  } catch (err) { next(err) }
})

router.patch('/homework/:id', requireRole('super_admin', 'admin', 'instructor'), validate(homeworkUpdateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { SessionHomeworkModel } = await import('@/models/schema.ts')
    const id = String(req.params['id'] ?? '')
    if (!(await assertHomeworkEditable(id, req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Homework not found' } }); return
    }
    const { title, description, dueDate } = req.body as { title?: string; description?: string; dueDate?: string }
    const update: Record<string, unknown> = {}
    if (title       !== undefined) update['title']       = title
    if (description !== undefined) update['description'] = description
    if (dueDate     !== undefined) update['dueDate']     = new Date(dueDate)
    const hw = await SessionHomeworkModel.findByIdAndUpdate(id, update, { new: true }).lean({ virtuals: true })
    if (!hw) { res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Homework not found' } }); return }
    sendSuccess(res, hw, 'Homework updated')
  } catch (err) { next(err) }
})

router.delete('/homework/:id', requireRole('super_admin', 'admin', 'instructor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { SessionHomeworkModel } = await import('@/models/schema.ts')
    const id = String(req.params['id'] ?? '')
    if (!(await assertHomeworkEditable(id, req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Homework not found' } }); return
    }
    await SessionHomeworkModel.findByIdAndDelete(id)
    sendSuccess(res, null, 'Homework deleted')
  } catch (err) { next(err) }
})

router.patch('/homework-submissions/:id/grade', requireRole('super_admin', 'admin', 'instructor'), validate(gradeHomeworkSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { HomeworkSubmissionModel, SessionHomeworkModel } = await import('@/models/schema.ts')
    const id = String(req.params['id'] ?? '')
    const existing = await HomeworkSubmissionModel.findById(id).select('homeworkId userId').lean()
    if (!existing || !(await assertHomeworkEditable(String(existing.homeworkId), req))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Submission not found' } }); return
    }
    /* THE SAME SEAT SCOPE THE LIST APPLIES, because the gate above is the same
       host-course gate and a row this caller may not READ is not one they may
       grade. Without it the host academy's admin could write a grade and
       written feedback onto a guest academy's student — reaching, by id, the
       rows the list no longer shows them. 404 rather than 403, so the reply
       never confirms the submission exists on the other academy's roster. */
    const hw = await SessionHomeworkModel.findById(String(existing.homeworkId)).select('liveClassId').lean()
    const seats = await seatScopedUserIds(req, String((hw as { liveClassId?: unknown } | null)?.liveClassId ?? ''))
    if (seats.gone || (seats.userIds && !seats.userIds.some(u => String(u) === String(existing.userId)))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Submission not found' } }); return
    }
    const { grade, feedback } = req.body as { grade: number; feedback?: string }
    const sub = await HomeworkSubmissionModel.findByIdAndUpdate(
      id,
      { grade, feedback, status: 'graded', gradedAt: new Date(), gradedBy: req.user!.id },
      { new: true },
    ).populate('userId', 'id name email tetraCs').lean({ virtuals: true })
    if (!sub) { res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Submission not found' } }); return }
    sendSuccess(res, sub, 'Submission graded')
  } catch (err) { next(err) }
})

/* GET /admin/live-classes/:id/feedback — feedback summary for a session */
router.get('/live-classes/:id/feedback', requireInstructor, requireDepartmentLiveClass('id'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ClassFeedbackModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')
    const liveClassId = String(req.params['id'] ?? '')
    if (!Types.ObjectId.isValid(liveClassId)) {
      res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid id' } }); return
    }
    /* Tenancy + ownership (P-12). Every other by-id live-class route runs this
       gate; this one was missed, so any instructor in either academy could read
       a colleague's session feedback — with the reviewing students' names and
       email addresses attached. */
    if (!(await callerMayManageSession(req, liveClassId))) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Live class not found' } }); return
    }
    /* NARROWED THE SAME WAY THE ROSTER IS. These rows carry the reviewing
       students' names, emails and avatars, and on a shared class one class has
       two cohorts — so scoping the CLASS is no longer enough. Each academy
       reads the feedback of its own students only.

       Feedback carries no seat stamp of its own, so the cohort is resolved
       through the seat the student holds on this class. A student with no seat
       row could not have attended, and their feedback is treated as the
       host's — the same rule an unstamped seat gets.

       The resolution itself now lives in seatScopedUserIds beside the homework
       routes, which needed the identical block. One implementation rather than
       three copies, because the copy that was never written is what let the
       submissions endpoint hand the host every guest academy's student. */
    const fbSeats = await seatScopedUserIds(req, liveClassId)
    if (fbSeats.gone) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Live class not found' } }); return
    }
    const fbFilter: Record<string, unknown> = { liveClassId: new Types.ObjectId(liveClassId) }
    if (fbSeats.userIds) fbFilter['userId'] = { $in: fbSeats.userIds }
    const docs = await ClassFeedbackModel.find(fbFilter)
      .populate('userId', 'id name email avatarUrl tetraCs')
      .sort({ createdAt: -1 })
      .lean({ virtuals: true })
    const avg = docs.length > 0 ? docs.reduce((s, d: any) => s + d.rating, 0) / docs.length : null
    /* Also avatar-bearing: userId is populated with avatarUrl above. */
    sendSuccess(res, { feedbacks: docs, averageRating: avg ? Math.round(avg * 10) / 10 : null, count: docs.length })
  } catch (err) { next(err) }
})

/* ── Roles & Permissions ──────────────────────────────────────────────── */

const roleCreateSchema = z.object({
  name:        z.string().min(1).max(80).trim(),
  description: z.string().max(500).optional(),
})

const roleUpdateSchema = roleCreateSchema.partial()

const resourcePermissionSchema = z.object({
  resource:    z.string(),
  create:      z.boolean().optional(),
  read:        z.boolean().optional(),
  update:      z.boolean().optional(),
  delete:      z.boolean().optional(),
  list:        z.boolean().optional(),
  list_basic:  z.boolean().optional(),
  impersonate: z.boolean().optional(),
})

const permissionsBodySchema = z.object({
  permissions: z.array(resourcePermissionSchema),
})

const assignRoleSchema = z.object({
  roleId: z.string().nullable(),
})

/* Role/permission management is platform-wide, not org-scoped — an org-scoped
   Admin editing or deleting a custom role, or reassigning any user's role,
   would affect every organization. Restrict to super_admin. */
router.get   ('/roles',                      requireRole('super_admin'), roleCtrl.list)
router.post  ('/roles',                      requireRole('super_admin'), validate(roleCreateSchema), roleCtrl.create)
router.patch ('/roles/:id',                  requireRole('super_admin'), validate(roleUpdateSchema), roleCtrl.update)
router.patch ('/roles/:id/permissions',      requireRole('super_admin'), validate(permissionsBodySchema), roleCtrl.updatePermissions)
router.delete('/roles/:id',                  requireRole('super_admin'), roleCtrl.delete)
router.patch ('/users/:userId/assign-role',  requireRole('super_admin'), validate(assignRoleSchema), roleCtrl.assignRole)
/* NOTE: impersonation is registered ONCE, at POST /users/:id/impersonate above
   (~line 300) — the audited, TTL-bounded handler in AdminController. A second
   registration used to sit here pointing at RolesController.impersonate; Express
   matches the first, so it was unreachable code that nonetheless implemented
   different rules for the most sensitive endpoint in the system (P-25). Removed
   rather than left for a future edit to accidentally activate. */

export default router
