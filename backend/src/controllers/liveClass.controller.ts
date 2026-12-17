import type { Request, Response, NextFunction } from 'express'
import { Types } from 'mongoose'
import { instructorOwnsSession, callerOrgForRead, classServesOrg } from '@/utils/tenancy.ts'
import { assertInstructorInDepartment, isDepartmentScoped, mayAccessLiveClass } from '@/utils/departmentScope.ts'
import { ensureOrgSlugs, orgSlugFor } from '@/utils/orgSlugs.ts'
import { academyClock } from '@/utils/academyClock.ts'
import { doorsFor, entitlementFrom, loadEnrolmentIndex, type Door, type ClassDoors } from '@/services/classEntitlement.service.ts'
import { logger } from '@/utils/logger.ts'
import { LiveClassService, LiveClassError } from '@/services/liveClass.service.ts'
import { SectionService } from '@/services/section.service.ts'
import { verifyWebhookSignature } from '@/services/mux.service.ts'
import { createGoogleMeetLink, effectiveMeetEmail, staffMeetCohosts, meetJoinAsViewer, syncMeetSpace, type MeetSpaceRecord } from '@/services/googleMeet.service.ts'
import { sendSuccess } from '@/utils/response.ts'
import { sendInstructorClassScheduled } from '@/services/email.service.ts'
import { wantsStaffEmail } from '@/utils/emailPrefs.ts'
import { bookingClosesAt } from '@/utils/liveStatus.ts'
import { parkCriticalMail, flushCriticalMail, isUrgent } from '@/jobs/criticalmail.job.ts'
import type { CriticalKind } from '@/jobs/criticalmail.job.ts'
import { SCHEDULE_LINK, liveClassWatchUrl } from '@/utils/clientLinks.ts'
import { publicJoinByCodeUrl } from '@/services/clt.service.ts'
import { enrolledProgramsOf } from '@/utils/enrolledPrograms.ts'
import { registrationOutstanding } from '@/utils/registrationGate.ts'

function isPopulated(v: unknown): v is Record<string, unknown> & { id: string } {
  return !!v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string'
}

/* ─────────────────────────────────────────────────────
   WHAT A STUDENT IS TOLD ABOUT A SHARED CLASS IS THEIR OWN DOOR'S TRUTH

   Two things on a student payload used to be the ROOM's, and a room serving
   two academies is not one truth. Both are derived here, from the door the
   caller was actually admitted through, and both are sent as ONE resolved
   value — never as the underlying pools, which stay staff-only for the reasons
   STAFF_ONLY_FIELDS in routes/liveClasses.routes.ts sets out.
───────────────────────────────────────────────────── */

/* HOW MANY SEATS THIS CALLER COULD TAKE, counted the way reserveSeat takes one.

   The mirror image of the reservation in services/seatPool.service.ts: a
   student draws from their OWN academy's floor first and from the shared
   overflow after it, and never from anybody else's floor. So the number they
   may be shown is their floor's remainder plus the overflow.

   `sessionCapacity - bookedCount` is the room, and it was the only seat
   arithmetic a student ever received. On a shared class it is a promise the
   booking route then breaks: with the guest floor spent and the overflow at
   zero, a Bangalore student was shown the fifteen seats DUBAI still held, and
   every click answered 400 SESSION_FULL while the card went on reading
   "15 left". Overflow zero is the default, not a corner case.

   READ-ONLY, deliberately — it moves no counter, so the seat-write rule is
   untouched. Its natural home is beside the reservation it mirrors, and it
   should move there; if the two ever disagree, the reservation is right.

   undefined means NO ALLOCATION IN FORCE — `hostSeatsLeft` unset, which is
   every class that predates cross-academy sharing. There the room really is
   the whole truth, the field is absent, and those rows serialise exactly as
   they did. */
export function seatsLeftForDoor(
  live: {
    organizationId?:    unknown
    hostSeatsLeft?:     unknown
    overflowSeatsLeft?: unknown
    guestCohorts?:      Array<{ organizationId?: unknown; seatsLeft?: number }>
  },
  doorOrgId: string | null,
): number | undefined {
  if (typeof live.hostSeatsLeft !== 'number') return undefined
  const overflow = typeof live.overflowSeatsLeft === 'number' ? live.overflowSeatsLeft : 0

  /* The same falsy semantics reserveSeat uses: a caller with no academy, or a
     class with none, is the host. Tenancy rules 2 and 3b. */
  const own    = live.organizationId
  const isHost = !doorOrgId || (own != null && String(own) === String(doorOrgId))
  if (isHost) return live.hostSeatsLeft + overflow

  const cohort = (live.guestCohorts ?? []).find(c => String(c.organizationId) === String(doorOrgId))
  return (cohort?.seatsLeft ?? 0) + overflow
}

/** A door carrying the labels its own academy's catalogue gives it. */
export interface LabelledDoor extends Door {
  courseTitle?:  string
  /* THE SLUG OF *YOUR* COURSE, which is how a course page is addressed.
     The student lists render an "Enroll" call to action on a class the caller
     has not bought yet, linking to `course.slug` — the HOST academy's course.
     A guest student clicking it was sent to another academy's product page,
     which is the one link on the row that has to be right. Nothing else can
     rebuild it: the door names the course by id only. */
  courseSlug?:   string
  program?:      string
  /* The guest COURSE's own blurb and level. Same rule as the module's:
     the host's `course` on the DTO carries both already, but they
     describe a course this student is not enrolled in. */
  courseDescription?: string
  courseLevel?:       string
  sectionTitle?: string
  /* The guest module's OWN place in the guest course and its OWN blurb.
     The host's `section` on the DTO carries both already, but they belong
     to the host's module in the host's course — ordering a guest's module
     list by them would be comparing a value from one door against another,
     which is the one thing the door model does not permit. */
  sectionOrder?:       number
  /* The guest module's number in the guest course — see moduleNumbers. */
  sectionNumber?:      number
  sectionDescription?: string
}

/* ── "Module 04": a module's place among ALL of its course's modules ──────
   The student pages numbered a module by where it fell among the modules that
   happened to have upcoming classes, so "MBT 4" read "Module 02" whenever MBT 1
   and MBT 3 had nothing scheduled — the number moved with the timetable.
   `order` cannot be printed as it stands either: it starts at 0 in most courses
   and at 1 in a few, and deleting a module leaves a gap. The rank among every
   module of the course, by `order`, is the number a person means.

   One query for the ids' courses and one for those courses' modules, whatever
   the number of rows. Ids that are not modules are simply absent. */
export async function moduleNumbers(sectionIds: Iterable<string>): Promise<Map<string, number>> {
  const ids = [...new Set(sectionIds)].filter(id => Types.ObjectId.isValid(id))
  const numbers = new Map<string, number>()
  if (ids.length === 0) return numbers
  const { SectionModel } = await import('@/models/schema.ts')
  const courseIds = await SectionModel.distinct('courseId', { _id: { $in: ids.map(id => new Types.ObjectId(id)) } })
  const all = await SectionModel.find({ courseId: { $in: courseIds } })
    .select('_id courseId').sort({ courseId: 1, order: 1, createdAt: 1, _id: 1 }).lean()
  const seen = new Map<string, number>()
  for (const s of all as Array<{ _id: unknown; courseId: unknown }>) {
    const n = (seen.get(String(s.courseId)) ?? 0) + 1
    seen.set(String(s.courseId), n)
    numbers.set(String(s._id), n)
  }
  return numbers
}

/* The caller's own course and module titles, in ONE pair of queries per
   request rather than two per row. A guest door names another academy's course
   and module by id only, and the two student lists have to render their names.
   Nothing is asked at all when no row admitted the caller through a guest door
   — which is every request until a class is actually shared. */
export async function labelGuestDoors(
  doors: ReadonlyArray<Door | undefined>,
): Promise<(door: Door | undefined) => LabelledDoor | undefined> {
  const courseIds  = new Set<string>()
  const sectionIds = new Set<string>()
  for (const d of doors) {
    if (!d || d.isHost) continue
    if (d.courseId  && Types.ObjectId.isValid(d.courseId))  courseIds.add(d.courseId)
    if (d.sectionId && Types.ObjectId.isValid(d.sectionId)) sectionIds.add(d.sectionId)
  }

  const courses  = new Map<string, { title?: string; slug?: string; program?: string; description?: string; level?: string }>()
  const sections = new Map<string, { title?: string; order?: number; description?: string }>()
  let numbers    = new Map<string, number>()

  if (courseIds.size > 0 || sectionIds.size > 0) {
    const { CourseModel, SectionModel } = await import('@/models/schema.ts')
    const [courseRows, sectionRows, numbered] = await Promise.all([
      courseIds.size > 0
        ? CourseModel.find({ _id: { $in: [...courseIds].map(id => new Types.ObjectId(id)) } })
            .select('title slug program description level').lean()
        : Promise.resolve([] as any[]),
      sectionIds.size > 0
        ? SectionModel.find({ _id: { $in: [...sectionIds].map(id => new Types.ObjectId(id)) } })
            .select('title order description').lean()
        : Promise.resolve([] as any[]),
      moduleNumbers(sectionIds),
    ])
    numbers = numbered
    for (const c of courseRows as any[]) courses.set(String(c._id), { title: c.title, slug: c.slug, program: c.program, description: c.description, level: c.level })
    for (const s of sectionRows as any[]) sections.set(String(s._id), { title: s.title, order: s.order, description: s.description })
  }

  return (door: Door | undefined): LabelledDoor | undefined => {
    /* A host door needs no labels: `course` and `section` on the DTO already
       ARE its labels. It is returned untouched so the seat derivation above
       still receives the academy it resolved. */
    if (!door || door.isHost) return door
    const course  = door.courseId  ? courses.get(door.courseId)   : undefined
    const section = door.sectionId ? sections.get(door.sectionId) : undefined
    return {
      ...door,
      ...(course?.title   ? { courseTitle:  course.title }   : {}),
      ...(course?.slug    ? { courseSlug:   course.slug }    : {}),
      ...(course?.program ? { program:      course.program } : {}),
      ...(course?.description ? { courseDescription: course.description } : {}),
      ...(course?.level       ? { courseLevel:       course.level }       : {}),
      ...(section?.title   ? { sectionTitle:       section.title }       : {}),
      ...(section?.order !== undefined ? { sectionOrder: section.order } : {}),
      ...(door.sectionId && numbers.has(door.sectionId) ? { sectionNumber: numbers.get(door.sectionId) } : {}),
      ...(section?.description ? { sectionDescription: section.description } : {}),
    }
  }
}

/* The caller's own door, as a student payload carries it — see the comment on
   `yourCohort` in toDTO. Shared so the schedule route, which builds its rows
   from the raw document rather than through toDTO, cannot describe the same
   door differently. */
export function yourCohortFrom(door: LabelledDoor | undefined): {
  courseId?:     string
  courseTitle?:  string
  courseSlug?:   string
  program?:      string
  courseDescription?: string
  courseLevel?:       string
  sectionId?:    string
  sectionTitle?: string
  sectionOrder?:       number
  sectionNumber?:      number
  sectionDescription?: string
} | undefined {
  if (!door || door.isHost) return undefined
  return {
    courseId:     door.courseId  ?? undefined,
    courseTitle:  door.courseTitle,
    courseSlug:   door.courseSlug,
    program:      door.program,
    courseDescription: door.courseDescription,
    courseLevel:       door.courseLevel,
    sectionId:    door.sectionId ?? undefined,
    sectionTitle: door.sectionTitle,
    sectionOrder:       door.sectionOrder,
    sectionNumber:      door.sectionNumber,
    sectionDescription: door.sectionDescription,
  }
}

/* `entitled` gates every field that hands the caller the session itself.
   Mux playback ids are minted with a public playback policy, so the
   image.mux.com thumbnail — which embeds that id — is as good as the stream
   URL and is gated alongside it. Defaults to true: admin/instructor callers
   see everything. `mentorNotes` is deliberately never emitted — it is private
   post-session staff commentary.

   `door` is the door the CALLER was admitted through, labelled — the two
   student handlers resolve it and pass it, admin callers pass nothing. Absent
   means "not known", and the two caller-relative fields below are then omitted
   entirely rather than guessed, so the consumer falls back to what it did
   before. */
function toDTO(doc: any, entitled = true, staff = true, door?: LabelledDoor | undefined) {
  const j              = doc.toJSON ? doc.toJSON() : doc
  const courseRef      = j.courseId
  const instructorRef  = j.instructorId
  const sectionRef     = j.sectionId
  const isInternal     = j.type === 'internal'

  return {
    id:             j.id,
    courseId:       isPopulated(courseRef)     ? courseRef.id     : String(courseRef),
    course:         isPopulated(courseRef)     ? courseRef        : undefined,
    instructorId:   isPopulated(instructorRef) ? instructorRef.id : String(instructorRef),
    instructor:     isPopulated(instructorRef) ? instructorRef    : undefined,
    title:          j.title,
    description:    j.description,
    scheduledStart: j.scheduledStart,
    durationMins:   j.durationMins,

    /* Type + status */
    type:           j.type   ?? 'external',
    /* WHICH in-app engine. Absent from this DTO meant the admin studio could
       not tell a LiveKit class from a Mux one and fell through to the Mux
       broadcaster — an interactive class showed an OBS stream key and
       "No Mux stream ID found". Older rows have no value and are Mux. */
    provider:       j.provider ?? 'mux',
    status:         j.status ?? 'scheduled',

    /* External-only */
    meetingUrl:     !isInternal && entitled ? j.meetingUrl : undefined,

    /* STAFF ONLY — the one link to copy or share for this class. An external
       class's own meetingUrl when it has one, else the class's landing page
       (internal, offline, or external before a link is set) — never a raw
       CLT/LiveKit room, which has no stable, reusable URL: only a one-time,
       per-viewer handoff code. Handing this out is not a bypass — every
       visitor still clears the same booking/enrolment/module/window gate the
       in-app "Join" button does. */
    shareUrl:       staff ? (j.meetingUrl || liveClassWatchUrl(j.id ?? String(doc._id))) : undefined,

    /* STAFF ONLY — the class was switched to a backup link because the
       instructor could not get into its room (LiveClassService
       .switchToBackupLink): how, when, and what it was before. */
    backupLink:     staff && j.backupLink
                      ? { mode: j.backupLink.mode, at: j.backupLink.at, previousType: j.backupLink.previousType }
                      : undefined,

    /* STAFF + INTERNAL ONLY — CLT's own no-login "join by code" link, for
       people who were never going to have an LMS account: an admissions
       prospect, a guest sitting in before they enrol. Deliberately NOT the
       default share link above — it skips every LMS entitlement check, and
       the host's own lobby admission is the only gate left. Present once the
       room has been provisioned (best-effort at class creation) and CLT's
       public URL is configured; absent otherwise, same as every other
       best-effort CLT field on this DTO. */
    admissionJoinUrl: staff && isInternal && j.cltCourseCode
      ? publicJoinByCodeUrl(j.cltCourseCode)
      : undefined,

    /* Internal-only (public fields — no muxStreamKey) */
    muxPlaybackId:  isInternal && entitled ? j.muxPlaybackId : undefined,
    playbackUrl:    isInternal && entitled && j.muxPlaybackId
                      ? `https://stream.mux.com/${j.muxPlaybackId}.m3u8`
                      : undefined,
    thumbnailUrl:   isInternal && entitled && j.muxPlaybackId
                      ? `https://image.mux.com/${j.muxPlaybackId}/thumbnail.jpg?time=0`
                      : undefined,
    recordingUrl:   entitled ? (j.recordingUrl ?? undefined) : undefined,
    /* LiveKit linkage — the room name is not a secret (a ticket is still
       required to enter it) and the studio shows it while live. */
    cltRoomName:    j.cltRoomName ?? undefined,
    cltRecordingId: j.cltRecordingId ?? undefined,
    recordingDurationSecs: j.recordingDurationSecs ?? undefined,
    viewerCount:    j.viewerCount   ?? 0,
    startedAt:      j.startedAt,
    endedAt:        j.endedAt,

    /* Module link */
    sectionId:       sectionRef
                       ? (isPopulated(sectionRef) ? sectionRef.id : String(sectionRef))
                       : undefined,
    section:         isPopulated(sectionRef) ? sectionRef : undefined,

    /* THE CALLER'S OWN DOOR, when it is not the host's.

       `courseId`/`course` and `sectionId`/`section` above are the HOST
       document's and stay that way — every admin surface in this file, and the
       cohort validator in services/liveClass.service.ts, mean the OWNER by
       them, and rewriting them per caller would break both. But a guest student
       reaches this class through THEIR OWN academy's course and module, and
       those two fields were the only labels they got: the card named the Dubai
       course they never bought, and then their own course and programme
       filters — which compare against those same host fields — dropped a class
       they were holding a seat in.

       Only ever the caller's own academy's course and module, so it discloses
       nothing across academies. Absent for a host caller, who is already
       labelled correctly by the two fields above. */
    yourCohort:      yourCohortFrom(door),

    sessionCapacity: j.sessionCapacity ?? 30,
    bookedCount:     j.bookedCount     ?? 0,
    /* The seats THIS caller can take, not the room's — see seatsLeftForDoor.
       Omitted when the door is unknown or no allocation is in force, and the
       consumer then falls back to capacity minus booked, which is today's
       behaviour and is right for both of those cases. */
    seatsLeftForYou: door ? seatsLeftForDoor(j, door.organizationId) : undefined,

    /* When new bookings stop being accepted — the SERVER's answer, so the UI
       never has to hold its own copy of the rule and drift from it. */
    bookingClosesAt: j.scheduledStart ? bookingClosesAt(j.scheduledStart, j.isOnline).toISOString() : undefined,

    language:       j.language ?? 'English',

    /* Offline support */
    isOnline:          j.isOnline ?? true,
    location:          j.location,
    room:              j.room,
    /* The HRMS meeting pod held for an online class (services/classPod.service.ts): which, or why none. */
    pod:               j.pod?.state ? { state: j.pod.state, roomName: j.pod.roomName, note: j.pod.state === 'booked' ? undefined : j.pod.note } : undefined,
    rescheduledReason: j.rescheduledReason,
    /* Students see why; who and when are for staff. */
    cancelReason:      j.status === 'cancelled' ? j.cancelReason : undefined,
    cancelledAt:       staff && j.status === 'cancelled' ? j.cancelledAt : undefined,
    cancelledByName:   staff && j.status === 'cancelled' ? j.cancelledByName : undefined,

    seriesId:       j.seriesId ? String(j.seriesId) : undefined,
    /* Hybrid class: the in-person class and its online twin share it (plan.md §12). */
    hybridPairId:   j.hybridPairId ? String(j.hybridPairId) : undefined,

    /* WHICH ACADEMY'S WALL CLOCK THIS CLASS IS READ IN.

       The admin panel renders every timestamp in one academy's zone, chosen
       from the VIEWER's academy. That was indistinguishable from correct while
       every class a viewer could see was their own academy's. A LENT
       instructor now sees both academies' classes in one list, so the viewer's
       zone is the wrong question: a 9:00 AM Bangalore class rendered in Dubai
       time reads as 7:30 AM to the person teaching it.

       Sending the slug rather than the id keeps the slug-to-zone map in the
       one place that already owns it, admin/src/lib/timezone.ts, instead of
       giving the backend a second opinion about what Asia/Kolkata means.

       undefined when the class carries no academy, or before the cache is
       warm. Every consumer falls back to the viewer's zone on undefined, which
       is exactly today's behaviour — so this degrades to the old rendering
       rather than to a wrong one. */
    organizationId:   j.organizationId ? String(j.organizationId) : undefined,
    organizationSlug: orgSlugFor(j.organizationId),

    /* The academies this class ALSO serves, each through its own course and
       module. Sent so the admin panel can show a "serves both" chip and so a
       guest academy's staff can see which of their courses this belongs to.
       Empty on every class that is not shared, which is all of them today. */
    /* Staff only. toDTO is shared with two student-facing endpoints, and the
       cohort array carries another academy's course and module ids — the very
       thing the cohort validator refuses to confirm even to an admin. `staff`
       defaults true because every ADMIN caller already relies on these; the
       student routes pass false. */
    guestCohorts: !staff ? undefined : Array.isArray(j.guestCohorts)
      ? j.guestCohorts.map((c: any) => ({
          organizationId:   String(c.organizationId),
          organizationSlug: orgSlugFor(c.organizationId),
          courseId:         String(c.courseId),
          sectionId:        c.sectionId ? String(c.sectionId) : undefined,
          seatFloor:        c.seatFloor,
          seatsLeft:        c.seatsLeft,
        }))
      : [],
    hostSeatsLeft:     staff ? j.hostSeatsLeft : undefined,
    overflowSeatsLeft: staff ? j.overflowSeatsLeft : undefined,

    /* Every academy this class serves, owner first. The admin panel draws its
       "serves Dubai + Bangalore" chip from this, and it is the single cheapest
       thing that stops two academies' staff mis-communicating about one
       session. Always at least one entry, so a consumer never has to special-
       case the unshared case. */
    /* Staff too. It is only slugs rather than ids, but it still says which
       OTHER academy a class serves, and no student surface asks for it. Least
       disclosure, and consistent with the two fields above. */
    servesAcademies: staff ? [
      orgSlugFor(j.organizationId),
      ...(Array.isArray(j.guestCohorts) ? j.guestCohorts.map((c: any) => orgSlugFor(c.organizationId)) : []),
    ].filter(Boolean) : undefined,

    createdAt:      j.createdAt,
    updatedAt:      j.updatedAt,
  }
}

/* ─────────────────────────────────────────────────────────────────────────
   notifyBookedStudents — one place that tells everyone holding a booking

   Previously this lived inline in adminUpdate and only sent EMAIL. Two things
   were wrong with that:

     • An instructor change produced nothing at all. A student books a session
       because of who is teaching it; changing that silently is the surprise
       this feature exists to remove.
     • Nothing appeared in the in-app notification bell. Email is the channel
       people miss; the bell is the one they actually see when they next open
       the app. Both now fire for every change.

   Cancelled takes precedence over the rest — if the session is gone, the fact
   the instructor also changed is noise. A reschedule and an instructor change
   in the same edit produce one message each, because they are separate facts.

   Deliberately fire-and-forget: an SMTP outage must not fail the admin's save.
   Each send is caught individually so one bad address cannot stop the rest —
   the loop used to share a single catch, so the first failure silently
   dropped every student after it.
───────────────────────────────────────────────────────────────────────── */
export interface BookingChangeNotice {
  liveClassId:       string
  title:             string
  oldStart?:         Date | string
  newStart?:         Date | string
  wasCancelled:      boolean
  wasRescheduled:    boolean
  instructorChanged: boolean
  oldInstructorId?:  string
  newInstructorId?:  string
  /* Why it was cancelled — shown to the student. */
  cancelReason?:     string
  /* Only the students holding a booking — not everyone enrolled (a mentor's whole timetable re-timed by a script,
     2026-12-05: one in-app notice per class to every enrolled student would be dozens each). */
  bookedOnly?:       boolean
}

/* ─────────────────────────────────────────────────────────────────────────
   notifySessionEdited — everything that is NOT Critical

   The Class-Update Notification spec is explicit that the notification centre
   is the source of truth and email is a conditional layer on top: "every
   update — Critical, Standard, and None/internal — is logged in the student's
   in-app notification centre."

   That was not true. Only cancel / reschedule / instructor produced anything
   at all; every other edit notified nobody in any channel. Change the joining
   link and a student booked on the session was never told, which is the gap
   that turned up when somebody asked what happens when an admin pastes a new
   Meet URL.

   Two tiers land here, and the difference is what a student loses by hearing
   late:

     · the MEETING LINK — in-app immediately, no email. Waiting for the 6pm
       digest to mention a link change would be worse than saying nothing: the
       class it refers to may already be over. Emailing it is a decision that
       belongs to whoever owns the mail volume, and the answer for now is no,
       so it goes in the bell where the student can find it.

     · everything else (title, description, duration, capacity, where it
       meets) — in-app AND queued for the daily digest. None of it changes
       whether they can attend.

   Audience is the same as Critical: students holding a booking on THIS
   session, never the course roster.
───────────────────────────────────────────────────────────────────────── */
export interface SessionEditNotice {
  liveClassId:  string
  title:        string
  linkChanged:  boolean
  /* Human labels for the minor fields that changed, e.g. ['time slot length',
     'location']. Empty when nothing minor changed. */
  minorChanges: string[]
}

export async function notifySessionEdited(notice: SessionEditNotice): Promise<{
  recipients: number; notified: number; queued: number
}> {
  const tally = { recipients: 0, notified: 0, queued: 0 }
  if (!notice.linkChanged && notice.minorChanges.length === 0) return tally

  const { ClassBookingModel } = await import('@/models/schema.ts')
  const { NotificationService } = await import('@/services/notification.service.ts')
  const { queueDigestItem } = await import('@/jobs/digest.job.ts')
  const notifications = new NotificationService()

  const bookings = await ClassBookingModel.find({
    liveClassId: notice.liveClassId,
    status:      { $in: ['booked', 'attended'] },
  }).select('userId').lean() as any[]

  tally.recipients = bookings.length
  if (!bookings.length) return tally

  /* For the link-change WhatsApp: each student's phone and academy, and the
     class's start — only a class not yet over is worth a message. */
  const phoneOf = new Map<string, { phone?: string; name?: string; slug?: string }>()
  let classStart: Date | null = null
  /* A Program's class (2026-10-17): in-app only — no WhatsApp, no digest email. */
  const program = !!(await (await import('@/models/schema.ts')).LiveClassModel.findById(notice.liveClassId).select('programId').lean<{ programId?: unknown }>())?.programId
  if (notice.linkChanged && !program) {
    const { UserModel, LiveClassModel } = await import('@/models/schema.ts')
    const cls = await LiveClassModel.findById(notice.liveClassId).select('scheduledStart durationMins status').lean() as any
    const end = cls ? new Date(cls.scheduledStart).getTime() + (cls.durationMins ?? 60) * 60_000 : 0
    if (cls && !['cancelled', 'ended'].includes(cls.status) && end > Date.now()) {
      classStart = new Date(cls.scheduledStart)
      await ensureOrgSlugs().catch(() => {})
      const users = await UserModel.find({ _id: { $in: bookings.map(b => b.userId) } })
        .select('name organizationId enrollmentApplication.phone').lean() as any[]
      for (const u of users) phoneOf.set(String(u._id), { phone: u.enrollmentApplication?.phone, name: u.name, slug: orgSlugFor(u.organizationId) })
    }
  }

  for (const b of bookings) {
    const userId = String(b.userId)

    /* WhatsApp (class_link_changed_v1) — best-effort, never blocks the rest. */
    const wa = phoneOf.get(userId)
    if (notice.linkChanged && classStart && wa?.phone) {
      try {
        const { mintSigninCode } = await import('@/services/signinLink.service.ts')
        const { sendClassLinkChangedWhatsApp } = await import('@/services/whatsapp.service.ts')
        const clock = academyClock(classStart, wa.slug)
        const day = classStart.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: clock.zone })
          .replace(/^(\w{3}) /, '$1, ')
        const code = await mintSigninCode(userId, `/live-classes/${notice.liveClassId}/watch`)
        await sendClassLinkChangedWhatsApp(wa.phone, wa.name ?? '', notice.title, day, clock.time, code)
      } catch (err) {
        logger.warn({ err, userId }, 'session-edit: link-change WhatsApp failed')
      }
    }

    if (notice.linkChanged) {
      /* Immediate, and pointed at the session so the student can pick the new
         link up from the app rather than hunting for the old mail. */
      try {
        await notifications.create(userId, {
          kind:  'system',
          title: `Joining link updated: ${notice.title}`,
          body:  'The joining link for this session has changed. Open the class to use the new one.',
          link:  `/live-classes/${notice.liveClassId}/watch`,
        })
        tally.notified++
      } catch (err) {
        logger.error({ err, userId }, 'session-edit: link notification failed')
      }
    }

    if (notice.minorChanges.length) {
      const what = notice.minorChanges.join(', ')
      try {
        await notifications.create(userId, {
          kind:  'system',
          title: `Updated: ${notice.title}`,
          body:  `${what} changed for this session.`,
          link:  SCHEDULE_LINK,
        })
        tally.notified++
      } catch (err) {
        logger.error({ err, userId }, 'session-edit: notification failed')
      }

      /* Standard tier: it joins tonight's digest rather than becoming mail of
         its own. Not for a Program's class (in-app only). */
      if (!program) try {
        await queueDigestItem({
          userId,
          kind:  'session-updated',
          title: `Updated: ${notice.title}`,
          body:  `${what} changed.`,
          link:  SCHEDULE_LINK,
        })
        tally.queued++
      } catch (err) {
        logger.error({ err, userId }, 'session-edit: digest queue failed')
      }
    }
  }

  return tally
}

/* ─────────────────────────────────────────────────────────────────────────
   enrolledAudienceFor — the students a class change ALSO goes to: everyone
   enrolled in the class's course who has not booked it.

   Through the class's DOORS (classEntitlement.service.ts), so it is exactly
   the students who could attend it: each door's academy, that door's course,
   an enrolment that is not dropped, and not blocked from the door's module.
   A Bangalore student never hears about a Dubai-only class. Approved, active
   students only; booked students are left out (notifyBookedStudents has them).
───────────────────────────────────────────────────────────────────────── */
export async function enrolledAudienceFor(liveClassId: string, bookedUserIds: Set<string>): Promise<
  Array<{ _id: unknown; name?: string; email?: string; organizationId?: unknown }>
> {
  const { LiveClassModel, EnrollmentModel, UserModel } = await import('@/models/schema.ts')
  const live = await LiveClassModel.findById(liveClassId)
    .select('organizationId courseId sectionId guestCohorts').lean() as ClassDoors | null
  if (!live) return []

  const out = new Map<string, { _id: unknown; name?: string; email?: string; organizationId?: unknown }>()
  for (const door of doorsFor(live)) {
    if (!door.courseId || !Types.ObjectId.isValid(door.courseId)) continue
    const enrolments = await EnrollmentModel.find({ courseId: new Types.ObjectId(door.courseId), status: { $ne: 'dropped' } })
      .select('userId blockedLessons').lean() as Array<{ userId: unknown; blockedLessons?: unknown[] }>
    const open = enrolments
      .filter(e => !(door.sectionId && (e.blockedLessons ?? []).map(String).includes(String(door.sectionId))))
      .map(e => String(e.userId))
      .filter(id => !bookedUserIds.has(id) && !out.has(id))
    if (open.length === 0) continue
    const users = await UserModel.find({
      _id: { $in: open.map(id => new Types.ObjectId(id)) },
      role: 'student', isActive: { $ne: false }, enrollmentStatus: 'approved',
      ...(door.organizationId ? { $or: [{ organizationId: new Types.ObjectId(door.organizationId) }, { organizationId: { $exists: false } }, { organizationId: null }] } : {}),
    }).select('name email organizationId').lean()
    for (const u of users) out.set(String(u._id), u as { _id: unknown; name?: string; email?: string; organizationId?: unknown })
  }
  return [...out.values()]
}

export async function notifyBookedStudents(notice: BookingChangeNotice): Promise<{
  recipients: number; notified: number; emailed: number; parked: number; enrolledNotified: number
}> {
  const { ClassBookingModel, UserModel } = await import('@/models/schema.ts')
  const { NotificationService } = await import('@/services/notification.service.ts')
  const notifications = new NotificationService()

  /* A cancelled booking is not a recipient — that student already withdrew. */
  const bookings = await ClassBookingModel.find({
    liveClassId: notice.liveClassId,
    status:      { $in: ['booked', 'attended'] },
  }).select('userId').lean()


  /* One query for every recipient rather than one per booking. */
  const userIds = bookings.map(b => b.userId)
  /* A Program's class (2026-10-17): its students hear in-app only — no email, no WhatsApp about changes. */
  const programClass = !!(await (await import('@/models/schema.ts')).LiveClassModel.findById(notice.liveClassId).select('programId').lean<{ programId?: unknown }>())?.programId
  /* organizationId, because the bell below renders a time and the reader's
     academy is the only thing that says which clock it is in. Without it on
     the projection the renderer has nothing to resolve a zone from and falls
     back to the server's — which is the whole bug. */
  const users   = await UserModel.find({ _id: { $in: userIds } })
    .select('name email organizationId').lean()
  await ensureOrgSlugs()

  const instructorIds = [notice.oldInstructorId, notice.newInstructorId].filter(Boolean)
  const instructors   = instructorIds.length
    ? await UserModel.find({ _id: { $in: instructorIds } }).select('name').lean()
    : []
  const nameOf = (id?: string) =>
    (instructors.find(i => String(i._id) === id) as { name?: string } | undefined)?.name ?? 'your instructor'

  const oldStart = notice.oldStart ?? new Date()
  const newStart = notice.newStart ?? new Date()

  /* Same calendar day → a delay; a different day → a full reschedule. */
  /* Still the CLASS's own day, deliberately: "same day → a delay, different
     day → a reschedule" is a fact about the class, not about who is reading
     it, and it must not change answer per recipient. */
  const day = (d: Date | string) => new Date(d).toLocaleDateString('en-US', { timeZone: 'Asia/Dubai' })
  const isReschedule = day(oldStart) !== day(newStart)

  /* `isReschedule` is no longer decided here: which of the two templates a
     reschedule uses depends on the times as they stand when the mail finally
     goes, and inside the debounce window they can still move again. The flush
     makes that call. */
  void isReschedule

  let notified = 0, parked = 0
  for (const user of users) {
    const u = user as { _id: unknown; name?: string; email?: string; organizationId?: unknown }
    /* THE READER'S clock, not the server's. This bell said Asia/Dubai to every
       recipient with no tag at all, while the email beside it had already been
       fixed to use the reader's academy — so the two disagreed about the same
       class, which is worse than both being wrong the same way. */
    const readerSlug = orgSlugFor(u.organizationId)
    const messages: { title: string; body: string; kind?: CriticalKind }[] = []

    if (notice.wasCancelled) {
      messages.push({
        title: `Class cancelled: ${notice.title}`,
        body:  `The session you booked has been cancelled.${notice.cancelReason ? ` Reason: ${notice.cancelReason}` : ''}`,
        kind:  'cancelled',
      })
    } else {
      if (notice.wasRescheduled) {
        messages.push({
          title: `Class rescheduled: ${notice.title}`,
          body:  `The session has moved to ${academyClock(newStart, readerSlug).full}.`,
          kind:  'rescheduled',
        })
      }
      if (notice.instructorChanged) {
        messages.push({
          title: `Instructor changed: ${notice.title}`,
          body:  `${nameOf(notice.oldInstructorId)} has been replaced by ${nameOf(notice.newInstructorId)}.`,
          kind:  'instructor',
        })
      }
    }

    for (const m of messages) {
      /* The bell fires from the request, as it always has. Phase 4's buffer
         is on the EMAIL only: the in-app notice costs nothing to deliver, it
         is the source of truth per §6, and delaying it would mean a student
         refreshing the app right after an admin's edit still saw the old
         session. Every correction inside the window shows up here in order;
         only the mail is collapsed. */
      try {
        await notifications.create(String(u._id), {
          kind:  'system',
          title: m.title,
          body:  m.body,
          link:  `/live-classes/${notice.liveClassId}/watch`,
        })
        notified++
      } catch (err) {
        logger.error({ err, userId: String(u._id) }, 'booking change: in-app notification failed')
      }

      if (u.email && m.kind && !programClass) {
        try {
          await parkCriticalMail({
            liveClassId: notice.liveClassId,
            userId:      String(u._id),
            email:       u.email,
            name:        u.name ?? '',
            kind:        m.kind,
            title:       notice.title,
            scheduledStart:    notice.newStart ?? notice.oldStart,
            oldStart,
            newStart,
            ...(notice.instructorChanged ? {
              oldInstructorName: nameOf(notice.oldInstructorId),
              newInstructorName: nameOf(notice.newInstructorId),
            } : {}),
          })
          parked++
        } catch (err) {
          logger.error({ err, to: u.email }, 'booking change: could not park email')
        }
      }
    }
  }

  /* ── Everyone enrolled in the course who has NOT booked it ───────────────
     Same three changes, their own wording — in the app only (no email since
     2026-10-17, no WhatsApp since the template switch). */
  let enrolledNotified = 0
  const enrolled = notice.bookedOnly ? [] : await enrolledAudienceFor(notice.liveClassId, new Set(userIds.map(String)))
  for (const user of enrolled) {
    const u = user as { _id: unknown; name?: string; email?: string; organizationId?: unknown }
    const readerSlug = orgSlugFor(u.organizationId)
    const was = academyClock(oldStart, readerSlug).full
    const kinds: Array<{ kind: CriticalKind; title: string; body: string }> = notice.wasCancelled
      ? [{ kind: 'cancelled', title: `Class cancelled: ${notice.title}`, body: `This class in your course on ${was} has been cancelled.${notice.cancelReason ? ` Reason: ${notice.cancelReason}` : ''}` }]
      : [
          ...(notice.wasRescheduled ? [{ kind: 'rescheduled' as const, title: `Class time changed: ${notice.title}`,
              body: `This class in your course has moved from ${was} to ${academyClock(newStart, readerSlug).full}.` }] : []),
          ...(notice.instructorChanged ? [{ kind: 'instructor' as const, title: `Mentor changed: ${notice.title}`,
              body: `This class in your course will now be taught by ${nameOf(notice.newInstructorId)}.` }] : []),
        ]
    for (const m of kinds) {
      try {
        await notifications.create(String(u._id), { kind: 'system', title: m.title, body: m.body, link: SCHEDULE_LINK })
        enrolledNotified++
      } catch (err) {
        logger.error({ err, userId: String(u._id) }, 'class change (enrolled): in-app notification failed')
      }
      /* In-app only (2026-10-17): emailing every enrolled student about each change ran the mailboxes out of
         their daily allowance, and sign-in codes waited behind it. Booked students still get the email. */
    }
  }

  /* The buffer must never outlive the class it is about. A cancellation for a
     session starting in eight minutes waits for nothing — it flushes here,
     in the request, exactly as this function used to behave. */
  let emailed = 0
  if (parked > 0 && isUrgent(notice.newStart ?? notice.oldStart)) {
    try {
      const flushed = await flushCriticalMail({ liveClassId: notice.liveClassId })
      emailed = flushed.sent
    } catch (err) {
      logger.error({ err, liveClassId: notice.liveClassId },
        'booking change: urgent flush failed — rows stay parked for the next tick')
    }
  }

  logger.info({ liveClassId: notice.liveClassId, recipients: users.length, notified, enrolled: enrolled.length, enrolledNotified, parked, emailed },
    'booking change notifications sent')
  return { recipients: users.length, notified, emailed, parked, enrolledNotified }
}

export class LiveClassController {
  private readonly service  = new LiveClassService()
  private readonly sections = new SectionService()

  /* GET /courses/:slug/live-classes — optionally authenticated */
  listForCourseSlug = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const slug   = String(req.params['slug'] ?? '')
      const userId = req.user?.id
      /* Resolved, so the card the student sees and the door they meet agree. */
      const courseCaller = await callerOrgForRead(req)
      if (courseCaller.gone) { sendSuccess(res, []); return }
      const docs   = await this.service.listForCourseSlug(slug, userId, courseCaller.org)

      /* THE DOOR EACH ROW ADMITTED THIS CALLER THROUGH. The service resolves it
         already, keeps isEnrolled/isEntitled and throws the door itself away —
         so this list labelled a guest's class with the HOST academy's course
         and counted the HOST's seats as theirs. This is the primary surface for
         a guest cohort: the repository matches guestCohorts.courseId, so a
         Bangalore student finds the class on their own Bangalore course page,
         where every label they saw belonged to Dubai.

         Re-resolved from the same index by the same pure function, so the two
         answers cannot disagree; it costs one enrolment query per request. */
      const index  = userId ? await loadEnrolmentIndex(userId, 'notDropped') : null
      const doors  = docs.map(d => index
        ? entitlementFrom(d as unknown as ClassDoors, index, courseCaller.org).door
        : undefined)
      const label  = await labelGuestDoors(doors)
      /* Registration still due (utils/registrationGate.ts): listed, never the stream. */
      const held   = await registrationOutstanding(userId)

      sendSuccess(res, docs.map((d, i) => {
        /* Anonymous and non-entitled callers get no Mux-derived thumbnail and
           no recording — the playback id embedded in the thumbnail URL is
           enough to watch the stream. */
        /* staff=false: a student never receives the cross-academy pools. */
        const dto = toDTO(d, ((d as any).isEntitled ?? false) && !held, false, label(doors[i]))
        /* Strip meeting URL and stream credentials from the course listing.
           Students receive the join link via email after booking a session. */
        delete (dto as any).meetingUrl
        delete (dto as any).muxPlaybackId
        delete (dto as any).playbackUrl
        ;(dto as any).isEnrolled = (d as any).isEnrolled ?? false
        /* The blocked-module signal, as on GET /live-classes. The service
           has resolved it since the door model landed; it was computed,
           used to strip the stream fields, and then dropped. */
        ;(dto as any).isEntitled = (d as any).isEntitled ?? false
        return dto
      }))
    } catch (err) { next(err) }
  }

  /* GET /live-classes/upcoming — auth */
  upcomingForMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const limit = Math.min(Number(req.query['limit'] ?? 10), 100)
      const { UserModel } = await import('@/models/schema.ts')
      const user     = await UserModel.findById(req.user!.id).select('category categories').lean() as
        { category?: string; categories?: string[] } | null
      /* Every programme the student approved into OR studies — an AI student
         enrolled on a Digital Marketing course must see that course's classes
         here. Not the legacy single `category` alone; and [] beside a
         `category` is a pre-`categories` record, not "none". */
      const approved = user?.categories?.length ? user.categories : (user?.category ? [user.category] : [])
      const category = [...new Set([...approved, ...await enrolledProgramsOf(req.user!.id)])]

      /* Resolved, not read off the request: a session minted before the field
         existed carries no academy, and reading it blind would leave that
         caller unscoped — which is the state this narrowing exists to end. */
      const caller   = await callerOrgForRead(req)
      if (caller.gone) { sendSuccess(res, []); return }

      const docs     = await this.service.listUpcomingForUser(req.user!.id, limit, category, caller.org)

      /* The caller's seats, once. The Meet link is fetched on the click via
         POST /live-classes/:id/join; the feed only says whether there is a
         seat and when the button should show. */
      const { ClassBookingModel } = await import('@/models/schema.ts')
      const { studentJoinWindow } = await import('@/utils/liveStatus.ts')
      const { Types } = await import('mongoose')
      const seats = await ClassBookingModel.find(
        { userId: new Types.ObjectId(req.user!.id), status: { $in: ['booked', 'attended'] } },
        { liveClassId: 1 },
      ).lean()
      const bookedIds = new Set(seats.map((b: any) => String(b.liveClassId)))

      /* The caller's own door per row — the feed carried the host academy's
         course and module names and the whole room's seat count, neither of
         which is a guest student's answer. Same index, same pure rule as the
         service used; one extra enrolment query per request. */
      const index  = await loadEnrolmentIndex(req.user!.id, 'notDropped')
      const doors  = docs.map(d => entitlementFrom(d as unknown as ClassDoors, index, caller.org).door)
      const label  = await labelGuestDoors(doors)
      /* Registration still due (utils/registrationGate.ts): listed, never the stream. */
      const held   = await registrationOutstanding(req.user!.id)

      sendSuccess(res, docs.map((d, i) => {
        const isEnrolled = (d as any).isEnrolled ?? false
        /* Entitlement is enrolment MINUS any module the admin blocked for this
           student — a blocked module must not hand out the stream fields. */
        const isEntitled = (d as any).isEntitled ?? false
        const streams    = isEntitled && !held
        const dto        = toDTO(d, streams, false, label(doors[i]))
        /* The feed lists every upcoming session, enrolled or not — but only
           entitled students receive the stream fields. */
        if (!streams) {
          delete (dto as any).muxPlaybackId
          delete (dto as any).playbackUrl
          delete (dto as any).thumbnailUrl
          delete (dto as any).recordingUrl
        }
        /* Never to a student, entitled or not — see POST /:id/join. */
        delete (dto as any).meetingUrl
        ;(dto as any).isEnrolled   = isEnrolled
        ;(dto as any).isEntitled   = isEntitled
        /* A seat AND a live enrolment — the click requires both. */
        ;(dto as any).isBooked     = isEnrolled && bookedIds.has(String((d as any)._id ?? (d as any).id))
        const w = (d as any).scheduledStart
          ? studentJoinWindow((d as any).scheduledStart, (d as any).durationMins ?? 0)
          : null
        ;(dto as any).joinOpensAt  = w ? w.opensAt.toISOString()  : undefined
        ;(dto as any).joinClosesAt = w ? w.closesAt.toISOString() : undefined
        return dto
      }))
    } catch (err) { next(err) }
  }

  /* GET /live-classes/:id/watch — auth, checks enrollment */
  watchAccess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id     = String(req.params['id'] ?? '')
      const watchCaller = await callerOrgForRead(req)
      if (watchCaller.gone) {
        res.status(403).json({ success: false, error: { code: 'NOT_ENROLLED', message: 'You must be enrolled in this course to watch this session' } }); return
      }
      const result = await this.service.getWatchAccess(id, req.user!.id, watchCaller.org)
      sendSuccess(res, result)
    } catch (err) { next(err) }
  }

  /* POST /webhooks/mux — no auth, signature verified inside */
  muxWebhook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sig     = req.headers['mux-signature'] as string | undefined
      const rawBody = req.body as Buffer

      if (!verifyWebhookSignature(rawBody, sig)) {
        res.status(401).json({ error: 'Invalid Mux webhook signature' })
        return
      }

      const event = JSON.parse(rawBody.toString('utf8')) as { type: string; data: Record<string, unknown> }

      /* Respond immediately — Mux requires < 30s response */
      res.status(200).json({ received: true })

      /* Process async without blocking the response */
      void this.service.handleMuxWebhook(event).catch(err =>
        console.error('[mux-webhook]', err),
      )
    } catch (err) { next(err) }
  }

  /* ── Admin handlers ─────────────────────────────── */

  /* Ownership gate — an instructor may only touch sessions they own (either
     assigned to the session or owning its course). Every other admin role
     (super_admin / admin / sub_admin / support) passes straight through.
     Returns false once a response has already been sent. */
  /* May this caller act on this session at all?
     Two gates, in order:
       1. TENANCY — everyone below super_admin is confined to their own
          academy. Without this an admin of one academy can rewrite or delete
          the other's sessions purely by knowing an id.
       2. OWNERSHIP — an instructor is further confined to their own sessions.
     Answers 404 rather than 403 across an academy boundary, so the endpoint
     never confirms that an id exists elsewhere. */
  /* `mode` exists because READING a shared class and MANAGING one are different
     questions, and this guard only ever asked the second.

     Once the admin list was widened so a guest academy can see the classes
     that serve it, every row in that list opened to a 404: the detail route
     came through here, and here compared the caller's academy to the class's
     OWNER with no guest arm. The academy could see the class and not open it.

     Only reads are widened. Editing, cancelling, deleting and starting stay
     owner-only — managing a CLASS belongs to whoever scheduled it, and only
     SEATS are shared. crossorgclass.roster.suite.ts pins that a guest gets 404
     on PATCH and DELETE, and it still does: 'write' is the default, so a caller
     that forgets to pass a mode gets the stricter answer. */
  #canManage = async (
    req: Request, res: Response, id: string,
    mode: 'read' | 'write' = 'write',
  ): Promise<boolean> => {
    const role = req.user?.role
    if (role === 'super_admin') return true

    const { LiveClassModel, CourseModel } = await import('@/models/schema.ts')
    const { Types } = await import('mongoose')

    if (!Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid live class id' } }); return false
    }
    /* guestCohorts is in the projection because classServesOrg reads it; without
       it the helper sees an empty array and every shared class looks unshared. */
    const live = await LiveClassModel.findById(id)
      .select('instructorId coInstructorIds courseId organizationId guestCohorts').lean()
    if (!live) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Live class not found' } }); return false
    }

    /* Resolved BEFORE the academy check, because for the instructor this
       session names, assignment is the authority and the academy wall is
       asking the wrong question — it is about reaching into someone else's
       records, not about teaching your own class. A LENT instructor's
       borrowed-academy sessions sit on the far side of their own wall by
       design, so asking tenancy first answered 404 for every class the
       lending feature exists to create. See instructorOwnsSession in
       utils/tenancy.ts. */
    /* A Program's co-mentor may READ the class (see it, open its page, join its room) — never change it. */
    const coMentor = mode === 'read' && role === 'instructor'
      && ((live as { coInstructorIds?: unknown[] }).coInstructorIds ?? []).some(c => String(c) === String(req.user?.id))
    const owns = coMentor || await instructorOwnsSession(req, live)

    /* 1. Tenancy. A caller with no academy on record, or a session that
       predates the field, stays unscoped — same convention as every other
       org guard in this codebase.

       Skipped only for the assigned instructor. Everyone else, including an
       instructor holding someone else's session id, still gets the 404 that
       refuses to confirm the class exists elsewhere. */
    if (!owns) {
      /* Resolved, not read off the request. A session minted before the field
         existed carried no academy, and the old blind read then skipped this
         comparison altogether — an unscoped caller reaching every academy's
         classes by id. See callerOrgForRead in utils/tenancy.ts. */
      const caller = await callerOrgForRead(req)
      if (caller.gone) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Live class not found' } }); return false
      }
      const liveOrg = (live as { organizationId?: unknown }).organizationId
      const owner   = !caller.org || !liveOrg || String(liveOrg) === String(caller.org)
      /* A guest academy may READ a class that serves it. classServesOrg is
         itself gated on the feature switch, so with the switch off this is
         exactly the owner test it always was. */
      const served  = mode === 'read' && classServesOrg(live as never, caller.org ?? null)
      if (!owner && !served) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Live class not found' } }); return false
      }
    }

    /* 2. Ownership applies only to teaching staff. */
    if (role !== 'instructor') return true

    if (!owns) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only manage your own live classes.' } }); return false
    }
    return true
  }

  adminListAll = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const status = typeof req.query['status'] === 'string' ? req.query['status'] : 'all'
      /* Ceiling, not pagination: the admin UI filters client-side and needs the
         full set. 100/200 was low enough that weekly-repeat series pushed this
         week's classes out of the capped, farthest-future-first response. */
      /* Optional window (ISO instants): the screen asks for the dates it shows,
         so the cap can never drop the days in front of it. A windowed ask may
         take up to 5,000 — a 6-week month grid in November 2026 is ~2,500
         classes — and an unwindowed one keeps the old 2,000 ceiling. */
      const when = (k: string): Date | undefined => {
        const v = req.query[k]
        if (typeof v !== 'string' || !v) return undefined
        const d = new Date(v)
        return Number.isNaN(d.getTime()) ? undefined : d
      }
      const from = when('from')
      const to   = when('to')
      if ((req.query['from'] && !from) || (req.query['to'] && !to)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_DATE', message: 'from and to must be ISO dates.' } }); return
      }
      const limit = Math.min(Number(req.query['limit'] ?? 1000) || 1000, from || to ? 5000 : 2000)
      const isInstructor = req.user?.role === 'instructor'
      const scope  = isInstructor ? undefined : req.user?.categoryScope
      let courseIds: string[] | undefined
      if (scope) {
        const CourseModel = (await import('@/models/schema.ts')).CourseModel
        const courses = await CourseModel.find({ program: scope }, { _id: 1 }).lean()
        courseIds = courses.map((c: any) => String(c._id))
        // No courses in this category → return empty, don't leak other categories' sessions
        if (courseIds.length === 0) { sendSuccess(res, []); return }
      }
      await ensureOrgSlugs()
      const docs = await this.service.listAll({
        status,
        limit,
        courseIds,
        /* An instructor's list is ALREADY narrowed to sessions that name them,
           and assignment is narrower than the academy: every row this can
           return is one they are booked to teach. Stacking the academy clause
           on top can only SUBTRACT classes that are genuinely theirs, which is
           precisely what hid a LENT instructor's borrowing-academy sessions —
           the sessions lending them exists to create. See
           instructorOwnsSession in utils/tenancy.ts for the rule.

           Every OTHER role keeps the clause, and must: for them instructorId
           is unset, so the academy is the only tenancy narrowing in this
           query and dropping it would hand each academy the other's timetable. */
        organizationId: isInstructor ? undefined : req.user?.organizationId,
        instructorId:   isInstructor ? req.user?.id : undefined,
        from,
        to,
      })
      sendSuccess(res, docs.map(d => toDTO(d)))
    } catch (err) { next(err) }
  }

  adminGetById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id    = String(req.params['id'] ?? '')
      /* 'read': the detail view of a class a guest academy's staff can already
         see in their list. Every write path below still defaults to 'write'. */
      if (!(await this.#canManage(req, res, id, 'read'))) return
      await ensureOrgSlugs()
      const live  = await this.service.getById(id)

      /* Programme scope keeps a scoped ADMIN out of another programme's
         classes. It must not be turned on the instructor ASSIGNED to teach
         this one.

         Instructors carry a categoryScope too, derived from their own
         `category`, and an instructor's category does not have to match the
         programme of every course they are booked to teach — a JURA-tagged
         instructor assigned to a 4x-trading session is an ordinary staffing
         decision, not a mistake. Applying the scope here locked such an
         instructor out of their own class: the list showed it, host-ticket
         granted them a room, and this endpoint answered 403, so the studio
         page rendered "Live class not found" and the class could never be
         started.

         #canManage has already proved ownership for the instructor role —
         reaching this line as an instructor means this is their session — so
         the check simply does not apply to them. */
      const scope = req.user?.role === 'instructor'
        ? undefined
        : (req.user?.categoryScope as string | undefined)
      if (scope) {
        /* utils/departmentScope.ts decides, as it does for the list: the HOST
           course counts for the caller's own academy's classes, and a class
           shared into it counts through the caller's OWN cohort course. The
           hand-written version asked about the host course for any academy,
           so a guest academy's sub_admin opened a class whose host course was
           their department while their own cohort course was another's
           (plan.md §10). The 403 stays — tests and the UI rely on it. */
        const inScope = await mayAccessLiveClass(req, live as Parameters<typeof mayAccessLiveClass>[1])
        if (!inScope) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } }); return
        }
      }
      sendSuccess(res, toDTO(live))
    } catch (err) { next(err) }
  }

  adminListForCourse = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const courseId = String(req.params['courseId'] ?? '')
      const scope    = req.user?.categoryScope as string | undefined
      if (scope) {
        const { CourseModel } = await import('@/models/schema.ts')
        const course = await CourseModel.findById(courseId).select('program').lean()
        if (!course || (course as any).program !== scope) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } }); return
        }
      }
      await ensureOrgSlugs()
      const docs = await this.service.listForCourseId(courseId)

      /* An instructor sees only their own sessions, even inside a course they
         own — matching adminListAll and the by-id guard. Without this, opening
         a course exposes every colleague's session for it. Filtered here
         rather than in the query because the set is one course's worth of
         rows and it keeps the repository signature untouched. */
      const visible = req.user?.role === 'instructor'
        ? docs.filter(d => String((d as { instructorId?: unknown }).instructorId ?? '') === String(req.user!.id)
            || ((d as { coInstructorIds?: unknown[] }).coInstructorIds ?? []).some(c => String(c) === String(req.user!.id)))
        : docs

      /* THIS ROUTE HAS NEVER HAD AN ACADEMY TERM, and it hands back the DTO —
         which carries meetingUrl. Programme scope narrowed it for a sub_admin
         and nothing narrowed it for an admin, so either academy's admin could
         read the other's sessions for a course, join links included, by asking
         for that course by id.

         Guest cohorts make it worse rather than causing it: listForCourseId now
         also returns classes SHARED with the course, so there is a second way
         in. Both are closed by the same clause.

         A class this academy is SERVED by is fine — owner or named guest. The
         falsy guards match every other org comparison in this codebase: a class
         with no academy, or a caller with none, stays unscoped. */
      const caller = await callerOrgForRead(req)
      if (caller.gone) { sendSuccess(res, []); return }
      const scoped = caller.org
        ? visible.filter(d => {
            const own = (d as { organizationId?: unknown }).organizationId
            if (!own) return true
            if (String(own) === String(caller.org)) return true
            return doorsFor(d as never).some(door =>
              door.organizationId && String(door.organizationId) === String(caller.org))
          })
        : visible

      /* A department's sub_admin: the program check above is about the course
         in the URL, but a class shared into this academy belongs to the
         department of THIS academy's cohort course, which need not match
         (plan.md §10) — so each row is asked the shared rule. */
      const inDept = isDepartmentScoped(req)
        ? (await Promise.all(scoped.map(async d => (await mayAccessLiveClass(req, d as never)) ? d : null)))
            .filter((d): d is NonNullable<typeof d> => d !== null)
        : scoped

      sendSuccess(res, inDept.map(d => toDTO(d)))
    } catch (err) { next(err) }
  }

  /* ── Shared create logic — used by both adminCreate (single) and
     adminRepeat (looped, one call per generated week). Category-scope
     check, Meet-link/Mux generation, and the instructor notification
     email all happen here so every code path gets them identically. ── */
  #createOne = async (
    dto: {
      courseId:         string
      title:            string
      description?:     string
      scheduledStart:   string | Date
      durationMins:     number
      type?:            'external' | 'internal'
      /* Which in-app engine backs an `internal` class. Read out of `dto` by a
         cast further down and never declared here, so `repeat` had no way to
         pass it and every copy of a LiveKit class was born with provider
         undefined — which the service defaults to 'mux'. A weekly In-App
         Stream series therefore produced one interactive session and N Mux
         broadcasts that nobody could speak in. */
      provider?:        'mux' | 'livekit'
      instructorId?:    string
      sectionId?:       string
      sessionCapacity?: number
      language?:        string
      isOnline?:        boolean
      location?:        string
      room?:            string
      guestCohorts?:    Array<{ organizationId: string; courseId: string; sectionId?: string; seatFloor: number }>
      overflowSeats?:   number
      /* Shared course: open the class to the other academy too. */
      bothAcademies?:   boolean
      /* Hybrid class: links an in-person class and its online twin (plan.md §12). */
      hybridPairId?:    string
      /* Pins the host academy instead of inheriting the caller's. Only repeat
         uses it — see the note at its call site. */
      organizationId?:  string
      /* These cohorts are a COPY of a class the caller may already manage, not
         a new sharing decision. Only repeat sets it, and only after #canManage
         has passed on the source. Without it the super-admin gate below refuses
         the owning academy's own admin: sharing this class was approved once
         already, and "repeat it weekly" is not a second approval to give.

         Deliberately not a way around the gate — an inherited list is compared
         against the source's, exactly as the edit path compares against the
         stored one. */
      inheritedCohorts?: boolean
    },
    req: Request,
    seriesId?: string,
    /* Every existing caller omits this, so their behaviour is unchanged. Only
       the timetable import sets it — see createForImport below. */
    opts: {
      notifyInstructor?: boolean; notifyStudents?: boolean; importJobId?: string; importRef?: string
      /* Programs only (createForProgram): a Google Meet link the admin pasted, used as it is instead
         of making a room; and more co-hosts for the room that is made (its co-mentors). Never read
         from a request body. */
      presetMeetingUrl?: string; extraCohosts?: string[]
    } = {},
  ): Promise<{ live: Awaited<ReturnType<LiveClassService['create']>>; meetingUrl?: string }> => {
    /* Category scope check — a programme-scoped sub_admin can only create for their program */
    const scope = req.user?.categoryScope as string | undefined
    if (scope) {
      const { CourseModel } = await import('@/models/schema.ts')
      const course = await CourseModel.findById(dto.courseId).select('program').lean()
      if (!course) {
        throw Object.assign(new Error('Course not found'), { statusCode: 404, code: 'COURSE_NOT_FOUND' })
      }
      if ((course as any).program !== scope) {
        throw Object.assign(new Error('You can only create sessions for your category courses.'), { statusCode: 403, code: 'FORBIDDEN' })
      }
    }

    const sessionType  = dto.type ?? 'external'
    const isOnline      = dto.isOnline ?? true
    const instructorId  = dto.instructorId ?? req.user!.id

    /* FORMAT ONLY, and only so an unparseable id never reaches the two calls
       below. The real rule — the user exists, is not a student, and belongs to
       this academy or is lent to it — lives in one place,
       liveClass.service.ts #assertInstructorUsable, and runs inside create().

       Without this the Meet lookup on the next line calls findById with a
       malformed id, Mongoose raises a CastError, and the admin gets
       "No record matches that _id." with a 404 — pointing at the class rather
       than at the field they got wrong. For an internal class, where there is
       no lookup, the same input correctly returned 400 from the service. Same
       bad input, two different answers, depending on the class type. */
    if (!Types.ObjectId.isValid(instructorId)) {
      throw Object.assign(
        new Error('Invalid instructor id'),
        { statusCode: 400, code: 'INVALID_INSTRUCTOR_ID' },
      )
    }
    /* A department's sub_admin schedules its own department's instructors
       (plan.md §10, R5) — the only ones its instructor picker lists, so an id
       from elsewhere means a hidden person reached by id. Themselves allowed,
       as before. Admins keep scheduling anyone. */
    await assertInstructorInDepartment(req, instructorId)

    /* The mentor's time off (services/mentorTimeOff.service.ts): refused before a Meet room is made for nothing. The
       service asks again, for anything that reaches create() some other way. */
    {
      const { assertMentorsFree } = await import('@/services/mentorTimeOff.service.ts')
      const start = new Date(dto.scheduledStart)
      if (!Number.isNaN(start.getTime())) await assertMentorsFree([instructorId], start, Number(dto.durationMins) || 0)
    }

    /* Auto-generate a Google Meet link for online external sessions */
    let meetingUrl: string | undefined
    let googleMeetCode: string | undefined
    let meetSpace: MeetSpaceRecord | undefined
    if (sessionType === 'external' && isOnline && opts.presetMeetingUrl) {
      /* The admin's own link: no room is made, so nobody is made co-host — the link's owner runs it. */
      meetingUrl     = opts.presetMeetingUrl
      googleMeetCode = /meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i.exec(opts.presetMeetingUrl)?.[1]?.toLowerCase()
    } else if (sessionType === 'external' && isOnline) {
      /* Look up instructor email so workspace users become the Meet host */
      const { UserModel } = await import('@/models/schema.ts')
      const instructor = await UserModel.findById(instructorId).select('email meetEmail').lean()
      const instructorEmail = (instructor as any)?.email as string | undefined
      /* The Google account they sign in to Meet with, made co-host — falls
         back to the login email, which is right for Gmail instructors. */
      const instructorMeetEmail = effectiveMeetEmail(instructor as any)

      /* Google is a third party in the critical path of scheduling a class,
         and this call had no error handling: a rate limit, an expired token or
         a network blip threw straight past the error middleware and the admin
         saw "An unexpected error occurred" with no idea what to do. It showed
         up as an INTERMITTENT 500 — the suite passed six times standalone and
         failed inside the full chain, where the call is more likely to be
         throttled.

         The session is deliberately still NOT created on failure, matching the
         previous behaviour: a live class with no join link would strand the
         students who booked it. What changes is that the caller now gets a
         specific, actionable error instead of a generic one, and the cause is
         logged. Whether a Google outage should instead create the session and
         let an admin attach a link later (there is already a /recreate
         endpoint for that) is a product decision, not a code one. */
      try {
        const meet = await createGoogleMeetLink({
          title:            dto.title,
          startISO:         String(dto.scheduledStart),
          durationMins:     dto.durationMins,
          instructorEmail,
          instructorMeetEmail,
          /* The staff account co-hosts every class, ahead of the instructor — and a
             program's co-mentors after it. */
          staffCohosts:     [...new Set([...staffMeetCohosts(), ...(opts.extraCohosts ?? []).map(e => e.trim().toLowerCase()).filter(Boolean)])],
          joinAsViewer:     meetJoinAsViewer(),
        })
        meetingUrl     = meet.meetingUrl
        googleMeetCode = meet.meetingCode || undefined
        meetSpace      = meet.meetSpace
        if (meet.invitedEmail) {
          logger.info({ title: dto.title, invitedEmail: meet.invitedEmail },
            'Google Meet: instructor invited to the class event')
        }
      } catch (err) {
        logger.error({ err, title: dto.title, instructorEmail },
          'Google Meet link generation failed — live class not created')
        throw Object.assign(
          new Error('Could not create the Google Meet link. Please try again in a moment.'),
          { statusCode: 503, code: 'MEET_LINK_UNAVAILABLE' },
        )
      }
    }

    /* ── WHO MAY SHARE A CLASS WITH ANOTHER ACADEMY ──────────────────────
       super_admin and admin — the same pair that may lend an instructor to
       the other academy (POST /admin/users' sharedAcrossOrgs check, a few
       hundred lines up). sub_admin and support cannot, because #assertCohortsUsable
       checks that a cohort is COHERENT (the academy exists, the course is
       really that academy's) and never asks who is asking. The route's own
       guard is requirePermission('live-classes', 'create'), which short-circuits
       for any account without a custom role. So the moment cohorts reach the
       service, a Dubai sub_admin who guesses a Bangalore organisation id can
       publish into Bangalore's timetable — an admin naming Bangalore is
       making the same call they already make when lending an instructor
       there; a sub_admin cannot make either.

       Gated on a NON-EMPTY array, never on the key being present: the edit
       modal re-sends its whole form on every save, so refusing `[]` would make
       every ordinary edit, on every class, fail for everyone who may not
       author a cross-academy one. */
    const CAN_SHARE_ACROSS_ORGS = new Set(['super_admin', 'admin'])
    const wantsCohorts = Array.isArray(dto.guestCohorts) && dto.guestCohorts.length > 0
    if (wantsCohorts && !dto.inheritedCohorts && !CAN_SHARE_ACROSS_ORGS.has(req.user?.role ?? '')) {
      throw new LiveClassError('CROSS_ACADEMY_FORBIDDEN',
        'Only an admin or super admin can share a class with another academy', 403)
    }
    const wantsBoth = dto.bothAcademies === true && !wantsCohorts
    if (wantsBoth && !CAN_SHARE_ACROSS_ORGS.has(req.user?.role ?? '')) {
      throw new LiveClassError('CROSS_ACADEMY_FORBIDDEN',
        'Only an admin or super admin can share a class with another academy', 403)
    }

    const live = await this.service.create({
      courseId:        dto.courseId,
      instructorId:    instructorId,
      title:           dto.title,
      description:     dto.description,
      scheduledStart:  new Date(dto.scheduledStart),
      durationMins:    dto.durationMins,
      type:            sessionType,
      provider:        dto.provider,
      meetingUrl,
      googleMeetCode,
      ...(meetSpace ? { meetSpace } : {}),
      sectionId:       dto.sectionId,
      sessionCapacity: dto.sessionCapacity,
      language:        dto.language,
      isOnline,
      location:        dto.location,
      room:            dto.room,
      /* The caller's academy, EXCEPT when the caller pinned one. A super
         admin's organizationId is whatever the org switcher last said, so a
         copy of a Dubai class made while the switcher reads Bangalore would
         otherwise be born a Bangalore class — and its inherited Bangalore
         cohort would then be refused as "a class cannot be a guest of its own
         academy". A copy belongs to whoever owned the original. */
      organizationId:  dto.organizationId ?? req.user?.organizationId,
      seriesId,
      ...(dto.hybridPairId ? { hybridPairId: dto.hybridPairId } : {}),
      importJobId:     opts.importJobId,
      importRef:       opts.importRef,
      notifyStudents:  opts.notifyStudents,
      /* Omitted entirely when absent, so a class with no cohorts takes the
         byte-for-byte path it took before this feature existed. */
      ...(wantsCohorts ? { guestCohorts: dto.guestCohorts } : {}),
      ...(wantsCohorts && dto.overflowSeats != null ? { overflowSeats: dto.overflowSeats } : {}),
      ...(wantsBoth ? { bothAcademies: true } : {}),
    }).catch((err: unknown) => {
      /* The meeting was made — and the instructor already invited — before the
         class was validated. Withdraw the invite rather than leave them a
         calendar entry for a class that does not exist. */
      if (meetSpace?.calendarEventId) void syncMeetSpace(meetSpace, { cancelled: true })
      throw err
    })

    /* Notify assigned instructor — fire-and-forget, only for Google Meet sessions */
    if (opts.notifyInstructor !== false && meetingUrl && live.instructorId) {
      void (async () => {
        try {
          const { UserModel, CourseModel } = await import('@/models/schema.ts')
          const [instructor, course] = await Promise.all([
            UserModel.findById(live.instructorId).select('name email role emailPrefs').lean(),
            CourseModel.findById(live.courseId).select('title').lean(),
          ])
          if (instructor && (instructor as any).email && wantsStaffEmail(instructor as never, 'classScheduled')) {
            /* Its HRMS pod first (2026-10-18): booked a moment after the class is made, so this waits for it —
               up to the HRMS call's own timeout — and the email names the pod. */
            const liveId = String((live as { id?: string; _id?: unknown }).id ?? (live as { _id?: unknown })._id)
            const { syncClassPod } = await import('@/services/classPod.service.ts')
            await syncClassPod(liveId).catch(() => undefined)
            const { LiveClassModel } = await import('@/models/schema.ts')
            const pod = (await LiveClassModel.findById(liveId).select('pod').lean() as { pod?: { state?: string; roomName?: string } } | null)?.pod ?? null
            await sendInstructorClassScheduled(
              (instructor as any).email,
              (instructor as any).name ?? 'Instructor',
              (course as any)?.title ?? '',
              live.title,
              live.scheduledStart,
              meetingUrl,
              /* The CLASS's academy — the same clock the admin panel shows this
                 instructor for this class. */
              orgSlugFor((live as { organizationId?: unknown }).organizationId),
              { classId: liveId, pod },
            )
          }
        } catch (err) {
          const { logger } = await import('@/utils/logger.ts')
          logger.error({ err }, '[LiveClass] Failed to send instructor scheduled email')
        }
      })()
    }

    return { live, meetingUrl }
  }

  /* ── Timetable import ──────────────────────────────────
     The SAME create path as the admin form — scope, instructor validity,
     academy, Meet link — run in the background by classImport.service.ts
     against a snapshot of the admin who started the import. The per-class
     "you've been scheduled" email and the per-class student notification are
     off: an import creates dozens of classes at once, and the importer sends
     each mentor one summary instead. */
  createForImport = (
    dto: {
      courseId:         string
      title:            string
      scheduledStart:   Date
      durationMins:     number
      type:             'external' | 'internal'
      provider?:        'mux' | 'livekit'
      instructorId:     string
      /* The module: the service checks it belongs to courseId, as for the form. */
      sectionId?:       string
      sessionCapacity?: number
      language?:        string
      isOnline?:        boolean
      location?:        string
      room?:            string
      organizationId?:  string
      /* An "Offline + Online" row is made as two linked classes (hybrid pair). */
      hybridPairId?:    string
    },
    actor: { id: string; role: string; organizationId?: string; categoryScope?: string },
    seriesId: string,
    meta: { importJobId: string; importRef: string },
  ): Promise<{ live: Awaited<ReturnType<LiveClassService['create']>>; meetingUrl?: string }> =>
    this.#createOne(dto, { user: actor } as unknown as Request, seriesId, {
      notifyInstructor: false, notifyStudents: false, ...meta,
    })

  /* One class of a Program (services/program.service.ts): the same path as the form — Meet link, instructor checks —
     with nobody notified here; the program books its students' seats and their reminders follow the bookings.
     How it meets: a Meet room made for it ('auto', the default), the admin's own Meet link ('link'), or the
     in-app stream ('app' — LiveKit, the interactive one). Co-mentors' Meet addresses co-host a made room. */
  createForProgram = (
    dto: {
      courseId:         string
      title:            string
      description?:     string
      scheduledStart:   Date
      durationMins:     number
      instructorId:     string
      sessionCapacity?: number
      isOnline?:        boolean
      location?:        string
      language?:        string
      organizationId?:  string
    },
    actor: { id: string; role: string; organizationId?: string },
    seriesId: string,
    how: { meetingMode?: 'auto' | 'link' | 'app'; meetingUrl?: string; cohostEmails?: string[] } = {},
  ): Promise<{ live: Awaited<ReturnType<LiveClassService['create']>>; meetingUrl?: string }> =>
    this.#createOne(
      how.meetingMode === 'app' && dto.isOnline !== false ? { ...dto, type: 'internal', provider: 'livekit' } : { ...dto, type: 'external' },
      { user: actor } as unknown as Request, seriesId, {
        notifyInstructor: false, notifyStudents: false,
        ...(how.meetingMode === 'link' && how.meetingUrl ? { presetMeetingUrl: how.meetingUrl } : {}),
        ...(how.cohostEmails?.length ? { extraCohosts: how.cohostEmails } : {}),
      })

  adminCreate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = { ...(req.body as Record<string, unknown>) } as any
      /* Ownership gate — categoryScope alone is not one: it is only set for
         three admin categories, so an instructor with no category slipped past
         every check in #createOne and could schedule inside any course (and
         mass-notify its students). An instructor may only target a course they
         own, and is always the instructor of record — a caller-supplied
         instructorId is ignored (mirrors course create in admin.controller.ts). */
      if (req.user?.role === 'instructor') {
        await this.sections.assertCourseEditable(
          String(body.courseId ?? ''), req.user.id, req.user.role, req.user.categoryScope,
        )
        body.instructorId = req.user.id
      }
      if (body.alsoOnline) {
        await this.#createHybrid(body, req, res)
        return
      }
      const { live } = await this.#createOne(body, req)
      /* Warm the academy slug cache before rendering. toDTO builds
         servesAcademies and every cohort's organizationSlug from it, and it is
         populated lazily — ensureOrgSlugs was awaited on the three READ
         endpoints and nowhere on a write. So on a freshly booted process the
         create and update responses came back with servesAcademies EMPTY,
         contradicting the field's own promise of at least one entry, until
         some unrelated list request happened to warm it. Harmless while no
         class was shared; it is the first thing an admin sees now that one
         can be. */
      await ensureOrgSlugs()
      sendSuccess(res, toDTO(live), 'Live class scheduled', 201)
    } catch (err: any) {
      if (err?.statusCode) {
        res.status(err.statusCode).json({ success: false, error: { code: err.code, message: err.message } })
        return
      }
      next(err)
    }
  }

  /* ── Hybrid class: in person, and online at the same time (plan.md §12) ──
     One request makes both, linked by hybridPairId. The ONLINE twin is made
     first: Google Meet is the step that can fail, and failing before anything
     exists means there is never half a hybrid class. The in-person class is
     made second and notifies students as any class does; the twin is made
     silent, so every enrolled student hears about the class once — not two
     in-app notices and two WhatsApps for one session. If the in-person class
     is refused, the twin is deleted through the ordinary delete, which also
     withdraws its Meet invite and removes a Mux stream. */
  async #createHybrid(body: any, req: Request, res: Response): Promise<void> {
    if (body.isOnline !== false) {
      throw new LiveClassError('HYBRID_NEEDS_IN_PERSON',
        'An online twin can only be added to an in-person class', 422)
    }
    const { alsoOnline, ...inPerson } = body as { alsoOnline: { type: 'external' | 'internal'; provider?: 'mux' | 'livekit'; sessionCapacity?: number } } & Record<string, any>
    const hybridPairId = new Types.ObjectId().toString()

    const { live: twin } = await this.#createOne({
      ...inPerson,
      isOnline:        true,
      location:        undefined,
      room:            undefined,
      type:            alsoOnline.type,
      provider:        alsoOnline.type === 'internal' ? alsoOnline.provider : undefined,
      sessionCapacity: alsoOnline.sessionCapacity,
      hybridPairId,
    } as any, req, undefined, { notifyStudents: false })

    let live
    try {
      ;({ live } = await this.#createOne({ ...inPerson, hybridPairId } as any, req))
    } catch (err) {
      const twinId = String((twin as any).id ?? (twin as any)._id)
      await this.service.delete(twinId).catch(cleanupErr =>
        logger.error({ err: cleanupErr, twinId }, 'hybrid class: online twin left behind after the in-person class failed'))
      throw err
    }
    await ensureOrgSlugs()
    sendSuccess(res, { ...toDTO(live), twin: toDTO(twin) }, 'Hybrid class scheduled', 201)
  }

  /* ── Repeat an existing class weekly ─────────────────
     Generates `weeks` additional LiveClass documents, one per week,
     each `7 * i` days after the source class's scheduledStart. All
     generated classes (and the source, if it didn't have one yet)
     share a seriesId so they can be identified as one recurring
     pattern — editing any single generated class afterwards is a
     normal, independent edit and never affects the others. ── */
  adminRepeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { LiveClassModel } = await import('@/models/schema.ts')
      const { Types } = await import('mongoose')
      const sourceId = req.params['id'] as string
      const { weeks } = req.body as { weeks: number }

      if (!Types.ObjectId.isValid(sourceId)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid live class id' } })
        return
      }
      const source = await LiveClassModel.findById(sourceId).lean()
      if (!source) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Live class not found' } })
        return
      }
      if (!(await this.#canManage(req, res, sourceId))) return
      /* Every copy assigns the source's instructor again, so a department's
         sub_admin is held to the instructor rule BEFORE seriesId is written to
         the source — #createOne asks it too, but only after that write. */
      await assertInstructorInDepartment(req, String(source.instructorId))

      let seriesId = (source as any).seriesId ? String((source as any).seriesId) : undefined
      if (!seriesId) {
        seriesId = new Types.ObjectId().toString()
        await LiveClassModel.findByIdAndUpdate(sourceId, { seriesId: new Types.ObjectId(seriesId) })
      }

      /* overflowSeatsLeft is a COUNTDOWN, not the overflow the class was
         configured with: every seat already drawn from it is missing. Copying
         it as if it were the configuration re-split every copy's pools, and
         the difference was silently absorbed into the host floor — the one
         place seatPool.service.ts says a difference must never land.

         Reconstructed the way the reconciler does it: what is left, plus what
         is currently held from it. */
      const { ClassBookingModel: CBM } = await import('@/models/schema.ts')
      const overflowHeld = await CBM.countDocuments({
        liveClassId: (source as { _id: unknown })._id,
        seatPoolKind: 'overflow',
        status: { $in: ['booked', 'attended'] },
      })
      const repeatOverflow = Math.max(0, Number((source as any).overflowSeatsLeft ?? 0) + overflowHeld)

      /* Every week checked against the mentor's time off before any is made — none rather than some (2026-10-23). */
      {
        const { firstTimeOffClash, notAvailableMessage } = await import('@/services/mentorTimeOff.service.ts')
        const spans = Array.from({ length: weeks }, (_, k) => {
          const d = new Date(source.scheduledStart); d.setDate(d.getDate() + 7 * (k + 1))
          return { start: d, durationMins: source.durationMins ?? 0 }
        })
        const clash = await firstTimeOffClash([String(source.instructorId)], spans)
        if (clash) {
          res.status(409).json({ success: false, error: { code: 'MENTOR_NOT_AVAILABLE', message: `${notAvailableMessage(clash)} — no weeks were added` } })
          return
        }
      }

      await ensureOrgSlugs()
      const created: unknown[] = []
      for (let i = 1; i <= weeks; i++) {
        const scheduledStart = new Date(source.scheduledStart)
        scheduledStart.setDate(scheduledStart.getDate() + 7 * i)

        const { live } = await this.#createOne({
          courseId:        String(source.courseId),
          title:           source.title,
          description:     source.description,
          scheduledStart,
          durationMins:    source.durationMins,
          /* A backup link rescued ONE class (switchToBackupLink); the weeks
             after it repeat as the class was planned — an in-app class as an
             in-app class, its room fields being still on the source. */
          type:            (source as { backupLink?: { previousType?: 'external' | 'internal' } }).backupLink?.previousType ?? source.type,
          /* An In-App Stream class repeats as an In-App Stream class. */
          provider:        (source as { provider?: 'mux' | 'livekit' }).provider,
          instructorId:    String(source.instructorId),
          sectionId:       source.sectionId ? String(source.sectionId) : undefined,
          sessionCapacity: source.sessionCapacity,
          language:        source.language,
          isOnline:        source.isOnline,
          location:        source.location,
          room:            source.room,
          /* A copy of a shared class is still a shared class. Dropping these
             produced host-only copies from a cross-academy original, silently
             — the guest academy's students simply found nothing on their
             schedule for the repeated weeks.

             Carrying them also supplies the authorisation: #createOne refuses
             a non-empty cohort list from anyone who is not a super admin, and
             this route has no requirePermission of its own, so copying was
             otherwise a way to mint cross-academy classes without the rank to
             author one. */
          ...(Array.isArray((source as any).guestCohorts) && (source as any).guestCohorts.length
            ? { guestCohorts: ((source as any).guestCohorts as Array<Record<string, unknown>>).map(c => ({
                organizationId: String(c['organizationId']),
                courseId:       String(c['courseId']),
                ...(c['sectionId'] ? { sectionId: String(c['sectionId']) } : {}),
                seatFloor:      Number(c['seatFloor'] ?? 0),
              })),
              overflowSeats: repeatOverflow,
              /* #canManage has already passed on the source, so this caller
                 may run this class. Copying its own cohorts is not a fresh
                 sharing decision and must not need super_admin — otherwise the
                 academy that owns a shared class cannot make it weekly. */
              inheritedCohorts: true }
            : {}),
          organizationId:  source.organizationId ? String(source.organizationId) : undefined,
        }, req, seriesId)
        created.push(toDTO(live))
      }

      sendSuccess(res, created, `${weeks} session${weeks === 1 ? '' : 's'} created`, 201)
    } catch (err: any) {
      if (err?.statusCode) {
        res.status(err.statusCode).json({ success: false, error: { code: err.code, message: err.message } })
        return
      }
      next(err)
    }
  }

  /* A programme-scoped caller (a sub_admin's programme, an instructor's
     category) manages only sessions of their own programme's courses.
     #canManage answers academy and ownership but not this, so every write
     path runs both. Answers 403 itself and returns false when outside. */
  #withinProgramme = async (req: Request, res: Response, id: string): Promise<boolean> => {
    const scope = req.user?.categoryScope as string | undefined
    if (!scope) return true
    const existing = await this.service.getById(id)
    const { CourseModel } = await import('@/models/schema.ts')
    const courseIdStr = isPopulated(existing.courseId as any) ? (existing.courseId as any).id : String(existing.courseId)
    const course = await CourseModel.findById(courseIdStr).select('program').lean()
    if (!course || (course as any).program !== scope) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only edit sessions for your category courses.' } })
      return false
    }
    return true
  }

  adminUpdate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id    = String(req.params['id'] ?? '')
      if (!(await this.#canManage(req, res, id))) return
      if (!(await this.#withinProgramme(req, res, id))) return
      const dto = req.body as Record<string, unknown>
      const data: Parameters<LiveClassService['update']>[1] = {}
      /* Read once, up here, because the cohort gate below has to compare the
         incoming set against what is actually stored rather than against the
         mere presence of a key. */
      const { LiveClassModel: LCM } = await import('@/models/schema.ts')
      const oldForCohorts = await LCM.findById(id)
        .select('guestCohorts courseId sectionId organizationId hostSeatsLeft sessionCapacity bookedCount').lean()
      /* "Both academies" on a shared course's class, as the edit form sends it:
         the cohorts it means are worked out here and then go through exactly
         the guestCohorts path below — same permission rule, same seat rules. */
      if (typeof dto['bothAcademies'] === 'boolean' && !Array.isArray(dto['guestCohorts']) && oldForCohorts) {
        const cur = oldForCohorts as any
        if (dto['bothAcademies']) {
          const sectionId = typeof dto['sectionId'] === 'string' ? (dto['sectionId'] || undefined) : (cur.sectionId ? String(cur.sectionId) : undefined)
          const courseId  = typeof dto['courseId'] === 'string' && dto['courseId'] ? dto['courseId'] : String(cur.courseId)
          const wanted = await this.service.bothAcademiesCohorts(courseId, sectionId, cur.organizationId)
          /* Keep a cohort already there as it is (its floor, its seats). */
          const stored = (cur.guestCohorts ?? []) as Array<Record<string, unknown>>
          dto['guestCohorts'] = wanted.map(w => {
            const had = stored.find(s => String(s['organizationId']) === w.organizationId)
            return had ? { organizationId: String(had['organizationId']), courseId: String(had['courseId']),
              ...(had['sectionId'] ? { sectionId: String(had['sectionId']) } : {}), seatFloor: Number(had['seatFloor'] ?? 0) } : w
          })
          /* First time this class is shared: the whole free room becomes the
             common overflow, as at create. */
          if (typeof cur.hostSeatsLeft !== 'number' && (dto['guestCohorts'] as unknown[]).length) {
            const cap = typeof dto['sessionCapacity'] === 'number' ? dto['sessionCapacity'] : (cur.sessionCapacity ?? 30)
            dto['overflowSeats'] = Math.max(0, cap - (cur.bookedCount ?? 0))
          }
        } else {
          dto['guestCohorts'] = []
        }
      }
      if (typeof dto['title']             === 'string')  data.title             = dto['title']
      if (typeof dto['description']       === 'string')  data.description       = dto['description']
      if (typeof dto['scheduledStart']    === 'string')  data.scheduledStart    = new Date(dto['scheduledStart'])
      if (typeof dto['durationMins']      === 'number')  data.durationMins      = dto['durationMins']
      if (typeof dto['meetingUrl']        === 'string')  data.meetingUrl        = dto['meetingUrl']
      if (typeof dto['recordingUrl']      === 'string')  data.recordingUrl      = dto['recordingUrl'] || undefined
      if (typeof dto['status']            === 'string')  data.status            = dto['status'] as any
      if (typeof dto['sessionCapacity']   === 'number')  data.sessionCapacity   = dto['sessionCapacity']
      if (typeof dto['mentorNotes']       === 'string')  data.mentorNotes       = dto['mentorNotes']
      /* Re-parenting is validated against the TARGET, not just the current
         session (P-16). #canManage above checked the session as it stands;
         these two fields decide who may attend and who owns it, and were
         copied from the body unchecked — so an instructor could attach their
         session to any course on the platform, and an org admin could move one
         across the academy boundary.

         assertCourseEditable applies tenancy then ownership, so a legitimate
         move between courses the caller already administers still passes. */
      if (typeof dto['courseId'] === 'string') {
        const existing      = await this.service.getById(id)
        const currentCourse = isPopulated(existing.courseId as any)
          ? (existing.courseId as any).id
          : String(existing.courseId)
        /* Only a genuine MOVE needs re-validating; re-submitting the course the
           session already belongs to is a no-op the caller has already been
           cleared for by #canManage. */
        if (dto['courseId'] !== currentCourse) {
          /* Readable, not editable: the other academy's admins may move their
             class onto a course shared by both academies. Instructors must
             still own it. */
          await this.sections.assertCourseReadable(
            dto['courseId'], req.user!.id, req.user!.role, req.user!.categoryScope,
          )
        }
        data.courseId = dto['courseId']
      }

      /* An instructor is always the instructor of record for their own
         sessions — mirrors adminCreate, which forces the same thing. */
      if (typeof dto['instructorId'] === 'string' && req.user?.role !== 'instructor') {
        /* Only a CHANGE of instructor is held to the department (plan.md §10,
           R5): re-saving the form re-sends the current one, and a class an
           admin staffed from another department must stay editable. */
        const current = await LCM.findById(id).select('instructorId').lean<{ instructorId?: unknown }>()
        if (String(current?.instructorId ?? '') !== dto['instructorId']) {
          await assertInstructorInDepartment(req, dto['instructorId'])
        }
        data.instructorId = dto['instructorId']
      }
      if (typeof dto['sectionId']         === 'string')  data.sectionId         = dto['sectionId']
      if (typeof dto['language']          === 'string')  data.language          = dto['language']
      if (typeof dto['isOnline']          === 'boolean') data.isOnline          = dto['isOnline']
      if (typeof dto['location']          === 'string')  data.location          = dto['location']
      if (typeof dto['room']              === 'string')  data.room              = dto['room']
      if (typeof dto['rescheduleReason']  === 'string')  data.rescheduledReason = dto['rescheduleReason']

      /* ── COHORTS ON THE EDIT PATH ──────────────────────────────────────
         Gated on a NON-EMPTY array, and only when it actually differs from
         what is stored. The edit modal re-sends its entire form on every
         save, so refusing on the key's mere presence would break every
         ordinary edit — a title change, a reschedule — for every admin who
         may not change sharing, on every class in the panel.

         Comparing against the stored set means re-sending a class's own
         cohorts unchanged is a no-op that anyone allowed to edit the class may
         perform, while actually changing who it is shared with is a
         super-admin-or-admin decision — same pair as create, above. */
      if (Array.isArray(dto['guestCohorts'])) {
        const incoming = dto['guestCohorts'] as Array<Record<string, unknown>>
        const stored   = ((oldForCohorts as any)?.guestCohorts ?? []) as Array<Record<string, unknown>>
        const shape = (c: Record<string, unknown>) => [
          String(c['organizationId'] ?? ''), String(c['courseId'] ?? ''),
          String(c['sectionId'] ?? ''), Number(c['seatFloor'] ?? 0),
        ].join('|')
        const same =
          incoming.length === stored.length &&
          [...incoming].map(shape).sort().join(',') === [...stored].map(shape).sort().join(',')

        if (!same) {
          if (!['super_admin', 'admin'].includes(req.user?.role ?? '')) {
            throw new LiveClassError('CROSS_ACADEMY_FORBIDDEN',
              'Only an admin or super admin can change which academies a class is shared with', 403)
          }
          data.guestCohorts = incoming as any
        }
      }
      if (typeof dto['overflowSeats'] === 'number') data.overflowSeats = dto['overflowSeats']

      /* ── Tell the people who booked (feature: change notifications) ──────
         Snapshot BEFORE the update so old and new can be compared. Three
         changes matter to somebody holding a booking: the session was
         cancelled, the time moved, or the instructor changed.

         The instructor case did not exist until now, and it is the one a
         student is most likely to care about after the time — people book a
         session because of who is teaching it. */
      const { LiveClassModel } = await import('@/models/schema.ts')
      const oldSession = await LiveClassModel.findById(id).lean()

      /* Cancelling needs a reason (2026-10-27): students are told it, and
         staff see who cancelled and when. Only on the change to cancelled —
         re-saving a class that is already cancelled asks for nothing. */
      if (data.status === 'cancelled' && oldSession && oldSession.status !== 'cancelled') {
        const reason = typeof dto['cancelReason'] === 'string' ? dto['cancelReason'].trim() : ''
        if (reason.length < 3) {
          throw new LiveClassError('CANCEL_REASON_REQUIRED', 'Please say why this class is cancelled — students will see it.', 400)
        }
        /* And who caused it (2026-11-09): only a mentor-caused cancellation counts against the mentor in Root's KPIs. */
        const cause = dto['cancelCause']
        if (cause !== 'mentor' && cause !== 'student' && cause !== 'admin' && cause !== 'system') {
          throw new LiveClassError('CANCEL_CAUSE_REQUIRED', 'Please say who caused the cancellation: the mentor, the students (or low booking), admin (a schedule change), or the system.', 400)
        }
        const { UserModel } = await import('@/models/schema.ts')
        const actor = await UserModel.findById(req.user!.id).select('name email').lean<{ name?: string; email?: string }>()
        Object.assign(data, {
          cancelReason:    reason,
          cancelledAt:     new Date(),
          cancelledBy:     req.user!.id,
          cancelledByName: actor?.name ?? actor?.email ?? req.user!.email,
          cancelCause:     cause,
        })
      }

      const live = await this.service.update(id, data)

      const wasCancelled   = oldSession?.status !== 'cancelled' && data.status === 'cancelled'

      /* An online + offline pair is one class (2026-12-17): cancelling either half cancels the other with the same
         reason, unless the admin chose "Only this half" (cancelPair: false), e.g. the venue fell through and the
         class goes on online. Left running, the other half showed as a live class on every mentor calendar (LMS,
         the CRMs, Root, CS Portal) beside its cancelled twin. Same update path, so its Meet, HRMS pod and booked
         students follow. */
      const pairId = (oldSession as { hybridPairId?: unknown } | null)?.hybridPairId
      if (wasCancelled && pairId && dto['cancelPair'] !== false) {
        const twins = await LiveClassModel.find({ hybridPairId: pairId, _id: { $ne: oldSession!._id }, status: { $nin: ['cancelled', 'ended'] } })
          .select('_id title scheduledStart instructorId').lean()
        const d = data as { cancelReason?: string; cancelledAt?: Date; cancelledBy?: string; cancelledByName?: string; cancelCause?: 'mentor' | 'student' | 'admin' | 'system' }
        for (const twin of twins) {
          const twinId = String(twin._id)
          await this.service.update(twinId, {
            status: 'cancelled', cancelReason: d.cancelReason, cancelledAt: d.cancelledAt,
            cancelledBy: d.cancelledBy, cancelledByName: d.cancelledByName, cancelCause: d.cancelCause,
          })
          void notifyBookedStudents({
            liveClassId: twinId, title: twin.title ?? live.title, oldStart: twin.scheduledStart, newStart: twin.scheduledStart,
            wasCancelled: true, wasRescheduled: false, instructorChanged: false,
            oldInstructorId: twin.instructorId ? String(twin.instructorId) : undefined, cancelReason: d.cancelReason,
          }).catch(err => logger.error({ err, liveClassId: twinId }, 'pair twin cancel notification failed'))
        }
      }
      const wasRescheduled = !!data.scheduledStart && !!oldSession?.scheduledStart &&
        new Date(oldSession.scheduledStart).getTime() !== new Date(data.scheduledStart).getTime()
      const oldInstructorId = oldSession?.instructorId ? String(oldSession.instructorId) : undefined
      const instructorChanged = !!data.instructorId && !!oldInstructorId &&
        String(data.instructorId) !== oldInstructorId

      /* Everything that is NOT Critical, so that no edit passes silently.

         Compared against the session as it stood, not against whether the
         field was present in the request: an admin re-saving a form sends
         every field back, so "was it in the body" would report a change on
         every save and bury the real ones. */
      const changed = (k: string, incoming: unknown) =>
        incoming !== undefined && String(incoming ?? '') !== String((oldSession as any)?.[k] ?? '')

      const linkChanged = changed('meetingUrl', data.meetingUrl)

      /* Field name -> what a student would call it. Anything not listed is
         staff-facing (mentor notes, stream ids) and stays out of the message
         while still being logged by the audit trail. */
      const MINOR_LABELS: Record<string, string> = {
        title:           'the title',
        description:     'the description',
        durationMins:    'the length',
        sessionCapacity: 'the number of seats',
        location:        'the location',
        room:            'the room',
      }
      const minorChanges = Object.entries(MINOR_LABELS)
        .filter(([k]) => changed(k, (data as any)[k]))
        .map(([, label]) => label)

      if (linkChanged || minorChanges.length) {
        void notifySessionEdited({
          liveClassId: id,
          title:       live.title,
          linkChanged,
          minorChanges,
        }).catch(err => logger.error({ err, liveClassId: id }, 'session edit notification failed'))
      }

      if (wasCancelled || wasRescheduled || instructorChanged) {
        void notifyBookedStudents({
          liveClassId:   id,
          title:         live.title,
          oldStart:      oldSession?.scheduledStart ?? live.scheduledStart,
          newStart:      live.scheduledStart,
          wasCancelled,
          wasRescheduled,
          instructorChanged,
          oldInstructorId,
          newInstructorId: instructorChanged ? String(data.instructorId) : undefined,
          cancelReason:    wasCancelled ? (data as { cancelReason?: string }).cancelReason : undefined,
        }).catch(err => logger.error({ err, liveClassId: id }, 'live class change notification failed'))
      }

      /* Warm the academy slug cache before rendering. toDTO builds
         servesAcademies and every cohort's organizationSlug from it, and it is
         populated lazily — ensureOrgSlugs was awaited on the three READ
         endpoints and nowhere on a write. So on a freshly booted process the
         create and update responses came back with servesAcademies EMPTY,
         contradicting the field's own promise of at least one entry, until
         some unrelated list request happened to warm it. Harmless while no
         class was shared; it is the first thing an admin sees now that one
         can be. */
      await ensureOrgSlugs()
      sendSuccess(res, toDTO(live), 'Live class updated')
    } catch (err) { next(err) }
  }

  adminDelete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id    = String(req.params['id'] ?? '')
      if (!(await this.#canManage(req, res, id))) return
      const scope = req.user?.categoryScope as string | undefined
      if (scope) {
        const live = await this.service.getById(id)
        const { CourseModel } = await import('@/models/schema.ts')
        const courseIdStr = isPopulated(live.courseId as any) ? (live.courseId as any).id : String(live.courseId)
        const course = await CourseModel.findById(courseIdStr).select('program').lean()
        if (!course || (course as any).program !== scope) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only delete sessions for your category courses.' } }); return
        }
      }
      await this.service.delete(id)
      sendSuccess(res, null, 'Live class deleted')
    } catch (err) { next(err) }
  }

  adminStart = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params['id'] ?? '')
      if (!(await this.#canManage(req, res, id))) return
      const live = await this.service.startStream(id)
      sendSuccess(res, toDTO(live), 'Stream started')
    } catch (err) { next(err) }
  }

  adminEnd = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params['id'] ?? '')
      if (!(await this.#canManage(req, res, id))) return
      const live = await this.service.endStream(id)
      sendSuccess(res, toDTO(live), 'Stream ended')
    } catch (err) { next(err) }
  }

  adminGetStreamCredentials = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const creds = await this.service.getStreamCredentials(String(req.params['id'] ?? ''))
      sendSuccess(res, creds)
    } catch (err) { next(err) }
  }

  adminRecreate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params['id'] ?? '')
      if (!(await this.#canManage(req, res, id))) return
      const live = await this.service.recreateStream(id)
      sendSuccess(res, toDTO(live), 'Stream credentials recreated')
    } catch (err) { next(err) }
  }

  /* ── Backup link — the instructor cannot get into the class's room ──────
     GET  what the Backup dialog shows first: the room the class has now and
          who a generated Meet would make co-host.
     POST { mode: 'generate' } | { mode: 'paste', url } — swap it in.
     Exactly the gate of editing the class (#canManage + #withinProgramme):
     its academy's staff within their programme, and the instructor it names.
     See LiveClassService.switchToBackupLink. */
  adminBackupLinkInfo = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params['id'] ?? '')
      if (!(await this.#canManage(req, res, id))) return
      if (!(await this.#withinProgramme(req, res, id))) return
      sendSuccess(res, await this.service.backupLinkInfo(id))
    } catch (err) { next(err) }
  }

  adminBackupLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params['id'] ?? '')
      if (!(await this.#canManage(req, res, id))) return
      if (!(await this.#withinProgramme(req, res, id))) return
      const body = req.body as { mode: 'generate' | 'paste'; url?: string }
      const r = await this.service.switchToBackupLink(id, { mode: body.mode, url: body.url, actorId: req.user!.id })

      /* Booked students: the same in-app notice as a link changed in Edit. It
         opens the class, whose Join now leads to the new room. */
      void notifySessionEdited({ liveClassId: id, title: r.live.title, linkChanged: true, minorChanges: [] })
        .catch(err => logger.error({ err, liveClassId: id }, 'backup link: student notice failed'))

      /* The instructor is the one who could not get in, and is waiting to teach
         now — so the link goes to their inbox whatever their schedule-mail
         preference says. */
      if (r.instructor) {
        const instructor = r.instructor
        void (async () => {
          await ensureOrgSlugs().catch(() => {})
          const { sendInstructorBackupLink } = await import('@/services/email.service.ts')
          const { LiveClassModel } = await import('@/models/schema.ts')
          const pod = (await LiveClassModel.findById(id).select('pod').lean() as { pod?: { state?: string; roomName?: string } } | null)?.pod ?? null
          await sendInstructorBackupLink(instructor.email, instructor.name, r.live.title, r.live.scheduledStart, r.url,
            r.cohost, orgSlugFor((r.live as { organizationId?: unknown }).organizationId), { classId: id, pod })
        })().catch(err => logger.error({ err, liveClassId: id }, 'backup link: instructor email failed'))
      }

      sendSuccess(res, {
        id, url: r.url, mode: r.mode, previousType: r.previousType,
        cohost: r.cohost ?? null, instructorEmailed: !!r.instructor,
      }, 'Backup link is live')
    } catch (err) { next(err) }
  }
}
