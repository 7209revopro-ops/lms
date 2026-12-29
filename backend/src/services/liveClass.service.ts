import { Types } from 'mongoose'
import { assertMentorsFree } from '@/services/mentorTimeOff.service.ts'
import { resolveClassEntitlement, loadEnrolmentIndex, entitlementFrom, doorsFor, type ClassDoors } from '@/services/classEntitlement.service.ts'
import { LiveClassRepository } from '@/repositories/liveClass.repository.ts'
import { CourseRepository } from '@/repositories/course.repository.ts'
import { EnrollmentRepository } from '@/repositories/enrollment.repository.ts'
/* sendLiveClassScheduled is no longer called from here: a new session is a
   Standard-tier event and goes out in the daily digest instead. The sender
   is kept for any caller that genuinely needs a standalone announcement. */
import { queueDigestItem } from '@/jobs/digest.job.ts'
import * as muxSvc from '@/services/mux.service.ts'
import { fetchMeetRecordingUrl, syncMeetSpace, effectiveMeetEmail, createGoogleMeetLink, staffMeetCohosts, meetJoinAsViewer, setMeetRoomClosed, type MeetSpaceRecord, type CreatedMeet } from '@/services/googleMeet.service.ts'
import { STUDENT_JOIN_GRACE_MS } from '@/utils/liveStatus.ts'
import { logger } from '@/utils/logger.ts'
import { env } from '@/config/env.ts'
import { EnrollmentModel, LiveClassModel, UserModel, type ILiveClass, type LiveClassType, type LiveClassProvider } from '@/models/schema.ts'
import { roomNameFor } from '@/services/integrationTicket.service.ts'
import { tryEnsureRoom } from '@/services/clt.service.ts'
import { adjustOverflow, allocatePools, addGuestCohort, setGuestFloor, removeGuestCohort, repointGuestCohort } from '@/services/seatPool.service.ts'
import { academyClock } from '@/utils/academyClock.ts'
import { ensureOrgSlugs, orgSlugFor } from '@/utils/orgSlugs.ts'
import { kickClassPod, releaseClassPod } from '@/services/classPod.service.ts'

/* CLT caps a LiveKit room at 50 participants and 8 concurrent rooms. Kept here
   as a named constant so the admin UI and the tests quote the same number. */
export const LIVEKIT_MAX_PARTICIPANTS = Number(process.env['LIVEKIT_MAX_PARTICIPANTS'] ?? 50)

export class LiveClassError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message)
    this.name = 'LiveClassError'
  }
}

/* ── Backup link (LiveClassService.switchToBackupLink) ─────────────────── */
export interface BackupLinkInfo {
  current:    { type: LiveClassType; provider?: string; meetingUrl?: string }
  /* Who a generated Meet makes co-host, and through which address. */
  instructor: { name: string; email: string | null; meetEmail: string | null; via: 'meet-email' | 'login-email' | null; organizer: boolean } | null
  backupLink?: NonNullable<ILiveClass['backupLink']>
  canSwitch:  boolean
  reason?:    string
}
export interface BackupLinkResult {
  live:         ILiveClass
  url:          string
  mode:         'generated' | 'pasted'
  previousType: LiveClassType
  cohost?:      string
  instructor:   { email: string; name: string } | null
}
type BackupSubject = Pick<ILiveClass, 'title' | 'type' | 'provider' | 'status' | 'scheduledStart' | 'durationMins'
  | 'meetingUrl' | 'googleMeetCode' | 'meetSpace' | 'instructorId' | 'organizationId' | 'backupLink'> & { isOnline?: boolean }

/* One swap at a time per class: a double click must not make two Meets. */
const backupInFlight = new Set<string>()

/* Why a class cannot take a backup link, or null. Over = past its end plus the
   grace a student still has to join (STUDENT_JOIN_GRACE_MS) — the same instant
   the Join button closes. */
function backupBlocker(was: BackupSubject): LiveClassError | null {
  if (was.isOnline === false) return new LiveClassError('NOT_ONLINE', 'This is an in-person class — it has no meeting link.', 400)
  if (was.status === 'cancelled') return new LiveClassError('CLASS_CANCELLED', 'This class was cancelled.', 409)
  const over = new Date(was.scheduledStart).getTime() + was.durationMins * 60_000 + STUDENT_JOIN_GRACE_MS
  if (was.status === 'ended' || Date.now() > over) return new LiveClassError('CLASS_OVER', 'This class is already over.', 409)
  return null
}

/* A pasted link: a full https URL, and its Meet code when it is a Meet. */
function pastedMeetingLink(raw: string): { url: string; code?: string } {
  let u: URL
  try { u = new URL(raw.trim()) } catch {
    throw new LiveClassError('INVALID_URL', 'Paste the full meeting link, starting with https://', 400)
  }
  if (u.protocol !== 'https:') throw new LiveClassError('INVALID_URL', 'The meeting link must start with https://', 400)
  const code = u.hostname === 'meet.google.com'
    ? /^\/([a-z0-9]{3}-[a-z0-9]{4}-[a-z0-9]{3})\/?$/i.exec(u.pathname)?.[1]?.toLowerCase()
    : undefined
  return { url: u.toString(), ...(code ? { code } : {}) }
}

export class LiveClassService {
  private readonly liveRepo   = new LiveClassRepository()
  private readonly courseRepo = new CourseRepository()
  private readonly enrollRepo = new EnrollmentRepository()

  /* ── Public list — slug-based for the course page ─── */
  /* Admin — list all live classes across all courses */
  async listAll(filter: { status?: string; limit?: number; courseIds?: string[]; organizationId?: string; instructorId?: string; from?: Date; to?: Date } = {}): Promise<ILiveClass[]> {
    return this.liveRepo.listAll(filter)
  }

  async getById(id: string): Promise<ILiveClass> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }
    const live = await this.liveRepo.findByIdPopulated(id)
    if (!live) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)

    /* When live, refresh viewer count from Mux monitoring API in the background.
       We fire-and-forget so the response is still fast — next poll gets updated count. */
    if (live.status === 'live' && live.type === 'internal' && env.MUX_TOKEN_ID) {
      void muxSvc.getLiveViewerCount().then(async count => {
        await LiveClassModel.updateOne({ _id: live._id }, { $set: { viewerCount: count } })
      }).catch(() => {/* non-fatal */})
    }

    return live
  }

  async listForCourseSlug(slug: string, userId?: string, callerOrg: string | null = null): Promise<(ILiveClass & { isEnrolled: boolean; isEntitled: boolean })[]> {
    const course = await this.courseRepo.findBySlug(slug)
    if (!course) throw new LiveClassError('COURSE_NOT_FOUND', 'Course not found', 404)
    const sessions = await this.liveRepo.listForCourse(course.id)

    /* ONE index load, then the same door rule the watch page and the booking
       route apply — see services/classEntitlement.service.ts. 'active' and
       'completed' both keep access; only 'dropped' loses it. */
    if (!userId) {
      return sessions.map(s => Object.assign(s, { isEnrolled: false, isEntitled: false }))
    }
    const index = await loadEnrolmentIndex(userId, 'notDropped')

    return sessions.map(s => {
      const e = entitlementFrom(s as unknown as ClassDoors, index, callerOrg)
      return Object.assign(s, {
        isEnrolled: e.ok || e.code === 'MODULE_BLOCKED',
        /* A blocked module is never entitled — the same gate /watch applies. */
        isEntitled: e.ok,
      })
    })
  }

  async listForCourseId(courseId: string): Promise<ILiveClass[]> {
    if (!Types.ObjectId.isValid(courseId)) {
      throw new LiveClassError('INVALID_ID', 'Invalid course id', 400)
    }
    return this.liveRepo.listForCourse(courseId)
  }

  /* ── Upcoming feed — all sessions, annotated with isEnrolled ─────────────── */
  async listUpcomingForUser(
    userId: string,
    limit = 50,
    /* Every programme the student belongs to — a student enrolled on a second
       programme must see its sessions too, not only their first programme's. */
    categoryFilter?: string[],
    /* The caller's academy, RESOLVED by the controller — see callerOrgForRead.
       null means unscoped, which is what every caller passed before this and
       what a student with no academy on record still gets. */
    callerOrg?: string | null,
  ): Promise<(ILiveClass & { isEnrolled: boolean; isEntitled: boolean })[]> {
    // Find which courses the user has purchased so we can annotate isEnrolled.
    // 'active' and 'completed' both keep access — only 'dropped' loses it.
    // blockedLessons stores SECTION ids (legacy misnomer): a session inside a
    // blocked module is not entitled even though the course enrolment is.
    const index = await loadEnrolmentIndex(userId, 'notDropped')

    // If the student has programmes, restrict to those programmes' courses
    let courseIds: string[] | undefined
    if (categoryFilter?.length) {
      const { CourseModel } = await import('@/models/schema.ts')
      const courses = await CourseModel.find({ program: { $in: categoryFilter } }, { _id: 1 }).lean()
      courseIds = courses.map((c: any) => String(c._id))
      // No courses in this category → return empty rather than showing all sessions
      if (courseIds.length === 0) return []
    }

    // Return upcoming sessions (optionally filtered by category's courseIds)
    const sessions = await this.liveRepo.listAllUpcoming(limit, courseIds, callerOrg)

    return sessions
      .slice()
      /* A Program's classes (services/program.service.ts) only for its students — they hold its hidden course. */
      .filter(s => !(s as { programId?: unknown }).programId || index.has(String((s as { courseId?: unknown }).courseId)))
      .sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime())
      .slice(0, limit)
      .map(s => {
        const e = entitlementFrom(s as unknown as ClassDoors, index, callerOrg ?? null)
        return Object.assign(s, {
          isEnrolled: e.ok || e.code === 'MODULE_BLOCKED',
          isEntitled: e.ok,
        })
      })
  }

  /* ── Who may be named as the instructor on a class ──────────────────────
     create() cast `instructorId` straight to an ObjectId and update() checked
     only that the string parsed. Existence, role and academy were never
     checked on either path, so all three of these were accepted:

       · a student's id                         (no role check)
       · an id matching no user at all          (no existence check)
       · another academy's UNSHARED instructor  (no tenancy check)

     All three are proven in crossorginstructor.deep.suite.ts, where they were
     recorded as observations rather than failures. This is that fix.

     THE ROLE RULE IS "NOT A STUDENT", NOT "IS AN INSTRUCTOR", DELIBERATELY.
     liveClass.controller.ts #createOne defaults instructorId to the CALLER's
     own id when the form omits it, and that caller is routinely an admin,
     sub_admin or support scheduling a session they will host themselves.
     Requiring role 'instructor' would refuse that everyday path. Every
     non-student role already signs in to the admin portal and can hold a host
     ticket (see liveClassJoin.service.ts), so the boundary that actually
     matters here is the student one.

     ACROSS ACADEMIES THE ANSWER IS 404, carrying the same code a missing user
     gets. Same reasoning as requireSameOrgUser in utils/tenancy.ts: an admin
     must not be able to discover which ids exist in the other academy by
     reading the difference between two error codes.

     A LENT INSTRUCTOR IS THE ONE EXCEPTION. `sharedAcrossOrgs` answers the
     same SEE-and-USE question as sharedInstructorFilter() in utils/tenancy.ts,
     which is what puts the instructor in the borrowing academy's picker in the
     first place. Refusing them here would offer an instructor the admin then
     could not schedule. The role is re-checked here rather than assumed, and
     that re-check is the one that actually holds: the schema's own validator is
     document middleware and does not run on the admin PATCH path, so for a
     while a non-instructor really could carry the flag (see the note on the
     hook in models/schema.ts). */
  async #assertInstructorUsable(
    instructorId: string,
    classOrgId:   Types.ObjectId | null,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(instructorId)) {
      throw new LiveClassError('INVALID_INSTRUCTOR_ID', 'Invalid instructor id', 400)
    }

    const instructor = await UserModel.findById(instructorId)
      .select('role organizationId sharedAcrossOrgs').lean() as
        { role?: string; organizationId?: Types.ObjectId; sharedAcrossOrgs?: boolean } | null

    if (!instructor) {
      throw new LiveClassError('INSTRUCTOR_NOT_FOUND', 'Instructor not found', 404)
    }

    /* TENANCY BEFORE ROLE, and the order is the point. Every refusal about a
       record the caller cannot see has to be the SAME refusal a missing record
       gets, or the difference between two error codes enumerates the other
       academy. Answering "that is a student" first would do exactly that: it
       confirms the id exists, and that it belongs to a student, for an account
       the caller has no business resolving at all.

       Compare academies only when BOTH are known. A class with no academy, or
       a staff account that predates organizationId, stays unscoped — the same
       convention as callerMayAccess rule 3b in utils/tenancy.ts and the guard
       in liveClass.controller.ts canManage. Refusing on a missing value would
       reject legitimate legacy rows without closing anything the org scope
       does not already cover. A super_admin carries no organizationId by
       design (src/index.ts skips the role in the boot backfill, and
       create-super-admin.ts never sets it), so this is never out of reach
       for them rather than needing a role exemption. */
    const instructorOrg = instructor.organizationId
    const outOfReach =
      classOrgId && instructorOrg &&
      String(instructorOrg) !== String(classOrgId) &&
      !(instructor.role === 'instructor' && instructor.sharedAcrossOrgs === true)

    if (outOfReach) {
      throw new LiveClassError('INSTRUCTOR_NOT_FOUND', 'Instructor not found', 404)
    }

    /* Only now, about a record the caller can legitimately see. */
    if (instructor.role === 'student') {
      throw new LiveClassError(
        'INSTRUCTOR_NOT_STAFF',
        'That account is a student and cannot be assigned to teach a class',
        400,
      )
    }
  }

  /* ── A module must belong to the course it gates ───────────────────────
     create() and update() validated only that sectionId PARSED. So a class
     could already be gated to a module of some OTHER course — and then the
     module gate tests an id that appears in nobody's blockedLessons for that
     course, which means it never fires. A silent open door, predating this
     work, and #studentsAtModule carries a defensive targetIdx === -1 branch
     precisely because of it.

     A design keyed on (course, module) pairs cannot inherit that hole, so it
     is closed here for the host pair as well as for every guest cohort. */
  async #assertSectionBelongsToCourse(sectionId: string, courseId: string): Promise<void> {
    const { SectionModel } = await import('@/models/schema.ts')
    const section = await SectionModel.findById(sectionId).select('courseId').lean()
    if (!section || String((section as { courseId?: unknown }).courseId ?? '') !== String(courseId)) {
      throw new LiveClassError('SECTION_NOT_IN_COURSE',
        'That module does not belong to the selected course', 400)
    }
  }

  /* ── Guest cohorts: each academy's own door into this room ──────────────
     Modelled on #assertInstructorUsable, including its ordering: the TENANCY
     question is answered before anything more specific, so the error code can
     never be used to enumerate which ids exist in the other academy.

     What is proven here, per cohort:
       · the academy exists;
       · the course belongs to THAT academy — otherwise the class would admit
         a cohort through a door into a third party's catalogue;
       · the module belongs to THAT course — the namespace guarantee the whole
         module gate rests on.

     What CANNOT be proven here, and is the feature's known sharp edge: that the
     guest module teaches the same syllabus as the host's. Somebody picks it by
     hand. Course.program is a one-to-many programme scope, so it is a hint for
     the picker and can never be the check. */
  async #assertCohortsUsable(
    cohorts:    Array<{ organizationId?: unknown; courseId?: unknown; sectionId?: unknown }>,
    classOrgId: Types.ObjectId | null,
  ): Promise<void> {
    if (!cohorts.length) return
    const { OrganizationModel, CourseModel } = await import('@/models/schema.ts')

    const seen = new Set<string>()
    for (const c of cohorts) {
      const org     = String(c.organizationId ?? '')
      const course  = String(c.courseId ?? '')
      const section = c.sectionId ? String(c.sectionId) : ''

      if (!Types.ObjectId.isValid(org) || !Types.ObjectId.isValid(course)) {
        throw new LiveClassError('INVALID_COHORT', 'A guest cohort must name an academy and a course', 400)
      }
      if (classOrgId && org === String(classOrgId)) {
        throw new LiveClassError('INVALID_COHORT', 'A class cannot be a guest of its own academy', 400)
      }
      if (seen.has(org)) {
        throw new LiveClassError('INVALID_COHORT', 'An academy may appear only once', 400)
      }
      seen.add(org)

      if (!(await OrganizationModel.exists({ _id: org }))) {
        throw new LiveClassError('COHORT_NOT_FOUND', 'Academy not found', 404)
      }

      const courseDoc = await CourseModel.findById(course).select('organizationId sharedAcademies').lean()
      /* 404, and the SAME code a missing academy gets: a Dubai admin must not
         learn which Bangalore course ids exist by reading the difference.
         A course shared by both academies is every academy's course. */
      const sharedCourse = (courseDoc as { sharedAcademies?: boolean } | null)?.sharedAcademies === true
      if (!courseDoc || (!sharedCourse && String((courseDoc as { organizationId?: unknown }).organizationId ?? '') !== org)) {
        throw new LiveClassError('COHORT_NOT_FOUND', 'Course not found', 404)
      }

      if (section) {
        if (!Types.ObjectId.isValid(section)) {
          throw new LiveClassError('INVALID_COHORT', 'Invalid module id', 400)
        }
        await this.#assertSectionBelongsToCourse(section, course)
      }
    }
  }

  /* ── Admin/instructor create ──────────────────────── */
  /* The guest cohorts that open a class to every OTHER academy through the
     same shared course (and module): no floor — create() puts the whole room
     in the common overflow. Refused for a course that is not shared. */
  async bothAcademiesCohorts(
    courseId: string, sectionId: string | undefined, hostOrgId: unknown,
  ): Promise<Array<{ organizationId: string; courseId: string; sectionId?: string; seatFloor: number }>> {
    const { CourseModel, OrganizationModel } = await import('@/models/schema.ts')
    const course = Types.ObjectId.isValid(courseId)
      ? await CourseModel.findById(courseId).select('sharedAcademies').lean<{ sharedAcademies?: boolean }>()
      : null
    if (!course?.sharedAcademies) {
      throw new LiveClassError('COURSE_NOT_SHARED',
        'Only a course set to "Both academies" can have classes for both academies.', 400)
    }
    const others = await OrganizationModel.find(hostOrgId ? { _id: { $ne: hostOrgId } } : {}).select('_id').lean<Array<{ _id: Types.ObjectId }>>()
    return others.map(o => ({ organizationId: String(o._id), courseId, ...(sectionId ? { sectionId } : {}), seatFloor: 0 }))
  }

  async create(input: {
    courseId:         string
    instructorId:     string
    title:            string
    description?:     string
    scheduledStart:   Date
    durationMins:     number
    type:             LiveClassType
    provider?:        LiveClassProvider
    meetingUrl?:      string
    googleMeetCode?:  string
    meetSpace?:       NonNullable<ILiveClass['meetSpace']>
    sectionId?:       string
    sessionCapacity?: number
    language?:        string
    isOnline?:        boolean
    location?:        string
    room?:            string
    organizationId?:  string
    seriesId?:        string
    /* Hybrid class: shared by an in-person class and its online twin (plan.md §12). */
    hybridPairId?:    string
    /* Timetable import only (classImport.service.ts). Stamped at insert, in
       the same write, so a crash can never leave an imported class without the
       ref that stops a resume from creating it again. */
    importJobId?:     string
    importRef?:       string
    /* Defaults to true. A timetable import creates dozens of classes at once;
       one notification per class would flood every enrolled student. */
    notifyStudents?:  boolean
    /* Guest academies this class also serves. Authoring only in this phase —
       nothing reads them for entitlement until CROSS_ORG_CLASSES is on. */
    guestCohorts?:    Array<{ organizationId: string; courseId: string; sectionId?: string; seatFloor: number }>
    overflowSeats?:   number
    /* A course shared by both academies: open this class to the other
       academy too (bothAcademiesCohorts). Ignored when guestCohorts is given. */
    bothAcademies?:   boolean
  }): Promise<ILiveClass> {
    if (!Types.ObjectId.isValid(input.courseId)) {
      throw new LiveClassError('INVALID_COURSE_ID', 'Invalid course id', 400)
    }
    const course = await this.courseRepo.findById(input.courseId)
    if (!course) throw new LiveClassError('COURSE_NOT_FOUND', 'Course not found', 404)

    /* The academy this class will belong to, resolved ONCE and reused at the
       document build below. The caller's academy wins when it is present;
       otherwise the class inherits its course's. Two independent resolutions
       of the same value drift, and the instructor check immediately after has
       to compare against exactly what gets stored. */
    const classOrgId: Types.ObjectId | null =
      input.organizationId && Types.ObjectId.isValid(input.organizationId)
        ? new Types.ObjectId(input.organizationId)
        : ((course as { organizationId?: Types.ObjectId }).organizationId ?? null)

    /* A CLASS AND ITS COURSE MUST BELONG TO THE SAME ACADEMY.
       classOrgId takes the CALLER's academy when it is present and the course's
       otherwise, and never asked whether the two agree. They cannot disagree
       through the admin panel — the course list is scoped by the same
       X-Organization-Id that sets the caller's academy, so a super admin
       switched to Bangalore is only offered Bangalore courses (measured, not
       assumed). A direct API call with a mismatched header is another matter,
       and what it produces is the worst kind of wrong: hostDoorFrom pairs the
       class's academy with the class's course, so the host door becomes
       {Bangalore, a Dubai course}. No Bangalore student can be enrolled through
       it, every student feed filters the class out by academy, and adding
       Bangalore as a guest is then refused because a class cannot be a guest of
       its own academy. A class nobody can see, created with a 201.

       Refused here rather than corrected, because either value could be the
       intended one and guessing would move somebody's class between academies
       silently. */
    const courseOrgId = (course as { organizationId?: Types.ObjectId }).organizationId
    /* …unless the course is shared by both academies: then either academy
       schedules its own classes from it (Course.sharedAcademies). */
    const courseShared = (course as { sharedAcademies?: boolean }).sharedAcademies === true
    if (!courseShared && classOrgId && courseOrgId && String(classOrgId) !== String(courseOrgId)) {
      throw new LiveClassError('COURSE_WRONG_ACADEMY',
        'That course belongs to another academy. Switch to that academy, or pick one of this one\'s courses.',
        400)
    }

    /* Runs before the Mux stream is opened and before the caller's Meet link
       is spent, so a refused instructor leaves no third-party room behind. */
    await this.#assertInstructorUsable(input.instructorId, classOrgId)
    /* Never inside the mentor's time off (2026-10-23). */
    await assertMentorsFree([input.instructorId], new Date(input.scheduledStart), input.durationMins)

    /* Validate meetingUrl is provided for online external sessions */
    if (input.type === 'external' && input.isOnline !== false) {
      if (!input.meetingUrl?.trim()) {
        throw new LiveClassError('MEETING_URL_REQUIRED', 'meetingUrl is required for external live classes', 400)
      }
    }

    /* Which in-app engine backs this class. Absent means Mux, which is what
       every existing row is — the provider was added without a migration. */
    const provider: LiveClassProvider = input.provider ?? 'mux'
    const isInAppLive = input.type === 'internal' && input.isOnline !== false

    /* CAPACITY (plan §9). LiveKit rooms are SFU-backed and CLT caps them at
       LIVEKIT_MAX_PARTICIPANTS; the LMS schema allows up to 500 because a Mux
       stream genuinely scales that far. Refusing here — rather than at join
       time — means the mismatch surfaces to the person creating the class,
       not to the 51st student who cannot get in. */
    if (isInAppLive && provider === 'livekit') {
      const capacity = input.sessionCapacity ?? 30
      if (capacity > LIVEKIT_MAX_PARTICIPANTS) {
        throw new LiveClassError(
          'LIVEKIT_CAPACITY_EXCEEDED',
          `Interactive rooms hold up to ${LIVEKIT_MAX_PARTICIPANTS} participants. `
          + `Reduce the seat count, or use a Mux stream for a larger session.`,
          400,
        )
      }
    }

    let muxData: { streamId: string; streamKey: string; playbackId: string } | null = null

    /* Create Mux stream for online internal sessions — LiveKit classes get a
       CLT room instead, provisioned after the document exists because the room
       name is derived from its id. */
    if (isInAppLive && provider === 'mux') {
      if (!env.MUX_TOKEN_ID || !env.MUX_TOKEN_SECRET) {
        throw new LiveClassError(
          'MUX_NOT_CONFIGURED',
          'In-app streaming is not configured. Set MUX_TOKEN_ID and MUX_TOKEN_SECRET.',
          503,
        )
      }
      muxData = await muxSvc.createLiveStream()
    }

    const doc: Partial<ILiveClass> = {
      courseId:        new Types.ObjectId(input.courseId),
      instructorId:    new Types.ObjectId(input.instructorId),
      title:           input.title.trim(),
      description:     input.description,
      scheduledStart:  input.scheduledStart,
      durationMins:    input.durationMins,
      type:            input.type,
      provider,
      status:          'scheduled',
      sessionCapacity: input.sessionCapacity ?? 30,
      bookedCount:     0,
      language:        input.language ?? 'English',
      isOnline:        input.isOnline ?? true,
    }
    if (input.location) (doc as any).location = input.location.trim()
    if (input.room)     (doc as any).room     = input.room.trim()
    /* Resolved above, where the instructor was checked against it. No caller
       academy (super_admin browsing "All Orgs" sends no X-Organization-Id)
       means the class inherits its course's. A class must live in its course's
       academy anyway — every list students and org-scoped admins see filters
       on organizationId with strict equality, so an unstamped class is
       invisible to all of them until the boot backfill claims it. */
    if (classOrgId) (doc as any).organizationId = classOrgId
    /* GUEST COHORTS. Validated before the allocation is computed, so a bad
       cohort never reaches the arithmetic. */
    let cohorts = input.guestCohorts ?? []
    let overflowSeats = input.overflowSeats
    /* "Both academies": the other academy comes in through the SAME shared
       course and module, with no floor of its own — the whole room is the
       common overflow, so either academy's students may take any seat. */
    if (input.bothAcademies && cohorts.length === 0) {
      cohorts = await this.bothAcademiesCohorts(input.courseId, input.sectionId, classOrgId)
      if (cohorts.length) overflowSeats = (doc.sessionCapacity ?? 30) as number
    }
    if (cohorts.length > 0) {
      await this.#assertCohortsUsable(cohorts, classOrgId)

      /* If the host is gated to a module, every guest must be. Duplicated from
         the schema hook on purpose: the hook does not run on the edit path, and
         a rule enforced in only one of the two places is a rule that holds
         until the first edit. */
      if (input.sectionId && cohorts.some(c => !c.sectionId)) {
        throw new LiveClassError('INVALID_COHORT',
          'This class is gated to a module, so every guest cohort must name one too', 400)
      }

      const capacity = (doc.sessionCapacity ?? 30) as number
      const overflow = Math.max(0, Math.trunc(overflowSeats ?? 0))
      const floors   = cohorts.reduce((n, c) => n + Math.max(0, Math.trunc(c.seatFloor ?? 0)), 0)
      const host     = capacity - floors - overflow
      if (host < 0) {
        throw new LiveClassError('SEATS_OVERALLOCATED',
          `The guest floors and overflow come to ${floors + overflow}, which is more than the ${capacity} seats this class has`,
          400)
      }

      ;(doc as any).guestCohorts = cohorts.map(c => ({
        organizationId: new Types.ObjectId(c.organizationId),
        courseId:       new Types.ObjectId(c.courseId),
        ...(c.sectionId ? { sectionId: new Types.ObjectId(c.sectionId) } : {}),
        seatFloor:      Math.max(0, Math.trunc(c.seatFloor ?? 0)),
        seatsLeft:      Math.max(0, Math.trunc(c.seatFloor ?? 0)),
      }))
      ;(doc as any).hostSeatsLeft     = host
      ;(doc as any).overflowSeatsLeft = overflow
    }

    if (input.seriesId && Types.ObjectId.isValid(input.seriesId)) {
      doc.seriesId = new Types.ObjectId(input.seriesId)
    }
    if (input.hybridPairId && Types.ObjectId.isValid(input.hybridPairId)) {
      ;(doc as any).hybridPairId = new Types.ObjectId(input.hybridPairId)
    }

    if (input.importJobId && Types.ObjectId.isValid(input.importJobId)) {
      ;(doc as any).importJobId = new Types.ObjectId(input.importJobId)
    }
    if (input.importRef) (doc as any).importRef = input.importRef

    if (input.sectionId && Types.ObjectId.isValid(input.sectionId)) {
      await this.#assertSectionBelongsToCourse(input.sectionId, input.courseId)
      doc.sectionId = new Types.ObjectId(input.sectionId)
    }

    if (input.type === 'external' && input.meetingUrl) {
      doc.meetingUrl = input.meetingUrl.trim()
      if (input.googleMeetCode) doc.googleMeetCode = input.googleMeetCode
      if (input.meetSpace)      doc.meetSpace      = input.meetSpace
    }

    if (muxData) {
      doc.muxLiveStreamId = muxData.streamId
      doc.muxStreamKey    = muxData.streamKey
      doc.muxPlaybackId   = muxData.playbackId
    }

    const created = await this.liveRepo.createOne(doc)
    /* An online Dubai class asks the HRMS for a meeting pod now (services/classPod.service.ts); never holds this up. */
    kickClassPod(created.id)

    /* Provision the CLT room AFTER the insert: the room name is derived from
       the class id, so it cannot be known before one exists. Best-effort by
       design — tryEnsureRoom never throws, because a meeting-platform outage
       must not stop an instructor scheduling a class. An unprovisioned room is
       created on demand the first time somebody hosts. */
    if (isInAppLive && provider === 'livekit') {
      const roomName = roomNameFor(created.id)
      await this.liveRepo.updateOne({ _id: created._id }, { $set: { cltRoomName: roomName } })
      created.cltRoomName = roomName

      const room = await tryEnsureRoom({
        liveClassId:    created.id,
        roomName,
        title:          created.title,
        /* ISO-8601 WITH offset. The LMS runs Asia/Dubai and CLT computes in
           UTC; a naive local timestamp would land four hours out. */
        scheduledStart: created.scheduledStart.toISOString(),
        durationMins:   created.durationMins,
        capacity:       created.sessionCapacity,
        ...(course as { organizationId?: unknown }).organizationId
          ? { orgSlug: String((course as { organizationId?: unknown }).organizationId) }
          : {},
      })
      if (room?.courseId) {
        const set: { cltCourseId: number; cltCourseCode?: string } = { cltCourseId: room.courseId }
        if (room.courseCode) set.cltCourseCode = room.courseCode
        await this.liveRepo.updateOne({ _id: created._id }, { $set: set })
        created.cltCourseId = room.courseId
        if (room.courseCode) created.cltCourseCode = room.courseCode
      }
    }

    /* Fire-and-forget notification to enrolled students — skipped for a bulk
       timetable import (see input.notifyStudents). */
    if (input.notifyStudents !== false) void this.#notifyEnrolledStudents(created, course.title, course.slug).catch(err =>
      logger.warn({ err, liveClassId: created.id }, 'live-class notification failed'),
    )

    return created
  }

  /* ── Start an internal stream (instructor going live) */
  async startStream(id: string): Promise<ILiveClass> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }
    const live = await this.liveRepo.findByIdPopulated(id)
    if (!live) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)
    if (live.type !== 'internal') {
      throw new LiveClassError('NOT_INTERNAL', 'Only internal (Mux) live classes can be started this way', 400)
    }
    if (live.status === 'live') {
      throw new LiveClassError('ALREADY_LIVE', 'Stream is already live', 400)
    }
    if (live.status === 'ended' || live.status === 'cancelled') {
      throw new LiveClassError('STREAM_ENDED', `Cannot start a stream with status "${live.status}"`, 400)
    }
    if (!live.muxLiveStreamId) {
      throw new LiveClassError('NO_STREAM_ID', 'No Mux stream ID found for this class', 500)
    }

    try {
      await muxSvc.enableLiveStream(live.muxLiveStreamId)
    } catch (err) {
      const msg = ((err as Error).message ?? '').toLowerCase()
      logger.error({ err, id }, 'mux: failed to enable live stream')

      if (msg.includes('disabled')) {
        /* Stream key was explicitly disabled — user must recreate */
        throw new LiveClassError(
          'MUX_ERROR',
          'Could not start the stream: stream key has been disabled, please recreate the class',
          502,
        )
      }

      /* Any other error (e.g. "stream is not in a disabled state" — stream is already
         idle/enabled after recreate): non-fatal. The stream is ready to receive RTMP. */
      logger.warn({ err, id }, 'mux: enableLiveStream non-fatal error — stream already idle, proceeding')
    }

    const updated = await this.liveRepo.updateByIdPopulated(id, {
      status:    'live',
      startedAt: new Date(),
    } as Partial<ILiveClass>)

    return updated!
  }

  /* ── End an internal stream ───────────────────────── */
  async endStream(id: string): Promise<ILiveClass> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }
    const live = await this.liveRepo.findByIdPopulated(id)
    if (!live) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)
    if (live.type !== 'internal') {
      throw new LiveClassError('NOT_INTERNAL', 'Only internal (Mux) live classes can be ended this way', 400)
    }
    if (live.status !== 'live' && live.status !== 'scheduled') {
      throw new LiveClassError('NOT_LIVE', `Stream is not live (current status: "${live.status}")`, 400)
    }
    if (!live.muxLiveStreamId) {
      throw new LiveClassError('NO_STREAM_ID', 'No Mux stream ID found for this class', 500)
    }

    await muxSvc.disableLiveStream(live.muxLiveStreamId)

    const updated = await this.liveRepo.updateByIdPopulated(id, {
      status:  'ended',
      endedAt: new Date(),
    } as Partial<ILiveClass>)

    return updated!
  }

  /* ── Stream credentials (admin only) ─────────────── */
  async getStreamCredentials(id: string): Promise<{ rtmpUrl: string; streamKey: string; playbackId: string }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }
    /* select:false field — must explicitly include muxStreamKey */
    const live = await LiveClassModel
      .findById(id)
      .select('+muxStreamKey')
      .exec()

    if (!live) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)
    if (live.type !== 'internal') {
      throw new LiveClassError('NOT_INTERNAL', 'No RTMP credentials for external live classes', 400)
    }
    if (!live.muxStreamKey || !live.muxPlaybackId) {
      throw new LiveClassError('NO_CREDENTIALS', 'Stream credentials not found', 500)
    }

    return {
      rtmpUrl:    muxSvc.MUX_RTMP_URL,
      streamKey:  live.muxStreamKey,
      playbackId: live.muxPlaybackId,
    }
  }

  /* ── Student watch access ─────────────────────────── */
  /* callerOrg comes from the controller, which resolves it properly. */
  async getWatchAccess(id: string, userId: string, callerOrg: string | null = null): Promise<{
    type:          'external' | 'internal'
    provider?:     LiveClassProvider
    /* Second signal for "this is an interactive room". Sent so the client can
       branch on evidence rather than on one field that has gone missing before. */
    cltRoomName?:  string
    title:         string
    status:        string
    /* External (Google Meet) only. The URL itself is NOT here — it is fetched
       on the click through POST /live-classes/:id/join. These three let the
       watch page draw the button at the right moment for the right student. */
    isBooked?:     boolean
    /* So the page can tell an in-person class from an online one — a class
       typed external with isOnline false has nothing to join. */
    isOnline?:     boolean
    joinOpensAt?:  string
    joinClosesAt?: string
    playbackUrl?:  string
    recordingUrl?: string
    thumbnailUrl?: string
    viewerCount:   number
    /* The registration form is still due: the page says so, and no stream or recording is sent. */
    registrationRequired?: boolean
  }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }
    const live = await this.liveRepo.findByIdPopulated(id)
    if (!live) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)

    /* Access gate: student must be enrolled in (purchased) the course */
    const rawCourseId = live.courseId as unknown
    const courseId =
      rawCourseId instanceof Types.ObjectId
        ? rawCourseId
        : (rawCourseId as { _id?: Types.ObjectId })?._id ?? String(rawCourseId)
    /* ENROLMENT AND MODULE, ASKED OF ONE DOOR — see
       services/classEntitlement.service.ts.

       A dropped enrolment is no enrolment, and this used to be easy to get
       wrong here: findByUserCourse has no status filter, so a student whose
       course access was withdrawn still got the landing page, with isBooked
       true and a Join button whose click would then refuse. The watch page,
       the list and the feed must agree, and now they agree by construction
       because they ask the same function the same way. */
    /*       THE ACADEMY IS PASSED HERE TOO, and it has to be. Booking and JOIN both
       resolve the door with the caller's academy; a read path that resolves it
       with null can pick a DIFFERENT door, and then the page says yes while the
       door says no. Same rule everywhere, or the rule is not a rule. */
    const entitlement = await resolveClassEntitlement(live, userId, callerOrg, 'notDropped')
    /* SWITCH ON ok, NOT ON A LIST OF CODES.
       This enumerated NOT_ENROLLED and MODULE_BLOCKED and forgot the third.
       WRONG_ACADEMY fell straight through to the returns below, which hand back
       the Mux playback URL and the LiveKit token — so a student of an academy
       this class does not serve, holding no enrolment of any kind, opened
       /live-classes/<id>/watch and got a working stream. Measured against the
       real database, not inferred: a Bangalore student received HTTP 200 and a
       live stream.mux.com .m3u8 URL for a Dubai-only session.

       The booking route had already been through this and says so at its own
       call site — "checking two of the three codes left WRONG_ACADEMY falling
       straight through into a SUCCESSFUL booking". Same shape here, on the read
       path, leaking the thing that gate exists to protect. Switching on `ok` is
       what makes a verdict added later impossible to forget.

       404 FOR THE ACADEMY REFUSAL, not 403: this endpoint returns the class's
       title and status, so "that one belongs to another academy" is the same
       existence oracle the 404-not-403 rule closes everywhere else. The other
       two stay 403 — they are about the caller's enrolment in a class they can
       legitimately see. */
    if (!entitlement.ok) {
      if (entitlement.code === 'MODULE_BLOCKED') {
        throw new LiveClassError('MODULE_BLOCKED', 'You don\'t have access to this module. Contact your admin.', 403)
      }
      if (entitlement.code === 'WRONG_ACADEMY') {
        throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)
      }
      throw new LiveClassError('NOT_ENROLLED', 'You must be enrolled in this course to watch this session', 403)
    }

    if (live.status === 'cancelled') {
      /* The reason rides in the message — the watch page shows it (2026-10-27). */
      const why = (live as { cancelReason?: string }).cancelReason?.trim()
      throw new LiveClassError('SESSION_CANCELLED', why ? `This session was cancelled. Reason: ${why}` : 'This session was cancelled', 410)
    }

    if (live.type === 'external') {
      /* The link used to be handed out here to anyone enrolled, at any time.
         Now the page gets the window and whether this student holds a seat;
         the link is released only inside that window, only to that seat, by
         the join endpoint. */
      const { ClassBookingModel } = await import('@/models/schema.ts')
      const { studentJoinWindow } = await import('@/utils/liveStatus.ts')
      const seat = await ClassBookingModel.exists({
        userId: new Types.ObjectId(userId),
        liveClassId: live._id,
        status: { $in: ['booked', 'attended'] },
      })
      const w = studentJoinWindow(live.scheduledStart, live.durationMins)
      return {
        type:         'external',
        title:        live.title,
        status:       live.status,
        isBooked:     !!seat,
        isOnline:     (live as { isOnline?: boolean }).isOnline !== false,
        joinOpensAt:  w.opensAt.toISOString(),
        joinClosesAt: w.closesAt.toISOString(),
        viewerCount:  0,
        // recordingUrl intentionally excluded — admin-only, not exposed to students
      }
    }

    /* Internal — Mux or LiveKit. The client branches on `provider`: a LiveKit
       class has no playback URL at all, because the media only exists inside
       the room. */
    /* A paid /explore buyer watches once the registration form is in (utils/registrationGate.ts) —
       the stream is the class, so it is held back like the join. */
    const { registrationOutstanding } = await import('@/utils/registrationGate.ts')
    const held = await registrationOutstanding(userId)
    return {
      type:        'internal',
      provider:    (live as { provider?: LiveClassProvider }).provider ?? 'mux',
      cltRoomName: (live as { cltRoomName?: string }).cltRoomName ?? undefined,
      title:       live.title,
      status:      live.status,
      playbackUrl: live.muxPlaybackId && !held
        ? muxSvc.buildPlaybackUrl(live.muxPlaybackId)
        : undefined,
      recordingUrl: held ? undefined : live.recordingUrl ?? undefined,
      ...(held && { registrationRequired: true }),
      /* The thumbnail URL carries the playback id — enough to watch — so it is held back too. */
      thumbnailUrl: live.muxPlaybackId && !held
        ? muxSvc.buildThumbnailUrl(live.muxPlaybackId)
        : undefined,
      viewerCount: live.viewerCount ?? 0,
    }
  }

  /* ── Handle Mux webhook events ───────────────────── */
  async handleMuxWebhook(event: { type: string; data: Record<string, unknown> }): Promise<void> {
    const streamId = event.data['id'] as string | undefined

    switch (event.type) {

      /* Stream went live — update status idempotently + kick off viewer count fetch */
      case 'video.live_stream.active': {
        if (!streamId) return
        /* type: a class switched to a backup link keeps its stream id, but the
           stream no longer drives it (switchToBackupLink). */
        await LiveClassModel.updateOne(
          { muxLiveStreamId: streamId, type: 'internal', status: { $in: ['scheduled', 'live'] } },
          { $set: { status: 'live', startedAt: new Date() } },
        )
        /* Kick off viewer count refresh */
        if (env.MUX_TOKEN_ID) {
          void muxSvc.getLiveViewerCount().then(count =>
            LiveClassModel.updateOne({ muxLiveStreamId: streamId }, { $set: { viewerCount: count } })
          ).catch(() => {})
        }
        logger.info({ streamId }, 'mux webhook: stream active')
        break
      }

      /* Stream went idle — instructor stopped streaming */
      case 'video.live_stream.idle': {
        if (!streamId) return
        /* Not a class on a backup link: its abandoned stream going idle must
           not end the class everyone moved to. */
        await LiveClassModel.updateOne(
          { muxLiveStreamId: streamId, type: 'internal', status: 'live' },
          { $set: { status: 'ended', endedAt: new Date() } },
        )
        logger.info({ streamId }, 'mux webhook: stream idle → ended')
        break
      }

      /* Stream disconnected — instructor dropped (within reconnect window, may reconnect) */
      case 'video.live_stream.disconnected': {
        /* Don't change status — Mux may reconnect within reconnect_window (60s).
           If it doesn't reconnect, video.live_stream.idle fires. */
        logger.info({ streamId }, 'mux webhook: stream disconnected (waiting for reconnect)')
        break
      }

      /* Recording asset is ready — save recording URL */
      case 'video.asset.ready': {
        const assetId    = event.data['id'] as string
        const liveStream = event.data['live_stream_id'] as string | undefined
        if (!liveStream) return

        const playbackIds = event.data['playback_ids'] as Array<{ id: string; policy: string }> | undefined
        const assetPlaybackId = playbackIds?.[0]?.id

        if (assetPlaybackId) {
          const recordingUrl = muxSvc.buildRecordingUrl(assetPlaybackId)
          await LiveClassModel.updateOne(
            { muxLiveStreamId: liveStream },
            { $set: { muxAssetId: assetId, recordingUrl } },
          )
          logger.info({ liveStream, assetId, recordingUrl }, 'mux webhook: recording ready')
        }
        break
      }

      default:
        logger.debug({ type: event.type }, 'mux webhook: unhandled event type')
    }
  }

  /* ── Recreate Mux stream (when key is disabled) ──── */
  async recreateStream(id: string): Promise<ILiveClass> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }
    const live = await this.liveRepo.findByIdPopulated(id)
    if (!live) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)
    if (live.type !== 'internal') {
      throw new LiveClassError('NOT_INTERNAL', 'Only internal (Mux) live classes have stream credentials', 400)
    }
    if (live.status === 'live') {
      throw new LiveClassError('ALREADY_LIVE', 'Cannot recreate credentials while stream is live', 400)
    }
    if (!env.MUX_TOKEN_ID || !env.MUX_TOKEN_SECRET) {
      throw new LiveClassError('MUX_NOT_CONFIGURED', 'Mux credentials not configured', 503)
    }

    /* Best-effort delete old stream — non-fatal if already gone on Mux's side */
    if (live.muxLiveStreamId) {
      await muxSvc.deleteLiveStream(live.muxLiveStreamId)
    }

    /* Create a fresh Mux live stream */
    const muxData = await muxSvc.createLiveStream()

    const updated = await this.liveRepo.updateByIdPopulated(id, {
      muxLiveStreamId: muxData.streamId,
      muxStreamKey:    muxData.streamKey,
      muxPlaybackId:   muxData.playbackId,
      status:          'scheduled',
      startedAt:       undefined,
      endedAt:         undefined,
      viewerCount:     0,
    } as unknown as Partial<ILiveClass>)

    if (!updated) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)

    logger.info({ id, newStreamId: muxData.streamId }, 'live-class: stream recreated')
    return updated
  }

  /* ── Update ──────────────────────────────────────── */
  async update(id: string, input: Partial<{
    title:             string
    description:       string
    scheduledStart:    Date
    durationMins:      number
    meetingUrl:        string
    recordingUrl:      string
    status:            'scheduled' | 'live' | 'ended' | 'cancelled'
    sessionCapacity:   number
    mentorNotes:       string
    instructorId:      string
    courseId:          string
    sectionId:         string
    language:          string
    isOnline:          boolean
    location:          string
    room:              string
    rescheduledReason: string
    cancelReason:      string
    cancelledAt:       Date
    cancelledBy:       string
    cancelledByName:   string
    cancelCause:       'mentor' | 'student' | 'admin' | 'system'
    guestCohorts:      Array<{ organizationId: string; courseId: string; sectionId?: string; seatFloor: number }>
    overflowSeats:     number
  }>): Promise<ILiveClass> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }

    // Snapshot current doc so we can detect status transitions for recording poll
    // and a change of start time (which invalidates every reminder already sent)
    const current = await LiveClassModel.findById(id)
      /* instructorId is here so the block below can tell an ASSIGNMENT from a
         re-send. Without it the comparison read undefined and every save
         looked like a change, which is the whole freeze. */
      .select('type status googleMeetCode recordingUrl scheduledStart organizationId '
            + 'courseId sectionId isOnline provider sessionCapacity bookedCount '
            + 'instructorId hostSeatsLeft overflowSeatsLeft guestCohorts '
            + 'title durationMins meetSpace coInstructorIds')
      .lean()

    /* Moved, lengthened or handed to another mentor — into a mentor's time off: refused (2026-10-23). Left as it is,
       a class that time off was later marked over can still be renamed or cancelled. */
    {
      const cur = current as { scheduledStart?: Date; durationMins?: number; instructorId?: unknown; coInstructorIds?: unknown[]; status?: string } | null
      const start = input.scheduledStart != null ? new Date(input.scheduledStart) : cur?.scheduledStart ? new Date(cur.scheduledStart) : null
      const mins = input.durationMins ?? cur?.durationMins ?? 0
      const changed = (input.scheduledStart != null && +new Date(input.scheduledStart) !== +new Date(cur?.scheduledStart ?? 0))
        || (input.durationMins != null && input.durationMins !== cur?.durationMins)
        || (input.instructorId != null && String(input.instructorId) !== String(cur?.instructorId ?? ''))
      if (cur && start && changed && (input.status ?? cur.status) !== 'cancelled') {
        await assertMentorsFree([String(input.instructorId ?? cur.instructorId), ...(cur.coInstructorIds ?? []).map(String)], start, mins)
      }
    }

    const patch: Partial<ILiveClass> = { ...(input as any) }
    /* NEVER let these reach findByIdAndUpdate. guestCohorts carries seatsLeft,
       which is a counter: a $set here would overwrite live seat state from a
       stale read, and check:seats would not catch it because it greps for $inc.
       Both fields are applied below, through seatPool.service.ts. */
    delete (patch as any).guestCohorts
    delete (patch as any).overflowSeats
    if (input.instructorId != null) {
      /* Same rule as create(). Without it the create-side check is one PATCH
         away from being bypassed: schedule with a real instructor, then move
         the class onto a student's id. Compared against the academy the class
         is ALREADY stamped with — organizationId is not a patchable field, so
         a class cannot be walked into another academy on the way past.

         BUT ONLY WHEN THE INSTRUCTOR IS ACTUALLY CHANGING. The edit modal
         re-sends its whole form on every save, so an unchanged instructorId
         arrives on a title edit and a reschedule alike — and re-validating it
         turned "is this a legal assignment" into "is this instructor still
         reachable today", which is a different question with a much worse
         failure. Un-lend an instructor and every class the borrowing academy
         had scheduled for them answers INSTRUCTOR_NOT_FOUND on every save
         after that: the class cannot be renamed, moved, cancelled or even
         re-pointed at somebody else, because the stale id rides along with
         the fix. The same freeze follows a deactivated or deleted account.

         Comparing values rather than keys is the rule the cohort gate on this
         same PATCH already uses, for the same reason. Re-sending what is
         already stored is not an assignment and must not be validated as one;
         naming a DIFFERENT instructor still is, and still is. */
      const currentInstructor = String((current as { instructorId?: unknown } | null)?.instructorId ?? '')
      if (String(input.instructorId) !== currentInstructor) {
        await this.#assertInstructorUsable(
          input.instructorId,
          ((current as { organizationId?: Types.ObjectId } | null)?.organizationId) ?? null,
        )
      }
      patch.instructorId = new Types.ObjectId(input.instructorId) as any
    }
    if (input.courseId != null) {
      if (!Types.ObjectId.isValid(input.courseId)) throw new LiveClassError('INVALID_ID', 'Invalid courseId', 400)
      patch.courseId = new Types.ObjectId(input.courseId) as any
    }
    if (input.sectionId === '') {
      /* UN-GATING A CLASS FROM ITS MODULE.
         "No specific module" was unrepresentable on this path: the only two
         things a PATCH could say were "this module" and nothing at all, and
         nothing at all means "leave it alone". So once a class was gated it
         stayed gated for ever — which on a SHARED class is worse than a
         nuisance, because the gate is what forces every guest cohort to name a
         module of their own, and there was no way back out of that shape.

         null rather than $unset: the repository writes through $set, and the
         field is read everywhere as a truthiness test, so null and absent are
         the same answer with one fewer query shape to support. The cohort rule
         below reads the value the class will HAVE, so un-gating correctly lifts
         the requirement on the cohorts in the same request. */
      patch.sectionId = null as any
    } else if (input.sectionId != null) {
      if (!Types.ObjectId.isValid(input.sectionId)) throw new LiveClassError('INVALID_ID', 'Invalid sectionId', 400)
      /* Against the course the class will HAVE after this patch, not the one it
         had before — moving a class to another course and re-pointing its
         module is one request. */
      const courseAfter = input.courseId ?? String((current as { courseId?: unknown } | null)?.courseId ?? '')
      if (courseAfter) await this.#assertSectionBelongsToCourse(input.sectionId, courseAfter)
      patch.sectionId = new Types.ObjectId(input.sectionId) as any
    }
    /* How far the overflow has to move for a capacity change, PLANNED here and
       applied with the rest of the seat steps once the patch has landed. It is
       a local rather than a write for the reason set out at the apply site. */
    let capacityDelta = 0
    /* ── SEAT GUARDS ON THE EDIT PATH ──────────────────────────────────────
       The counters are a promise to two academies, and an edit is the one
       place that promise can be broken silently.

       A capacity LOWERED below what is already taken would leave the room
       oversold with nothing to refuse. A capacity RAISED on an allocated class
       has to go somewhere, and it goes to the overflow — never to a floor,
       because a floor is what an academy was promised and quietly enlarging
       one is as surprising as quietly shrinking it.

       And the LiveKit ceiling was only ever checked at CREATE, so raising the
       seat count afterwards produced a class LiveKit refuses at the door. */
    if (input.sessionCapacity != null) {
      const cur = current as {
        bookedCount?: number; sessionCapacity?: number; provider?: string
        type?: string; isOnline?: boolean
        hostSeatsLeft?: number; overflowSeatsLeft?: number
        guestCohorts?: Array<{ seatFloor?: number }>
      } | null

      const taken = cur?.bookedCount ?? 0
      if (input.sessionCapacity < taken) {
        throw new LiveClassError('CAPACITY_BELOW_BOOKED',
          `${taken} seat(s) are already taken, so the capacity cannot be set to ${input.sessionCapacity}`,
          400)
      }

      const isInAppLive = (cur?.type ?? 'external') === 'internal' && cur?.isOnline !== false
      if (isInAppLive && (cur?.provider ?? 'mux') === 'livekit'
          && input.sessionCapacity > LIVEKIT_MAX_PARTICIPANTS) {
        throw new LiveClassError('LIVEKIT_CAPACITY_EXCEEDED',
          `Interactive rooms hold up to ${LIVEKIT_MAX_PARTICIPANTS} participants. `
          + `Reduce the seat count, or use a Mux stream for a larger session.`,
          400)
      }

      /* Allocated class: the difference lands in the overflow. */
      if (typeof cur?.hostSeatsLeft === 'number') {
        const delta = input.sessionCapacity - (cur.sessionCapacity ?? 0)

        /* WHY THIS DOES NOT COUNT A FLOOR LOWERED IN THE SAME SAVE.
           It is tempting: cutting the capacity and dropping a guest floor by
           the same number is one intent, and refusing it with "lower a floor
           first" reads as nonsense to somebody who just did. I tried exactly
           that, and the request then failed further down with 409 SEATS_MOVED
           having ALREADY written the new capacity — a class stored at 30 seats
           whose pools still summed to 40. Worse than the refusal, because the
           refusal is at least consistent.

           The cause is the apply order below, which is load-bearing in the
           other direction: the capacity move goes FIRST so a capacity RAISE is
           in the pool before an added cohort or a raised floor draws on it. A
           cut funded by a floor drop needs the opposite order, so making both
           work means splitting the capacity move into raise-first and cut-last
           — a change to the seat engine rather than to this guard, and one
           this file's own history says to make deliberately rather than in
           passing.

           So the rule stands, and the MESSAGE now describes it truthfully
           instead of implying a one-save fix that does not exist. */
        const nextOverflow = (cur.overflowSeatsLeft ?? 0) + delta
        if (nextOverflow < 0) {
          throw new LiveClassError('CAPACITY_BELOW_FLOORS',
            'That capacity is smaller than the seats already promised to each academy. '
            + 'Lower an academy\'s seats and save, then reduce the capacity.',
            400)
        }
        /* PLANNED, NOT WRITTEN — and that is the whole point of this line.

           The move used to happen right here, before a single one of the cohort
           rules below had been checked and long before the patch was written.
           Eight validation throws sit between this point and the patch, and
           every one of them left the overflow already enlarged for a capacity
           that was never applied: the admin was told the save failed, the
           counters said otherwise, and nothing scheduled ever looked. The next
           capacity edit then recomputed its delta from the stale capacity and
           compounded it.

           The cohort plan below was moved after the patch for exactly this
           reason; the capacity move was left behind. They move together now. */
        capacityDelta = delta
      }
    }

    /* ── CROSS-ACADEMY COHORTS ON THE EDIT PATH ──────────────────────────
       Two rules first, and they are checked against the STORED cohorts, not
       the incoming ones. A PATCH need not mention guestCohorts at all to
       break them: the edit modal re-sends isOnline and sectionId on every
       save, so `{ isOnline: false }` alone would otherwise turn a shared class
       into an in-person one with live guest cohorts, which is the exact state
       create() refuses. A rule enforced on only one of the two paths is a rule
       that holds until the first edit. */
    const storedCohorts = ((current as any)?.guestCohorts ?? []) as Array<{
      organizationId: unknown; courseId: unknown; sectionId?: unknown
      seatFloor: number; seatsLeft: number
    }>
    /* What the class will have once this patch lands: the incoming set if one
       was sent, otherwise what is already there. */
    const nextCohorts = input.guestCohorts ?? storedCohorts.map(c => ({
      organizationId: String(c.organizationId),
      courseId:       String(c.courseId),
      ...(c.sectionId ? { sectionId: String(c.sectionId) } : {}),
      seatFloor:      c.seatFloor,
    }))

    /* BOTH RULES ARE ABOUT THE CLASS AS IT WILL BE, not about what this one
       request happens to mention. Reading only `input` left two ways through:
       a PATCH carrying cohorts and nothing else could be applied to a class
       that is ALREADY in-person, and a PATCH gating an already-shared class to
       a module never checked the cohorts it was gating against. Both produce a
       state create() refuses outright. */
    const willBeOnline = input.isOnline ?? (current as { isOnline?: boolean } | null)?.isOnline
    if (willBeOnline === false && nextCohorts.length > 0) {
      throw new LiveClassError('INVALID_COHORT',
        'An in-person class cannot be shared with another academy', 400)
    }
    const willBeGated = input.sectionId !== undefined
      ? input.sectionId
      : (current as { sectionId?: unknown } | null)?.sectionId
    if (willBeGated && String(willBeGated) !== '' && nextCohorts.some(c => !c.sectionId)) {
      throw new LiveClassError('INVALID_COHORT',
        'This class is gated to a module, so every guest cohort must name one too', 400)
    }
    /* The overflow is the balancing pool once a class is allocated: it moves
       only as the counterpart of a floor or capacity change. Setting it
       directly would need a second donor. Refused rather than ignored — a
       silently dropped field is the bug this whole change exists to fix. */
    if (input.overflowSeats != null && typeof (current as any)?.hostSeatsLeft === 'number') {
      throw new LiveClassError('OVERFLOW_NOT_EDITABLE',
        'Overflow seats are set when the class is first shared. Change an academy floor instead.', 400)
    }

    /* The diff is computed BEFORE the patch and applied AFTER it, so a patch
       that fails validation cannot leave seats moved for a class that was
       never edited. */
    type CohortPlan =
      | { kind: 'allocate'; cohorts: typeof nextCohorts; overflow: number }
      | { kind: 'add';    cohort: (typeof nextCohorts)[number] }
      | { kind: 'floor';  orgId: string; from: number; to: number }
      | { kind: 'remove'; orgId: string; floor: number }
      | { kind: 'repoint'; orgId: string; door: { courseId: string; sectionId?: string } }
    let cohortPlan: CohortPlan[] = []

    if (input.guestCohorts != null) {
      const classOrgId = (current as any)?.organizationId
        ? new Types.ObjectId(String((current as any).organizationId))
        : null
      /* The same coherence checks create() runs: the academy exists, the
         course is really that academy's, the module is really that course's,
         no duplicates, and never the host's own academy. */
      await this.#assertCohortsUsable(nextCohorts, classOrgId)

      const allocated = typeof (current as any)?.hostSeatsLeft === 'number'
      const capacity  = input.sessionCapacity ?? (current as any)?.sessionCapacity ?? 30
      const booked    = (current as any)?.bookedCount ?? 0

      if (!allocated) {
        /* FIRST-TIME ALLOCATION on a class that may already have bookings.
           create()'s formula assumes bookedCount is 0, which is true at create
           and false here — those seats are already spent and cannot be
           promised to anyone. */
        if (nextCohorts.length > 0) {
          const overflow = Math.max(0, Math.trunc(input.overflowSeats ?? 0))
          const floors   = nextCohorts.reduce((n, c) => n + Math.max(0, Math.trunc(c.seatFloor ?? 0)), 0)
          const host     = capacity - floors - overflow - booked
          if (host < 0) {
            throw new LiveClassError('SEATS_OVERALLOCATED',
              `The guest floors and overflow come to ${floors + overflow}, and ${booked} seat(s) are `
              + `already taken, which is more than the ${capacity} seats this class has`, 400)
          }
          cohortPlan.push({ kind: 'allocate', cohorts: nextCohorts, overflow })
        }
      } else {
        const byOrg  = new Map(storedCohorts.map(c => [String(c.organizationId), c]))
        const wanted = new Set(nextCohorts.map(c => String(c.organizationId)))

        /* REMOVALS ARE PLANNED FIRST, and applied first, for two reasons.
           They FUND the rest — an academy dropped in the same save should pay
           for the one that replaces it, and applying adds first meant a swap
           needed enough spare overflow to hold both at once. And a removal
           that is refused (its students are sitting in the room) must not
           leave the replacement already added, which is the state the old
           order produced: add applied, remove refused, 409, and a class
           serving one more academy than the admin asked for. */
        for (const c of storedCohorts) {
          const key = String(c.organizationId)
          if (!wanted.has(key)) cohortPlan.push({ kind: 'remove', orgId: key, floor: c.seatFloor })
        }

        for (const c of nextCohorts) {
          const key  = String(c.organizationId)
          const have = byOrg.get(key)
          const to   = Math.max(0, Math.trunc(c.seatFloor ?? 0))
          if (!have) { cohortPlan.push({ kind: 'add', cohort: { ...c, seatFloor: to } }); continue }

          /* THE DOOR, which the diff used to ignore entirely. Keyed on the
             academy alone, a cohort whose course or module changed looked
             identical to one that had not, so the edit was accepted with 200
             and written nowhere. */
          const doorMoved =
            String(have.courseId) !== String(c.courseId) ||
            (have.sectionId ? String(have.sectionId) : '') !== (c.sectionId ?? '')
          if (doorMoved) {
            cohortPlan.push({ kind: 'repoint', orgId: key,
              door: { courseId: c.courseId, ...(c.sectionId ? { sectionId: c.sectionId } : {}) } })
          }
          if (have.seatFloor !== to) {
            cohortPlan.push({ kind: 'floor', orgId: key, from: have.seatFloor, to })
          }
        }

        /* ── PRE-CHECK, BEFORE THE PATCH IS WRITTEN ──────────────────────
           The patch lands first and the seats move after, so a step refused
           at apply time returns 409 with the rest of the edit already live —
           the title changed, the time changed, and the admin is told the save
           failed. Everything that can be known up front is therefore checked
           up front, and only genuine races reach the apply loop.

           The budget is one sum because the steps share one pool: removals
           give seats back, raises and adds take them. Checking each step in
           isolation would refuse a swap that balances exactly. */
        const freed = cohortPlan.reduce((n, s) =>
          n + (s.kind === 'remove' ? s.floor : 0), 0)
        const drawn = cohortPlan.reduce((n, s) =>
          n + (s.kind === 'add' ? Math.max(0, Math.trunc(s.cohort.seatFloor))
             : s.kind === 'floor' ? Math.max(0, s.to - s.from) : 0), 0)
        const returned = cohortPlan.reduce((n, s) =>
          n + (s.kind === 'floor' ? Math.max(0, s.from - s.to) : 0), 0)
        /* A capacity change in the same request is applied FIRST in the apply
           phase (see adjustOverflow below), so by the time any step here draws,
           its seats are already in the pool. `current.overflowSeatsLeft` is the
           snapshot taken before any of this ran, which is why capDelta is added
           to it by hand rather than re-read — and why deferring the write does
           not change this sum by one seat. */
        const capDelta = input.sessionCapacity != null
          ? input.sessionCapacity - ((current as any)?.sessionCapacity ?? 0) : 0
        const budget = ((current as any)?.overflowSeatsLeft ?? 0) + capDelta + freed + returned
        if (drawn > budget) {
          throw new LiveClassError('OVERFLOW_TOO_SMALL',
            `That needs ${drawn} unpromised seat(s) and only ${Math.max(0, budget)} are free. `
            + 'Raise the class capacity, or lower another academy floor first.', 409)
        }
        for (const s of cohortPlan) {
          if (s.kind === 'floor' && s.to < (byOrg.get(s.orgId)!.seatFloor - byOrg.get(s.orgId)!.seatsLeft)) {
            throw new LiveClassError('FLOOR_BELOW_TAKEN',
              'That floor is below the seats that academy has already taken.', 409)
          }
        }
        /* A cohort may only be dropped when its academy is sitting in no seat
           at all. seatsLeft === seatFloor answers that for a normal floor and
           LIES for a floor of 0: those students are holding OVERFLOW seats,
           which the countdown never recorded, and removing the door strands
           them — booked, and refused at the door as WRONG_ACADEMY. */
        const removals = cohortPlan.filter(s => s.kind === 'remove') as Array<{ orgId: string }>
        if (removals.length) {
          const { ClassBookingModel } = await import('@/models/schema.ts')
          for (const r of removals) {
            /* EVERY STATUS BUT 'cancelled' HOLDS A SEAT, and the pre-check has
               to ask the same question removeGuestCohort's filter asks or it
               waves through a removal the apply step then refuses.

               It counted 'booked' and 'attended' only. A no-show is written as
               'missed' and NO code path ever returns that seat, so a cohort
               whose single student missed the class had seatsLeft 4 against a
               floor of 5: held came back 0, the pre-check passed, the patch was
               written, and the apply step's seatsLeft === seatFloor test failed
               — 409 with the title and the start time already live, reminder
               flags not reset, and a message telling the admin to cancel a
               booking both cancel routes refuse to touch once it is 'missed'.
               $ne rather than a list so a status added later holds its seat by
               default, which is the safe direction to be wrong in. */
            const held = await ClassBookingModel.countDocuments({
              liveClassId: new Types.ObjectId(id),
              seatOrganizationId: new Types.ObjectId(r.orgId),
              status: { $ne: 'cancelled' },
            })
            if (held > 0) {
              throw new LiveClassError('COHORT_IN_USE',
                `That academy has ${held} student(s) booked on this class, so it cannot be removed. `
                + 'Cancel their bookings first.', 409)
            }
          }
        }
      }
    }

    const updated = await this.liveRepo.updateByIdPopulated(id, patch)
    if (!updated) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)

    /* THE CAPACITY MOVE GOES FIRST, and the order is load-bearing: the budget
       pre-check above folds capDelta into what the cohort steps may draw, so an
       'add' or a raised 'floor' in the same request is entitled to the seats a
       capacity raise brings — and they have to be in the pool before it reaches
       for them.

       $inc through the seat pool, never $set and never part of the patch. An
       absolute overflowSeatsLeft computed from the snapshot taken at the top of
       this method would clobber any booking that decremented it since: the
       student keeps the seat, the pool forgets it was taken, and the invariant
       breaks silently. A relative move needs no read at all.

       The result is checked because it can legitimately fail. A negative delta
       carries its floor guard in the filter, so a booking that lands between
       the snapshot and this write makes the write a no-op — which used to be
       invisible, since this was the one seat helper whose boolean nobody read,
       and the capacity patch sailed on regardless. */
    if (capacityDelta) {
      const moved = await adjustOverflow(id, capacityDelta)
      if (!moved) throw new LiveClassError('SEATS_MOVED',
        'Somebody booked this class while you were editing it. Reopen it and try again.', 409)
    }

    /* Seats move only once the patch has landed. Moving them first reproduces
       the torn-edit the capacity path is careful to avoid: the counters shift
       and then updateByIdPopulated throws LIVE_CLASS_NOT_FOUND, leaving a
       class nobody edited with seats nobody can account for. */
    for (const step of cohortPlan) {
      let ok = true
      if (step.kind === 'allocate') {
        const floors = step.cohorts.reduce((n, c) => n + Math.max(0, Math.trunc(c.seatFloor)), 0)
        const booked = (current as any)?.bookedCount ?? 0
        const cap    = input.sessionCapacity ?? (current as any)?.sessionCapacity ?? 30
        ok = await allocatePools(id, {
          bookedCount:       booked,
          hostSeatsLeft:     cap - floors - step.overflow - booked,
          overflowSeatsLeft: step.overflow,
          guestCohorts:      step.cohorts,
        })
        if (!ok) throw new LiveClassError('SEATS_MOVED',
          'Somebody booked this class while you were editing it. Reopen it and try again.', 409)
      } else if (step.kind === 'add') {
        ok = await addGuestCohort(id, step.cohort)
        if (!ok) throw new LiveClassError('OVERFLOW_TOO_SMALL',
          `There are not enough unpromised seats to give that academy ${step.cohort.seatFloor}. `
          + 'Raise the class capacity, or lower another academy floor first.', 409)
      } else if (step.kind === 'floor') {
        ok = await setGuestFloor(id, step.orgId, step.from, step.to)
        if (!ok) throw new LiveClassError('FLOOR_NOT_APPLIED',
          step.to > step.from
            ? 'There are not enough unpromised seats to raise that floor.'
            : 'That floor cannot go below the seats that academy has already taken.', 409)
      } else if (step.kind === 'repoint') {
        /* Moves WHICH students may come in, not how many seats they were
           promised, so no counter changes and there is nothing to race. */
        ok = await repointGuestCohort(id, step.orgId, step.door)
        if (!ok) throw new LiveClassError('COHORT_NOT_FOUND',
          'That academy is no longer on this class. Reopen it and try again.', 409)
      } else {
        ok = await removeGuestCohort(id, step.orgId, step.floor)
        if (!ok) throw new LiveClassError('COHORT_IN_USE',
          'That academy has students booked on this class, so it cannot be removed. '
          + 'Cancel their bookings first.', 409)
      }
    }

    /* Rescheduling moves the class, which invalidates every reminder already
       marked as sent — those flags describe a start time that no longer exists.
       Left set, the student gets NOTHING at the new time because the chain
       believes it already ran. Clear them so the reminders fire again against
       the new start. Only booked seats matter; a cancelled one stays cancelled. */
    const movedFrom = (current as { scheduledStart?: Date } | null)?.scheduledStart
    if (input.scheduledStart && movedFrom &&
        new Date(input.scheduledStart).getTime() !== new Date(movedFrom).getTime()) {
      const { ClassBookingModel } = await import('@/models/schema.ts')
      const reset = await ClassBookingModel.updateMany(
        { liveClassId: new Types.ObjectId(id), status: 'booked' },
        { $set: {
          reminderDayBeforeSent:  false,
          reminderDayOfSent:      false,
          reminderPreSessionSent: false,
          reminder5MinSent:       false,
          reminderAtTimeSent:     false,
        } },
      )
      await LiveClassModel.findByIdAndUpdate(id, { reminderInstructor15MinSent: false })
      logger.info({ classId: id, bookings: reset.modifiedCount },
        'live-class: rescheduled — reminder flags reset so the chain runs again')
    }

    // When an external class with a Meet code is marked "ended", auto-poll for recording
    const isNewlyEnded = input.status === 'ended' && current?.status !== 'ended'
    const hasCode      = !!(current as any)?.googleMeetCode
    const noRecording  = !(current as any)?.recordingUrl
    if (isNewlyEnded && current?.type === 'external' && hasCode && noRecording) {
      void this.#pollForMeetRecording(id, (current as any).googleMeetCode)
    }

    /* A co-hosted Meet carries Google-side state that has to follow the class:
       who is co-host, and the calendar event that invites them. Only for
       classes whose Meet the LMS created through the Meet API — a Calendar-
       created one cannot take co-hosts at all. Fire-and-forget: Google being
       slow or down must not fail an edit that has already been saved. */
    const was = current as {
      meetSpace?: MeetSpaceRecord; instructorId?: unknown; status?: string; googleMeetCode?: string
      title?: string; scheduledStart?: Date; durationMins?: number
    } | null
    if (was?.meetSpace) {
      const space = was.meetSpace
      /* An admin pasted a different link over the generated one. The space no
         longer IS this class's room, so its invite would send the instructor
         to the wrong meeting: withdraw it and forget the space. */
      const linkReplaced = input.meetingUrl != null && !!was.googleMeetCode
        && !input.meetingUrl.includes(was.googleMeetCode)
      const instructorChanged = input.instructorId != null
        && String(input.instructorId) !== String(was.instructorId ?? '')
      const scheduleChanged =
           (input.title != null && input.title !== was.title)
        || (input.durationMins != null && input.durationMins !== was.durationMins)
        || (input.scheduledStart != null && was.scheduledStart != null
            && new Date(input.scheduledStart).getTime() !== new Date(was.scheduledStart).getTime())
      const nowCancelled = input.status === 'cancelled' && was.status !== 'cancelled'

      if (linkReplaced) {
        void (async () => {
          await syncMeetSpace(space, { cancelled: true })
          await LiveClassModel.updateOne({ _id: id }, { $unset: { meetSpace: '' } })
        })().catch(err => logger.warn({ err, classId: id }, 'meet detach after link replace failed'))
      } else if (instructorChanged || scheduleChanged || nowCancelled) {
        void (async () => {
          const change: Parameters<typeof syncMeetSpace>[1] = {}
          if (nowCancelled) change.cancelled = true
          if (instructorChanged) {
            const next = await UserModel.findById(input.instructorId).select('email meetEmail').lean()
            change.cohost = effectiveMeetEmail(next as never) ?? null
          }
          if (scheduleChanged && !nowCancelled) {
            change.schedule = {
              title:        updated.title,
              startISO:     new Date(updated.scheduledStart).toISOString(),
              durationMins: updated.durationMins,
            }
          }
          await this.#applyMeetSync(id, space, change)
        })().catch(err => logger.warn({ err, classId: id }, 'meet sync after class edit failed'))
      }
    }

    /* Cancelled: lock its Meet room and end any call in it, so the meet.google.com link stops letting people
       in (2026-12-28). Un-cancelled: open it again. Fire-and-forget, like the sync above. */
    const meetRoomWas = current as { status?: string; meetSpace?: MeetSpaceRecord; googleMeetCode?: string; instructorId?: unknown; isOnline?: boolean } | null
    const roomCancelled = input.status === 'cancelled' && meetRoomWas?.status !== 'cancelled'
    const roomReopened  = meetRoomWas?.status === 'cancelled' && input.status != null && input.status !== 'cancelled'
    if ((roomCancelled || roomReopened) && (meetRoomWas?.meetSpace || meetRoomWas?.googleMeetCode)) {
      void this.#setMeetRoomClosed(id, meetRoomWas!, roomCancelled)
    }

    /* Moved, cancelled, gone offline or to another mentor: its HRMS pod follows (services/classPod.service.ts). */
    kickClassPod(id)
    return updated
  }

  /* Lock (or reopen) a class's Meet room as its owner. Never throws; the outcome is logged. */
  async #setMeetRoomClosed(id: string, cls: { meetSpace?: MeetSpaceRecord; googleMeetCode?: string; instructorId?: unknown }, closed: boolean): Promise<void> {
    try {
      const instructor = cls.instructorId
        ? await UserModel.findById((cls.instructorId as { _id?: unknown })?._id ?? cls.instructorId).select('email').lean() as { email?: string } | null
        : null
      const r = await setMeetRoomClosed({ meetSpace: cls.meetSpace, googleMeetCode: cls.googleMeetCode, instructorEmail: instructor?.email }, closed)
      if (r.error) logger.warn({ classId: id, closed, ...r }, 'meet room lock after cancel did not fully go through')
      else logger.info({ classId: id, closed, ...r }, closed ? 'meet room locked after cancel' : 'meet room reopened')
    } catch (err) {
      logger.warn({ err, classId: id, closed }, 'meet room lock after cancel failed')
    }
  }

  /* Push one change to a co-hosted Meet and record what now holds. */
  async #applyMeetSync(id: string, space: MeetSpaceRecord, change: Parameters<typeof syncMeetSpace>[1]): Promise<void> {
    const result = await syncMeetSpace(space, change)
    const $set:   Record<string, string> = {}
    const $unset: Record<string, ''>     = {}
    if (result.cohost)          $set['meetSpace.cohost']          = result.cohost
    else                        $unset['meetSpace.cohost']        = ''
    if (result.calendarEventId) $set['meetSpace.calendarEventId'] = result.calendarEventId
    else                        $unset['meetSpace.calendarEventId'] = ''
    await LiveClassModel.updateOne({ _id: id }, {
      ...(Object.keys($set).length   ? { $set }   : {}),
      ...(Object.keys($unset).length ? { $unset } : {}),
    })
  }

  /**
   * An instructor's Meet address changed (their Gmail was added or edited, or
   * their login email moved) — make the new address co-host of every co-hosted
   * class of theirs that has not finished. This is what lets an instructor who
   * shares their Gmail AFTER classes were scheduled still end up co-host.
   * Returns how many classes were re-pointed.
   */
  async resyncMeetCohostsFor(instructorId: string): Promise<number> {
    if (!Types.ObjectId.isValid(instructorId)) return 0
    const user   = await UserModel.findById(instructorId).select('email meetEmail').lean()
    const cohost = effectiveMeetEmail(user as never) ?? null
    const classes = await LiveClassModel.find({
      instructorId:     new Types.ObjectId(instructorId),
      'meetSpace.name': { $exists: true },
      status:           { $in: ['scheduled', 'live'] },
    }).select('meetSpace').lean()

    let changed = 0
    for (const c of classes) {
      const space = (c as { meetSpace?: MeetSpaceRecord }).meetSpace
      if (!space || (space.cohost ?? null) === cohost) continue
      await this.#applyMeetSync(String(c._id), space, { cohost })
      changed++
    }
    return changed
  }

  /* ── Backup link ───────────────────────────────────────
     The instructor cannot get into the room this class has — the in-app room
     will not open, or the Meet will not let them in — and the class is about
     to start or already running. An admin swaps in another room on the spot:
     a fresh Google Meet made here (the instructor co-host, exactly as when a
     Meet class is created), or a link they paste (their own Meet, a Zoom).

     The class becomes a link class carrying the new link, and that one write
     is what reaches everybody, because every way in reads the class at the
     moment of use: a student's Join asks the server for the link at the click
     (resolveMeetJoin) and gets this one; the in-app watch page re-reads the
     class and, now that it is a link class, offers that Join instead of the
     room; the admin panel's Join and every reminder still to come carry it.
     A link already mailed before the swap is not recalled — the Join button
     is the way in, and the caller tells the booked students so in-app.

     The in-app room's own fields (provider, cltRoomName …) are left as they
     were, so its history and webhooks still line up: `type` alone decides
     how a student gets in, and every screen reads `type` first. */
  async backupLinkInfo(id: string): Promise<BackupLinkInfo> {
    const was = await this.#loadForBackup(id)
    const instructor = was.instructorId
      ? await UserModel.findById(was.instructorId).select('name email meetEmail').lean<{ name?: string; email?: string; meetEmail?: string | null }>()
      : null
    const blocker = backupBlocker(was)
    const workspace = process.env['GOOGLE_WORKSPACE_DOMAIN'] ?? 'deltagroups.ae'
    return {
      current: {
        type:       was.type ?? 'external',
        ...(was.provider ? { provider: was.provider } : {}),
        ...(was.type !== 'internal' && was.meetingUrl ? { meetingUrl: was.meetingUrl } : {}),
      },
      instructor: instructor ? {
        name:      instructor.name ?? instructor.email ?? 'Instructor',
        email:     instructor.email ?? null,
        meetEmail: effectiveMeetEmail(instructor) ?? null,
        via:       instructor.meetEmail ? 'meet-email' : instructor.email ? 'login-email' : null,
        /* createGoogleMeetLink's own rule: a Workspace instructor owns the
           meeting on their own calendar instead of being made co-host. */
        organizer: !!instructor.email?.toLowerCase().endsWith(`@${workspace}`),
      } : null,
      ...(was.backupLink ? { backupLink: was.backupLink } : {}),
      canSwitch: !blocker,
      ...(blocker ? { reason: blocker.message } : {}),
    }
  }

  async switchToBackupLink(
    id: string,
    input: { mode: 'generate' | 'paste'; url?: string; actorId: string },
    /* Seams for the suite: Google is not reachable from a test run. */
    deps: { makeMeet?: typeof createGoogleMeetLink; withdraw?: (space: MeetSpaceRecord) => Promise<unknown> } = {},
  ): Promise<BackupLinkResult> {
    if (backupInFlight.has(id)) {
      throw new LiveClassError('BACKUP_IN_PROGRESS', 'A backup link is already being made for this class — give it a moment.', 409)
    }
    backupInFlight.add(id)
    let made: CreatedMeet | undefined
    try {
      const was = await this.#loadForBackup(id)
      const blocker = backupBlocker(was)
      if (blocker) throw blocker
      const instructor = was.instructorId
        ? await UserModel.findById(was.instructorId).select('name email meetEmail').lean<{ name?: string; email?: string; meetEmail?: string | null }>()
        : null

      let url: string
      let code: string | undefined
      if (input.mode === 'generate') {
        try {
          made = await (deps.makeMeet ?? createGoogleMeetLink)({
            title:               was.title,
            startISO:            new Date(was.scheduledStart).toISOString(),
            durationMins:        was.durationMins,
            instructorEmail:     instructor?.email ?? undefined,
            instructorMeetEmail: effectiveMeetEmail(instructor),
            /* The staff account co-hosts the backup room too, as it does every
               class room — somebody must be able to admit people even if the
               instructor is still locked out. */
            staffCohosts:        staffMeetCohosts(),
            joinAsViewer:        meetJoinAsViewer(),
          })
        } catch (err) {
          logger.error({ err, classId: id }, 'backup link: Google Meet creation failed')
          throw new LiveClassError('MEET_LINK_UNAVAILABLE',
            'Google did not make a new Meet link just now. Try again in a moment, or paste a link instead.', 503)
        }
        url  = made.meetingUrl
        code = made.meetingCode || undefined
      } else {
        const pasted = pastedMeetingLink(input.url ?? '')
        if (pasted.url === was.meetingUrl && was.type !== 'internal') {
          throw new LiveClassError('SAME_LINK', 'That is already this class\'s link.', 400)
        }
        url  = pasted.url
        code = pasted.code
      }

      const space = made?.meetSpace
      const backupLink = {
        mode:         input.mode === 'generate' ? 'generated' as const : 'pasted' as const,
        at:           new Date(),
        by:           new Types.ObjectId(input.actorId),
        /* What the class was before the FIRST swap, so a second swap still
           says "was the in-app room". */
        previousType: was.backupLink?.previousType ?? was.type ?? 'external',
      }
      const $unset: Record<string, ''> = {}
      if (!code)  $unset['googleMeetCode'] = ''
      if (!space) $unset['meetSpace'] = ''
      /* Near class time the instructor joins through the link they were sent,
         which nothing records — so the automatic "mentor didn't join" alert
         would fire for a class the admin is already rescuing. */
      const nearClassTime = Date.now() >= new Date(was.scheduledStart).getTime() - 15 * 60_000
      /* Written only if the class is still as it was read: still on, and its
         room unchanged. A second switch (another admin, another server) or an
         edit of the link in between makes this one stand down instead of
         silently overwriting it — and the Meet just made is withdrawn below. */
      const live = await LiveClassModel.findOneAndUpdate(
        {
          _id: id,
          status: { $nin: ['cancelled', 'ended'] },
          type: was.type ?? { $in: [null, 'external'] },
          meetingUrl: was.meetingUrl ? was.meetingUrl : { $in: [null, ''] },
          'backupLink.at': was.backupLink?.at ?? null,
        },
        {
          $set: {
            type: 'external', meetingUrl: url, backupLink,
            ...(code ? { googleMeetCode: code } : {}), ...(space ? { meetSpace: space } : {}),
            ...(nearClassTime ? { mentorNoShowAlertSent: true } : {}),
          },
          ...(Object.keys($unset).length ? { $unset } : {}),
        },
        { new: true },
      )
      if (!live) {
        const now = await LiveClassModel.findById(id).select('status').lean<{ status?: string }>()
        throw now?.status === 'cancelled' || now?.status === 'ended'
          ? new LiveClassError('CLASS_OVER', 'This class was cancelled or ended a moment ago.', 409)
          : new LiveClassError('CLASS_CHANGED', 'Someone changed this class\'s link at the same moment — check it and try again.', 409)
      }
      made = undefined   // kept — nothing to withdraw on the way out

      /* The old co-hosted Meet's invite now points the instructor at the room
         that failed them: withdraw it (Google tells them). The new Meet sent
         its own invite when it was made. */
      if (was.meetSpace) {
        void (deps.withdraw ?? (s => syncMeetSpace(s, { cancelled: true })))(was.meetSpace)
          .catch(err => logger.warn({ err, classId: id }, 'backup link: old Meet invite not withdrawn'))
      }
      logger.info({ classId: id, mode: backupLink.mode, previousType: was.type, by: input.actorId }, 'backup link switched in')

      return {
        live, url, mode: backupLink.mode, previousType: was.type ?? 'external',
        ...(space?.cohost ? { cohost: space.cohost } : {}),
        instructor: instructor?.email ? { email: instructor.email, name: instructor.name ?? 'Instructor' } : null,
      }
    } finally {
      backupInFlight.delete(id)
      /* A Meet made for a class that could not take it: withdraw its invite. */
      if (made?.meetSpace) {
        void (deps.withdraw ?? (s => syncMeetSpace(s, { cancelled: true })))(made.meetSpace)
          .catch(err => logger.warn({ err, classId: id }, 'backup link: unused Meet invite not withdrawn'))
      }
    }
  }

  async #loadForBackup(id: string): Promise<BackupSubject> {
    if (!Types.ObjectId.isValid(id)) throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    const was = await LiveClassModel.findById(id)
      .select('title type provider isOnline status scheduledStart durationMins meetingUrl googleMeetCode meetSpace instructorId organizationId backupLink')
      .lean<BackupSubject>()
    if (!was) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)
    return was
  }

  /* Polls Google Meet API for the recording of an external class.
     Retries every 3 minutes for up to 30 minutes after the class ends. */
  async #pollForMeetRecording(classId: string, meetingCode: string): Promise<void> {
    const INTERVAL_MS  = 3 * 60 * 1000   // 3 minutes between attempts
    const MAX_ATTEMPTS = 10              // up to 30 minutes total

    // Give Meet a few minutes to process the recording before first poll
    await new Promise(r => setTimeout(r, INTERVAL_MS))

    /* Read as the room's owner, the class's own conference only (googleMeet.service.ts). */
    const cls = await LiveClassModel.findById(classId)
      .select('googleMeetCode meetSpace scheduledStart durationMins instructorId')
      .populate('instructorId', 'email').lean<{
        googleMeetCode?: string; meetSpace?: MeetSpaceRecord | null; scheduledStart?: Date; durationMins?: number
        instructorId?: { email?: string } | null
      }>()
    const subject = {
      meetSpace:       cls?.meetSpace ?? null,
      googleMeetCode:  cls?.googleMeetCode ?? meetingCode,
      instructorEmail: cls?.instructorId?.email ?? null,
      scheduledStart:  cls?.scheduledStart ?? null,
      durationMins:    cls?.durationMins ?? null,
    }

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        const url = await fetchMeetRecordingUrl(subject)
        if (url) {
          await LiveClassModel.findByIdAndUpdate(classId, { recordingUrl: url })
          logger.info({ classId, meetingCode, url }, 'meet-recording: auto-saved recording URL')
          return
        }
      } catch (err) {
        logger.warn({ err, classId, attempt }, 'meet-recording: poll error')
      }

      logger.debug({ classId, meetingCode, attempt }, 'meet-recording: recording not ready yet')
      await new Promise(r => setTimeout(r, INTERVAL_MS))
    }

    logger.warn({ classId, meetingCode }, 'meet-recording: no recording found after 30 minutes')
  }

  /* ── Delete ──────────────────────────────────────── */
  async delete(id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) {
      throw new LiveClassError('INVALID_ID', 'Invalid id', 400)
    }
    const live = await this.liveRepo.findByIdPopulated(id)
    if (!live) throw new LiveClassError('LIVE_CLASS_NOT_FOUND', 'Live class not found', 404)

    /* Cleanup Mux stream if internal */
    if (live.type === 'internal' && live.muxLiveStreamId) {
      await muxSvc.deleteLiveStream(live.muxLiveStreamId)
    }

    /* The class is gone: lock its Meet room and end any call in it (see #setMeetRoomClosed). */
    const room = live as unknown as { status?: string; meetSpace?: MeetSpaceRecord; googleMeetCode?: string; instructorId?: unknown }
    if (room.status !== 'cancelled' && room.status !== 'ended' && (room.meetSpace || room.googleMeetCode)) {
      void this.#setMeetRoomClosed(id, room, true)
    }

    /* Withdraw the co-host's calendar invite — the class is gone. */
    const space = (live as { meetSpace?: MeetSpaceRecord }).meetSpace
    if (space?.calendarEventId) {
      void syncMeetSpace(space, { cancelled: true })
        .catch(err => logger.warn({ err, classId: id }, 'meet calendar cleanup on delete failed'))
    }

    await this.liveRepo.hardDelete(id)

    /* Hybrid class: with its twin gone the survivor is an ordinary class —
       otherwise it keeps a Hybrid chip promising a partner that no longer
       exists. Only when exactly one is left. */
    const pairId = (live as { hybridPairId?: unknown }).hybridPairId
    if (pairId) {
      const { LiveClassModel } = await import('@/models/schema.ts')
      const rest = await LiveClassModel.find({ hybridPairId: pairId }).select('_id').lean()
      if (rest.length === 1) await LiveClassModel.updateOne({ _id: rest[0]!._id }, { $unset: { hybridPairId: 1 } })
    }

    /* Its HRMS pod, if it held one, is let go (services/classPod.service.ts). */
    void releaseClassPod(id)
  }

  /* ── Helpers ─────────────────────────────────────── */

  /* Which students has this new session actually become available to?

     Returns the set of user ids whose OWN progress puts them at the module
     this session belongs to — "last completed module is the one immediately
     prior", per the Class-Update Notification spec.

     Everyone else still gets the in-app notification; they simply do not get
     an email about a module they have not reached. That is the whole point:
     email volume should track each student's progress, not the admin's
     data-entry order.

     Positions are compared by INDEX in the ordered module list, not by the
     raw `order` value, because those are author-assigned and need not be
     contiguous — a course numbered 10/20/30 would otherwise never match.

     Three queries regardless of roster size: the lessons, the completions,
     and the modules. Doing it per-student would be a query per person on
     every class creation. */
  async #studentsAtModule(
    courseId: unknown,
    sectionId: unknown,
    userIds: string[],
  ): Promise<Set<string>> {
    const reached = new Set<string>()
    if (!sectionId || userIds.length === 0) return reached

    const { SectionModel, LessonModel, LessonProgressModel } = await import('@/models/schema.ts')

    const sections = await SectionModel.find({ courseId }).sort({ order: 1 }).select('_id').lean() as any[]
    const targetIdx = sections.findIndex(x => String(x._id) === String(sectionId))
    /* The session hangs off a module that is not in this course's list — a
       re-parented session, or stale data. Relevance cannot be established, so
       nobody is emailed and everybody still sees it in-app. */
    if (targetIdx === -1) return reached

    const lessons = await LessonModel.find({ courseId }).select('_id sectionId').lean() as any[]
    /* A module with no lessons cannot be "completed", so it can never be the
       prior module. Tracked explicitly rather than treated as complete — the
       opposite would mail the whole roster the moment somebody adds an empty
       module. */
    const lessonsBySection = new Map<string, string[]>()
    for (const l of lessons) {
      const k = String(l.sectionId)
      lessonsBySection.set(k, [...(lessonsBySection.get(k) ?? []), String(l._id)])
    }

    const done = await LessonProgressModel.find({
      courseId,
      userId:      { $in: userIds },
      completedAt: { $ne: null },
    }).select('userId lessonId').lean() as any[]

    const doneByUser = new Map<string, Set<string>>()
    for (const d of done) {
      const k = String(d.userId)
      if (!doneByUser.has(k)) doneByUser.set(k, new Set())
      doneByUser.get(k)!.add(String(d.lessonId))
    }

    for (const uid of userIds) {
      const mine = doneByUser.get(uid) ?? new Set<string>()

      /* The furthest module this student has finished, as an index. -1 means
         they have completed none — a brand-new student, who sits immediately
         BEFORE the first module and so is exactly the audience for a session
         in it. Reading "no completions" as "no match" would silence the one
         announcement a new joiner most wants. */
      let lastCompletedIdx = -1
      for (let i = 0; i < sections.length; i++) {
        const ls = lessonsBySection.get(String(sections[i]!._id)) ?? []
        if (ls.length > 0 && ls.every(id => mine.has(id))) lastCompletedIdx = i
      }

      if (targetIdx === lastCompletedIdx + 1) reached.add(uid)
    }

    return reached
  }

  async #notifyEnrolledStudents(live: ILiveClass, courseTitle: string, courseSlug: string): Promise<void> {
    /* FAN OUT PER DOOR. A shared class has a cohort in each academy it serves,
       and each of them is enrolled in a DIFFERENT course. Querying only
       live.courseId tells the host's students and leaves the guest academy's
       cohort to discover the class by accident.

       Relevance is judged per door too, further down: a guest student's
       progress is measured through THEIR course's modules, because that is the
       only course whose section ids their progress rows refer to.

       The per-door cap is deliberate. It was one flat limit of 200; two
       cohorts sharing one limit would silently starve whichever academy the
       query happened to reach second. Each door now gets its own 200, and a
       door that hits it says so rather than truncating in silence. */
    const doors = doorsFor(live as never)

    const perDoor: Array<{ door: typeof doors[number]; rows: any[] }> = []
    for (const door of doors) {
      if (!door.courseId) continue
      const rows = await EnrollmentModel
        .find({ courseId: door.courseId, status: { $ne: 'dropped' } })
        .limit(200)
        .populate('userId', '_id email name isActive enrollmentApplication.phone')
        .exec()
      if (rows.length === 200) {
        logger.warn(
          { liveClassId: String((live as any).id ?? (live as any)._id), academy: door.organizationId },
          'live-class notification: cohort hit the 200 cap — some students were not reached',
        )
      }
      perDoor.push({ door, rows })
    }

    const enrolledStudents = perDoor.flatMap(p => p.rows)

    const courseUrl = `${env.CLIENT_URL}/courses/${courseSlug}`

    const { NotificationService } = await import('@/services/notification.service.ts')
    const notifications = new NotificationService()

    /* THE TIME IS RENDERED PER DOOR, not once for everybody.

       This was a single hoisted toLocaleString with no timeZone and no tag, so
       it took the process zone — Asia/Dubai, pinned in config/timezone.ts —
       and every recipient got it. On a shared class the guest academy's cohort
       is in a different one, and the string travels further than it looks: the
       digest stores this body and mails it verbatim, so nothing downstream can
       correct it afterwards.

       perDoor already carries the door beside its rows, and a student reached
       through a door is by definition of that door's academy, so the zone is
       right there — no wider projection needed. */
    await ensureOrgSlugs()

    /* Who is this session actually FOR?

       Every enrolled student keeps their in-app notification — the spec's
       "always logged, not always emailed" — but the email now goes only to
       the students whose own progress has brought them to this module.

       A session with no module cannot be judged for relevance at all. Those
       fall back to in-app only rather than to the old roster-wide mail: not
       being able to tell who needs it is not a reason to mail everybody, and
       the warning below makes the case visible instead of silent. */
    const candidateIds = enrolledStudents
      .map(e => (e.userId as any)?._id)
      .filter(Boolean)
      .map((id: any) => String(id))

    let reached = new Set<string>()
    const anyGated = doors.some(d => d.sectionId)
    if (anyGated) {
      /* Per door, and this is the same namespace argument the entitlement
         resolver rests on: a student's progress rows carry section ids of the
         course THEY are enrolled in, so measuring a guest student against the
         host's module list can only ever answer "not reached". */
      for (const { door, rows } of perDoor) {
        if (!door.sectionId || !door.courseId) continue
        const ids = rows.map(e => (e.userId as any)?._id).filter(Boolean).map((id: any) => String(id))
        const hit = await this.#studentsAtModule(door.courseId, door.sectionId, ids)
        for (const id of hit) reached.add(id)
      }
      logger.info(
        { liveClassId: String((live as any).id ?? (live as any)._id),
          doors: doors.length, enrolled: candidateIds.length, emailed: reached.size },
        'new live class: progress-gated notification',
      )
    } else {
      logger.warn(
        { liveClassId: String((live as any).id ?? (live as any)._id) },
        'new live class has no module — in-app only, nobody emailed',
      )
    }

    /* THE COURSE NAME IS PER DOOR TOO, for the same reason the clock is.

       `courseTitle` is the HOST's. Everything else in this method had already
       been made door-aware — the enrolment query, the module-relevance test,
       the per-cohort cap, the time zone — and the one string the student
       actually reads had not: a guest academy's cohort was told "New session in
       Dubai Forex", naming a course they are not enrolled on and cannot open,
       while their own course is what the cohort's door names. The digest stores
       this body and mails it verbatim, so nothing downstream can correct it.

       One query for every guest door, not one per recipient. */
    const titleByDoor = new Map<string, string>()
    {
      const guestCourseIds = doors
        .filter(d => !d.isHost && d.courseId && Types.ObjectId.isValid(d.courseId))
        .map(d => new Types.ObjectId(d.courseId as string))
      if (guestCourseIds.length) {
        const { CourseModel: CM } = await import('@/models/schema.ts')
        const rows = await CM.find({ _id: { $in: guestCourseIds } }).select('title').lean() as any[]
        for (const r of rows) titleByDoor.set(String(r._id), String(r.title ?? ''))
      }
    }

    for (const { door, rows } of perDoor) {
     const whenLabel = academyClock(live.scheduledStart, orgSlugFor(door.organizationId)).full
     /* The host door keeps the title the method already resolved; a guest door
        uses its own, falling back to the host's only if the course vanished. */
     const doorCourseTitle = door.isHost
       ? courseTitle
       : (titleByDoor.get(String(door.courseId ?? '')) || courseTitle)
     for (const e of rows) {
      const u = e.userId as unknown as {
        _id: { toString: () => string }
        email: string
        name: string
        isActive: boolean
      }
      if (!u?.email || u.isActive === false) continue

      try {
        await notifications.create(u._id.toString(), {
          kind:  'live-class-scheduled',
          title: `Live class scheduled in ${doorCourseTitle}`,
          body:  `"${live.title}" — ${whenLabel}`,
          link:  `/live-classes/${live.id}/watch`,
        })
      } catch (err) {
        logger.warn({ err, userId: u._id.toString() }, 'live-class in-app notification failed')
      }

      /* WhatsApp (new_class_scheduled_v1) to every enrolled student with a
         phone whose module is open to them — not blocked on their enrolment —
         and only for a class still ahead. Its button is their own sign-in link
         to the schedule, where they book. Best-effort, like the rest. */
      const phone = (u as { enrollmentApplication?: { phone?: string } }).enrollmentApplication?.phone
      const blocked = (e.blockedLessons ?? []).map(String).includes(String(door.sectionId ?? ''))
      if (phone && !blocked && new Date(live.scheduledStart).getTime() > Date.now()) {
        try {
          const { mintSigninCode } = await import('@/services/signinLink.service.ts')
          const { sendNewClassScheduledWhatsApp } = await import('@/services/whatsapp.service.ts')
          const clock = academyClock(live.scheduledStart, orgSlugFor(door.organizationId))
          const day = new Date(live.scheduledStart).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: clock.zone })
            .replace(/^(\w{3}) /, '$1, ')
          const code = await mintSigninCode(u._id.toString(), '/class-bookings')
          await sendNewClassScheduledWhatsApp(phone, u.name, doorCourseTitle, live.title, day, clock.time, code)
        } catch (err) {
          logger.warn({ err, userId: u._id.toString() }, 'new-class WhatsApp failed')
        }
      }

      /* The gate. A student who has not reached this module has the
         notification waiting for them in the app and nothing in their inbox. */
      if (!reached.has(u._id.toString())) continue

      /* Standard tier: QUEUED, not sent.

         A new session is worth telling the student about, but it is not worth
         interrupting them for — so it joins their daily digest instead of
         becoming its own email. An admin entering next term's timetable in
         one sitting now produces one line each in one mail, rather than a
         mail per session.

         Critical-tier changes to a session they have BOOKED (cancelled,
         rescheduled, mentor changed) never come through here; those still
         send immediately from notifyBookedStudents. */
      try {
        await queueDigestItem({
          userId: u._id.toString(),
          kind:   'new-session',
          title:  `New session in ${doorCourseTitle}`,
          body:   `"${live.title}" — ${whenLabel}`,
          link:   `/live-classes/${live.id}/watch`,
        })
      } catch (err) {
        logger.warn({ err, email: u.email }, 'live-class digest queue failed')
      }
     }
    }
  }
}
