import { teacherMatch, teacherFilter } from '@/utils/teaching.ts'
import crypto from 'node:crypto'
import mongoose from 'mongoose'
import { UserModel, RoleModel, OrganizationModel, MENTOR_MEETING_CATEGORIES, type MentorMeetingCategory } from '@/models/schema.ts'
import { hashPassword } from '@/utils/hash.ts'
import type { MeetSpaceRecord } from '@/services/googleMeet.service.ts'

/**
 * Answering the Root portal's questions about this server's people.
 *
 * The portal decides who may open what across the estate. It could sign
 * somebody in here and nothing more: the role it recorded was whatever an
 * administrator typed into a box, nothing checked it against this server, and
 * the two could drift apart indefinitely.
 *
 * Two things about this application shape what follows.
 *
 * A person's role here is the enum on their account — student, instructor,
 * admin and so on. There is also a Role collection, but that is a permission
 * *narrowing* applied through customRoleId on top of the base role, and
 * leaving it unset means unrestricted within that role rather than no access.
 * Offering both through one field would make "set their role" mean two
 * different things depending on which was picked, so only the base roles are
 * offered. Custom roles stay where they are managed, in this application.
 *
 * And this server holds more than one organization — Dubai and Bangalore —
 * so every question about a person is asked about one of them.
 */

/**
 * Refusals from here, shaped the way this application shapes them.
 *
 * A plain Error with a statusCode property looks right and is not: the error
 * middleware matches on class, so everything fell through to INTERNAL_ERROR
 * and "belongs to a different organization" was reported as a server fault.
 */
export class PortalError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message)
    this.name = 'PortalError'
  }
}

const httpError = (message: string, statusCode: number) => {
  const code =
    statusCode === 404 ? 'NOT_FOUND' :
    statusCode === 409 ? 'CONFLICT' :
    statusCode === 403 ? 'FORBIDDEN' : 'VALIDATION_ERROR'
  return new PortalError(code, message, statusCode)
}

/** The portal's 409 for a time the mentor marked as time off (services/mentorTimeOff.service.ts). */
async function refuseOverTimeOff(mentorId: unknown, start: Date, durationMins: number): Promise<void> {
  const { firstTimeOffClash, notAvailableMessage } = await import('@/services/mentorTimeOff.service.ts')
  const clash = await firstTimeOffClash([String(mentorId)], [{ start, durationMins }])
  if (clash) throw httpError(notAvailableMessage(clash), 409)
}

/**
 * The roles somebody can be given here, described rather than enumerated.
 *
 * These are not rows in a table: they are the values the account's `role`
 * field may take, and what each one means lives in this application's code.
 * The portal shows the description beside the name so that choosing one is a
 * decision about what somebody will be able to do.
 */
const BASE_ROLES: { key: string; description: string }[] = [
  { key: 'student',     description: 'Takes courses. Cannot open the admin portal.' },
  { key: 'instructor',  description: 'Teaches and manages their own courses.' },
  { key: 'support',     description: 'Helps learners; no course authoring.' },
  { key: 'sub_admin',   description: 'Administers within the limits of an assigned custom role.' },
  { key: 'admin',       description: 'Administers this organization.' },
  { key: 'super_admin', description: 'Everything, everywhere. Bypasses every permission check.' },
]

/** Which organization, insisted upon rather than assumed. */
async function resolveOrg(remoteOrgId?: string) {
  if (!remoteOrgId) {
    throw httpError(
      'This server holds more than one organization, so the portal must say which — set LMS_REMOTE_ORG_ID on its side.',
      400,
    )
  }
  if (!mongoose.isValidObjectId(remoteOrgId)) {
    throw httpError(`"${remoteOrgId}" is not a valid organization id`, 400)
  }
  const org = await OrganizationModel.findById(remoteOrgId).select('name slug')
  if (!org) throw httpError('No such organization on this server', 404)
  return org
}

export interface PortalRole {
  key: string
  name: string
  description: string
  permissions: string[]
  isSystem: boolean
}

/**
 * The roles this server offers.
 *
 * Not scoped to an organization, because they are not: the enum is the same
 * everywhere on this server. Asking for an organization here would add a way
 * to fail for no gain.
 */
export function listRolesForPortal(): { organization: string; roles: PortalRole[] } {
  return {
    organization: 'Delta LMS',
    roles: BASE_ROLES.map((r) => ({
      key: r.key,
      // Underscores are how the value is stored, not how anybody says it.
      name: r.key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: r.description,
      permissions: [],
      isSystem: true,
    })),
  }
}

export interface PortalUserState {
  exists: boolean
  inOrganization: boolean
  name: string
  email: string
  status: string
  membershipStatus: string | null
  roleKey: string | null
  roleName: string | null
  permissions: string[]
  lastLoginAt: string | null
}

/**
 * What an account actually holds here, right now.
 *
 * "Does not exist" is an answer rather than an error: the portal asks this
 * about everybody it knows, and most will have no account here.
 *
 * Somebody may exist on this server and belong to the other organization.
 * That is reported rather than hidden — it is the more interesting finding,
 * and calling it "no account" would invite creating a second one.
 */
export async function describeUserForPortal(input: {
  email: string
  remoteOrgId?: string
}): Promise<PortalUserState> {
  const org = await resolveOrg(input.remoteOrgId)
  const email = input.email.toLowerCase().trim()
  if (!email) throw httpError('email is required', 400)

  const blank: PortalUserState = {
    exists: false, inOrganization: false, name: '', email, status: '',
    membershipStatus: null, roleKey: null, roleName: null, permissions: [], lastLoginAt: null,
  }

  const user = await UserModel.findOne({ email }).lean()
  if (!user) return blank

  const here = String(user.organizationId ?? '') === String(org._id)
  const status = user.isActive === false ? 'inactive' : 'active'

  /* A custom role is a narrowing on top of the base role. It is not settable
     from here, but it is worth reporting: somebody reading the portal should
     see that this account is restricted beyond what its role name implies. */
  let permissions: string[] = []
  if (here && user.customRoleId) {
    const custom = await RoleModel.findById(user.customRoleId).select('name').lean()
    if (custom) permissions = [`limited by the custom role "${custom.name}"`]
  }

  return {
    exists: true,
    inOrganization: here,
    name: user.name ?? '',
    email: user.email,
    status,
    membershipStatus: here ? status : null,
    roleKey: here ? user.role ?? null : null,
    roleName: here ? (user.role ?? '').replace(/_/g, ' ') : null,
    permissions,
    lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
  }
}

/** The role, matched the way a person would write it. */
function findRole(name: string): string {
  const wanted = name.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const hit = BASE_ROLES.find((r) => r.key === wanted)
  if (hit) return hit.key
  throw httpError(
    `No role "${name.trim()}" here. Available: ${BASE_ROLES.map((r) => r.key).join(', ')}.`,
    400,
  )
}

/**
 * Change what somebody is here, because the portal said so.
 *
 * Only within the organization named, and creates nothing: provisioning is
 * its own call, and an edit that created accounts as a side effect would turn
 * a typo in an email address into a second person.
 */
export async function setUserRoleFromPortal(input: {
  email: string
  role?: string
  status?: string
  remoteOrgId?: string
}): Promise<{ detail: string; roleKey: string; membershipStatus: string }> {
  const org = await resolveOrg(input.remoteOrgId)
  const email = input.email.toLowerCase().trim()
  if (!email) throw httpError('email is required', 400)
  if (!input.role && !input.status) {
    throw httpError('Nothing to change: give a role, a status, or both', 400)
  }

  const user = await UserModel.findOne({ email })
  if (!user) throw httpError(`${email} has no account on this server — create one first`, 404)
  if (String(user.organizationId ?? '') !== String(org._id)) {
    throw httpError(`${email} belongs to a different organization on this server`, 409)
  }

  const changes: string[] = []

  if (input.role) {
    const role = findRole(input.role)
    if (user.role !== role) {
      /* Only an instructor may be lent to the other academy, and the schema
         enforces it on save — so moving somebody off instructor has to let go
         of that first, or the change is refused with a message about a flag
         nobody set from here. */
      if (user.sharedAcrossOrgs && role !== 'instructor') user.sharedAcrossOrgs = false
      user.role = role as typeof user.role
      changes.push(`role to ${role}`)
    }
  }

  if (input.status) {
    const status = input.status.trim().toLowerCase()
    if (status !== 'active' && status !== 'inactive') {
      throw httpError(`"${status}" is not a status here`, 400)
    }
    const wanted = status === 'active'
    if (user.isActive !== wanted) {
      user.isActive = wanted
      changes.push(`status to ${status}`)
    }
  }

  if (changes.length) await user.save()

  return {
    detail: changes.length
      ? `Changed ${email}'s ${changes.join(' and ')} in ${org.name}`
      : `${email} already held that in ${org.name}`,
    roleKey: user.role ?? '',
    membershipStatus: user.isActive === false ? 'inactive' : 'active',
  }
}

/**
 * Create an account here, because a root admin asked.
 *
 * Signing in from the portal deliberately refuses an unknown person: this
 * server believes what the portal vouches for, so an account appearing
 * because a token arrived would turn a spoofed portal into an instant
 * account. That refusal stands; this is the other half, decided on purpose.
 *
 * The password is random and nobody is told it, including whoever asked for
 * the account — they arrive through the portal and never type one here.
 */
export async function provisionFromPortal(input: {
  email: string
  name: string
  role: string
  remoteOrgId?: string
}): Promise<{ created: boolean; userId: string; detail: string }> {
  const org = await resolveOrg(input.remoteOrgId)
  const email = input.email.toLowerCase().trim()
  if (!email) throw httpError('email is required', 400)

  const role = findRole(input.role)

  const existing = await UserModel.findOne({ email })
  if (existing) {
    if (String(existing.organizationId ?? '') === String(org._id)) {
      // Idempotent: the portal retries, and an administrator clicking twice
      // should not be an error they have to interpret.
      return {
        created: false,
        userId: String(existing._id),
        detail: `${email} already has an account in ${org.name}`,
      }
    }
    throw httpError(`${email} already exists on this server, in a different organization`, 409)
  }

  const user = await UserModel.create({
    organizationId: org._id,
    name: input.name?.trim() || email.split('@')[0],
    email,
    passwordHash: await hashPassword(crypto.randomBytes(24).toString('hex')),
    role,
    isActive: true,
    /* Verified on purpose: they were vouched for by the portal, and leaving
       them unverified would send them looking for a confirmation email that
       the portal's whole point is to avoid. */
    isVerified: true,
  })

  return {
    created: true,
    userId: String(user._id),
    detail: `Created ${email} in ${org.name} as ${role}`,
  }
}

export interface PortalUserSummary {
  email: string
  exists: boolean
  inOrganization: boolean
  name: string
  status: string
  roleKey: string | null
  roleName: string | null
}

/**
 * At most this many addresses in one question.
 *
 * The portal asks about a page of its user list, which is twenty-five. The cap
 * is far above that so it never has to think about the limit, and low enough
 * that this endpoint cannot become a way to sweep every learner on this server
 * one large request at a time.
 */
const MAX_EMAILS = 500

/**
 * The same question as describeUserForPortal, asked about many people at once.
 *
 * The portal shows a column saying which systems each person actually has an
 * account on, across a page of its user list. Asked one at a time that is
 * twenty-five requests to each system for a single screen, so it is asked once
 * instead.
 *
 * Still scoped to one organization, for the same reason the single lookup is.
 * Somebody who exists on this server but belongs to the other organization is
 * reported as not a member rather than as absent — calling that "no account"
 * would invite creating a second one, in bulk.
 *
 * Permissions are left out, and with them the per-account custom-role lookup:
 * that is a query per person, which is exactly what asking once is meant to
 * avoid. A column showing which systems somebody is on does not use them, and
 * whoever wants them opens that one person, where /user gives the full picture.
 *
 * Every address asked about comes back, including the ones with no account.
 * The portal has to tell "asked, and there is nobody" apart from "never
 * answered" — those mean opposite things on its screen.
 */
export async function describeManyForPortal(input: {
  emails: unknown
  remoteOrgId?: string
}): Promise<{ accounts: PortalUserSummary[] }> {
  const org = await resolveOrg(input.remoteOrgId)

  if (!Array.isArray(input.emails)) {
    throw httpError('emails must be a list of addresses', 400)
  }

  // Normalised and de-duplicated the same way a single lookup is, so that
  // asking about 'A@x.com' and 'a@x.com ' is one question, answered once.
  const wanted: string[] = []
  const seen = new Set<string>()
  for (const raw of input.emails) {
    if (typeof raw !== 'string') continue
    const email = raw.toLowerCase().trim()
    if (!email || seen.has(email)) continue
    seen.add(email)
    wanted.push(email)
  }

  if (wanted.length === 0) return { accounts: [] }
  if (wanted.length > MAX_EMAILS) {
    throw httpError(`At most ${MAX_EMAILS} addresses at a time, and ${wanted.length} were asked for`, 400)
  }

  // One query however many were asked for.
  const users = await UserModel.find({ email: { $in: wanted } }).lean()
  const byEmail = new Map(users.map((u) => [String(u.email).toLowerCase(), u]))

  return {
    accounts: wanted.map((email) => {
      const user = byEmail.get(email)
      if (!user) {
        return {
          email, exists: false, inOrganization: false,
          name: '', status: '', roleKey: null, roleName: null,
        }
      }
      const here = String(user.organizationId ?? '') === String(org._id)
      const status = user.isActive === false ? 'inactive' : 'active'
      return {
        email,
        exists: true,
        inOrganization: here,
        name: user.name ?? '',
        status,
        roleKey: here ? user.role ?? null : null,
        roleName: here ? (user.role ?? '').replace(/_/g, ' ') : null,
      }
    }),
  }
}

/**
 * The zone those "HH:MM" slots have always meant.
 *
 * `IAvailabilitySlot` stores start and end as bare strings with nothing
 * recording a zone, so they have only ever been readable as local time in the
 * academy's own — which is this. Said out loud here because the portal shows
 * systems across several zones, and a slot rendered in the wrong one is off by
 * ninety minutes while looking perfectly reasonable.
 *
 * The classes alongside them are real timestamps and carry no such ambiguity,
 * which is exactly why this has to be stated rather than assumed: the two
 * halves of one calendar would otherwise disagree with each other quietly.
 */
const AVAILABILITY_TIMEZONE = 'Asia/Dubai'

/** The widest window this will answer for in one question. */
const MAX_WINDOW_DAYS = 62

export interface PortalMentorClass {
  id: string
  /** Null when the class belongs to another academy — see below. */
  title: string | null
  startsAt: string
  durationMins: number
  status: string
  booked: number
  capacity: number
  /** Whether this class belongs to the academy that asked. */
  mine: boolean
  /* The course and module it is a class of — for the calendars' Course and Module filters (the user, 2026-10-09).
     Like the title, only for the asking academy's own classes: another academy's are null. */
  courseId: string | null
  course: string | null
  moduleId: string | null
  module: string | null
  /* Where it is held, for a screen that tells mentors where to go (Root's Class TV, 2026-11-14): whether it is
     online, the place — the pod or room booked for it in the HRMS, else the room typed on the class, else an
     in-person class's venue ('' when there is none) — and the academy the class itself belongs to (a lent mentor
     teaches in both). The place like the title: only for the asking academy's own classes. */
  online: boolean
  place: string | null
  academy: string | null
  /* Online + offline as a linked pair (2026-12-14): an online class and its in-person twin are listed ONCE, as
     the online class — booked/capacity are both halves together, place is the twin's room — with the seats of
     each half here. Absent on any other class. */
  inPersonToo?: true
  bookedOnline?: number
  bookedInPerson?: number
}

export interface PortalMentor {
  id: string
  name: string
  email: string
  /** Lent to this academy rather than belonging to it. */
  shared: boolean
  /** The academy the mentor belongs to — the portal's calendar shows both academies' (2026-10-15). */
  academy: { id: string; name: string } | null
  slots: { dayOfWeek: number; startTime: string; endTime: string }[]
  classes: PortalMentorClass[]
  /* Time booked with this mentor that is not a class. Carried beside the
     classes rather than merged into them: they are different things, and a
     screen that wants to show them differently should not have to guess
     which is which. Leaving them out entirely would be worse — the calendar
     would show somebody free during a meeting. */
  meetings: {
    id: string
    title: string
    kind: string
    /** course_pitch | overview | other | course_upgrade | overall_assessment, or '' (2026-10-25). */
    category: string
    /** A Course Upgradation meeting's course, '' otherwise (2026-11-09). */
    course: string
    startsAt: string
    durationMins: number
    /* Names only in the listing. The calendar needs to say who, not how to
       reach them, and addresses on a screen anybody in the academy can open is
       more than that question asks for. */
    attendeeNames: string[]
    /* Who arranged it. The portal decides from this whether the person looking
       may change it — they made it, or they administer the portal. */
    bookedByEmail: string
    /* In a room rather than on a call, and which room — a place, not a way to
       reach anybody, so it is as fit for the listing as the title. */
    inPerson: boolean
    location: string
    /* A staff meeting (2026-11-14): it has other mentors in it, and comes under each of them as well as under its
       own mentor — they are all busy then. `mentorName`: whose meeting it is, for the calendars of the others. */
    staffMeeting: boolean
    mentorName: string
  }[]
  /* When the mentor can't be booked (2026-10-23) — drawn as "Not available"; every booking over it is refused. */
  timeOff: import('@/services/mentorTimeOff.service.ts').TimeOffDTO[]
}

/**
 * Who teaches here, when they are free, and what is already in the diary.
 *
 * Two different things, deliberately both: the recurring slots are the pattern
 * somebody set — "Tuesdays, nine to twelve" — and the classes are what has
 * actually been booked into it. Either alone answers half of "who is free on
 * Thursday", and the half it leaves out is the half that matters.
 *
 * Mentors are the instructors this academy may see: its own, plus the ones
 * lent to it. That is the same rule the LMS applies everywhere else for shared
 * instructors, rather than a second definition invented here.
 *
 * Every class in the window comes back, including ones belonging to the other
 * academy — but those arrive without a title. An hour a mentor is teaching is
 * an hour they are not free, and hiding the class entirely would show them as
 * available and have somebody book over it. Naming it would hand one academy
 * the other's timetable. So the time is shared and the subject is not.
 */
export async function listMentorsForPortal(input: {
  remoteOrgId?: string
  from?: string
  to?: string
  /* Every academy's mentors, not only this one's and the lent ones (the portal's Mentor Calendar, 2026-10-15: one
     company runs both academies, so its staff book Dubai's and Bangalore's mentors alike) — each with its academy,
     and every class with its title, course and module. */
  allAcademies?: boolean
  /* Whose time off comes with its reason (2026-10-23): 'all' (an admin, a portal that sorts it out itself), one
     mentor's email (an instructor looking — their own), or nobody's (the default: "Not available" only). */
  timeOffReasonsFor?: 'all' | string
}): Promise<{ timezone: string; from: string; to: string; mentors: PortalMentor[] }> {
  const org = await resolveOrg(input.remoteOrgId)
  const all = input.allAcademies === true

  const from = input.from ? new Date(input.from) : new Date()
  if (Number.isNaN(from.getTime())) throw httpError('from is not a date', 400)

  const to = input.to ? new Date(input.to) : new Date(from.getTime() + 7 * 864e5)
  if (Number.isNaN(to.getTime())) throw httpError('to is not a date', 400)
  if (to <= from) throw httpError('to must be after from', 400)
  if (to.getTime() - from.getTime() > MAX_WINDOW_DAYS * 864e5) {
    throw httpError(`At most ${MAX_WINDOW_DAYS} days at a time`, 400)
  }

  const { UserModel, MentorAvailabilityModel } = await import('@/models/schema.ts')
  const { LiveClassModel, MentorMeetingModel } = await import('@/models/schema.ts')

  const mentors = await UserModel.find(teacherFilter(
    all ? {} : { $or: [{ organizationId: org._id }, { sharedAcrossOrgs: true }] },
  ))
    .select('name email organizationId sharedAcrossOrgs')
    .lean()
  const academyNames = new Map(
    (await OrganizationModel.find({ _id: { $in: [...new Set(mentors.map((m) => String(m.organizationId ?? '')).filter(Boolean))] } }).select('name').lean())
      .map((o) => [String(o._id), String((o as { name?: string }).name ?? '')]),
  )

  if (mentors.length === 0) {
    return { timezone: AVAILABILITY_TIMEZONE, from: from.toISOString(), to: to.toISOString(), mentors: [] }
  }

  const ids = mentors.map((m) => m._id)

  // Both sides fetched once for the whole list rather than per mentor.
  const { timeOffBetween, timeOffDTO } = await import('@/services/mentorTimeOff.service.ts')
  const [availability, classes, meetings, timeOff] = await Promise.all([
    MentorAvailabilityModel.find({ mentorId: { $in: ids } }).lean(),
    LiveClassModel.find({
      /* Theirs to teach, or co-mentored (a Program's) — a co-mentor is busy then too. */
      $or: [{ instructorId: { $in: ids } }, { coInstructorIds: { $in: ids } }],
      scheduledStart: { $gte: from, $lte: to },
    })
      .select('title instructorId coInstructorIds scheduledStart durationMins status bookedCount sessionCapacity organizationId courseId sectionId isOnline room location pod.state pod.roomName hybridPairId')
      .lean(),
    MentorMeetingModel.find({
      /* Theirs, or a staff meeting they are in (2026-11-14) — busy then all the same. */
      $or: [{ mentorId: { $in: ids } }, { staffIds: { $in: ids } }],
      scheduledStart: { $gte: from, $lte: to },
      cancelledAt: null,
    })
      .select('title kind category course mentorId staffIds scheduledStart durationMins attendees bookedByEmail isOnline location')
      .lean(),
    timeOffBetween(ids, from, to),
  ])
  const emailOf = new Map(mentors.map((m) => [String(m._id), String(m.email ?? '').toLowerCase()]))
  const reasonsFor = String(input.timeOffReasonsFor ?? '').toLowerCase()
  const timeOffByMentor = new Map<string, PortalMentor['timeOff']>()
  for (const b of timeOff) {
    const key = String(b.mentorId)
    const list = timeOffByMentor.get(key) ?? []
    list.push(timeOffDTO(b, reasonsFor === 'all' || (!!reasonsFor && emailOf.get(key) === reasonsFor)))
    timeOffByMentor.set(key, list)
  }

  const slotsByMentor = new Map(
    availability.map((a) => [String(a.mentorId), a.slots ?? []]),
  )

  const meetingsByMentor = new Map<string, PortalMentor['meetings']>()
  const listed = new Set(ids.map(String))
  const nameOf = new Map(mentors.map((m) => [String(m._id), String(m.name ?? '')]))
  for (const m of meetings) {
    const staff = ((m as { staffIds?: unknown[] }).staffIds ?? []).map(String)
    /* Under its own mentor and under each mentor in it — only those this listing has. */
    for (const key of [...new Set([String(m.mentorId), ...staff])].filter((k) => listed.has(k))) {
    const list = meetingsByMentor.get(key) ?? []
    list.push({
      id: String(m._id),
      title: m.title ?? '',
      kind: String(m.kind ?? ''),
      category: String((m as { category?: string }).category ?? ''),
      course: String((m as { course?: string }).course ?? ''),
      startsAt: new Date(m.scheduledStart).toISOString(),
      durationMins: m.durationMins ?? 0,
      attendeeNames: (m.attendees ?? []).map((a) => a.name).filter(Boolean),
      bookedByEmail: m.bookedByEmail ?? '',
      inPerson: m.isOnline === false,
      location: m.isOnline === false ? (m.location ?? '') : '',
      staffMeeting: staff.length > 0,
      mentorName: nameOf.get(String(m.mentorId)) ?? '',
    })
    meetingsByMentor.set(key, list)
    }
  }

  // Each own class's course and module, read once for the whole list.
  const { CourseModel, SectionModel } = await import('@/models/schema.ts')
  const own = all ? classes : classes.filter((c) => String(c.organizationId ?? '') === String(org._id))
  const refsOf = (field: 'courseId' | 'sectionId') => [...new Set(own.map((c) => (c as Record<string, unknown>)[field]).filter(Boolean).map(String))]
  const [courseRows, sectionRows] = await Promise.all([
    CourseModel.find({ _id: { $in: refsOf('courseId') } }).select('title').lean(),
    SectionModel.find({ _id: { $in: refsOf('sectionId') } }).select('title').lean(),
  ])
  const courseTitles = new Map(courseRows.map((c) => [String(c._id), String((c as { title?: string }).title ?? '')]))
  const moduleTitles = new Map(sectionRows.map((m) => [String(m._id), String((m as { title?: string }).title ?? '')]))

  // The academy each class belongs to — a lent mentor's classes are not all their own academy's.
  const classOrgIds = [...new Set(classes.map((c) => String(c.organizationId ?? '')).filter((id) => id && !academyNames.has(id)))]
  if (classOrgIds.length) {
    for (const o of await OrganizationModel.find({ _id: { $in: classOrgIds } }).select('name').lean()) {
      academyNames.set(String(o._id), String((o as { name?: string }).name ?? ''))
    }
  }
  /** The pod or room booked in the HRMS, else the room typed on the class, else an in-person class's venue. */
  const placeOf = (c: { isOnline?: boolean; room?: string; location?: string; pod?: { state?: string; roomName?: string } }): string =>
    (c.pod?.state === 'booked' && c.pod.roomName ? c.pod.roomName : '') || String(c.room ?? '').trim() || (c.isOnline === false ? String(c.location ?? '').trim() : '')

  /* Online + offline pairs: the in-person twin folds into its online class, so a pair is one class everywhere
     this list goes (calendars, Root's Class TV and mentor pages) and is never counted twice. */
  type Pairable = { _id: unknown; isOnline?: boolean; status?: string; hybridPairId?: unknown }
  const live = (c: Pairable) => c.status !== 'cancelled'
  const twinOf = new Map<string, typeof classes[number]>()      // online class id → its in-person twin
  const folded = new Set<string>()                               // twins shown inside their online class
  for (const c of classes as Pairable[]) {
    if (c.isOnline !== false || !c.hybridPairId || !live(c)) continue
    const online = (classes as Pairable[]).find(o => o !== c && o.isOnline !== false && live(o) && String(o.hybridPairId ?? '') === String(c.hybridPairId))
    if (!online) continue
    twinOf.set(String(online._id), c as typeof classes[number])
    folded.add(String(c._id))
  }

  const classesByMentor = new Map<string, PortalMentorClass[]>()
  for (const c of classes) {
    if (folded.has(String(c._id))) continue
    const twin = twinOf.get(String(c._id))
    // Every academy's, asked for all of them — the title, course and module of each.
    const mine = all || String(c.organizationId ?? '') === String(org._id)
    /* Under the main mentor and under each co-mentor. */
    for (const key of [...new Set([String(c.instructorId), ...((c as { coInstructorIds?: unknown[] }).coInstructorIds ?? []).map(String)])]) {
    const list = classesByMentor.get(key) ?? []
    list.push({
      id: String(c._id),
      title: mine ? (c.title ?? '') : null,
      startsAt: new Date(c.scheduledStart).toISOString(),
      durationMins: c.durationMins ?? 0,
      status: String(c.status ?? ''),
      booked: (c.bookedCount ?? 0) + (twin?.bookedCount ?? 0),
      capacity: (c.sessionCapacity ?? 0) + (twin?.sessionCapacity ?? 0),
      mine,
      courseId: mine && c.courseId ? String(c.courseId) : null,
      course: mine && c.courseId ? courseTitles.get(String(c.courseId)) ?? null : null,
      moduleId: mine && (c as { sectionId?: unknown }).sectionId ? String((c as { sectionId?: unknown }).sectionId) : null,
      module: mine && (c as { sectionId?: unknown }).sectionId ? moduleTitles.get(String((c as { sectionId?: unknown }).sectionId)) ?? null : null,
      online: (c as { isOnline?: boolean }).isOnline !== false,
      place: mine ? placeOf((twin ?? c) as Parameters<typeof placeOf>[0]) : null,
      academy: c.organizationId ? academyNames.get(String(c.organizationId)) ?? null : null,
      ...(twin ? { inPersonToo: true as const, bookedOnline: c.bookedCount ?? 0, bookedInPerson: twin.bookedCount ?? 0 } : {}),
    })
    classesByMentor.set(key, list)
    }
  }

  return {
    timezone: AVAILABILITY_TIMEZONE,
    from: from.toISOString(),
    to: to.toISOString(),
    mentors: mentors
      .map((m) => ({
        id: String(m._id),
        name: m.name ?? '',
        email: m.email ?? '',
        shared: String(m.organizationId ?? '') !== String(org._id),
        academy: m.organizationId ? { id: String(m.organizationId), name: academyNames.get(String(m.organizationId)) ?? '' } : null,
        slots: (slotsByMentor.get(String(m._id)) ?? []).map((s) => ({
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
        classes: (classesByMentor.get(String(m._id)) ?? []).sort((a, b) =>
          a.startsAt.localeCompare(b.startsAt),
        ),
        meetings: (meetingsByMentor.get(String(m._id)) ?? []).sort((a, b) =>
          a.startsAt.localeCompare(b.startsAt),
        ),
        timeOff: timeOffByMentor.get(String(m._id)) ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export interface PortalMentorMeeting {
  id: string
  title: string
  kind: 'staff' | 'student' | 'client'
  category: string
  course: string
  startsAt: string
  durationMins: number
  attendees: { name: string; email?: string }[]
  meetingUrl: string
  inPerson: boolean
  location: string
  bookedByEmail: string
  /** A staff meeting's other mentors (2026-11-14); none for any other meeting. */
  staff?: { name: string; email: string }[]
}

/**
 * The one way this application writes a meeting time to a person.
 *
 * Always in the academy's zone and always saying so. A mentor in Dubai and a
 * client reading the same sentence somewhere else must not each resolve
 * "14:00" against their own assumption and arrive an hour apart.
 */
function whenTextFor(start: Date): string {
  return `${start.toLocaleString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long',
    hour: '2-digit', minute: '2-digit', timeZone: AVAILABILITY_TIMEZONE, hour12: false,
  })} (${AVAILABILITY_TIMEZONE.replace('_', ' ')})`
}

/** Two spans on one calendar, overlapping. */
const overlaps = (aStart: Date, aMins: number, bStart: Date, bMins: number): boolean =>
  aStart.getTime() < bStart.getTime() + bMins * 60_000 &&
  bStart.getTime() < aStart.getTime() + aMins * 60_000

/* A Google Meet for a meeting nobody gave a link — which also puts the event
   on the mentor's own calendar when they are internal, so it shows up where
   they already look.

   A failure here does not fail the booking. The time is the thing being
   agreed; a link can follow, and losing an agreed hour because a calendar API
   was unhappy would be the wrong trade. Null when it could not be made. */
async function meetLinkFor(
  title: string,
  start: Date,
  durationMins: number,
  mentor: { email: string; meetEmail?: string | null },
): Promise<{ url: string; meetSpace?: MeetSpaceRecord } | null> {
  try {
    const { createGoogleMeetLink } = await import('@/services/googleMeet.service.ts')
    const made = await createGoogleMeetLink({
      title,
      startISO: start.toISOString(),
      durationMins,
      instructorEmail: mentor.email,
      instructorMeetEmail: mentor.meetEmail || mentor.email,
    })
    /* The room kept with the link (2026-12-14): its owner is who the recording is read as. */
    return { url: made.meetingUrl, ...(made.meetSpace ? { meetSpace: made.meetSpace } : {}) }
  } catch {
    return null
  }
}

const NO_LINK_NOTE = 'The meeting is booked, but a joining link could not be created — send one yourself.'

/* In person, or online. Online unless the caller says so — the CRM and the
   Root portal never send it and must keep getting exactly what they got. An
   in-person meeting has a place instead of a link. */
function placeOf(inPerson: boolean, location: unknown): string {
  const where = inPerson ? String(location ?? '').trim().slice(0, 300) : ''
  if (inPerson && where.length < 2) throw httpError('Say where the meeting is', 400)
  return where
}

/**
 * Book time with a mentor that is not a class.
 *
 * A staff catch-up, an hour with one student, or an hour sold to an outside
 * client. None of those is a live class: a class is course-bound, students book
 * seats in it, and creating one mails the entire enrolled cohort. Doing this
 * through classes would have put strangers on rosters and told a course full of
 * people about a meeting that has nothing to do with them.
 *
 * Refuses a clash rather than recording one. The portal checks before asking,
 * but between its check and this write somebody else may have booked the same
 * hour — and the only place that can answer honestly is here, immediately
 * before the insert. Classes and other meetings both count: an hour teaching is
 * as taken as an hour meeting.
 *
 * Availability is deliberately NOT enforced. Those weekly slots are a pattern
 * somebody set, not a contract, and a mentor who agreed to a Saturday should
 * not be unbookable because nobody updated a form. The portal warns; this
 * records what was decided.
 */
/** A meeting's category from the caller: one of MENTOR_MEETING_CATEGORIES, or '' for none; anything else refused. */
function categoryOf(v: unknown): '' | MentorMeetingCategory {
  const c = String(v ?? '').trim()
  if (!c) return ''
  if (!(MENTOR_MEETING_CATEGORIES as readonly string[]).includes(c)) throw httpError(`category must be ${MENTOR_MEETING_CATEGORIES.join(', ')}`, 400)
  return c as MentorMeetingCategory
}

/** The course of a Course Upgradation meeting (2026-11-09): required for one, '' for any other category. */
function courseOf(category: string, v: unknown): string {
  if (category !== 'course_upgrade') return ''
  const c = String(v ?? '').trim().slice(0, 60)
  if (!c) throw httpError('A Course Upgradation meeting needs its course', 400)
  return c
}

/* ── A staff meeting's other mentors (the user, 2026-11-14) ───────────────────────────────────────────────────────────
   A Chief Mentor's staff meeting has several mentors in it. Each is named by address, kept on the meeting (`staffIds`),
   is busy then as its own mentor is — on their calendar, and nothing else booked with them over it — and is told. A
   staff meeting is never booked over anybody: it is refused with the people in the way, by name. */

interface StaffMentor { _id: mongoose.Types.ObjectId; name?: string; email: string }

/** The mentors named for a staff meeting — each an instructor this asker may book; never the meeting's own mentor. */
async function staffNamed(input: unknown, opts: { orgId: unknown; allAcademies: boolean; notEmail: string }): Promise<StaffMentor[]> {
  const emails = [...new Set((Array.isArray(input) ? input : []).map((e) => String(e ?? '').toLowerCase().trim()).filter(Boolean))]
    .filter((e) => e !== opts.notEmail.toLowerCase())
  if (emails.length === 0) return []
  // 60 since every mentor of both academies can be picked (2026-11-24: "Select all"); the CS Portal keeps the same.
  if (emails.length > 60) throw httpError('At most 60 mentors in a staff meeting', 400)
  const found = await UserModel.find(teacherFilter({
    email: { $in: emails },
    ...(opts.allAcademies ? {} : { $or: [{ organizationId: opts.orgId }, { sharedAcrossOrgs: true }] }),
  })).select('name email').lean()
  const missing = emails.filter((e) => !found.some((u) => String(u.email ?? '').toLowerCase() === e))
  if (missing.length) throw httpError(`No mentor here with that address: ${missing.join(', ')}`, 404)
  return found.map((u) => ({ _id: u._id as mongoose.Types.ObjectId, name: u.name ?? '', email: String(u.email ?? '').toLowerCase() }))
}

/**
 * Who among these mentors is busy then, and with what: a class they teach or co-mentor, a meeting of their own or a
 * staff meeting they are in, their time off. One line a person, the first thing in their way.
 */
async function staffBusy(staff: StaffMentor[], start: Date, durationMins: number, exceptMeetingId?: unknown): Promise<string[]> {
  if (staff.length === 0) return []
  const { LiveClassModel, MentorMeetingModel } = await import('@/models/schema.ts')
  const { firstTimeOffClash } = await import('@/services/mentorTimeOff.service.ts')
  const ids = staff.map((s) => s._id)
  const windowStart = new Date(start.getTime() - 12 * 3600e3)
  const windowEnd = new Date(start.getTime() + 12 * 3600e3)
  const [classes, meetings] = await Promise.all([
    LiveClassModel.find({
      $or: [{ instructorId: { $in: ids } }, { coInstructorIds: { $in: ids } }],
      scheduledStart: { $gte: windowStart, $lte: windowEnd },
      status: { $ne: 'cancelled' },
    }).select('title instructorId coInstructorIds scheduledStart durationMins').lean(),
    MentorMeetingModel.find({
      ...(exceptMeetingId ? { _id: { $ne: exceptMeetingId } } : {}),
      $or: [{ mentorId: { $in: ids } }, { staffIds: { $in: ids } }],
      scheduledStart: { $gte: windowStart, $lte: windowEnd },
      cancelledAt: null,
    }).select('title mentorId staffIds scheduledStart durationMins').lean(),
  ])
  const busy: string[] = []
  for (const person of staff) {
    const id = String(person._id)
    const name = person.name || person.email
    const c = classes.find((x) =>
      [String(x.instructorId), ...((x as { coInstructorIds?: unknown[] }).coInstructorIds ?? []).map(String)].includes(id)
      && overlaps(start, durationMins, new Date(x.scheduledStart), x.durationMins ?? 0))
    if (c) { busy.push(`${name} (class: ${c.title})`); continue }
    const m = meetings.find((x) =>
      [String(x.mentorId), ...((x as { staffIds?: unknown[] }).staffIds ?? []).map(String)].includes(id)
      && overlaps(start, durationMins, new Date(x.scheduledStart), x.durationMins ?? 0))
    if (m) { busy.push(`${name} (meeting: ${m.title})`); continue }
    if (await firstTimeOffClash([id], [{ start, durationMins }])) busy.push(`${name} (not available)`)
  }
  return busy
}

/** Every mentor of a staff meeting among the people invited, so each gets the invitation and the link. */
function withStaffInvited(attendees: { name: string; email: string }[], staff: StaffMentor[]): { name: string; email: string }[] {
  const have = new Set(attendees.map((a) => a.email).filter(Boolean))
  return [...attendees, ...staff.filter((s) => !have.has(s.email)).map((s) => ({ name: s.name || s.email, email: s.email }))].slice(0, 60)
}

export async function createMentorMeetingForPortal(input: {
  remoteOrgId?: string
  mentorEmail?: string
  /** A staff meeting (2026-11-14): the other mentors in it, by address — each checked, blocked and told. */
  staffEmails?: unknown
  title?: string
  kind?: string
  category?: string
  course?: string
  scheduledStart?: string
  durationMins?: number
  meetingUrl?: string
  inPerson?: boolean
  location?: string
  attendees?: unknown
  notes?: string
  bookedByEmail?: string
  /** Where it was booked: the portal (default) or LMS admin's Mentor Calendar. */
  bookedVia?: 'portal' | 'lms'
  /** Any academy's mentor — the portal's calendar lists both academies' (listMentorsForPortal allAcademies). */
  allAcademies?: boolean
  /** CS Portal's (2026-10-27): the mentor says how a student meeting went once it is over (meetingOutcome.service.ts). */
  askOutcome?: boolean
}): Promise<{ meeting: PortalMentorMeeting; mentorEmail: string; linkNote: string | null }> {
  const org = await resolveOrg(input.remoteOrgId)

  const title = String(input.title ?? '').trim()
  if (title.length < 3) throw httpError('A title of at least three characters is required', 400)

  const kind = String(input.kind ?? '')
  if (!['staff', 'student', 'client'].includes(kind)) {
    throw httpError('kind must be staff, student or client', 400)
  }
  const category = categoryOf(input.category)
  const course = courseOf(category, input.course)

  /* At least one person, and only the ones actually named. A row somebody
     started and abandoned in the form should not become an attendee with an
     empty name, and an address without a name is nobody. */
  let attendees = (Array.isArray(input.attendees) ? input.attendees : [])
    .map((a) => {
      const row = (a ?? {}) as { name?: unknown; email?: unknown }
      return {
        name: String(row.name ?? '').trim(),
        email: String(row.email ?? '').toLowerCase().trim(),
      }
    })
    .filter((a) => a.name.length > 0)
    .slice(0, 25)

  /* A staff meeting's mentors are its attendees too (added below, once they are known) — so nobody need be typed. */
  const namesStaff = Array.isArray(input.staffEmails) && input.staffEmails.length > 0
  if (attendees.length === 0 && !namesStaff) throw httpError('Say who the mentor is meeting', 400)

  const bookedByEmail = String(input.bookedByEmail ?? '').toLowerCase().trim()
  if (!bookedByEmail) throw httpError('bookedByEmail is required', 400)

  const start = new Date(String(input.scheduledStart ?? ''))
  if (Number.isNaN(start.getTime())) throw httpError('scheduledStart is not a date', 400)

  const durationMins = Number(input.durationMins ?? 0)
  if (!Number.isInteger(durationMins) || durationMins < 5 || durationMins > 600) {
    throw httpError('durationMins must be a whole number between 5 and 600', 400)
  }

  const inPerson = input.inPerson === true
  const location = placeOf(inPerson, input.location)

  const { UserModel, LiveClassModel, MentorMeetingModel } = await import('@/models/schema.ts')

  const wanted = String(input.mentorEmail ?? '').toLowerCase().trim()
  if (!wanted) throw httpError('mentorEmail is required', 400)

  /* The same reach rule the listing uses: this academy's own instructors, plus
     the ones lent to it. Booking somebody another academy cannot even see would
     put an hour in a stranger's diary. */
  const mentor = await UserModel.findOne(teacherFilter({
    email: wanted,
    ...(input.allAcademies === true ? {} : { $or: [{ organizationId: org._id }, { sharedAcrossOrgs: true }] }),
  })).select('name email meetEmail').lean()
  if (!mentor) throw httpError('No mentor here with that address', 404)

  /* A staff meeting's other mentors (2026-11-14), and everybody in it among those invited. */
  const staff = await staffNamed(input.staffEmails, { orgId: org._id, allAcademies: input.allAcademies === true, notEmail: String(mentor.email ?? wanted) })
  attendees = withStaffInvited(attendees, staff)
  if (attendees.length === 0) throw httpError('Say who the mentor is meeting', 400)

  const windowStart = new Date(start.getTime() - 12 * 3600e3)
  const windowEnd = new Date(start.getTime() + 12 * 3600e3)

  const [classes, meetings] = await Promise.all([
    LiveClassModel.find({
      instructorId: mentor._id,
      scheduledStart: { $gte: windowStart, $lte: windowEnd },
      status: { $ne: 'cancelled' },
    }).select('title scheduledStart durationMins').lean(),
    MentorMeetingModel.find({
      /* Their own, or a staff meeting they are in (2026-11-14): busy then all the same. */
      $or: [{ mentorId: mentor._id }, { staffIds: mentor._id }],
      scheduledStart: { $gte: windowStart, $lte: windowEnd },
      cancelledAt: null,
    }).select('title scheduledStart durationMins').lean(),
  ])

  for (const c of classes) {
    if (overlaps(start, durationMins, new Date(c.scheduledStart), c.durationMins ?? 0)) {
      throw httpError(`That overlaps a class already booked: ${c.title}`, 409)
    }
  }
  for (const m of meetings) {
    if (overlaps(start, durationMins, new Date(m.scheduledStart), m.durationMins ?? 0)) {
      throw httpError(`That overlaps a meeting already booked: ${m.title}`, 409)
    }
  }
  /* The mentor's time off (2026-10-23): never booked over, from any portal. */
  await refuseOverTimeOff(mentor._id, start, durationMins)
  /* A staff meeting is booked over nobody in it: refused with whoever is in the way, by name. */
  const staffInTheWay = await staffBusy(staff, start, durationMins)
  if (staffInTheWay.length) throw httpError(`Busy then: ${staffInTheWay.join('; ')}`, 409)

  /* A pasted link is used as given; an empty one is an invitation to make a
     Google Meet. In person there is nothing to join: no link is made, and one
     pasted alongside is dropped rather than sent to people coming to a room. */
  let meetingUrl = inPerson ? '' : String(input.meetingUrl ?? '').trim()
  let linkNote: string | null = null
  let meetSpace: MeetSpaceRecord | undefined
  if (!meetingUrl && !inPerson) {
    const made = await meetLinkFor(title, start, durationMins, mentor)
    meetingUrl = made?.url ?? ''
    meetSpace = made?.meetSpace
    if (!meetingUrl) linkNote = NO_LINK_NOTE
  }

  const created = await MentorMeetingModel.create({
    mentorId: mentor._id,
    staffIds: staff.map((s) => s._id),
    organizationId: org._id,
    title,
    kind,
    category,
    course,
    scheduledStart: start,
    durationMins,
    meetingUrl,
    isOnline: !inPerson,
    location,
    attendees,
    notes: String(input.notes ?? '').trim(),
    bookedByEmail,
    bookedVia: input.bookedVia === 'lms' ? 'lms' : 'portal',
    ...(input.askOutcome === true ? { askOutcome: true } : {}),
    ...(meetSpace ? { meetSpace } : {}),
  })

  /* Told, not just recorded. A booking the mentor has to go looking for is a
     booking they will miss, and for an outside client this mail is the only
     thing they will ever get about it.

     Not awaited into the response: the meeting exists either way, and a slow
     mail server should not turn a successful booking into an error that has
     somebody book it a second time. */
  const whenText = whenTextFor(start)

  const everyone = attendees.map((a) => a.name).join(', ')

  void (async () => {
    const { sendMentorMeetingInvite } = await import('@/services/email.service.ts')
    const common = { title, whenText, durationMins, meetingUrl, inPerson, location, notes: String(input.notes ?? '').trim(), bookedByEmail }

    /* The mentor is told who is coming, as one list. */
    await sendMentorMeetingInvite(mentor.email, mentor.name ?? '', {
      ...common, withWhom: everyone,
    }).catch(() => {})

    /* And everybody with an address gets the same invitation and the same
       link. Each is told they are meeting the mentor rather than being handed
       the guest list — an outside client has no business knowing who else was
       invited, and one of these goes to people outside the company. Sent one
       at a time for the same reason: a single message with everybody in `to`
       would publish their addresses to each other. */
    for (const a of attendees) {
      if (!a.email) continue
      await sendMentorMeetingInvite(a.email, a.name, {
        ...common, withWhom: mentor.name ?? mentor.email,
      }).catch(() => {})
    }
  })()

  return {
    mentorEmail: mentor.email,
    linkNote,
    meeting: {
      id: String(created._id),
      title,
      kind: kind as 'staff' | 'student' | 'client',
      category,
      course,
      startsAt: start.toISOString(),
      durationMins,
      attendees,
      meetingUrl,
      inPerson,
      location,
      bookedByEmail,
      staff: staff.map((s) => ({ name: s.name || s.email, email: s.email })),
    },
  }
}

/**
 * Who is allowed to change a meeting once it exists.
 *
 * The person who arranged it, or somebody who administers the portal. Anybody
 * may book an hour — that was a deliberate widening — but quietly moving a
 * colleague's client call is a different act from making your own, and the
 * people affected were told by name who arranged it.
 */
function mayManage(meeting: { bookedByEmail?: string }, actorEmail: string, actorIsRootAdmin: boolean): boolean {
  if (actorIsRootAdmin) return true
  return String(meeting.bookedByEmail ?? '').toLowerCase() === actorEmail.toLowerCase()
}

/** Everything about one meeting, for whoever is allowed to change it. */
export async function getMentorMeetingForPortal(input: {
  remoteOrgId?: string
  meetingId?: string
  actorEmail?: string
  actorIsRootAdmin?: boolean
  /** Either academy's meeting — an LMS super admin, who works in both (Mentor Calendar, 2026-12-29). */
  anyAcademy?: boolean
}) {
  const org = await resolveOrg(input.remoteOrgId)
  const { MentorMeetingModel, UserModel } = await import('@/models/schema.ts')

  const meeting = await MentorMeetingModel.findOne({
    _id: String(input.meetingId ?? ''),
    ...(input.anyAcademy === true ? {} : { organizationId: org._id }),
    cancelledAt: null,
  }).lean()
  if (!meeting) throw httpError('No such meeting', 404)

  const actorEmail = String(input.actorEmail ?? '').toLowerCase().trim()
  if (!mayManage(meeting, actorEmail, Boolean(input.actorIsRootAdmin))) {
    /* The same answer as a meeting that is not there. Somebody who may not
       change this one has no business learning whose it is or who is on it. */
    throw httpError('No such meeting', 404)
  }

  const mentor = await UserModel.findById(meeting.mentorId).select('name email').lean()
  const staffIds = (meeting.staffIds ?? []) as unknown[]
  const staff = staffIds.length ? await UserModel.find({ _id: { $in: staffIds } }).select('name email').lean() : []

  return {
    id: String(meeting._id),
    title: meeting.title,
    /* A staff meeting's other mentors (2026-11-14) — they are among `attendees` too, where the form tells them apart
       by address. */
    staff: staff.map((s) => ({ name: s.name ?? '', email: String(s.email ?? '').toLowerCase() })),
    kind: meeting.kind,
    category: String(meeting.category ?? ''),
    course: String(meeting.course ?? ''),
    startsAt: new Date(meeting.scheduledStart).toISOString(),
    durationMins: meeting.durationMins,
    meetingUrl: meeting.meetingUrl ?? '',
    inPerson: meeting.isOnline === false,
    location: meeting.isOnline === false ? (meeting.location ?? '') : '',
    notes: meeting.notes ?? '',
    bookedByEmail: meeting.bookedByEmail,
    mentorEmail: mentor?.email ?? '',
    mentorName: mentor?.name ?? '',
    attendees: (meeting.attendees ?? []).map((a) => ({ name: a.name, email: a.email ?? '' })),
    timezone: AVAILABILITY_TIMEZONE,
  }
}

/**
 * Move a meeting, or change who is on it.
 *
 * The clash check excludes the meeting being edited. Without that a meeting
 * always collides with itself and nothing is ever editable — which is the
 * obvious bug in this feature and the reason the exclusion is written first.
 *
 * Everybody is told afterwards, not just the mentor. A client holding the old
 * time is the entire problem a reschedule exists to solve.
 */
export async function updateMentorMeetingForPortal(input: {
  remoteOrgId?: string
  meetingId?: string
  actorEmail?: string
  actorIsRootAdmin?: boolean
  title?: string
  kind?: string
  category?: string
  course?: string
  scheduledStart?: string
  durationMins?: number
  meetingUrl?: string
  inPerson?: boolean
  location?: string
  attendees?: unknown
  notes?: string
  /** A staff meeting's other mentors (2026-11-14), by address — unsaid is unchanged; [] takes them all off. */
  staffEmails?: unknown
  /** Any academy's mentors may be named for it — the portal's calendar lists both. */
  allAcademies?: boolean
}) {
  const org = await resolveOrg(input.remoteOrgId)
  const { MentorMeetingModel, LiveClassModel, UserModel } = await import('@/models/schema.ts')

  const meeting = await MentorMeetingModel.findOne({
    _id: String(input.meetingId ?? ''),
    organizationId: org._id,
    cancelledAt: null,
  })
  if (!meeting) throw httpError('No such meeting', 404)

  const actorEmail = String(input.actorEmail ?? '').toLowerCase().trim()
  if (!mayManage(meeting, actorEmail, Boolean(input.actorIsRootAdmin))) {
    throw httpError('Only the person who booked this, or a portal administrator, can change it', 403)
  }

  const title = input.title === undefined ? meeting.title : String(input.title).trim()
  if (title.length < 3) throw httpError('A title of at least three characters is required', 400)

  const kind = input.kind === undefined ? meeting.kind : String(input.kind)
  if (!['staff', 'student', 'client'].includes(kind)) {
    throw httpError('kind must be staff, student or client', 400)
  }
  const category = input.category === undefined ? (meeting.category ?? '') : categoryOf(input.category)
  const course = input.course === undefined && input.category === undefined ? String(meeting.course ?? '') : courseOf(category, input.course ?? meeting.course)

  const start = input.scheduledStart === undefined
    ? new Date(meeting.scheduledStart)
    : new Date(String(input.scheduledStart))
  if (Number.isNaN(start.getTime())) throw httpError('scheduledStart is not a date', 400)

  const durationMins = input.durationMins === undefined ? meeting.durationMins : Number(input.durationMins)
  if (!Number.isInteger(durationMins) || durationMins < 5 || durationMins > 600) {
    throw httpError('durationMins must be a whole number between 5 and 600', 400)
  }

  let attendees = (meeting.attendees ?? []).map((a) => ({ name: a.name, email: a.email ?? '' }))
  if (input.attendees !== undefined) {
    attendees = (Array.isArray(input.attendees) ? input.attendees : [])
      .map((a) => {
        const row = (a ?? {}) as { name?: unknown; email?: unknown }
        return { name: String(row.name ?? '').trim(), email: String(row.email ?? '').toLowerCase().trim() }
      })
      .filter((a) => a.name.length > 0)
      .slice(0, 25)
  }

  /* A staff meeting's other mentors (2026-11-14): as they were, or as now named. Whoever was taken off is no longer
     invited; whoever is in it is — so the list of people follows the list of mentors. */
  const mentorRow = await UserModel.findById(meeting.mentorId).select('email').lean()
  const hadStaffIds = ((meeting.staffIds ?? []) as unknown[]).map(String)
  const hadStaff: StaffMentor[] = hadStaffIds.length
    ? (await UserModel.find({ _id: { $in: hadStaffIds } }).select('name email').lean())
      .map((u) => ({ _id: u._id as mongoose.Types.ObjectId, name: u.name ?? '', email: String(u.email ?? '').toLowerCase() }))
    : []
  const staff = input.staffEmails === undefined
    ? hadStaff
    : await staffNamed(input.staffEmails, { orgId: org._id, allAcademies: input.allAcademies === true, notEmail: String(mentorRow?.email ?? '') })
  const staffNow = new Set(staff.map((s) => String(s._id)))
  const removedStaff = hadStaff.filter((s) => !staffNow.has(String(s._id)))
  const staffChanged = removedStaff.length > 0 || staff.some((s) => !hadStaffIds.includes(String(s._id)))
  const goneEmails = new Set(removedStaff.map((s) => s.email))
  attendees = withStaffInvited(attendees.filter((a) => !a.email || !goneEmails.has(a.email)), staff)
  if (attendees.length === 0) throw httpError('Say who the mentor is meeting', 400)

  /* Unsaid is unchanged: a caller that has never heard of in person keeps the
     meeting whatever it was. */
  const wasInPerson = meeting.isOnline === false
  const inPerson = input.inPerson === undefined ? wasInPerson : input.inPerson === true
  const location = placeOf(inPerson, input.location === undefined ? meeting.location : input.location)

  const windowStart = new Date(start.getTime() - 12 * 3600e3)
  const windowEnd = new Date(start.getTime() + 12 * 3600e3)

  const [classes, meetings] = await Promise.all([
    LiveClassModel.find({
      instructorId: meeting.mentorId,
      scheduledStart: { $gte: windowStart, $lte: windowEnd },
      status: { $ne: 'cancelled' },
    }).select('title scheduledStart durationMins').lean(),
    MentorMeetingModel.find({
      _id: { $ne: meeting._id },   // itself, excluded
      /* Their own, or a staff meeting they are in (2026-11-14). */
      $or: [{ mentorId: meeting.mentorId }, { staffIds: meeting.mentorId }],
      scheduledStart: { $gte: windowStart, $lte: windowEnd },
      cancelledAt: null,
    }).select('title scheduledStart durationMins').lean(),
  ])

  for (const c of classes) {
    if (overlaps(start, durationMins, new Date(c.scheduledStart), c.durationMins ?? 0)) {
      throw httpError(`That overlaps a class already booked: ${c.title}`, 409)
    }
  }
  for (const m of meetings) {
    if (overlaps(start, durationMins, new Date(m.scheduledStart), m.durationMins ?? 0)) {
      throw httpError(`That overlaps a meeting already booked: ${m.title}`, 409)
    }
  }

  const timeMoved =
    +new Date(meeting.scheduledStart) !== +start ||
    meeting.durationMins !== durationMins
  /* Moved into the mentor's time off: refused. Left where it is — a title edit of a meeting that time off was later
     marked over — it stays editable. */
  if (timeMoved) await refuseOverTimeOff(meeting.mentorId, start, durationMins)
  /* A staff meeting moved, or with somebody new in it: nobody in it is booked over (2026-11-14). Left where it is
     with the same people, it stays editable whatever was put beside it since. */
  if (timeMoved || staffChanged) {
    const check = timeMoved ? staff : staff.filter((s) => !hadStaffIds.includes(String(s._id)))
    const staffInTheWay = await staffBusy(check, start, durationMins, meeting._id)
    if (staffInTheWay.length) throw httpError(`Busy then: ${staffInTheWay.join('; ')}`, 409)
  }
  /* Off a call and into a room, back again, or to another room: somewhere else
     to be, which people act on as surely as a new time. */
  const placeChanged = wasInPerson !== inPerson || (inPerson && String(meeting.location ?? '') !== location)
  const movedOrChanged = timeMoved || meeting.title !== title || placeChanged || staffChanged

  const mentor = await UserModel.findById(meeting.mentorId).select('name email meetEmail').lean()

  meeting.staffIds = staff.map((s) => s._id)
  meeting.title = title
  meeting.kind = kind as typeof meeting.kind
  meeting.category = category
  meeting.course = course
  meeting.scheduledStart = start
  meeting.durationMins = durationMins
  meeting.attendees = attendees
  meeting.isOnline = !inPerson
  meeting.location = location
  /* A room has no link. Back online with none given, it gets a Meet as a new
     booking would — but only then: a meeting that was online all along keeps
     whatever link it had, or had not. */
  let linkNote: string | null = null
  const linkBefore = meeting.meetingUrl
  if (inPerson) meeting.meetingUrl = ''
  else if (input.meetingUrl !== undefined) meeting.meetingUrl = String(input.meetingUrl).trim()
  /* A room the link no longer points at is not this meeting's any more. */
  if (meeting.meetingUrl !== linkBefore) meeting.meetSpace = undefined
  if (!inPerson && wasInPerson && !meeting.meetingUrl && mentor?.email) {
    const made = await meetLinkFor(title, start, durationMins, mentor)
    meeting.meetingUrl = made?.url ?? ''
    if (made?.meetSpace) meeting.meetSpace = made.meetSpace
    if (!meeting.meetingUrl) linkNote = 'Changed, but a joining link could not be created — send one yourself.'
  }
  if (input.notes !== undefined) meeting.notes = String(input.notes).trim()
  await meeting.save()

  const whenText = whenTextFor(start)
  const everyone = attendees.map((a) => a.name).join(', ')

  /* Only when something they would act on has changed. A corrected spelling in
     the notes is not worth a second email to an outside client. */
  if (movedOrChanged) {
    void (async () => {
      const { sendMentorMeetingUpdate } = await import('@/services/email.service.ts')
      const common = {
        title, whenText, durationMins,
        meetingUrl: meeting.meetingUrl ?? '', inPerson, location,
        /* "Moved" is a new time; only the place changing is "Changed". */
        moved: timeMoved || !placeChanged,
        cancelled: false, byEmail: actorEmail,
      }
      if (mentor?.email) {
        await sendMentorMeetingUpdate(mentor.email, mentor.name ?? '', { ...common, withWhom: everyone }).catch(() => {})
      }
      for (const a of attendees) {
        if (!a.email) continue
        await sendMentorMeetingUpdate(a.email, a.name, { ...common, withWhom: mentor?.name ?? mentor?.email ?? '' }).catch(() => {})
      }
      /* A mentor taken off a staff meeting is told it is off for them — else they keep the hour for nothing. */
      for (const s of removedStaff) {
        await sendMentorMeetingUpdate(s.email, s.name ?? '', { ...common, cancelled: true, withWhom: mentor?.name ?? mentor?.email ?? '' }).catch(() => {})
      }
    })()
  }

  return {
    id: String(meeting._id), title, startsAt: start.toISOString(), durationMins,
    inPerson, location, meetingUrl: meeting.meetingUrl ?? '', notified: movedOrChanged, linkNote,
    staff: staff.map((s) => ({ name: s.name || s.email, email: s.email })),
  }
}

/**
 * Call a meeting off.
 *
 * Marked rather than deleted. People were emailed about this hour; a row that
 * simply vanishes leaves nothing to explain why somebody turned up for it. The
 * calendar already ignores cancelled meetings, so it disappears from view
 * either way — the difference is only whether the record survives the question
 * "what happened to Tuesday".
 */
export async function cancelMentorMeetingForPortal(input: {
  remoteOrgId?: string
  meetingId?: string
  actorEmail?: string
  actorIsRootAdmin?: boolean
  /** CS Portal's meeting status check (2026-11-09): cancelled with nobody emailed — the CS has told them. */
  silent?: boolean
  /** Why it was cancelled, kept on the meeting. */
  reason?: string
  /** Who called it off (2026-11-09, mentor KPIs): student, mentor, cs or other — CS Portal's meeting status check. */
  cancelledBy?: string
  /** Either academy's meeting — the portal books both (listMentorsForPortal allAcademies). */
  allAcademies?: boolean
}) {
  const org = await resolveOrg(input.remoteOrgId)
  const { MentorMeetingModel, UserModel } = await import('@/models/schema.ts')

  const meeting = await MentorMeetingModel.findOne({
    _id: String(input.meetingId ?? ''),
    ...(input.allAcademies ? {} : { organizationId: org._id }),
    cancelledAt: null,
  })
  if (!meeting) throw httpError('No such meeting', 404)

  const actorEmail = String(input.actorEmail ?? '').toLowerCase().trim()
  if (!mayManage(meeting, actorEmail, Boolean(input.actorIsRootAdmin))) {
    throw httpError('Only the person who booked this, or a portal administrator, can cancel it', 403)
  }

  meeting.cancelledAt = new Date()
  const reason = String(input.reason ?? '').trim().slice(0, 500)
  if (reason) meeting.cancelReason = reason
  const by = String(input.cancelledBy ?? '')
  if (by === 'student' || by === 'mentor' || by === 'cs' || by === 'other') meeting.cancelledBy = by
  await meeting.save()
  if (input.silent) return { id: String(meeting._id), cancelled: true, emailed: false }

  const mentor = await UserModel.findById(meeting.mentorId).select('name email').lean()
  const attendees = (meeting.attendees ?? []).map((a) => ({ name: a.name, email: a.email ?? '' }))

  void (async () => {
    const { sendMentorMeetingUpdate } = await import('@/services/email.service.ts')
    const common = {
      title: meeting.title,
      whenText: whenTextFor(new Date(meeting.scheduledStart)),
      durationMins: meeting.durationMins,
      cancelled: true,
      byEmail: actorEmail,
    }
    if (mentor?.email) {
      await sendMentorMeetingUpdate(mentor.email, mentor.name ?? '', { ...common, withWhom: attendees.map(a => a.name).join(', ') }).catch(() => {})
    }
    for (const a of attendees) {
      if (!a.email) continue
      await sendMentorMeetingUpdate(a.email, a.name, { ...common, withWhom: mentor?.name ?? '' }).catch(() => {})
    }
  })()

  return { id: String(meeting._id), cancelled: true }
}

/**
 * One live class in full, for the portal's calendar.
 *
 * Only this academy's own — or, from the LMS's Mentor Calendar (2026-12-29), any for a super admin, who works in
 * both, and for the mentor who teaches it (`anyAcademy`, `viewerId`). A class belonging to the other one already appears
 * on that calendar as an hour that is taken and nothing more — the time is
 * shared so nobody books over it, the subject is not, and opening it would
 * undo that in one click.
 *
 * The streaming credentials are not selected. They are `select: false` on the
 * model and would not arrive anyway, but naming the fields wanted rather than
 * taking the document whole means a field added tomorrow is private until
 * somebody decides otherwise.
 */
export async function getClassForPortal(input: {
  remoteOrgId?: string
  classId?: string
  /** Each student's booking and address too — the CS Portal's only (its "Send join link"); the sales CRM gets names. */
  contacts?: boolean
  anyAcademy?: boolean
  viewerId?: string
}): Promise<Record<string, unknown>> {
  const org = await resolveOrg(input.remoteOrgId)
  const { LiveClassModel, UserModel, CourseModel } = await import('@/models/schema.ts')

  const id = String(input.classId ?? '')
  if (!mongoose.isValidObjectId(id)) throw httpError('No such class', 404)

  const live = await LiveClassModel.findById(id)
    .select([
      'title', 'description', 'scheduledStart', 'durationMins', 'status', 'language',
      'type', 'provider', 'meetingUrl', 'googleMeetCode', 'recordingUrl',
      'recordingDurationSecs', 'mentorNotes', 'sessionCapacity', 'bookedCount',
      'startedAt', 'endedAt', 'viewerCount', 'isOnline', 'location', 'room',
      'courseId', 'instructorId', 'coInstructorIds', 'organizationId', 'instructorJoinedAt', 'pod',
    ].join(' '))
    .lean()

  if (!live) throw httpError('No such class', 404)
  const teaches = !!input.viewerId
    && [live.instructorId, ...((live as { coInstructorIds?: unknown[] }).coInstructorIds ?? [])].map(String).includes(input.viewerId)
  if (String(live.organizationId ?? '') !== String(org._id) && input.anyAcademy !== true && !teaches) {
    /* The same answer as one that does not exist. Saying "another academy has
       this" would confirm what the calendar deliberately withholds. */
    throw httpError('No such class', 404)
  }

  const [instructor, course] = await Promise.all([
    UserModel.findById(live.instructorId).select('name email').lean(),
    live.courseId
      ? CourseModel.findById(live.courseId).select('title slug').lean()
      : Promise.resolve(null),
  ])
  const { students, timeline } = await classInfoOf(live as unknown as ClassInfoSource, instructor?.name ?? '', input.contacts === true)

  return {
    id: String(live._id),
    title: live.title ?? '',
    description: live.description ?? '',
    startsAt: new Date(live.scheduledStart).toISOString(),
    durationMins: live.durationMins ?? 0,
    status: String(live.status ?? ''),
    language: live.language ?? '',
    /* Where it happens, in the words the screen needs rather than the model's:
       `type` and `isOnline` answer different questions and reading both wrong
       is how a room booking gets shown as a video call. */
    inPerson: live.isOnline === false,
    location: live.location ?? '',
    room: live.room ?? '',
    /* The HRMS meeting pod held for it, when it is online (services/classPod.service.ts, 2026-10-18). */
    pod: (live as { pod?: { state?: string; roomName?: string } }).pod?.state
      ? { state: (live as any).pod.state as string, roomName: String((live as any).pod.roomName ?? '') }
      : null,
    meetingUrl: live.meetingUrl ?? '',
    googleMeetCode: live.googleMeetCode ?? '',
    recordingUrl: live.recordingUrl ?? '',
    recordingDurationSecs: live.recordingDurationSecs ?? 0,
    mentorNotes: live.mentorNotes ?? '',
    booked: live.bookedCount ?? 0,
    capacity: live.sessionCapacity ?? 0,
    viewerCount: live.viewerCount ?? 0,
    startedAt: live.startedAt ? new Date(live.startedAt).toISOString() : '',
    endedAt: live.endedAt ? new Date(live.endedAt).toISOString() : '',
    instructorName: instructor?.name ?? '',
    instructorEmail: instructor?.email ?? '',
    courseTitle: (course as { title?: string } | null)?.title ?? '',
    timezone: AVAILABILITY_TIMEZONE,
    instructorJoinedAt: iso(live.instructorJoinedAt),
    students,
    timeline,
  }
}

/* ─── A class's Info: who booked, who came, how it went (the user, 2026-10-09) ───
   Everything the calendars' class card shows beyond the class itself: each
   student who booked (and when, and whether they cancelled), when the class
   started, when the mentor and each student joined, when it ended, and each
   student's review from the after-class form. Names only — the card is open to
   everyone in the academy, and the people on it are reached through their own
   records, not through this. */
type ClassInfoSource = { _id: unknown; startedAt?: Date; endedAt?: Date; instructorJoinedAt?: Date }
export type ClassTimelineEvent = {
  at: string
  kind: 'booked' | 'cancelled' | 'started' | 'mentor_joined' | 'joined' | 'ended' | 'review'
  who: string
  rating?: number
  comment?: string
}
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : '')

/**
 * A booked student's join link for one class, made from the CS Portal (the user, 2026-10-29: the class card's
 * "Send join link"): the one-tap /j/ link the "Starts in 5 minutes" WhatsApp carries — signs them in once, no
 * password, and joins them (attendance) — lasting until the class's join window closes, so it can be sent ahead.
 * The CS sends it themselves. For a seat booked or attended, a class of this academy not cancelled and not over.
 * Made from the CS's own LMS account, else the shared one; audited (liveClass.joinLink).
 */
export async function classJoinLinkForPortal(input: { remoteOrgId?: string; classId?: unknown; bookingId?: unknown; byName?: unknown; byEmail?: unknown }) {
  const org = await resolveOrg(input.remoteOrgId)
  const { LiveClassModel, ClassBookingModel, UserModel, CourseModel, AuditLogModel } = await import('@/models/schema.ts')
  const id = String(input.classId ?? ''), bookingId = String(input.bookingId ?? '')
  if (!mongoose.isValidObjectId(id)) throw httpError('No such class', 404)
  if (!mongoose.isValidObjectId(bookingId)) throw httpError('No such booking', 404)
  const live = await LiveClassModel.findById(id).select('title scheduledStart durationMins status isOnline meetingUrl courseId instructorId organizationId').lean() as any
  if (!live || String(live.organizationId ?? '') !== String(org._id)) throw httpError('No such class', 404)
  if (live.status === 'cancelled') throw httpError('This class was cancelled', 400)
  if (live.isOnline === false) throw httpError('This class is in person — there is no link to join', 400)
  const { JOIN_WINDOW_AFTER_MIN } = await import('@/services/liveClassJoin.service.ts')
  const closesAt = new Date(live.scheduledStart).getTime() + ((live.durationMins ?? 0) + JOIN_WINDOW_AFTER_MIN) * 60_000
  if (live.status === 'ended' || Date.now() > closesAt) throw httpError('This class is over — it can no longer be joined', 400)
  const booking = await ClassBookingModel.findOne({ _id: bookingId, liveClassId: live._id }).select('userId status').lean() as any
  if (!booking) throw httpError('No such booking', 404)
  if (!['booked', 'attended'].includes(String(booking.status))) throw httpError('This seat was cancelled — they need to book again', 400)
  const [student, course, instructor] = await Promise.all([
    UserModel.findById(booking.userId).select('name email isActive').lean() as any,
    live.courseId ? CourseModel.findById(live.courseId).select('title').lean() as any : null,
    UserModel.findById(live.instructorId).select('name').lean() as any,
  ])
  if (!student) throw httpError('No such student', 404)
  if (student.isActive === false) throw httpError('This student is deactivated in the LMS', 400)

  const by = {
    name: (typeof input.byName === 'string' ? input.byName.trim() : '').slice(0, 100),
    email: (typeof input.byEmail === 'string' ? input.byEmail.trim().toLowerCase() : '').slice(0, 200),
  }
  const { deskAccountFor } = await import('@/services/portalActivity.service.ts')
  const account = await deskAccountFor(by.email)
  const { mintJoinCode, joinLinkUrl, meetCodeOf } = await import('@/services/joinLink.service.ts')
  const now = Date.now()
  const code = await mintJoinCode(String(booking.userId), String(live._id), now, { expiresAt: closesAt })
  await AuditLogModel.create({
    actorId: account.id, actorEmail: by.email || account.email, actorRole: account.role,
    action: 'liveClass.joinLink', entity: 'LiveClass', entityId: String(live._id),
    meta: { via: 'tetra-commission', byName: by.name, byEmail: by.email, from: account.own ? 'own' : 'shared', studentId: String(booking.userId), bookingId },
    userAgent: 'CS Portal', organizationId: live.organizationId,
  })
  return {
    joinUrl: joinLinkUrl(code, meetCodeOf(live.meetingUrl)),
    expiresAt: new Date(Math.max(now + 2 * 60 * 60_000, closesAt)).toISOString(),
    meetingUrl: live.meetingUrl ?? '',
    class: { title: live.title ?? '', course: course?.title ?? '', mentor: instructor?.name ?? '', startsAt: new Date(live.scheduledStart).toISOString(), durationMins: live.durationMins ?? 0 },
    student: { name: student.name ?? '', email: String(student.email ?? '').toLowerCase() },
  }
}

async function classInfoOf(live: ClassInfoSource, mentorName: string, contacts = false) {
  const { ClassBookingModel, ClassFeedbackModel, UserModel } = await import('@/models/schema.ts')
  const [bookings, reviews] = await Promise.all([
    ClassBookingModel.find({ liveClassId: live._id }).select('userId status attendedAt attendanceSource cancelledAt createdAt').sort({ createdAt: 1 }).lean(),
    ClassFeedbackModel.find({ liveClassId: live._id }).select('userId rating comment createdAt').lean(),
  ])
  const ids = [...new Set([...bookings, ...reviews].map((r) => String((r as { userId: unknown }).userId)))]
  const names = new Map(
    (await UserModel.find({ _id: { $in: ids } }).select('name email').lean()).map((u) => [String(u._id), { name: String((u as { name?: string }).name ?? ''), email: String((u as { email?: string }).email ?? '').toLowerCase() }]),
  )
  const nameOf = (id: unknown) => names.get(String(id))?.name || 'A student'
  const reviewOf = new Map(reviews.map((r) => [String(r.userId), r]))

  const students = bookings.map((b) => {
    const r = reviewOf.get(String(b.userId))
    return {
      // The booking and the address (2026-10-29), for the CS Portal only: it sends a student their join link from here.
      ...(contacts ? { bookingId: String(b._id), email: names.get(String(b.userId))?.email ?? '' } : {}),
      name: nameOf(b.userId),
      status: String(b.status ?? 'booked'),
      bookedAt: iso((b as { createdAt?: Date }).createdAt),
      cancelledAt: iso(b.cancelledAt),
      joinedAt: iso(b.attendedAt),
      review: r ? { rating: r.rating, comment: r.comment ?? '', at: iso((r as { createdAt?: Date }).createdAt) } : null,
    }
  })

  const timeline: ClassTimelineEvent[] = []
  for (const b of bookings) {
    const who = nameOf(b.userId)
    if ((b as { createdAt?: Date }).createdAt) timeline.push({ at: iso((b as { createdAt?: Date }).createdAt), kind: 'booked', who })
    if (b.cancelledAt) timeline.push({ at: iso(b.cancelledAt), kind: 'cancelled', who })
    if (b.attendedAt) timeline.push({ at: iso(b.attendedAt), kind: 'joined', who })
  }
  if (live.startedAt) timeline.push({ at: iso(live.startedAt), kind: 'started', who: '' })
  if (live.instructorJoinedAt) timeline.push({ at: iso(live.instructorJoinedAt), kind: 'mentor_joined', who: mentorName })
  if (live.endedAt) timeline.push({ at: iso(live.endedAt), kind: 'ended', who: '' })
  for (const r of reviews) {
    timeline.push({ at: iso((r as { createdAt?: Date }).createdAt), kind: 'review', who: nameOf(r.userId), rating: r.rating, ...(r.comment ? { comment: r.comment } : {}) })
  }
  timeline.sort((a, b) => a.at.localeCompare(b.at))
  return { students, timeline }
}

/* ─── Classes for the CS Portal portal ──────────────────────────────── */

export type PortalClassStatus = 'attended' | 'missed' | 'upcoming' | 'booked' | 'cancelled'

export interface PortalStudentClass {
  bookingId:    string
  classId:      string
  title:        string
  course:       string
  academy:      string
  mentor:       string
  startsAt:     string
  durationMins: number
  status:       PortalClassStatus
  attendedAt:   string
}

export interface PortalStudentClasses {
  email:          string
  exists:         boolean
  attended:       number
  missed:         number
  upcoming:       number
  booked:         number
  cancelled:      number
  lastAttendedAt: string
  classes?:       PortalStudentClass[]
}

/**
 * Which live classes these students booked, and whether they came.
 *
 * Asked by the CS Portal: its Students table wants the counts for
 * everybody (at most MAX_EMAILS a call, like /accounts), and a student's page
 * the classes themselves (`detail`). By email, and across both academies — a
 * student can book the other academy's shared classes, and the portal wants
 * to see all of them, each labelled with the academy that runs it.
 *
 * Only classes of courses the student has: the class's course, or the one
 * their seat came through, must be one they are enrolled in (not dropped).
 * Which enrolments were paid is not something this server reliably knows —
 * most say nothing about it — so an enrolment is taken as the course they
 * have. `allCourses` lifts that, for a caller that wants every booking.
 *
 * A booking says 'booked' until attendance is settled after the class, so a
 * 'booked' class still ahead is upcoming and one already past is just booked
 * (not settled yet). attendedAt means they came, whatever the status says.
 *
 * Every address asked about comes back, with zeros when there is no account
 * or no booking — "asked, and nothing" must read differently from "never
 * answered" on the portal's side, as with /accounts.
 */
export async function classAttendanceForPortal(input: {
  emails: unknown
  detail?: boolean
  allCourses?: boolean
}): Promise<{ students: PortalStudentClasses[] }> {
  const { ClassBookingModel, LiveClassModel, CourseModel, EnrollmentModel } = await import('@/models/schema.ts')

  if (!Array.isArray(input.emails)) {
    throw httpError('emails must be a list of addresses', 400)
  }
  const wanted: string[] = []
  const seen = new Set<string>()
  for (const raw of input.emails) {
    if (typeof raw !== 'string') continue
    const email = raw.toLowerCase().trim()
    if (!email || seen.has(email)) continue
    seen.add(email)
    wanted.push(email)
  }
  if (wanted.length === 0) return { students: [] }
  if (wanted.length > MAX_EMAILS) {
    throw httpError(`At most ${MAX_EMAILS} addresses at a time, and ${wanted.length} were asked for`, 400)
  }

  const users = await UserModel.find({ email: { $in: wanted } }).select('email').lean()
  const emailOfUser = new Map(users.map((u) => [String(u._id), String(u.email).toLowerCase()]))
  const bookings = users.length
    ? await ClassBookingModel.find({ userId: { $in: users.map((u) => u._id) } })
      .select('userId liveClassId status attendedAt seatCourseId')
      .lean()
    : []

  // Each student's courses — the ones they are enrolled in and haven't dropped.
  const coursesOf = new Map<string, Set<string>>()
  if (!input.allCourses && users.length) {
    const enrolments = await EnrollmentModel.find({ userId: { $in: users.map((u) => u._id) }, status: { $ne: 'dropped' } })
      .select('userId courseId')
      .lean()
    for (const e of enrolments) {
      const key = String(e.userId)
      if (!coursesOf.has(key)) coursesOf.set(key, new Set())
      coursesOf.get(key)!.add(String(e.courseId))
    }
  }

  const classIds = [...new Set(bookings.map((b) => String(b.liveClassId)))]
  const classes = classIds.length
    ? await LiveClassModel.find({ _id: { $in: classIds } })
      .select('title scheduledStart durationMins courseId instructorId organizationId')
      .lean()
    : []
  const classById = new Map(classes.map((c) => [String(c._id), c]))

  // Names only when the classes themselves are asked for.
  const courseTitle = new Map<string, string>()
  const mentorName = new Map<string, string>()
  const academyName = new Map<string, string>()
  if (input.detail && classes.length) {
    const [courses, mentors, orgs] = await Promise.all([
      CourseModel.find({ _id: { $in: [...new Set(classes.map((c) => String(c.courseId ?? '')).filter(Boolean))] } }).select('title').lean(),
      UserModel.find({ _id: { $in: [...new Set(classes.map((c) => String(c.instructorId ?? '')).filter(Boolean))] } }).select('name').lean(),
      OrganizationModel.find({}).select('name').lean(),
    ])
    for (const c of courses) courseTitle.set(String(c._id), String((c as { title?: string }).title ?? ''))
    for (const m of mentors) mentorName.set(String(m._id), String(m.name ?? ''))
    for (const o of orgs) academyName.set(String(o._id), String(o.name ?? ''))
  }

  const now = Date.now()
  const statusOf = (b: { status?: string; attendedAt?: Date | null }, startsAt: number): PortalClassStatus => {
    if (b.status === 'cancelled') return 'cancelled'
    if (b.attendedAt || b.status === 'attended') return 'attended'
    if (b.status === 'missed') return 'missed'
    return startsAt > now ? 'upcoming' : 'booked'
  }

  const byEmail = new Map<string, PortalStudentClasses>(wanted.map((email) => [email, {
    email, exists: false, attended: 0, missed: 0, upcoming: 0, booked: 0, cancelled: 0, lastAttendedAt: '',
    ...(input.detail ? { classes: [] as PortalStudentClass[] } : {}),
  }]))
  for (const email of emailOfUser.values()) {
    const entry = byEmail.get(email)
    if (entry) entry.exists = true
  }
  for (const b of bookings) {
    const entry = byEmail.get(emailOfUser.get(String(b.userId)) ?? '')
    if (!entry) continue
    const live = classById.get(String(b.liveClassId))
    if (!input.allCourses) {
      const theirs = coursesOf.get(String(b.userId))
      const course = String(live?.courseId ?? ''), seat = String(b.seatCourseId ?? '')
      if (!theirs || !((course && theirs.has(course)) || (seat && theirs.has(seat)))) continue
    }
    const startsAt = live?.scheduledStart ? new Date(live.scheduledStart).getTime() : 0
    const status = statusOf(b, startsAt)
    entry[status]++
    const attendedAt = b.attendedAt ? new Date(b.attendedAt).toISOString() : status === 'attended' && startsAt ? new Date(startsAt).toISOString() : ''
    if (attendedAt && attendedAt > entry.lastAttendedAt) entry.lastAttendedAt = attendedAt
    if (entry.classes) {
      entry.classes.push({
        bookingId:    String(b._id),
        classId:      String(b.liveClassId),
        title:        live?.title ?? '',
        course:       courseTitle.get(String(live?.courseId ?? '')) ?? '',
        academy:      academyName.get(String(live?.organizationId ?? '')) ?? '',
        mentor:       mentorName.get(String(live?.instructorId ?? '')) ?? '',
        startsAt:     startsAt ? new Date(startsAt).toISOString() : '',
        durationMins: live?.durationMins ?? 0,
        status,
        attendedAt,
      })
    }
  }
  for (const entry of byEmail.values()) entry.classes?.sort((a, b) => (a.startsAt < b.startsAt ? 1 : a.startsAt > b.startsAt ? -1 : 0))
  return { students: [...byEmail.values()] }
}

/* ── A mentor's time off, from the CS Portal (2026-10-23) ─────────────────────────────────────────────────
   The portal marks it for the mentor it says — the mentor themselves, their chief, an admin: who may is the portal's
   rule, as booking is — by the mentor's email, any academy's (the portal's calendar lists both). */
async function mentorByEmail(email: unknown) {
  const { UserModel } = await import('@/models/schema.ts')
  const wanted = String(email ?? '').toLowerCase().trim()
  if (!wanted) throw httpError('mentorEmail is required', 400)
  const mentor = await UserModel.findOne({ email: wanted, ...teacherMatch() }).select('_id name email').lean<{ _id: unknown; name?: string; email?: string }>()
  if (!mentor) throw httpError('No mentor with that address', 404)
  return mentor
}

export async function addMentorTimeOffForPortal(input: {
  mentorEmail?: string; startsAt?: string; endsAt?: string; allDay?: boolean; reason?: string; byEmail?: string; byName?: string
}) {
  const mentor = await mentorByEmail(input.mentorEmail)
  const { addTimeOff, TimeOffError } = await import('@/services/mentorTimeOff.service.ts')
  try {
    return await addTimeOff({ mentorId: String(mentor._id), startsAt: input.startsAt, endsAt: input.endsAt, allDay: input.allDay === true, reason: input.reason, byEmail: input.byEmail, byName: input.byName })
  } catch (err) {
    if (err instanceof TimeOffError) throw httpError(err.message, err.statusCode)
    throw err
  }
}

export async function removeMentorTimeOffForPortal(input: { mentorEmail?: string; timeOffId?: string }) {
  const mentor = await mentorByEmail(input.mentorEmail)
  const { removeTimeOff, TimeOffError } = await import('@/services/mentorTimeOff.service.ts')
  try {
    await removeTimeOff(String(mentor._id), String(input.timeOffId ?? ''))
  } catch (err) {
    if (err instanceof TimeOffError) throw httpError(err.message, err.statusCode)
    throw err
  }
  return { removed: true }
}
