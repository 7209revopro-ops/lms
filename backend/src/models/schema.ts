import mongoose, { Schema, type Document, type Types } from 'mongoose'
import type { UserRole, CourseStatus, LessonType, EnrollmentStatus, QuestionType, AchievementKind, StudentEnrollmentStatus, ProgramCategory, OrgSlug, ProgramType } from '@/types/index.ts'

/* ─────────────────────────────────────────────────────
   Shared schema transform
   ─────────────────────────────────────────────────────
   Applied to every schema's toJSON / toObject:
   • Exposes id (string) instead of _id (ObjectId)
   • Removes __v (version key)
───────────────────────────────────────────────────── */
const baseTransform = (_doc: Document, ret: Record<string, unknown>) => {
  /* `_id` is not guaranteed. This transform runs on SUBDOCUMENTS too, and five
     of them are declared `{ _id: false }` — support-ticket messages among them.
     Serialising one threw "undefined is not an object (evaluating
     'ret._id.toString')", which surfaced as a 500 on an ordinary action:
     posting a reply to your own support ticket. A projection that excludes
     `_id` reaches here the same way.

     Guarding costs nothing and cannot change the output for a document that
     does have an id. */
  if (ret['_id'] != null) {
    ret['id'] = (ret['_id'] as Types.ObjectId).toString()
    delete ret['_id']
  }
  delete ret['__v']
  return ret
}

const baseSchemaOptions = {
  timestamps: true,
  toJSON:   { virtuals: true, transform: baseTransform },
  toObject: { virtuals: true, transform: baseTransform },
}

/* ─────────────────────────────────────────────────────
   ORGANIZATION
───────────────────────────────────────────────────── */

/* Mentor KPIs (2026-11-09): who caused a class's cancellation, and who called a meeting off — only the mentor's own
   count against them in Root's mentor KPIs. */
export const CLASS_CANCEL_CAUSES = ['mentor', 'student', 'admin', 'system'] as const
export type ClassCancelCause = (typeof CLASS_CANCEL_CAUSES)[number]
export const MEETING_CANCELLED_BY = ['student', 'mentor', 'cs', 'other'] as const
export type MeetingCancelledBy = (typeof MEETING_CANCELLED_BY)[number]

export interface IOrganization extends Document {
  id:             string
  name:           string
  slug:           OrgSlug
  currency:       'AED' | 'INR'
  paymentGateway: 'abzer' | 'razorpay'
  countryFilter:  string | null   // null = catch-all (Dubai); 'India' = Bangalore only
  createdAt:      Date
  updatedAt:      Date
}

const OrganizationSchema = new Schema<IOrganization>(
  {
    name:           { type: String, required: true, unique: true, trim: true },
    slug:           { type: String, required: true, unique: true, enum: ['dubai', 'bangalore'] },
    currency:       { type: String, required: true, enum: ['AED', 'INR'] },
    paymentGateway: { type: String, required: true, enum: ['abzer', 'razorpay'] },
    countryFilter:  { type: String, default: null },
  },
  baseSchemaOptions,
)

export const OrganizationModel = mongoose.model<IOrganization>('Organization', OrganizationSchema)

/* ─────────────────────────────────────────────────────
   USER
───────────────────────────────────────────────────── */
/* ── Enrollment application data (23-question form) ── */
export interface IEnrollmentApplication {
  phone?:             string
  emergencyContact?:  string
  gender?:            string
  dateOfBirth?:       string
  nationality?:       string
  homeCountry?:       string
  occupation?:        string
  idType?:            string
  idNumber?:          string
  emiratesId?:        string
  countryAttendance?: string
  villa?:             string
  city?:              string
  addressCountry?:    string
  passportUrl?:       string
  idDocUrl?:          string
  photoUrl?:          string
  experienceLevel?:   string
  preferredStartDate?: string
  hearAboutUs?:       string
  referralName?:      string
  programs?:          string[]
  paymentMethod?:     string
}

export interface IUser extends Document {
  id:            string
  name:          string
  email:         string
  /** Requested but not yet confirmed. See the schema note below. */
  pendingEmail?: string
  passwordHash?: string
  avatarUrl?:    string
  role:          UserRole
  isVerified:    boolean
  isActive:      boolean
  /* OAuth */
  provider?:     string
  providerId?:   string
  /* Profile */
  bio?:          string
  headline?:     string
  websiteUrl?:   string
  /* Staff-only contact number (super_admin/admin/sub_admin), captured at
     account creation. Same number doubles as the WhatsApp number — this
     codebase has no separate WhatsApp identity anywhere, students included
     (see normalizeWhatsAppNumber.ts). Used to reach the right staff member
     when something needs their attention outside the app, e.g. a new
     support ticket — see SupportService#create. */
  phone?:        string
  /* Account safety */
  failedLoginAttempts: number
  lockedUntil?:  Date
  /* When the most recent failed login was recorded. incrementFailedLogin
     uses this to treat failures more than FAILURE_WINDOW_MS apart as an
     unrelated new sequence rather than adding to a lifetime tally — see the
     comment there for the incident this fixes. */
  lastFailedLoginAt?: Date
  /* Timestamp the last admin password-reset mail was issued — backs an atomic
     per-account throttle so concurrent forgot-password bursts can't flood a
     staff inbox. */
  lastResetMailAt?: Date
  /* Two-factor authentication (TOTP) */
  twoFactorEnabled: boolean
  twoFactorSecret?: string   // base32-encoded TOTP secret; select:false
  /* Staff email-notification preferences (admin-side users). Deliberately has
     NO schema defaults: an absent value means "send", so every existing account
     keeps its current behaviour and no backfill is needed. Only an explicit
     `false` silences a category. Roles that were never recipients of the admin
     alerts (sub_admin, support) default to OFF for those two — the role-aware
     default lives in utils/emailPrefs.ts. */
  emailPrefs?: {
    masterEnabled?: boolean
    categories?: {
      enrollmentRequest?:   boolean
      deviceApproval?:      boolean
      classScheduled?:      boolean
      classReminder?:       boolean
      assignmentSubmitted?: boolean
      dailySchedule?:       boolean
    }
  }
  /* Per-day AI chat usage (L-09). `day` is the local calendar date in the
     app's timezone (Asia/Dubai), so the allowance resets at local midnight
     rather than at an arbitrary UTC hour. */
  aiUsage?: { day: string; count: number }
  /* Custom role (fine-grained permissions) */
  customRoleId?: Types.ObjectId
  /* Multi-org — which academy this user belongs to (omitted for super_admin) */
  organizationId?: Types.ObjectId
  /** Instructor lent to the other academy — see the schema comment. */
  sharedAcrossOrgs?: boolean
  /** A department's sub admin who also teaches classes (2026-11-20) — counts
      as a mentor everywhere; see utils/teaching.ts. Sub admins only. */
  alsoTeaches?: boolean
  /* The Google account this person signs in to Meet with, when it differs
     from their login email. Most instructors log in with a Zoho-hosted
     @deltainstitutions.com address that is not a Google account, so they
     are invited to (and made co-host of) auto-generated Meet links through
     this address instead — usually a Gmail. Unset/null means "use `email`". */
  meetEmail?:    string | null
  /* sub_admin program scope */
  program?: ProgramType
  /* Student program categories (multi) */
  category?:     ProgramCategory     // legacy single
  categories:    ProgramCategory[]   // multi-category
  /* Signup type — express (fast) or full (complete form) */
  signupType?:         'express' | 'full'
  /* Student enrollment approval */
  enrollmentStatus?:   StudentEnrollmentStatus
  approvedBy?:         Types.ObjectId
  approvedByEmail?:    string
  approvedByName?:     string
  approvedByRole?:     string
  approvedAt?:         Date
  rejectedBy?:         Types.ObjectId
  rejectedByEmail?:    string
  rejectedByName?:     string
  rejectedAt?:         Date
  rejectionReason?:    string
  /* Tracks when an express user completes the full 4-step registration form */
  fullRegistrationSubmittedAt?: Date
  /* Made by a guest checkout on /explore (name, email, phone, country only) and not yet through the
     full registration form. Approved on payment all the same — this only asks for the rest. */
  registrationDue?: boolean
  /* Merged into another account (services/accountMerge.service.ts): this one is
     closed, and signing in with its email lands in that one. */
  mergedInto?: Types.ObjectId
  mergedAt?:   Date
  /* Other addresses this student has used — saved from accounts merged into
     this one, if the admin chose to. Shown and searchable in the admin; the
     account's own sign-in address stays `email`. */
  secondaryEmails?: { email: string; source: 'merge'; mergeId?: Types.ObjectId; addedAt: Date }[]
  /* Enrollment application form data */
  enrollmentApplication?: IEnrollmentApplication
  /* Sent on to CS Portal — see services/commissionStudents.service.ts */
  commissionSync?: {
    state?:         'pending' | 'sent' | 'failed' | 'skipped'
    attempts?:      number
    nextAttemptAt?: Date
    lastError?:     string
    studentCode?:   string
    team?:          string
    mentorName?:    string
    alreadyThere?:  boolean
    reason?:        string
    sentAt?:        Date
    course?:        string
  }
  /* Who looks after them in CS Portal, kept current by it — see
     services/portalStudentCs.service.ts */
  tetraCs?: {
    /** Their CS (the primary mentor); "" while they wait in Delta Open Students. */
    name?:  string
    team?:  string
    /** Their student code there. */
    code?:  string
    /** Waiting in Delta Open Students — no CS yet. */
    open?:  boolean
    /** When the CS Portal last said so. */
    at?:    Date
    /** Onboarded in CS Portal (their welcome went), and when; unset until it says. */
    onboarded?:   boolean
    onboardedAt?: Date | null
  }
  /* Meta */
  lastLoginAt?:  Date
  createdAt:     Date
  updatedAt:     Date
}

const UserSchema = new Schema<IUser>(
  {
    name:         { type: String, required: true, trim: true, maxlength: 120 },
    email:        { type: String, required: true, unique: true, lowercase: true, trim: true },
    /* An email change the student has asked for but not yet confirmed.

       Deliberately NOT the `email` field with a flag beside it: until the new
       address is proven reachable it must not be able to sign in, receive
       anything, or collide with somebody else's account. Parking it here keeps
       the live identity untouched while the link is outstanding, so a typo
       costs nothing and a change abandoned halfway simply expires. No unique
       index — two students may both be part-way through claiming the same
       address, and only the one who confirms first gets it. */
    pendingEmail: { type: String, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },   // excluded from queries by default
    avatarUrl:    { type: String },
    role:         { type: String, enum: ['student', 'instructor', 'admin', 'super_admin', 'sub_admin', 'support'], default: 'student' },
    isVerified:   { type: Boolean, default: false },
    isActive:     { type: Boolean, default: true },
    provider:     { type: String },
    providerId:   { type: String },
    bio:          { type: String },
    headline:     { type: String, maxlength: 255 },
    websiteUrl:   { type: String },
    phone:        { type: String, trim: true, maxlength: 30 },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil:  { type: Date },
    lastFailedLoginAt: { type: Date },
    /* select:false — internal throttle timestamp, never surfaced in a default
       query (the toJSON transform is a deny-list, so an un-hidden field would
       ride along in e.g. GET /admin/users). claimResetMailSlot filters/writes it
       explicitly, which select:false does not affect. */
    lastResetMailAt: { type: Date, select: false },
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorSecret:  { type: String, select: false },
    /* No defaults on purpose — see IUser.emailPrefs. Absent ⇒ send. */
    emailPrefs: {
      masterEnabled: { type: Boolean },
      categories: {
        enrollmentRequest:   { type: Boolean },
        deviceApproval:      { type: Boolean },
        classScheduled:      { type: Boolean },
        classReminder:       { type: Boolean },
        assignmentSubmitted: { type: Boolean },
        dailySchedule:       { type: Boolean },
      },
    },
    aiUsage:          { day: { type: String }, count: { type: Number, default: 0 } },
    customRoleId:   { type: Schema.Types.ObjectId, ref: 'Role' },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    /* Lent to the other academy. `organizationId` still names the OWNER — this
       only widens who may SEE the instructor and SCHEDULE classes for them.

       Instructor-only by construction (see the validator below). A shared
       STUDENT would widen student lists across academies, which is precisely
       the class of leak N-07 was, so it is made unpersistable rather than left
       to every write path to remember. */
    sharedAcrossOrgs: { type: Boolean, default: false, index: true },
    /* A sub admin who also teaches (utils/teaching.ts). Meaningless on any
       other role, so the validator below drops it there. */
    alsoTeaches:    { type: Boolean },
    meetEmail:      { type: String, trim: true, lowercase: true, maxlength: 255 },
    program:        { type: String, enum: ['ai', 'digital_marketing', 'forex', 'jura', 'cma'] },
    lastLoginAt:    { type: Date },
    category:         { type: String, enum: ['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma'] },
    categories:       [{ type: String, enum: ['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma'] }],
    signupType:       { type: String, enum: ['express', 'full'], default: 'full' },
    enrollmentStatus: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'] },
    approvedBy:       { type: Schema.Types.ObjectId, ref: 'User' },
    approvedByEmail:  { type: String },
    approvedByName:   { type: String },
    approvedByRole:   { type: String },
    approvedAt:       { type: Date },
    rejectedBy:       { type: Schema.Types.ObjectId, ref: 'User' },
    rejectedByEmail:  { type: String },
    rejectedByName:   { type: String },
    rejectedAt:       { type: Date },
    rejectionReason:              { type: String },
    fullRegistrationSubmittedAt:  { type: Date },
    registrationDue:              { type: Boolean },
    mergedInto:                   { type: Schema.Types.ObjectId, ref: 'User', index: true },
    mergedAt:                     { type: Date },
    secondaryEmails: {
      type: [new Schema({
        email:   { type: String, required: true, lowercase: true, trim: true },
        source:  { type: String, enum: ['merge'], required: true },
        mergeId: { type: Schema.Types.ObjectId, ref: 'AccountMerge' },
        addedAt: { type: Date, required: true },
      }, { _id: false })],
      default: undefined,
    },
    enrollmentApplication: {
      type: new Schema<IEnrollmentApplication>({
        phone:              { type: String },
        emergencyContact:   { type: String },
        gender:             { type: String },
        dateOfBirth:        { type: String },
        nationality:        { type: String },
        homeCountry:        { type: String },
        occupation:         { type: String },
        idType:             { type: String },
        idNumber:           { type: String },
        emiratesId:         { type: String },
        countryAttendance:  { type: String },
        villa:              { type: String },
        city:               { type: String },
        addressCountry:     { type: String },
        passportUrl:        { type: String },
        idDocUrl:           { type: String }, // ID document copy URL
        photoUrl:           { type: String },
        experienceLevel:    { type: String },
        preferredStartDate: { type: String },
        hearAboutUs:        { type: String },
        referralName:       { type: String },
        programs:           [{ type: String }],
        paymentMethod:      { type: String },
      }, { _id: false }),
      default: undefined,
    },
    /* Where this student stands with CS Portal, the CS Portal.
       Written only by the job that sends Forex students there; `skipped` is a
       student finance enrolled, whom finance sends itself. `course` is the
       Forex course they were sent with — absent on a student the job sent
       before it was Forex only, which is why such a student is sent again
       once given a Forex course. */
    commissionSync: {
      state:         { type: String, enum: ['pending', 'sent', 'failed', 'skipped'] },
      attempts:      { type: Number },
      nextAttemptAt: { type: Date },
      lastError:     { type: String },
      studentCode:   { type: String },
      team:          { type: String },
      mentorName:    { type: String },
      alreadyThere:  { type: Boolean },
      reason:        { type: String },
      sentAt:        { type: Date },
      course:        { type: String },
    },
    /* Who looks after this student in CS Portal — their CS and CS team —
       as it says now (the user, 2026-10-07: "show the cs name and team name …
       every student showing area"). Written only by the CS Portal,
       through POST /service/student-cs, every few minutes for whoever changed.
       Unlike commissionSync's mentorName and team, which are what it answered
       once, when this LMS first sent the student there. */
    tetraCs: {
      name: { type: String },
      team: { type: String },
      code: { type: String },
      open: { type: Boolean },
      at:   { type: Date },
      /* Whether CS Portal onboarded them, and when (2026-10-13) —
         unset until a portal that says so has. */
      onboarded:   { type: Boolean },
      onboardedAt: { type: Date },
    },
  },
  baseSchemaOptions,
)

/* Only an instructor may be lent.

   THIS HOOK DOES NOT COVER EVERY PATH, and the comment here used to say it
   did — "a validator is the one check that cannot be forgotten at a new call
   site". pre('validate') is DOCUMENT middleware: it runs on save(), and not on
   findByIdAndUpdate / updateOne / updateMany, whatever `runValidators` says —
   that option runs PATH validators (enum, required, min), never document
   middleware. The admin PATCH path goes through findByIdAndUpdate, so this hook
   was silent on it: a lent instructor patched to role 'admin' kept the flag,
   and a student could be patched into being shared.

   So the rule is enforced in two places and both are needed:
     · here, for every save() — creation, scripts, imports, hydrated edits;
     · in UserService#adminUpdate, for the admin PATCH, which compares the role
       the user will HAVE after the patch rather than the one in the request.

   The readers are guarded on role as well (sharedInstructorFilter in
   utils/tenancy.ts puts `role: 'instructor'` inside the clause rather than
   assuming it), which is what kept a shared student from leaking while this
   was broken. Defence in depth is why it was a correctness bug and not an
   incident. */
UserSchema.pre('validate', function (next) {
  if (this.sharedAcrossOrgs && this.role !== 'instructor') {
    next(new Error('sharedAcrossOrgs may only be set on an instructor'))
    return
  }
  /* Only a sub admin can also teach — an instructor already does, and on
     any other role it would quietly make them a mentor. */
  if (this.alsoTeaches && this.role !== 'sub_admin') this.alsoTeaches = undefined
  next()
})

/* The instructor picker reads "owned by this academy OR lent to it". */
UserSchema.index({ role: 1, sharedAcrossOrgs: 1, organizationId: 1 })

UserSchema.index({ provider: 1, providerId: 1 })

export const UserModel = mongoose.model<IUser>('User', UserSchema)

/* ─────────────────────────────────────────────────────
   ROLE  (custom roles with fine-grained permission matrix)
───────────────────────────────────────────────────── */
export const PERMISSION_RESOURCES = [
  'users', 'courses', 'live-classes', 'bookings',
  'orders', 'categories', 'coupons', 'reviews', 'reports', 'roles', 'support',
  'announcements',
  /* Admin pages added 2026-10-17 — each guarded by requirePagePermission on the routes only that page uses. */
  'enrollment-requests', 'devices', 'programs', 'mentor-calendar', 'class-verification', 'instructor-attendance',
  'instructor-reviews', 'recordings', 'assignments', 'exams', 'send-message', 'audit-logs', 'settings',
] as const
export type PermissionResource = typeof PERMISSION_RESOURCES[number]

export interface IResourcePermission {
  resource:    string
  create:      boolean
  read:        boolean
  update:      boolean
  delete:      boolean
  list:        boolean
  list_basic:  boolean
  impersonate: boolean    // meaningful for 'users' resource only
}

export interface IRole extends Document {
  id:           string
  name:         string
  description?: string
  isSystem:     boolean   // system roles cannot be deleted
  permissions:  IResourcePermission[]
  createdAt:    Date
  updatedAt:    Date
}

const ResourcePermissionSchema = new Schema<IResourcePermission>(
  {
    resource:    { type: String, required: true },
    create:      { type: Boolean, default: false },
    read:        { type: Boolean, default: false },
    update:      { type: Boolean, default: false },
    delete:      { type: Boolean, default: false },
    list:        { type: Boolean, default: false },
    list_basic:  { type: Boolean, default: false },
    impersonate: { type: Boolean, default: false },
  },
  { _id: false },
)

const RoleSchema = new Schema<IRole>(
  {
    name:        { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    description: { type: String, maxlength: 500 },
    isSystem:    { type: Boolean, default: false },
    permissions: { type: [ResourcePermissionSchema], default: [] },
  },
  baseSchemaOptions,
)

export const RoleModel = mongoose.model<IRole>('Role', RoleSchema)

/* ─────────────────────────────────────────────────────
   REFRESH TOKEN
───────────────────────────────────────────────────── */
/* 'retired' — a successor issued for a refresh whose answer was lost, then
   retired when the client recovered (AuthService.refresh). Nobody legitimate
   holds one, so presenting it is treated as theft. */
export type RefreshTokenRevokeReason = 'rotation' | 'user' | 'logout' | 'security' | 'retired'

export interface IRefreshToken extends Document {
  id:             string
  userId:         Types.ObjectId
  tokenHash:      string
  isRevoked:      boolean
  /* Why this token was revoked. Critical for refresh-reuse detection:
     only 'rotation' triggers the kill-all-sessions response — the
     others are explicit user/security actions and must never cascade. */
  revokedReason?: RefreshTokenRevokeReason
  expiresAt:      Date
  /* Session metadata — populated on login, refreshed on each
     successful token rotation. Used by the Active Sessions UI. */
  userAgent?:     string
  ip?:            string
  lastUsedAt?:    Date
  replacedBy?:    string
  createdAt:      Date
  updatedAt:      Date
}

const RefreshTokenSchema = new Schema<IRefreshToken>(
  {
    userId:        { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash:     { type: String, required: true, unique: true },
    isRevoked:     { type: Boolean, default: false },
    revokedReason: { type: String, enum: ['rotation', 'user', 'logout', 'security', 'retired'] },
    expiresAt:     { type: Date, required: true },
    userAgent:     { type: String, maxlength: 500 },
    ip:            { type: String, maxlength: 64 },
    lastUsedAt:    { type: Date },
    /* The hash of the token this one was rotated into. Lets a refresh whose
       answer never arrived be recovered instead of read as theft — see
       AuthService.refresh (LOST_ANSWER_RECOVERY_MS). */
    replacedBy:    { type: String },
  },
  baseSchemaOptions,
)

RefreshTokenSchema.index({ userId: 1 })
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })  // TTL index — auto-deletes

export const RefreshTokenModel = mongoose.model<IRefreshToken>('RefreshToken', RefreshTokenSchema)

/* ── Device whitelist ──────────────────────────────────────────────────
   Students may sign in on two devices. The first browser is auto-approved as
   the main device; a second is a pending request an admin approves; a third is
   refused until a slot is freed. Identity is a random deviceId kept in a
   long-lived httpOnly cookie (lms_device), per browser rather than hardware.
   Enforced at every login and re-checked on refresh (see device.service.ts).
   The AI-academy side keeps its own equivalent — see academy-api. */
export type DeviceStatus = 'approved' | 'pending' | 'revoked'

export interface IDevice extends Document {
  id:          string
  userId:      Types.ObjectId
  deviceId:    string
  status:      DeviceStatus
  isMain:      boolean
  label?:      string
  userAgent?:  string
  ip?:         string
  approvedAt?: Date
  approvedBy?: Types.ObjectId
  lastSeenAt?: Date
  createdAt:   Date
  updatedAt:   Date
}

const DeviceSchema = new Schema<IDevice>(
  {
    userId:     { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deviceId:   { type: String, required: true },
    status:     { type: String, enum: ['approved', 'pending', 'revoked'], required: true },
    isMain:     { type: Boolean, default: false },
    label:      { type: String, maxlength: 120 },
    userAgent:  { type: String, maxlength: 500 },
    ip:         { type: String, maxlength: 64 },
    approvedAt: { type: Date },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastSeenAt: { type: Date },
  },
  baseSchemaOptions,
)

// One row per browser per user — the whitelist upsert depends on it.
DeviceSchema.index({ userId: 1, deviceId: 1 }, { unique: true })
DeviceSchema.index({ userId: 1, status: 1 })
DeviceSchema.index({ status: 1, createdAt: -1 })   // admin pending-requests list

export const DeviceModel = mongoose.model<IDevice>('Device', DeviceSchema)

/* ─────────────────────────────────────────────────────
   AUTH TOKEN — used for password reset + email verify
───────────────────────────────────────────────────── */
export type AuthTokenPurpose =
  | 'reset-password' | 'verify-email' | 'otp-login' | 'login-link' | 'change-email' | 'join-link' | 'signin-link'
  /* A 6-digit code that confirms "delete my account" for a student with no
     password (email-code / link sign-in) — see AuthService.deleteAccount. */
  | 'account-delete'

export interface IAuthToken extends Document {
  id:        string
  userId:    Types.ObjectId
  tokenHash: string
  purpose:   AuthTokenPurpose
  expiresAt: Date
  usedAt?:   Date
  /* join-link / signin-link: how many times it has signed somebody in (a
     link signs in up to LINK_MAX_SIGNINS times — auth.service.ts). */
  useCount?: number
  /* join-link only: the class the link opens (services/joinLink.service.ts). */
  liveClassId?: Types.ObjectId
  /* signin-link only: the page it opens once signed in (services/signinLink.service.ts). */
  nextPath?: string
  /* signin-link only: sign-ins it allows when not LINK_MAX_SIGNINS (an admin's login link: 1). */
  maxUses?: number
  /* signin-link only: the admin who made it by hand (Students → Login link); unset for WhatsApp's. */
  issuedBy?: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

const AuthTokenSchema = new Schema<IAuthToken>(
  {
    userId:    { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true, unique: true },
    purpose:   { type: String, enum: ['reset-password', 'verify-email', 'otp-login', 'login-link', 'change-email', 'join-link', 'signin-link', 'account-delete'], required: true },
    expiresAt: { type: Date, required: true },
    usedAt:    { type: Date },
    useCount:  { type: Number },
    liveClassId: { type: Schema.Types.ObjectId, ref: 'LiveClass' },
    nextPath:    { type: String, maxlength: 300 },
    maxUses:     { type: Number, min: 1 },
    issuedBy:    { type: Schema.Types.ObjectId, ref: 'User' },
  },
  baseSchemaOptions,
)

AuthTokenSchema.index({ userId: 1, purpose: 1 })

/* ── Sign-up email codes (2026-10-23) ─────────────────────────
   The 6-digit code a new student enters on the sign-up form to prove the
   address is theirs — sign-up has no password any more. Keyed by EMAIL (there
   may be no account yet), stored hashed, 10 minutes, 5 tries, one use; a new
   code replaces the old. With an account already on the address, a verified
   code updates that account instead of refusing "email taken". */
export interface ISignupCode extends Document {
  email: string; codeHash: string; expiresAt: Date; attempts: number; usedAt?: Date; createdAt: Date
}
const SignupCodeSchema = new Schema<ISignupCode>(
  {
    email:     { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
    codeHash:  { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts:  { type: Number, default: 0 },
    usedAt:    { type: Date },
  },
  baseSchemaOptions,
)
SignupCodeSchema.index({ email: 1, createdAt: -1 })
SignupCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600 })
export const SignupCodeModel = mongoose.model<ISignupCode>('SignupCode', SignupCodeSchema)
AuthTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const AuthTokenModel = mongoose.model<IAuthToken>('AuthToken', AuthTokenSchema)

/* ─────────────────────────────────────────────────────
   CATEGORY
───────────────────────────────────────────────────── */
export interface ICategory extends Document {
  id:          string
  name:        string
  slug:        string
  description?: string
  icon?:       string
  createdAt:   Date
  updatedAt:   Date
}

const CategorySchema = new Schema<ICategory>(
  {
    name:        { type: String, required: true, unique: true, trim: true, maxlength: 100 },
    slug:        { type: String, required: true, unique: true, lowercase: true },
    description: { type: String },
    icon:        { type: String },
  },
  baseSchemaOptions,
)

export const CategoryModel = mongoose.model<ICategory>('Category', CategorySchema)

/* ─────────────────────────────────────────────────────
   COURSE
───────────────────────────────────────────────────── */
export interface ICourse extends Document {
  id:             string
  title:          string
  slug:           string
  description?:   string
  thumbnailUrl?:  string
  previewUrl?:    string
  price:          number
  /* Per-currency overrides (B-01). `price` is the USD figure Stripe charges;
     these are what the AED and INR gateways charge when set. Both were read by
     order.service.ts and settable from the admin form long before they existed
     here — Mongoose runs strict, so every value an admin typed was silently
     dropped on save and every non-USD order fell back to a conversion rate.
     Absent still means "fall back", so existing courses are unaffected. */
  priceAED?:      number
  priceINR?:      number
  isFree:         boolean
  status:         CourseStatus
  level?:         string
  durationMins:   number
  language:       string
  tags?:          string[]
  program?:        string
  /* The hidden course behind a Program (ProgramModel) — its students are enrolled here; never in the catalogue. */
  programId?:      Types.ObjectId
  instructorId:    Types.ObjectId
  categoryId?:     Types.ObjectId
  /* One course for BOTH academies (super admin sets it). Its home academy
     (organizationId) still owns and edits it; the other academy sees it in
     the catalogue, the admin lists and the enrol pickers. */
  sharedAcademies?: boolean
  /* Its level in its programme's journey (student Class Schedule): 1, 2, 3 …
     Courses without one come after, by title. */
  programOrder?: number
  organizationId?: Types.ObjectId
  /* Denormalized stats */
  enrolledCount:  number
  ratingAvg:      number
  ratingCount:    number
  createdAt:      Date
  updatedAt:      Date
}

const CourseSchema = new Schema<ICourse>(
  {
    title:         { type: String, required: true, trim: true, maxlength: 255 },
    slug:          { type: String, required: true, unique: true, lowercase: true },
    description:   { type: String },
    thumbnailUrl:  { type: String },
    previewUrl:    { type: String },
    price:         { type: Number, default: 0, min: 0 },
    priceAED:      { type: Number, min: 0 },
    priceINR:      { type: Number, min: 0 },
    isFree:        { type: Boolean, default: false },
    status:        { type: String, enum: ['draft', 'published', 'archived'], default: 'draft' },
    level:         { type: String, enum: ['beginner', 'intermediate', 'advanced'] },
    durationMins:  { type: Number, default: 0 },
    language:      { type: String, default: 'English' },
    tags:          [{ type: String }],
    program:       { type: String },
    programId:     { type: Schema.Types.ObjectId, ref: 'Program' },
    instructorId:   { type: Schema.Types.ObjectId, ref: 'User', required: true },
    categoryId:     { type: Schema.Types.ObjectId, ref: 'Category' },
    sharedAcademies: { type: Boolean, default: false, index: true },
    programOrder:    { type: Number, min: 0, max: 999 },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    enrolledCount:  { type: Number, default: 0 },
    ratingAvg:     { type: Number, default: 0 },
    ratingCount:   { type: Number, default: 0 },
  },
  baseSchemaOptions,
)

CourseSchema.index({ instructorId: 1 })
CourseSchema.index({ categoryId: 1 })
CourseSchema.index({ status: 1 })
CourseSchema.index({ organizationId: 1 })
/* NO TEXT INDEX. There was one ({ title, description, tags }: 'text') and no
   query ever used it — nothing calls $text. It was not harmless: MongoDB reads
   a document's `language` field as the language to stem it in, accepts only
   ~15 European ones, and refuses the write otherwise. Every course saved in
   Malayalam, Hindi, Arabic or Tamil failed with error 17262 ("language
   override unsupported") — the admin saw "An unexpected error occurred".
   Dropping it from a live database: src/scripts/drop-course-text-index.ts.
   If course search ever needs one, give it language_override: 'searchLanguage'
   (a field courses do not have) so `language` stays ours. */

export const CourseModel = mongoose.model<ICourse>('Course', CourseSchema)

/* ─────────────────────────────────────────────────────
   SECTION  (course chapter)
───────────────────────────────────────────────────── */
export interface ISection extends Document {
  id:           string
  courseId:     Types.ObjectId
  title:        string
  description?: string
  order:        number
  createdAt:    Date
  updatedAt:    Date
}

const SectionSchema = new Schema<ISection>(
  {
    courseId:    { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    title:       { type: String, required: true, trim: true, maxlength: 255 },
    description: { type: String, default: '', maxlength: 1000 },
    order:       { type: Number, default: 0 },
  },
  baseSchemaOptions,
)

SectionSchema.index({ courseId: 1, order: 1 })

export const SectionModel = mongoose.model<ISection>('Section', SectionSchema)

/* ─────────────────────────────────────────────────────
   LESSON
───────────────────────────────────────────────────── */
export interface ILesson extends Document {
  id:           string
  sectionId:    Types.ObjectId
  courseId:     Types.ObjectId
  title:        string
  type:         LessonType
  contentUrl?:  string
  contentBody?: string
  /** Full plain-text transcript — stored as-is.
   *  Can be manually authored or AI-generated via POST /admin/lessons/:id/generate-transcript */
  transcript?:  string
  durationMins: number
  order:        number
  isFree:       boolean
  createdAt:    Date
  updatedAt:    Date
}

const LessonSchema = new Schema<ILesson>(
  {
    sectionId:   { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    courseId:    { type: Schema.Types.ObjectId, ref: 'Course',  required: true },
    title:       { type: String, required: true, trim: true, maxlength: 255 },
    type:        { type: String, enum: ['video', 'article', 'quiz', 'assignment'], default: 'video' },
    contentUrl:  { type: String },
    contentBody: { type: String },
    transcript:  { type: String },
    durationMins: { type: Number, default: 0 },
    order:       { type: Number, default: 0 },
    isFree:      { type: Boolean, default: false },
  },
  baseSchemaOptions,
)

LessonSchema.index({ courseId: 1, order: 1 })
LessonSchema.index({ sectionId: 1 })

export const LessonModel = mongoose.model<ILesson>('Lesson', LessonSchema)

/* ─────────────────────────────────────────────────────
   ENROLLMENT
───────────────────────────────────────────────────── */
/* ─────────────────────────────────────────────────────
   How a student came to be enrolled.

   Recorded at creation because it cannot be reconstructed afterwards: an
   admin-granted enrolment and a bulk-imported one are byte-identical rows, so
   until this field existed the two were indistinguishable for ever. Only
   `purchase` is independently verifiable after the fact, from the paid Order.

     purchase  paid through a gateway — Stripe/Razorpay/Tabby/Abzer/Tamara,
               including the AI-academy server-to-server provisioning, which
               writes its own paid Order
     free      the student enrolled themselves on a course with no price
     admin     granted from the admin panel by a person
     script    written by a maintenance or bulk-import script
     unknown   pre-dates this field and could not be inferred — see
               scripts/backfill-enrollment-source.ts
───────────────────────────────────────────────────── */
export const ENROLLMENT_SOURCES = ['purchase', 'free', 'admin', 'script', 'unknown'] as const
export type EnrollmentSource = typeof ENROLLMENT_SOURCES[number]

/* How much of the fee finance says is paid, on an enrolment finance created.
     paid     every module open
     partial  the first half of the modules open (rounded up), the rest locked
     unpaid   no module open until a payment is recorded
   Absent on every enrolment made any other way — this never touches those. */
export const PAYMENT_ACCESS_STATUSES = ['unpaid', 'partial', 'paid'] as const
export type PaymentAccessStatus = typeof PAYMENT_ACCESS_STATUSES[number]

/* Which sales CRM sold an enrolment finance created, by the codes the Root
   portal and finance use:
     delta   Delta's Sales CRM
     remote  the Remote CRM
     draw    Draw
     banglore  the Banglore CRM (its students are Bangalore-academy students)
   A tag for staff, not a source: `source` above says how somebody was enrolled
   ('purchase' for all of these). Absent on enrolments made any other way. */
export const SALES_CRMS = ['delta', 'remote', 'draw', 'banglore'] as const
export type SalesCrm = typeof SALES_CRMS[number]

/* The academy a sales CRM close was sold for, picked at the close and passed on
   by Delta Finance (2026-10-10): dubai — what every close was before — or
   bangalore, whose new students are put in the organisation with slug
   'bangalore' (see provisionFinanceEnrolment). The Banglore CRM's are always
   bangalore. */
export const SALE_ACADEMIES = ['dubai', 'bangalore'] as const
export type SaleAcademy = typeof SALE_ACADEMIES[number]

/* An enrolment's money as Delta Finance approved it: the course fee, what was
   paid, the balance, whether a bonus was given at the close, and the receipt
   the counsellor took. Minor units (cents / fils) like every amount here.
   For information — staff see what was agreed without a login to finance —
   and a snapshot at approval: finance stays the record of what is paid. The
   bonus is beside the money, never in it. */
export interface EnrollmentFeeSummary {
  invoiceId:     string
  invoiceNumber?: string
  currency:      string
  feeMinor:      number
  paidMinor:     number
  balanceMinor:  number
  /* currency: the bonus's own — USD from the sales CRMs since 2026-10-09; absent on a sales CRM's
     enrolment (salesCrm), USD too (the user, 2026-10-12); absent otherwise, the fee's. */
  bonus?:        { given: boolean; amountMinor: number; currency?: string } | null
  receipt?:      { url: string; name?: string; mimeType?: string } | null
  recordedAt:    Date
}

export interface IEnrollment extends Document {
  id:              string
  userId:          Types.ObjectId
  courseId:        Types.ObjectId
  status:          EnrollmentStatus
  source:          EnrollmentSource
  progressPercent: number
  lastLessonId?:   Types.ObjectId
  enrolledAt:      Date
  completedAt?:    Date
  certificateId?:  string   // generated cert UUID
  blockedLessons:  Types.ObjectId[]  // lessons blocked by admin/instructor
  paymentAccess?:  { status?: PaymentAccessStatus; invoiceId?: string; updatedAt?: Date }
  feeSummary?:     EnrollmentFeeSummary
  salesCrm?:       SalesCrm
  organizationId?: Types.ObjectId
  createdAt:       Date
  updatedAt:       Date
}

const EnrollmentSchema = new Schema<IEnrollment>(
  {
    userId:          { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    courseId:        { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    status:          { type: String, enum: ['active', 'completed', 'dropped'], default: 'active' },
    /* Defaults to 'unknown' rather than 'admin': a row that arrives without a
       source is one whose writer forgot to say, and guessing would launder
       that silence into a claim the UI then presents as fact. */
    source:          { type: String, enum: ENROLLMENT_SOURCES, default: 'unknown', index: true },
    progressPercent: { type: Number, default: 0, min: 0, max: 100 },
    lastLessonId:    { type: Schema.Types.ObjectId, ref: 'Lesson' },
    enrolledAt:      { type: Date, default: Date.now },
    completedAt:     { type: Date },
    certificateId:   { type: String },
    blockedLessons:  [{ type: Schema.Types.ObjectId, ref: 'Lesson' }],
    /* Set only by finance provisioning (services/paymentAccess.service.ts):
       which modules are open follows how much of the fee is paid. */
    paymentAccess: {
      status:    { type: String, enum: PAYMENT_ACCESS_STATUSES },
      invoiceId: { type: String },
      updatedAt: { type: Date },
    },
    /* Set only by finance provisioning: what the enrolment cost and what was
       paid, as finance approved it. See EnrollmentFeeSummary. */
    feeSummary: {
      type: new Schema(
        {
          invoiceId:     { type: String, required: true },
          invoiceNumber: { type: String },
          currency:      { type: String, required: true, maxlength: 3 },
          feeMinor:      { type: Number, required: true, min: 0 },
          paidMinor:     { type: Number, required: true, min: 0 },
          balanceMinor:  { type: Number, required: true, min: 0 },
          bonus: {
            type: new Schema({ given: { type: Boolean, required: true }, amountMinor: { type: Number, default: 0, min: 0 }, currency: { type: String, maxlength: 3 } }, { _id: false }),
            default: null,
          },
          receipt: {
            type: new Schema({ url: { type: String, required: true, maxlength: 2048 }, name: { type: String }, mimeType: { type: String } }, { _id: false }),
            default: null,
          },
          recordedAt: { type: Date, default: Date.now },
        },
        { _id: false },
      ),
      default: undefined,
    },
    /* Set only by finance provisioning: the sales CRM that sold it. On every
       course of a bundle, unlike feeSummary, which only the first carries. */
    salesCrm:        { type: String, enum: SALES_CRMS },
    organizationId:  { type: Schema.Types.ObjectId, ref: 'Organization' },
  },
  baseSchemaOptions,
)

EnrollmentSchema.index({ userId: 1, courseId: 1 }, { unique: true })  // one enrollment per user/course
EnrollmentSchema.index({ userId: 1 })
EnrollmentSchema.index({ courseId: 1 })

export const EnrollmentModel = mongoose.model<IEnrollment>('Enrollment', EnrollmentSchema)

/* ─────────────────────────────────────────────────────
   LESSON PROGRESS
───────────────────────────────────────────────────── */
export interface ILessonProgress extends Document {
  id:             string
  userId:         Types.ObjectId
  lessonId:       Types.ObjectId
  courseId:       Types.ObjectId
  isCompleted:    boolean
  watchTimeSecs:  number
  /* Where playback last was — what the player resumes from. Not watchTimeSecs:
     that is TOTAL time watched, so rewatching 0–5 min twice made it 600 and
     the next visit jumped to 10:00. Absent on rows from before 2026-10-21. */
  lastPositionSecs?: number
  completedAt?:   Date
  createdAt:      Date
  updatedAt:      Date
}

const LessonProgressSchema = new Schema<ILessonProgress>(
  {
    userId:        { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    lessonId:      { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    courseId:      { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    isCompleted:   { type: Boolean, default: false },
    watchTimeSecs: { type: Number, default: 0 },
    lastPositionSecs: { type: Number, min: 0 },
    completedAt:   { type: Date },
  },
  baseSchemaOptions,
)

LessonProgressSchema.index({ userId: 1, lessonId: 1 }, { unique: true })
LessonProgressSchema.index({ userId: 1, courseId: 1 })

export const LessonProgressModel = mongoose.model<ILessonProgress>('LessonProgress', LessonProgressSchema)

/* ─────────────────────────────────────────────────────
   REVIEW
───────────────────────────────────────────────────── */
export interface IReview extends Document {
  id:                 string
  userId:             Types.ObjectId
  courseId:           Types.ObjectId
  rating:             number
  comment?:           string
  /* 6.2 — instructor reply */
  instructorReply?:   string
  instructorReplyAt?: Date
  instructorId?:      Types.ObjectId   // who replied
  /* 6.3 — helpfulness signals */
  helpfulVotes:       number
  reportCount:        number
  isReported:         boolean
  createdAt:          Date
  updatedAt:          Date
}

const ReviewSchema = new Schema<IReview>(
  {
    userId:            { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    courseId:          { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    rating:            { type: Number, required: true, min: 1, max: 5 },
    comment:           { type: String, maxlength: 5000 },
    instructorReply:   { type: String, maxlength: 5000 },
    instructorReplyAt: { type: Date },
    instructorId:      { type: Schema.Types.ObjectId, ref: 'User' },
    helpfulVotes:      { type: Number, default: 0, min: 0 },
    reportCount:       { type: Number, default: 0, min: 0 },
    isReported:        { type: Boolean, default: false },
  },
  baseSchemaOptions,
)

ReviewSchema.index({ userId: 1, courseId: 1 }, { unique: true })  // one review per user/course
ReviewSchema.index({ courseId: 1 })
ReviewSchema.index({ isReported: 1 })

export const ReviewModel = mongoose.model<IReview>('Review', ReviewSchema)

/* ─────────────────────────────────────────────────────
   INSTRUCTOR REVIEW — one per (student, live class), never per course.
   ─────────────────────────────────────────────────────
   Review above rates a COURSE, and instructors only ever appear on it as the
   one replying — nothing in this codebase rates an instructor's actual
   teaching before this. Deliberately a separate model rather than widening
   Review: a course review is written once, any time, about the course as a
   whole; this is written (at most once) per SESSION, only by a student who
   actually attended it, about that specific class — different entitlement
   rule, different cardinality, different trigger (a WhatsApp/email request
   sent after the class ends, see reminders.job.ts's review-request cron).

   `instructorId`, `courseId` and `organizationId` are resolved from the
   LiveClass document SERVER-SIDE at submission time, never taken from the
   request — the same rule class-assignments and bookings already follow,
   for the same reason: a forged instructorId would let a student's rating
   land on the wrong teacher's record. */
export interface IInstructorReview extends Document {
  id:              string
  liveClassId:     Types.ObjectId
  studentId:        Types.ObjectId
  instructorId:     Types.ObjectId
  courseId:        Types.ObjectId
  organizationId?: Types.ObjectId
  /* Student-facing programme vocabulary ('4x-trading' | 'digital-marketing' |
     'ai' | 'jura' | 'cma'), copied from the course at submission time so the admin
     list can scope by programme without a join on every query — the same
     denormalisation ClassAssignment and SupportTicket already carry their
     own `program` for. */
  program?:        string
  rating:          number
  comment?:        string
  createdAt:       Date
  updatedAt:       Date
}

const InstructorReviewSchema = new Schema<IInstructorReview>(
  {
    liveClassId:    { type: Schema.Types.ObjectId, ref: 'LiveClass', required: true },
    studentId:      { type: Schema.Types.ObjectId, ref: 'User',      required: true },
    instructorId:   { type: Schema.Types.ObjectId, ref: 'User',      required: true },
    courseId:       { type: Schema.Types.ObjectId, ref: 'Course',    required: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    program:        { type: String },
    rating:         { type: Number, required: true, min: 1, max: 5 },
    comment:        { type: String, maxlength: 2000, trim: true },
  },
  baseSchemaOptions,
)

/* One review per student per SESSION — not per course, since a course runs
   many sessions and a student may reasonably rate each one differently. */
InstructorReviewSchema.index({ studentId: 1, liveClassId: 1 }, { unique: true })
/* The admin leaderboard's two real queries: "this instructor's reviews" and
   "this academy's reviews" (optionally narrowed by programme in app code,
   same as every other categoryScope-filtered list in this codebase). */
InstructorReviewSchema.index({ instructorId: 1, createdAt: -1 })
InstructorReviewSchema.index({ organizationId: 1, createdAt: -1 })

export const InstructorReviewModel =
  mongoose.model<IInstructorReview>('InstructorReview', InstructorReviewSchema)

/* ─────────────────────────────────────────────────────
   NOTIFICATION — in-app activity feed for the bell icon
───────────────────────────────────────────────────── */
export type NotificationKind =
  | 'enrollment'
  | 'lesson-complete'
  | 'course-complete'
  | 'review-posted'
  | 'live-class-scheduled'
  | 'achievement'
  | 'booking-confirmed'
  | 'booking-cancelled'
  | 'class-reminder'
  | 'mentor-no-show'
  | 'support-ticket-raised'
  | 'instructor-review-requested'
  | 'chat-message'
  | 'system'

export interface INotification extends Document {
  id:        string
  userId:    Types.ObjectId
  kind:      NotificationKind
  title:     string
  body?:     string
  link?:     string     // in-app path, e.g. /courses/foo
  readAt?:   Date
  createdAt: Date
  updatedAt: Date
}

const NotificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind:   { type: String, enum: ['enrollment','lesson-complete','course-complete','review-posted','live-class-scheduled','achievement','booking-confirmed','booking-cancelled','class-reminder','mentor-no-show','support-ticket-raised','instructor-review-requested','chat-message','system'], required: true },
    title:  { type: String, required: true, maxlength: 255 },
    body:   { type: String, maxlength: 1000 },
    link:   { type: String, maxlength: 1024 },
    readAt: { type: Date },
  },
  baseSchemaOptions,
)
NotificationSchema.index({ userId: 1, createdAt: -1 })
NotificationSchema.index({ userId: 1, readAt: 1 })

export const NotificationModel = mongoose.model<INotification>('Notification', NotificationSchema)

/* ── Push subscriptions (2026-10-21) ─────────────────────────
   One per browser / installed app a user turned notifications on in: the Web
   Push endpoint and its keys. Every bell notification is also pushed to them
   (services/push.service.ts), so it reaches the phone with the app closed.
   A subscription the push service says is gone (404/410) is deleted. */
export interface IPushSubscription extends Document {
  userId:     Types.ObjectId
  app:        'client' | 'admin'
  endpoint:   string
  keys:       { p256dh: string; auth: string }
  userAgent?: string
  lastOkAt?:  Date
  failures:   number
  createdAt:  Date
  updatedAt:  Date
}
const PushSubscriptionSchema = new Schema<IPushSubscription>(
  {
    userId:    { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    app:       { type: String, enum: ['client', 'admin'], default: 'client' },
    endpoint:  { type: String, required: true, maxlength: 1000 },
    keys:      { p256dh: { type: String, required: true, maxlength: 200 }, auth: { type: String, required: true, maxlength: 100 } },
    userAgent: { type: String, maxlength: 300 },
    lastOkAt:  { type: Date },
    failures:  { type: Number, default: 0 },
  },
  baseSchemaOptions,
)
/* One row per endpoint: a device re-subscribing (or another account signing in on it) replaces it. */
PushSubscriptionSchema.index({ endpoint: 1 }, { unique: true })
export const PushSubscriptionModel = mongoose.model<IPushSubscription>('PushSubscription', PushSubscriptionSchema)

/* ─────────────────────────────────────────────────────
   PUSH TOKEN — an installed copy of the student app that may receive push
   notifications (plan.md §13.4 B3). One row per Expo push token: the token
   identifies the phone's install, so when another account signs in on the
   same phone the row moves to that account instead of duplicating — a phone
   only ever receives the pushes of whoever is signed in on it.
───────────────────────────────────────────────────── */
export interface IPushToken extends Document {
  id:          string
  userId:      Types.ObjectId
  token:       string
  platform:    'ios' | 'android'
  deviceId?:   string
  appVersion?: string
  lastSeenAt:  Date
  createdAt:   Date
  updatedAt:   Date
}

const PushTokenSchema = new Schema<IPushToken>(
  {
    userId:     { type: Schema.Types.ObjectId, ref: 'User', required: true },
    token:      { type: String, required: true, maxlength: 255 },
    platform:   { type: String, enum: ['ios', 'android'], required: true },
    deviceId:   { type: String, maxlength: 64 },
    appVersion: { type: String, maxlength: 32 },
    lastSeenAt: { type: Date, default: Date.now },
  },
  baseSchemaOptions,
)
PushTokenSchema.index({ token: 1 }, { unique: true })
PushTokenSchema.index({ userId: 1 })

export const PushTokenModel = mongoose.model<IPushToken>('PushToken', PushTokenSchema)

/* ─────────────────────────────────────────────────────
   FAVORITE — user saves a course for later
───────────────────────────────────────────────────── */
export interface IFavorite extends Document {
  id:        string
  userId:    Types.ObjectId
  courseId:  Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

const FavoriteSchema = new Schema<IFavorite>(
  {
    userId:   { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  },
  baseSchemaOptions,
)
FavoriteSchema.index({ userId: 1, courseId: 1 }, { unique: true })
FavoriteSchema.index({ userId: 1, createdAt: -1 })

export const FavoriteModel = mongoose.model<IFavorite>('Favorite', FavoriteSchema)

/* ─────────────────────────────────────────────────────
   LIVE CLASS — scheduled real-time sessions
   ─────────────────────────────────────────────────────
   `meetingUrl` is an external link (Zoom / Meet / Jitsi).
   Status is derived from now() vs scheduledStart + duration
   for read paths; `cancelled` is the one stored override.
───────────────────────────────────────────────────── */
export type LiveClassStatus = 'scheduled' | 'live' | 'ended' | 'cancelled'
export type LiveClassType   = 'external' | 'internal'

export type LiveClassProvider = 'mux' | 'livekit'

export interface IGuestCohort {
  organizationId: Types.ObjectId
  courseId:       Types.ObjectId
  sectionId?:     Types.ObjectId
  /** Seats this academy was promised and nobody else may take. */
  seatFloor:      number
  /** COUNTDOWN of that floor. Counting down is what keeps the reservation
      atomic: a countdown compares against a literal, so the per-cohort
      condition fits inside $elemMatch, where $expr is illegal. */
  seatsLeft:      number
}

export interface ILiveClass extends Document {
  id:             string
  courseId:       Types.ObjectId
  instructorId:   Types.ObjectId
  /** Co-mentors (a Program's): Meet co-hosts, see the class and get the mentor's 10-minute WhatsApp. The main mentor stays instructorId. */
  coInstructorIds?: Types.ObjectId[]
  title:          string
  description?:   string
  scheduledStart: Date
  durationMins:   number

  /* Type discriminator */
  type:           LiveClassType    // 'external' | 'internal'

  /* External-only */
  meetingUrl?:    string           // required when type=external
  googleMeetCode?: string          // e.g. "abc-def-ghij"
  /* Set only when the Meet was created through the Meet API on behalf of a
     non-Workspace instructor (see googleMeet.service.ts createCoHostedMeeting).
     Everything needed to keep Google in step when the class changes later:
     the space to swap co-hosts on, the mailbox that owns it (impersonated —
     the configured host can change, this class's cannot), the address
     currently made co-host, and the host's Calendar event that invites them. */
  meetSpace?: {
    name:             string      // "spaces/abc123"
    host:             string      // owning Workspace mailbox
    cohost?:          string      // address currently COHOST, if any
    calendarEventId?: string      // event on the host's calendar
  }
  /* Set when an admin swapped in a backup room because the instructor could
     not get into the class's own (LiveClassService.switchToBackupLink). The
     link itself is meetingUrl; this records how, when and by whom, and what
     the class was before the first swap. Never a URL, so no payload that
     forgets to strip it can leak one. */
  backupLink?: {
    mode:         'generated' | 'pasted'
    at:           Date
    by?:          Types.ObjectId
    previousType: LiveClassType
  }

  /* Which engine backs an `internal` class.
     `type` says external-vs-in-app; `provider` says WHICH in-app engine, so
     LiveKit can be added without touching a single existing row. Everything
     already in the database is Mux, which is exactly what the default says. */
  provider?:         LiveClassProvider   // 'mux' | 'livekit'

  /* Internal + provider='livekit' — the CLT Connect side of the link.
     roomName is derived from the class id, never chosen by a caller. */
  cltRoomName?:      string       // "lms-<liveClassId>"
  cltCourseId?:      number       // CLT courses.id, set when the room is provisioned
  /* CLT's own no-login "join by code" identifier for this room (e.g.
     "LMS4FF173A9") — set alongside cltCourseId, from the same ensureRoom
     response. Lets a link be built straight to CLT's generic guest-join page,
     bypassing every LMS entitlement check; see admissionJoinUrl in the DTO. */
  cltCourseCode?:    string
  cltMeetingId?:     number       // CLT meetings.id, set when a host starts it
  /* CLT recordings.id. Stored instead of a URL: the stream endpoint needs a
     CLT admin token an LMS admin does not have, and a presigned link would go
     stale sitting here. Exchanged for a short-lived URL on play. */
  cltRecordingId?:   number
  recordingDurationSecs?: number

  /* Internal-only (Mux) */
  muxLiveStreamId?:  string       // Mux live stream ID
  muxStreamKey?:     string       // RTMP stream key — select:false, never sent to clients
  muxPlaybackId?:    string       // HLS playback ID
  muxAssetId?:       string       // recording asset ID (set after stream ends)

  /* Status — replaces cancelled: boolean */
  status:         LiveClassStatus

  /* Post-stream */
  recordingUrl?:  string          // set when recording is ready
  mentorNotes?:   string          // mentor can add notes/summary after session
  viewerCount:    number          // updated by Mux Real-Time API
  startedAt?:     Date
  endedAt?:       Date
  /* Who said the class ended, when it wasn't the LMS's own room or stream: 'meet' — Google Meet's
     conference record (reminders.job.ts runMeetClassEnd; Meet sends no webhook). */
  endSource?:     'meet' | 'mentor'
  /* The mentor's "did the class end?" pop-up (2026-11-18, services/classOutcome.service.ts): when they answered
     "it ended" (with the review), and — after "still going" — when to ask again. */
  mentorOutcomeAt?: Date
  endAskAfter?:     Date
  /* Cancelled — or, in report mode, would have been — for having no bookings 10 minutes before the start
     (2026-11-18, runAutoCancelEmpty). Set once, so each class is looked at once. */
  emptyCheckedAt?:  Date
  emptyWouldCancel?: boolean

  /* Module (section) link — optional, associates session with a course section */
  sectionId?:        Types.ObjectId

  sessionCapacity:   number           // max bookings (default 30)
  bookedCount:       number           // denormalised, incremented on booking

  language:          string           // class language (English, Arabic, Hindi, Malayalam, Urdu)

  /* Offline class support */
  isOnline:          boolean          // false = physical classroom session
  location?:         string           // venue / address (offline only)
  room?:             string           // classroom / room number (offline only)
  /* The HRMS meeting room ("pod") held for this online class (2026-10-18, services/classPod.service.ts):
     booked — `roomName` is it; no_room — every pod taken at that time; error — the HRMS could not be reached
     (tried again). `for` is the stretch it was held for ("start|end"), so a moved class is re-held. */
  pod?: {
    state:      'booked' | 'no_room' | 'error'
    roomId?:    string
    roomName?:  string
    bookingId?: string
    for?:       string
    note?:      string
    at?:        Date
    /* The stretch the "no pod free" notice went out for — once per stretch, not every minute. */
    alertedFor?: string
    auto?: boolean
  }

  /* Reschedule tracking */
  rescheduledReason?: string          // admin-provided reason when class is rescheduled

  /* Why the class was cancelled (2026-10-27) — required when staff cancel it,
     shown to students in the notice, the email and on the class. Who and when
     are for staff. */
  cancelReason?:    string
  cancelledAt?:     Date
  cancelledBy?:     Types.ObjectId
  cancelledByName?: string
  /** Who caused it (2026-11-09, mentor KPIs): only the mentor's own count against them. Absent on older ones. */
  cancelCause?:     ClassCancelCause

  /* Instructor reminder tracking */
  reminderInstructor15MinSent: boolean
  /* The mentor's 10-minute WhatsApp (mentor_class_in_10_min) — once per class. */
  mentorWhatsApp10MinSent: boolean
  /* Mentor's attendance check + class review after the class (Class
     Verification page, reminders.job.ts runMentorVerification). */
  verifyRequestedAt?:     Date
  verifyReminderAt?:      Date     // +2 h after the end
  verifyFinalReminderAt?: Date     // 9 AM next morning — from here it shows as Overdue
  verifiedAt?:            Date
  verifiedBy?:            Types.ObjectId
  /* summary: "how did the class go"; screenshots: PRIVATE storage keys under
     kyc/class-reports/<classId>/ — students' faces, never a public URL. Read
     through GET /admin/class-verification/:id/screenshot. */
  mentorReview?: { rating?: number; topics?: string; issues?: string; summary?: string; screenshots?: string[] }

  /* Mentor no-show detection.
     instructorJoinedAt is set two different ways depending on `type`:
       - internal (LiveKit): the CLT `participant.joined` webhook, the moment
         the instructor's own client actually enters the room — a real signal.
       - external (Zoom/Meet): there is no webhook — the meeting happens on a
         provider we never hear from — so this is set when the instructor
         clicks "Join" in the admin panel (POST /live-classes/:id/mark-joined).
         That is a proxy for intent, not confirmed presence, and the two
         no-show jobs below are the only consumers that need to know which:
         they run off `type` too, so an external instructor who clicked Join
         but never actually connected will not be flagged, the same false-
         negative every calendar-integration reminder in this file already
         accepts for lack of a better signal. */
  instructorJoinedAt?:   Date
  mentorReminderSent:    boolean   // stage 1 — nudged the mentor at start time
  mentorNoShowAlertSent: boolean   // stage 2 — escalated at start+5min

  /* Auto-attendance finalization (reminders.job.ts runAttendanceFinalization).
     Every booking still 'booked' once the class has been over for a while is
     decided automatically — 'attended' if attendedAt was ever set (a real
     LiveKit join or a gated external join-link hand-off), 'missed'
     otherwise — closing the loop the ClassBooking model's own comment
     describes but nothing used to act on: attendedAt was evidence nobody
     read, and status stayed 'booked' until a human clicked every seat by
     hand. Set once per class so the job never re-scans it. */
  attendanceFinalized: boolean

  /* Instructor-review request dispatch (reminders.job.ts
     runReviewRequestDispatch). Same shape as attendanceFinalized above, and
     deliberately runs AFTER it rather than off the same pass: it needs
     attendance already decided, because only a student whose seat finalized
     to 'attended' gets asked to rate the class — set once per class so the
     job never re-sends it. Since 2026-10-27 the request is per seat
     (ClassBooking.reviewRequestedAt) and nothing sets this; a class it is
     true on was handled the old way and is skipped. */
  reviewRequestSent: boolean

  /* Multi-org */
  organizationId?: Types.ObjectId

  /* GUEST ACADEMIES THIS CLASS ALSO SERVES.

     `organizationId` above still names the OWNER, and only the owner may edit,
     move or cancel the class. Each entry here is another academy's DOOR into
     the same room: that academy's OWN course and that course's OWN module.

     Naming the guest's own course is the entire point. Their students hold an
     enrolment in THEIR course, and their admins write THEIR section ids into
     blockedLessons — so testing a guest student against the host's section id
     could never match, and module blocking would fail open for the whole
     visiting cohort. See services/classEntitlement.service.ts.

     The host is NEVER mirrored into this array. The host's door is read from
     the singular fields above. A mirror would have to be kept in sync by a
     document validator, and update() writes through findByIdAndUpdate, where
     document validators DO NOT RUN — so the copy would drift on the first edit
     and the symptom of drift is the booking answer disagreeing with the join
     answer. Here that state is not merely invalid, it is unrepresentable. */
  guestCohorts:      IGuestCohort[]

  /* Seat allocation. undefined on both means NO ALLOCATION IN FORCE, which is
     every class that existed before this feature — the seat helper then runs
     the original single-statement reservation unchanged. That is the whole
     back-compat story and it needs no migration. */
  hostSeatsLeft?:     number
  overflowSeatsLeft?: number

  /* Weekly-repeat grouping — a pure tag shared by every class generated
     from the same "repeat weekly" action. Not a foreign-key relation;
     there is no separate series/template document. */
  seriesId?:      Types.ObjectId
  /* Hybrid class (plan.md §12): an in-person class and its online twin, made
     together, share this id. A pure tag like seriesId — each is an ordinary
     class; the booking route lets a student hold a seat in only one of them. */
  hybridPairId?:  Types.ObjectId
  /* Set on every class of a Program (ProgramModel): a class that repeats weekly or monthly for the students picked
     for it — and only for them (GET /live-classes hides it from everyone else). */
  programId?:     Types.ObjectId
  /* Set only on classes created by a timetable import (classImport.service.ts):
     which import made it, and a stable key — course + spreadsheet session_id +
     date — so re-running or resuming an import can never create the same class
     twice, and "undo this import" knows exactly what to remove. */
  importJobId?:   Types.ObjectId
  importRef?:     string

  createdAt:      Date
  updatedAt:      Date
}

const GuestCohortSchema = new Schema<IGuestCohort>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  courseId:       { type: Schema.Types.ObjectId, ref: 'Course',       required: true },
  sectionId:      { type: Schema.Types.ObjectId, ref: 'Section' },
  seatFloor:      { type: Number, required: true, min: 0, max: 500 },
  seatsLeft:      { type: Number, required: true, min: 0 },
}, { _id: false })

const LiveClassSchema = new Schema<ILiveClass>(
  {
    courseId:       { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    instructorId:   { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    /* Co-mentors — set on a Program's classes. Read-only on the class: the main
       mentor (instructorId) runs it, takes attendance and is reviewed. */
    coInstructorIds: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: undefined, index: true },
    title:          { type: String, required: true, trim: true, maxlength: 255 },
    description:    { type: String, maxlength: 2000 },
    scheduledStart: { type: Date,   required: true },
    durationMins:   { type: Number, required: true, min: 5, max: 600 },

    type:           { type: String, enum: ['external', 'internal'], default: 'external' },
    status:         { type: String, enum: ['scheduled', 'live', 'ended', 'cancelled'], default: 'scheduled' },

    meetingUrl:        { type: String, maxlength: 2048 },
    googleMeetCode:    { type: String, maxlength: 20 },
    meetSpace: {
      type: new Schema({
        name:            { type: String, maxlength: 64,  required: true },
        host:            { type: String, maxlength: 255, required: true },
        cohost:          { type: String, maxlength: 255 },
        calendarEventId: { type: String, maxlength: 1024 },
      }, { _id: false }),
      default: undefined,
    },
    backupLink: {
      type: new Schema({
        mode:         { type: String, enum: ['generated', 'pasted'], required: true },
        at:           { type: Date, required: true },
        by:           { type: Schema.Types.ObjectId, ref: 'User' },
        previousType: { type: String, enum: ['external', 'internal'], required: true },
      }, { _id: false }),
      default: undefined,
    },
    /* Defaults to 'mux' so every existing row keeps its current behaviour
       without a migration — the whole point of adding a provider rather than
       repurposing `type`. */
    provider:          { type: String, enum: ['mux', 'livekit'], default: 'mux' },
    cltRoomName:       { type: String, maxlength: 64 },
    cltCourseId:       { type: Number },
    cltCourseCode:     { type: String, maxlength: 32 },
    cltMeetingId:      { type: Number },
    cltRecordingId:    { type: Number },
    recordingDurationSecs: { type: Number },

    muxLiveStreamId:   { type: String },
    muxStreamKey:      { type: String, select: false },   // never returned in standard queries
    muxPlaybackId:     { type: String },
    muxAssetId:        { type: String },
    recordingUrl:      { type: String },
    mentorNotes:       { type: String, maxlength: 5000 },
    viewerCount:       { type: Number, default: 0 },
    startedAt:         { type: Date },
    endedAt:           { type: Date },
    endSource:         { type: String, enum: ['meet', 'mentor'] },
    mentorOutcomeAt:   { type: Date },
    endAskAfter:       { type: Date },
    emptyCheckedAt:    { type: Date },
    emptyWouldCancel:  { type: Boolean },
    // Module link
    sectionId:         { type: Schema.Types.ObjectId, ref: 'Section' },
    /* 100000, not 500: a Program seats all its students (thousands); the class forms keep their own 500 (admin.routes.ts). */
    sessionCapacity:   { type: Number, default: 30, min: 1, max: 100000 },
    bookedCount:       { type: Number, default: 0, min: 0 },
    language:          { type: String, default: 'English' },
    isOnline:          { type: Boolean, default: true },
    location:          { type: String, maxlength: 500 },
    room:              { type: String, maxlength: 100 },
    pod: {
      type: new Schema({
        state:      { type: String, enum: ['booked', 'no_room', 'error'], required: true },
        roomId:     { type: String },
        roomName:   { type: String, maxlength: 80 },
        bookingId:  { type: String },
        for:        { type: String },
        note:       { type: String, maxlength: 300 },
        at:         { type: Date },
        alertedFor: { type: String },
        /* An offline class's room the LMS picked itself (none was picked on the class), 2026-10-19. */
        auto:       { type: Boolean },
      }, { _id: false }),
      default: undefined,
    },
    rescheduledReason:           { type: String, maxlength: 2000 },
    cancelReason:                { type: String, maxlength: 500 },
    cancelledAt:                 { type: Date },
    cancelledBy:                 { type: Schema.Types.ObjectId, ref: 'User' },
    cancelledByName:             { type: String, maxlength: 200 },
    cancelCause:                 { type: String, enum: CLASS_CANCEL_CAUSES },
    reminderInstructor15MinSent: { type: Boolean, default: false },
    mentorWhatsApp10MinSent:     { type: Boolean, default: false },
    verifyRequestedAt:           { type: Date },
    verifyReminderAt:            { type: Date },
    verifyFinalReminderAt:       { type: Date },
    verifiedAt:                  { type: Date },
    verifiedBy:                  { type: Schema.Types.ObjectId, ref: 'User' },
    mentorReview: {
      rating: { type: Number, min: 1, max: 5 },
      topics: { type: String, maxlength: 2000 },
      issues: { type: String, maxlength: 2000 },
      summary:     { type: String, maxlength: 3000 },
      screenshots: { type: [String], default: undefined },
    },
    instructorJoinedAt:          { type: Date },
    mentorReminderSent:          { type: Boolean, default: false },
    mentorNoShowAlertSent:       { type: Boolean, default: false },
    attendanceFinalized:         { type: Boolean, default: false },
    reviewRequestSent:           { type: Boolean, default: false },
    organizationId:              { type: Schema.Types.ObjectId, ref: 'Organization' },
    guestCohorts:                { type: [GuestCohortSchema], default: [] },
    hostSeatsLeft:               { type: Number, min: 0 },
    overflowSeatsLeft:           { type: Number, min: 0 },
    seriesId:                    { type: Schema.Types.ObjectId },
    hybridPairId:                { type: Schema.Types.ObjectId },
    programId:                   { type: Schema.Types.ObjectId, ref: 'Program' },
    importJobId:                 { type: Schema.Types.ObjectId },
    importRef:                   { type: String, maxlength: 200 },
  },
  baseSchemaOptions,
)

/* ─────────────────────────────────────────────────────
   The shape rules that must not depend on a call site remembering them.

   Same precedent as the sharedAcrossOrgs validator on UserSchema: a rule that
   makes an invalid document UNPERSISTABLE beats a rule every write path has to
   remember. Note the limit, though — this hook runs on save() and create(), NOT
   on findByIdAndUpdate, which is how update() writes. So it is a floor, not the
   enforcement point; liveClass.service.ts re-asserts the same rules on the edit
   path, and seatPool.service.ts owns the counter invariant.
───────────────────────────────────────────────────── */
LiveClassSchema.pre('validate', function (next) {
  const cohorts = (this.guestCohorts ?? []) as IGuestCohort[]
  if (cohorts.length === 0) return next()

  const own = this.organizationId ? String(this.organizationId) : null
  const seen = new Set<string>()

  for (const c of cohorts) {
    const org = c.organizationId ? String(c.organizationId) : ''
    if (!org) return next(new Error('A guest cohort must name an academy'))
    /* The owner is not a guest of itself. Allowing it would give the host two
       doors and two seat pools into one room. */
    if (own && org === own) {
      return next(new Error('A class cannot be a guest of its own academy'))
    }
    if (seen.has(org)) {
      return next(new Error('An academy may appear only once in guestCohorts'))
    }
    seen.add(org)

    /* IF THE HOST IS GATED TO A MODULE, EVERY GUEST MUST BE TOO. Otherwise the
       admin silently opens the class to the guest academy's ENTIRE course while
       their own cohort is confined to one module — the asymmetry nobody would
       choose on purpose and nobody would notice. */
    if (this.sectionId && !c.sectionId) {
      return next(new Error('This class is gated to a module, so every guest cohort must name one too'))
    }
  }

  if (typeof this.hostSeatsLeft !== 'number' || typeof this.overflowSeatsLeft !== 'number') {
    return next(new Error('A class with guest cohorts must carry a seat allocation'))
  }

  const total = this.hostSeatsLeft + this.overflowSeatsLeft + (this.bookedCount ?? 0)
    + cohorts.reduce((n, c) => n + (c.seatsLeft ?? 0), 0)
  if (total !== this.sessionCapacity) {
    return next(new Error(
      `Seat allocation does not add up: ${total} allocated against a capacity of ${this.sessionCapacity}`,
    ))
  }
  next()
})

LiveClassSchema.index({ courseId: 1, scheduledStart: 1 })
LiveClassSchema.index({ scheduledStart: 1 })
LiveClassSchema.index({ muxLiveStreamId: 1 }, { sparse: true })
/* CLT webhooks and the join path both arrive holding only the room name. */
LiveClassSchema.index({ cltRoomName: 1 }, { sparse: true })
LiveClassSchema.index({ organizationId: 1 })
LiveClassSchema.index({ seriesId: 1 }, { sparse: true })
LiveClassSchema.index({ hybridPairId: 1 }, { sparse: true })
LiveClassSchema.index({ programId: 1, scheduledStart: 1 }, { sparse: true })
LiveClassSchema.index({ importJobId: 1 }, { sparse: true })
/* Partial, not sparse: only imported classes carry a ref, and the uniqueness is
   the duplicate-proofing for resume/re-import (see ILiveClass.importRef). */
LiveClassSchema.index({ importRef: 1 }, { unique: true, partialFilterExpression: { importRef: { $type: 'string' } } })
/* A guest academy's students and admins find the class by their OWN academy and
   their OWN course — never by the host's. */
LiveClassSchema.index({ 'guestCohorts.organizationId': 1, scheduledStart: 1 })
LiveClassSchema.index({ 'guestCohorts.courseId': 1, scheduledStart: 1 })

export const LiveClassModel = mongoose.model<ILiveClass>('LiveClass', LiveClassSchema)

/* ─────────────────────────────────────────────────────
   QUIZ — one per quiz-type lesson
   ─────────────────────────────────────────────────────
   Questions are embedded to avoid extra roundtrips.
   correctAnswer stores the 0-based index (as string)
   for mcq/true_false, or the expected text for short.
───────────────────────────────────────────────────── */
export interface IQuizQuestion {
  _id:          Types.ObjectId
  text:         string
  type:         QuestionType
  choices:      string[]   // mcq: 4 options, true_false: ['True','False'], short: []
  correctAnswer: string    // index string for mcq/tf, text for short
  points:       number
  explanation?: string
}

export interface IQuiz extends Document {
  id:          string
  lessonId:    Types.ObjectId
  courseId:    Types.ObjectId
  passPercent: number
  timeLimit?:  number  // minutes; undefined = no limit
  questions:   IQuizQuestion[]
  createdAt:   Date
  updatedAt:   Date
}

const QuizQuestionSchema = new Schema<IQuizQuestion>({
  text:          { type: String, required: true, maxlength: 2000 },
  type:          { type: String, enum: ['mcq', 'true_false', 'short'], required: true },
  choices:       [{ type: String, maxlength: 500 }],
  correctAnswer: { type: String, required: true },
  points:        { type: Number, default: 1, min: 1 },
  explanation:   { type: String, maxlength: 2000 },
}, { _id: true })

const QuizSchema = new Schema<IQuiz>(
  {
    lessonId:    { type: Schema.Types.ObjectId, ref: 'Lesson',  required: true, unique: true },
    courseId:    { type: Schema.Types.ObjectId, ref: 'Course',  required: true },
    passPercent: { type: Number, default: 70, min: 0, max: 100 },
    timeLimit:   { type: Number, min: 1 },
    questions:   [QuizQuestionSchema],
  },
  baseSchemaOptions,
)

QuizSchema.index({ courseId: 1 })

export const QuizModel = mongoose.model<IQuiz>('Quiz', QuizSchema)

/* ─────────────────────────────────────────────────────
   QUIZ ATTEMPT — one per submission
───────────────────────────────────────────────────── */
export interface IQuizAttemptAnswer {
  questionId: string
  answer:     string  // index string or text
}

export interface IQuizAttempt extends Document {
  id:            string
  userId:        Types.ObjectId
  quizId:        Types.ObjectId
  lessonId:      Types.ObjectId
  courseId:      Types.ObjectId
  answers:       IQuizAttemptAnswer[]
  score:         number   // raw points earned
  maxScore:      number   // total possible points
  scorePercent:  number
  passed:        boolean
  attemptNumber: number
  completedAt:   Date
  createdAt:     Date
  updatedAt:     Date
}

const QuizAttemptAnswerSchema = new Schema<IQuizAttemptAnswer>({
  questionId: { type: String, required: true },
  /* NOT required: an unanswered question is recorded as '' (scored wrong).
     Mongoose's `required` rejects an empty string, which turned any attempt
     with a blank question — including every timed-out one — into a 500. */
  answer:     { type: String, default: '' },
}, { _id: false })

const QuizAttemptSchema = new Schema<IQuizAttempt>(
  {
    userId:        { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    quizId:        { type: Schema.Types.ObjectId, ref: 'Quiz',   required: true },
    lessonId:      { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    courseId:      { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    answers:       [QuizAttemptAnswerSchema],
    score:         { type: Number, required: true, min: 0 },
    maxScore:      { type: Number, required: true, min: 0 },
    scorePercent:  { type: Number, required: true, min: 0, max: 100 },
    passed:        { type: Boolean, required: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    completedAt:   { type: Date, default: Date.now },
  },
  baseSchemaOptions,
)

QuizAttemptSchema.index({ userId: 1, quizId: 1 })
QuizAttemptSchema.index({ userId: 1, courseId: 1 })
QuizAttemptSchema.index({ quizId: 1 })

export const QuizAttemptModel = mongoose.model<IQuizAttempt>('QuizAttempt', QuizAttemptSchema)

/* ─────────────────────────────────────────────────────
   ASSIGNMENT — one per assignment-type lesson
───────────────────────────────────────────────────── */
export interface IAssignment extends Document {
  id:           string
  lessonId:     Types.ObjectId
  courseId:     Types.ObjectId
  title:        string
  instructions: string
  dueDate?:     Date
  maxScore:     number
  createdAt:    Date
  updatedAt:    Date
}

const AssignmentSchema = new Schema<IAssignment>(
  {
    lessonId:     { type: Schema.Types.ObjectId, ref: 'Lesson',  required: true, unique: true },
    courseId:     { type: Schema.Types.ObjectId, ref: 'Course',  required: true },
    title:        { type: String, required: true, maxlength: 255 },
    instructions: { type: String, required: true, maxlength: 20000 },
    dueDate:      { type: Date },
    maxScore:     { type: Number, default: 100, min: 1 },
  },
  baseSchemaOptions,
)

AssignmentSchema.index({ courseId: 1 })

export const AssignmentModel = mongoose.model<IAssignment>('Assignment', AssignmentSchema)

/* ─────────────────────────────────────────────────────
   ASSIGNMENT SUBMISSION
───────────────────────────────────────────────────── */
export type SubmissionStatus = 'submitted' | 'graded' | 'returned'

export interface IAssignmentSubmission extends Document {
  id:              string
  userId:          Types.ObjectId
  assignmentId:    Types.ObjectId
  courseId:        Types.ObjectId
  submissionUrl?:  string
  submissionText?: string
  grade?:          number
  feedback?:       string
  gradedAt?:       Date
  gradedBy?:       Types.ObjectId
  status:          SubmissionStatus
  createdAt:       Date
  updatedAt:       Date
}

const AssignmentSubmissionSchema = new Schema<IAssignmentSubmission>(
  {
    userId:         { type: Schema.Types.ObjectId, ref: 'User',       required: true },
    assignmentId:   { type: Schema.Types.ObjectId, ref: 'Assignment', required: true },
    courseId:       { type: Schema.Types.ObjectId, ref: 'Course',     required: true },
    submissionUrl:  { type: String, maxlength: 2048 },
    submissionText: { type: String, maxlength: 20000 },
    grade:          { type: Number, min: 0 },
    feedback:       { type: String, maxlength: 5000 },
    gradedAt:       { type: Date },
    gradedBy:       { type: Schema.Types.ObjectId, ref: 'User' },
    status:         { type: String, enum: ['submitted', 'graded', 'returned'], default: 'submitted' },
  },
  baseSchemaOptions,
)

AssignmentSubmissionSchema.index({ userId: 1, assignmentId: 1 }, { unique: true })
AssignmentSubmissionSchema.index({ assignmentId: 1 })
AssignmentSubmissionSchema.index({ userId: 1, courseId: 1 })

export const AssignmentSubmissionModel = mongoose.model<IAssignmentSubmission>('AssignmentSubmission', AssignmentSubmissionSchema)

/* ─────────────────────────────────────────────────────
   EXAM — a timed, proctored, one-attempt assessment for a COURSE.

   Deliberately separate from Quiz (which is per-lesson, auto-graded and
   multi-attempt): an Exam is course-level, its clock is enforced server-side,
   a student gets one attempt, short/essay answers are graded by hand, and every
   attempt carries a proctoring activity trail. See EXAM_FEATURE_PLAN.md.
───────────────────────────────────────────────────── */
export type ExamQuestionType = 'mcq' | 'true_false' | 'short' | 'essay'

export interface IExamQuestion {
  _id:           Types.ObjectId
  text:          string
  type:          ExamQuestionType
  /* mcq: the options; true_false: ['True','False']; short/essay: []. */
  choices:       string[]
  /* mcq/tf only — an index string, used for auto-grading. Absent for
     short/essay, which an admin grades by hand. */
  correctAnswer?: string
  order:         number
  maxMarks:      number
  explanation?:  string
}

export interface IExamAntiCheat {
  blockCopyPaste:    boolean
  blockRightClick:   boolean
  screenshotSuspend: boolean   // a screenshot attempt instantly suspends the attempt
  tabSwitchSuspend:  boolean   // reaching maxViolations suspends the attempt
}

export interface IExam extends Document {
  id:              string
  courseId:        Types.ObjectId
  title:           string
  instructions?:   string
  durationMinutes: number
  passPercent:     number
  questions:       IExamQuestion[]
  availableFrom?:  Date
  availableTo?:    Date
  maxViolations:   number
  antiCheat:       IExamAntiCheat
  isPublished:     boolean
  createdAt:       Date
  updatedAt:       Date
}

const ExamQuestionSchema = new Schema<IExamQuestion>({
  text:          { type: String, required: true, maxlength: 4000 },
  type:          { type: String, enum: ['mcq', 'true_false', 'short', 'essay'], required: true },
  choices:       [{ type: String, maxlength: 1000 }],
  correctAnswer: { type: String },
  order:         { type: Number, default: 0 },
  maxMarks:      { type: Number, default: 1, min: 0 },
  explanation:   { type: String, maxlength: 2000 },
}, { _id: true })

const ExamSchema = new Schema<IExam>(
  {
    courseId:        { type: Schema.Types.ObjectId, ref: 'Course', required: true, unique: true },
    title:           { type: String, required: true, maxlength: 200 },
    instructions:    { type: String, maxlength: 4000 },
    durationMinutes: { type: Number, required: true, min: 1, default: 70 },
    passPercent:     { type: Number, default: 50, min: 0, max: 100 },
    questions:       [ExamQuestionSchema],
    availableFrom:   { type: Date },
    availableTo:     { type: Date },
    maxViolations:   { type: Number, default: 4, min: 1 },
    antiCheat:       {
      blockCopyPaste:    { type: Boolean, default: true },
      blockRightClick:   { type: Boolean, default: true },
      screenshotSuspend: { type: Boolean, default: true },
      tabSwitchSuspend:  { type: Boolean, default: true },
    },
    isPublished:     { type: Boolean, default: false },
  },
  baseSchemaOptions,
)

export const ExamModel = mongoose.model<IExam>('Exam', ExamSchema)

/* ─────────────────────────────────────────────────────
   EXAM ATTEMPT — one per (student, exam). The unique index is what makes the
   exam one-attempt: a second start returns the same row.
───────────────────────────────────────────────────── */
export type ExamAttemptStatus = 'in_progress' | 'submitted' | 'suspended'

export interface IExamAttemptAnswer {
  questionId:    string
  answer:        string
  marksAwarded?: number
  feedback?:     string
}

export interface IExamAttempt extends Document {
  id:              string
  userId:          Types.ObjectId
  examId:          Types.ObjectId
  courseId:        Types.ObjectId
  status:          ExamAttemptStatus
  startedAt:       Date
  submittedAt?:    Date
  suspendedReason?: string
  answers:         IExamAttemptAnswer[]
  totalMarks?:     number
  maxMarks?:       number
  passed?:         boolean
  violations:      number   // running tab-switch/blur count, drives auto-suspend
  gradedAt?:       Date
  gradedBy?:       Types.ObjectId
  createdAt:       Date
  updatedAt:       Date
}

const ExamAttemptAnswerSchema = new Schema<IExamAttemptAnswer>({
  questionId:   { type: String, required: true },
  answer:       { type: String, default: '' },
  marksAwarded: { type: Number, min: 0 },
  feedback:     { type: String, maxlength: 2000 },
}, { _id: false })

const ExamAttemptSchema = new Schema<IExamAttempt>(
  {
    userId:          { type: Schema.Types.ObjectId, ref: 'User', required: true },
    examId:          { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    courseId:        { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    status:          { type: String, enum: ['in_progress', 'submitted', 'suspended'], default: 'in_progress' },
    startedAt:       { type: Date, default: Date.now },
    submittedAt:     { type: Date },
    suspendedReason: { type: String, maxlength: 500 },
    answers:         [ExamAttemptAnswerSchema],
    totalMarks:      { type: Number, min: 0 },
    maxMarks:        { type: Number, min: 0 },
    passed:          { type: Boolean },
    violations:      { type: Number, default: 0, min: 0 },
    gradedAt:        { type: Date },
    gradedBy:        { type: Schema.Types.ObjectId, ref: 'User' },
  },
  baseSchemaOptions,
)

ExamAttemptSchema.index({ userId: 1, examId: 1 }, { unique: true })
ExamAttemptSchema.index({ examId: 1, status: 1 })

export const ExamAttemptModel = mongoose.model<IExamAttempt>('ExamAttempt', ExamAttemptSchema)

/* ─────────────────────────────────────────────────────
   EXAM LOG — append-only proctoring trail (tab switches, paste attempts,
   screenshots, …). No delete endpoint: the audit trail is the point.
───────────────────────────────────────────────────── */
export interface IExamLog extends Document {
  id:        string
  attemptId: Types.ObjectId
  userId:    Types.ObjectId
  examId:    Types.ObjectId
  event:     string
  detail?:   string
  timestamp: Date
}

const ExamLogSchema = new Schema<IExamLog>(
  {
    attemptId: { type: Schema.Types.ObjectId, ref: 'ExamAttempt', required: true },
    userId:    { type: Schema.Types.ObjectId, ref: 'User', required: true },
    examId:    { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    event:     { type: String, required: true, maxlength: 64 },
    detail:    { type: String, maxlength: 500 },
    timestamp: { type: Date, default: Date.now },
  },
  baseSchemaOptions,
)

ExamLogSchema.index({ attemptId: 1, timestamp: 1 })

export const ExamLogModel = mongoose.model<IExamLog>('ExamLog', ExamLogSchema)

/* ─────────────────────────────────────────────────────
   USER ACHIEVEMENT — awarded badge / milestone
───────────────────────────────────────────────────── */
export interface IUserAchievement extends Document {
  id:          string
  userId:      Types.ObjectId
  kind:        AchievementKind
  title:       string
  description: string
  icon:        string   // emoji
  metadata?:   Record<string, unknown>
  earnedAt:    Date
  createdAt:   Date
  updatedAt:   Date
}

const UserAchievementSchema = new Schema<IUserAchievement>(
  {
    userId:      { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind:        { type: String, enum: ['first_lesson','course_complete','quiz_ace','quiz_pass','streak_7','streak_30','streak_100','top_reviewer'], required: true },
    title:       { type: String, required: true, maxlength: 100 },
    description: { type: String, required: true, maxlength: 255 },
    icon:        { type: String, required: true, maxlength: 10 },
    metadata:    { type: Schema.Types.Mixed },
    earnedAt:    { type: Date, default: Date.now },
  },
  baseSchemaOptions,
)

/* One per kind per user — prevents duplicate awards */
UserAchievementSchema.index({ userId: 1, kind: 1 }, { unique: true })
UserAchievementSchema.index({ userId: 1, earnedAt: -1 })

export const UserAchievementModel = mongoose.model<IUserAchievement>('UserAchievement', UserAchievementSchema)

/* ─────────────────────────────────────────────────────
   USER STREAK — one document per user
───────────────────────────────────────────────────── */
export interface IUserStreak extends Document {
  id:              string
  userId:          Types.ObjectId
  currentStreak:   number   // consecutive days with activity
  longestStreak:   number
  lastActiveDate:  string   // 'YYYY-MM-DD' local date
  totalDaysActive: number
  weeklyGoal:      number   // target lessons per week
  weekProgress:    number   // lessons completed this ISO week
  weekStartDate:   string   // 'YYYY-MM-DD' of Monday that started weekProgress
  createdAt:       Date
  updatedAt:       Date
}

const UserStreakSchema = new Schema<IUserStreak>(
  {
    userId:          { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    currentStreak:   { type: Number, default: 0 },
    longestStreak:   { type: Number, default: 0 },
    lastActiveDate:  { type: String, default: '' },
    totalDaysActive: { type: Number, default: 0 },
    weeklyGoal:      { type: Number, default: 5, min: 1, max: 50 },
    weekProgress:    { type: Number, default: 0 },
    weekStartDate:   { type: String, default: '' },
  },
  baseSchemaOptions,
)

UserStreakSchema.index({ userId: 1 })

export const UserStreakModel = mongoose.model<IUserStreak>('UserStreak', UserStreakSchema)

/* ─────────────────────────────────────────────────────
   COUPON — discount codes for paid courses
   ─────────────────────────────────────────────────────
   discountType 'percent': discountValue is 1–100 (%)
   discountType 'fixed':   discountValue is MAJOR UNITS OF `currency` — the
     owning academy's currency, stamped at create time from Organization.
     It was previously documented as USD and applied as bare minor units to
     whatever the gateway happened to charge in, so "50" took 50 AED off an
     Abzer checkout and 50 INR off a Razorpay one — values ~22x apart, and
     neither the documented $50 (N-01). Redemption now requires the checkout
     currency to match; see CouponService.applyDiscount().
   appliesTo: [] means all published courses in the coupon's organization

   TENANCY — coupons are PER-ORGANIZATION. `organizationId` is required and
   `code` is unique *within* an organization, not globally, so Dubai and
   Bangalore can both run "SUMMER20" on their own catalogues at their own
   currency. There is deliberately no cross-org / "global" coupon: the two
   academies price in AED and INR respectively, and a fixed-amount discount
   carries no exchange rate, so one code spanning both cannot be made correct.
───────────────────────────────────────────────────── */
export type CouponDiscountType = 'percent' | 'fixed'

/** Currencies an academy prices in. Mirrors Organization.currency. */
export type CouponCurrency = 'AED' | 'INR'

export interface ICoupon extends Document {
  id:           string
  code:         string          // UPPERCASE, unique per organization
  discountType: CouponDiscountType
  discountValue: number
  /* The currency `discountValue` is denominated in, for discountType 'fixed'.
     Inherited from the owning organisation at create time and never editable —
     a coupon cannot change academy, so it cannot change currency either.
     Optional on the interface only for rows that predate the field; the boot
     backfill in index.ts stamps them. */
  currency?:    CouponCurrency
  maxUses:      number          // 0 = unlimited
  usedCount:    number
  expiresAt?:   Date
  isActive:        boolean
  appliesTo:       Types.ObjectId[]   // empty = all courses in the org
  organizationId:  Types.ObjectId     // required — the owning academy
  createdAt:       Date
  updatedAt:       Date
}

const CouponSchema = new Schema<ICoupon>(
  {
    code:          { type: String, required: true, uppercase: true, trim: true, maxlength: 50 },
    discountType:  { type: String, enum: ['percent', 'fixed'], required: true },
    discountValue: { type: Number, required: true, min: 0 },
    currency:      { type: String, enum: ['AED', 'INR'] },
    maxUses:        { type: Number, default: 0, min: 0 },
    usedCount:      { type: Number, default: 0, min: 0 },
    expiresAt:      { type: Date },
    isActive:       { type: Boolean, default: true },
    appliesTo:      [{ type: Schema.Types.ObjectId, ref: 'Course' }],
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  },
  baseSchemaOptions,
)

/* Unique per (code, organization) — NOT globally. The legacy single-field
   unique index `code_1` is dropped at boot in index.ts; without that drop it
   would still reject a second academy reusing a code. */
CouponSchema.index({ code: 1, organizationId: 1 }, { unique: true })
CouponSchema.index({ isActive: 1 })
CouponSchema.index({ organizationId: 1 })

export const CouponModel = mongoose.model<ICoupon>('Coupon', CouponSchema)

/* ─────────────────────────────────────────────────────
   ANNOUNCEMENT — admin-authored, scheduled, org-scoped broadcast
   ─────────────────────────────────────────────────────
   Shown to a student as a popup once per browser session while the current
   moment sits inside [startDate, endDate]. "Is it active" is decided HERE,
   server-side, by whoever queries this collection — never by the client's
   own clock, the same authority split live-class status already uses.

   organizationId is deliberately OPTIONAL, not required like Coupon's: a
   coupon has no cross-academy concept, an announcement needs one. Unset
   means "every academy" — the same convention AuditLog's own organizationId
   already uses (schema.ts, AuditLogSchema) and the one the guest-cohort
   class filter reads the unscoped case from. An admin (not super_admin) can
   never produce an unscoped row — the route enforces that, this schema only
   describes what is possible to store. */
export interface IAnnouncement extends Document {
  id:              string
  title:           string
  description:     string
  /* A banner image, uploaded through the existing /uploads/image pipeline —
     no new upload code for this feature. */
  mediaUrl?:       string
  startDate:       Date
  endDate:         Date
  organizationId?: Types.ObjectId | null
  /* Lets an admin pull a live announcement early without deleting the row —
     deleting loses the audit trail and the exact wording a support ticket
     might need to reference later. */
  isActive:        boolean
  createdBy:       Types.ObjectId
  createdAt:       Date
  updatedAt:       Date
}

const AnnouncementSchema = new Schema<IAnnouncement>(
  {
    title:          { type: String, required: true, trim: true, maxlength: 150 },
    description:    { type: String, required: true, trim: true, maxlength: 3000 },
    mediaUrl:       { type: String, trim: true },
    startDate:      { type: Date, required: true },
    endDate:        { type: Date, required: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    isActive:       { type: Boolean, default: true },
    createdBy:      { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  baseSchemaOptions,
)

/* Serves GET /announcements/active directly: isActive true, organizationId
   either this academy or absent, and the two date bounds. Mongo can use a
   PREFIX of a compound index for a query that only touches some of its
   fields, so this one index also covers the admin list's org-filtered view. */
AnnouncementSchema.index({ organizationId: 1, isActive: 1, startDate: 1, endDate: 1 })
AnnouncementSchema.index({ endDate: 1 })

export const AnnouncementModel = mongoose.model<IAnnouncement>('Announcement', AnnouncementSchema)

/* ─────────────────────────────────────────────────────
   ORDER — Stripe payment record
   ─────────────────────────────────────────────────────
   amount / discountAmount are stored in CENTS.
   status: pending → paid (webhook) → refunded (admin)
           pending → cancelled (Tamara ORDER_EXPIRED/DECLINED webhook)
───────────────────────────────────────────────────── */
export type OrderStatus = 'pending' | 'paid' | 'refunded' | 'cancelled'

export type OrderGateway = 'stripe' | 'razorpay' | 'tabby' | 'abzer' | 'tamara'

export interface IOrder extends Document {
  id:              string
  userId:          Types.ObjectId
  courseId:        Types.ObjectId
  organizationId?: Types.ObjectId
  gateway:         OrderGateway
  stripeCheckoutSessionId?: string
  stripePaymentIntentId?:   string
  razorpayOrderId?:         string
  razorpayPaymentId?:       string
  razorpaySignature?:       string
  tabbyCheckoutId?:         string
  tabbyPaymentId?:          string
  abzerOrderId?:            string
  abzerPaymentId?:          string
  /** Last time a stuck-order sweep asked the gateway about this order — the sweeps take the least recently checked first. */
  gatewayCheckedAt?:        Date
  tamaraCheckoutId?:        string
  tamaraOrderId?:           string
  /** Guest checkout (/explore): when the buyer's access email went — once per order. */
  guestAccessSentAt?:       Date
  tamaraPaymentId?:         string
  /**
   * Where this order came from, when it came from outside.
   *
   * The gateway ids above each belong to one payment provider. An order raised
   * by another Delta system — finance approving an enrolment the sales team
   * closed — has no gateway id, and reusing one would say the money came from
   * somewhere it did not. This is what makes such a provision idempotent: the
   * same invoice arriving twice finds its own row rather than writing a second
   * one and doubling the revenue it reports.
   */
  externalRef?: { source: string; id: string; minorUnits?: boolean }
  amount:                   number    // charged amount in smallest unit (cents / fils)
  currency:                 string
  status:                   OrderStatus
  couponId?:                Types.ObjectId
  discountAmount:           number    // smallest-unit saving by coupon (0 if none)
  stripeInvoiceUrl?:        string
  refundedAt?:              Date
  cancelledAt?:             Date
  createdAt:                Date
  updatedAt:                Date
}

const OrderSchema = new Schema<IOrder>(
  {
    userId:                  { type: Schema.Types.ObjectId, ref: 'User',         required: true },
    courseId:                { type: Schema.Types.ObjectId, ref: 'Course',       required: true },
    organizationId:          { type: Schema.Types.ObjectId, ref: 'Organization' },
    gateway:                 { type: String, enum: ['stripe', 'razorpay', 'tabby', 'abzer', 'tamara'], required: true, default: 'stripe' },
    stripeCheckoutSessionId: { type: String },
    stripePaymentIntentId:   { type: String },
    razorpayOrderId:         { type: String },
    razorpayPaymentId:       { type: String },
    razorpaySignature:       { type: String },
    tabbyCheckoutId:         { type: String },
    tabbyPaymentId:          { type: String },
    abzerOrderId:            { type: String },
    abzerPaymentId:          { type: String },
    gatewayCheckedAt:        { type: Date },
    tamaraCheckoutId:        { type: String },
    tamaraOrderId:           { type: String },
    guestAccessSentAt:       { type: Date },
    tamaraPaymentId:         { type: String },
    externalRef: {
      source: { type: String },
      id:     { type: String },
      /* True on a finance order whose amount is in minor units, like every
         other order. Finance orders written before it was set held whole units
         — AED 5,200 stored as 5200 and shown as AED 52.00 — and
         scripts/fix-finance-order-amounts.ts converts exactly the unmarked ones,
         so it can be run any number of times. */
      minorUnits: { type: Boolean },
    },
    amount:                  { type: Number, required: true, min: 0 },
    currency:                { type: String, required: true, default: 'usd', maxlength: 3 },
    status:                  { type: String, enum: ['pending', 'paid', 'refunded', 'cancelled'], default: 'pending' },
    couponId:                { type: Schema.Types.ObjectId, ref: 'Coupon' },
    discountAmount:          { type: Number, default: 0, min: 0 },
    stripeInvoiceUrl:        { type: String, maxlength: 2048 },
    refundedAt:              { type: Date },
    cancelledAt:             { type: Date },
  },
  baseSchemaOptions,
)

// Sparse and unique together: the lookup that makes an external provision
// idempotent, over the handful of orders that carry one, while the millions
// raised by a gateway are untouched by it.
OrderSchema.index(
  { "externalRef.source": 1, "externalRef.id": 1 },
  { unique: true, partialFilterExpression: { "externalRef.id": { $type: "string" } } },
)
OrderSchema.index({ userId: 1, createdAt: -1 })
OrderSchema.index({ courseId: 1 })
OrderSchema.index({ status: 1 })
OrderSchema.index(
  { stripeCheckoutSessionId: 1 },
  { unique: true, partialFilterExpression: { stripeCheckoutSessionId: { $type: 'string' } } },
)

export const OrderModel = mongoose.model<IOrder>('Order', OrderSchema)

/* ─────────────────────────────────────────────────────
   REVIEW VOTE — helpful / report signal on a review  (6.3)
───────────────────────────────────────────────────── */
export type ReviewVoteType = 'helpful' | 'report'

export interface IReviewVote extends Document {
  id:        string
  userId:    Types.ObjectId
  reviewId:  Types.ObjectId
  type:      ReviewVoteType
  createdAt: Date
  updatedAt: Date
}

const ReviewVoteSchema = new Schema<IReviewVote>(
  {
    userId:   { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    reviewId: { type: Schema.Types.ObjectId, ref: 'Review', required: true },
    type:     { type: String, enum: ['helpful', 'report'], required: true },
  },
  baseSchemaOptions,
)

ReviewVoteSchema.index({ userId: 1, reviewId: 1, type: 1 }, { unique: true })
ReviewVoteSchema.index({ reviewId: 1 })

export const ReviewVoteModel = mongoose.model<IReviewVote>('ReviewVote', ReviewVoteSchema)

/* ─────────────────────────────────────────────────────
   DISCUSSION THREAD — per-lesson Q&A (6.1)
   ─────────────────────────────────────────────────────
   upvotedBy stored as user-id array for O(1) membership.
   commentCount is denormalised for cheap list queries.
───────────────────────────────────────────────────── */
export interface IDiscussionThread extends Document {
  id:           string
  lessonId:     Types.ObjectId
  courseId:     Types.ObjectId
  authorId:     Types.ObjectId
  title?:       string
  body:         string
  isPinned:     boolean
  isResolved:   boolean
  upvoteCount:  number
  upvotedBy:    Types.ObjectId[]
  commentCount: number
  createdAt:    Date
  updatedAt:    Date
}

const DiscussionThreadSchema = new Schema<IDiscussionThread>(
  {
    lessonId:     { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    courseId:     { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    authorId:     { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    title:        { type: String, maxlength: 255 },
    body:         { type: String, required: true, maxlength: 10000 },
    isPinned:     { type: Boolean, default: false },
    isResolved:   { type: Boolean, default: false },
    upvoteCount:  { type: Number, default: 0, min: 0 },
    upvotedBy:    [{ type: Schema.Types.ObjectId, ref: 'User' }],
    commentCount: { type: Number, default: 0, min: 0 },
  },
  baseSchemaOptions,
)

DiscussionThreadSchema.index({ lessonId: 1, createdAt: -1 })
DiscussionThreadSchema.index({ courseId: 1 })
DiscussionThreadSchema.index({ authorId: 1 })

export const DiscussionThreadModel = mongoose.model<IDiscussionThread>('DiscussionThread', DiscussionThreadSchema)

/* ─────────────────────────────────────────────────────
   DISCUSSION COMMENT — reply to a thread (6.1)
   ─────────────────────────────────────────────────────
   parentId: null = top-level reply, set = nested reply.
   isInstructorAnswer: highlighted as the accepted answer.
───────────────────────────────────────────────────── */
export interface IDiscussionComment extends Document {
  id:                 string
  threadId:           Types.ObjectId
  authorId:           Types.ObjectId
  body:               string
  parentId?:          Types.ObjectId  // null = direct reply to thread
  upvoteCount:        number
  upvotedBy:          Types.ObjectId[]
  isInstructorAnswer: boolean
  createdAt:          Date
  updatedAt:          Date
}

const DiscussionCommentSchema = new Schema<IDiscussionComment>(
  {
    threadId:           { type: Schema.Types.ObjectId, ref: 'DiscussionThread', required: true },
    authorId:           { type: Schema.Types.ObjectId, ref: 'User',             required: true },
    body:               { type: String, required: true, maxlength: 10000 },
    parentId:           { type: Schema.Types.ObjectId, ref: 'DiscussionComment' },
    upvoteCount:        { type: Number, default: 0, min: 0 },
    upvotedBy:          [{ type: Schema.Types.ObjectId, ref: 'User' }],
    isInstructorAnswer: { type: Boolean, default: false },
  },
  baseSchemaOptions,
)

DiscussionCommentSchema.index({ threadId: 1, createdAt: 1 })
DiscussionCommentSchema.index({ parentId: 1 })
DiscussionCommentSchema.index({ authorId: 1 })

export const DiscussionCommentModel = mongoose.model<IDiscussionComment>('DiscussionComment', DiscussionCommentSchema)

/* ─────────────────────────────────────────────────────
   LESSON NOTE — private student notes per lesson (6.4)
───────────────────────────────────────────────────── */
export interface ILessonNote extends Document {
  id:        string
  userId:    Types.ObjectId
  lessonId:  Types.ObjectId
  courseId:  Types.ObjectId
  body:      string
  createdAt: Date
  updatedAt: Date
}

const LessonNoteSchema = new Schema<ILessonNote>(
  {
    userId:   { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    body:     { type: String, required: true, maxlength: 50000 },
  },
  baseSchemaOptions,
)

LessonNoteSchema.index({ userId: 1, lessonId: 1 }, { unique: true })
LessonNoteSchema.index({ userId: 1, courseId: 1 })

export const LessonNoteModel = mongoose.model<ILessonNote>('LessonNote', LessonNoteSchema)

/* ─────────────────────────────────────────────────────
   VIDEO BOOKMARK — timestamped bookmark in a lesson (6.5)
───────────────────────────────────────────────────── */
export interface IVideoBookmark extends Document {
  id:        string
  userId:    Types.ObjectId
  lessonId:  Types.ObjectId
  courseId:  Types.ObjectId
  timeSecs:  number    // position in the video (seconds)
  label?:    string
  createdAt: Date
  updatedAt: Date
}

const VideoBookmarkSchema = new Schema<IVideoBookmark>(
  {
    userId:   { type: Schema.Types.ObjectId, ref: 'User',   required: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    timeSecs: { type: Number, required: true, min: 0 },
    label:    { type: String, maxlength: 200 },
  },
  baseSchemaOptions,
)

VideoBookmarkSchema.index({ userId: 1, lessonId: 1 })
VideoBookmarkSchema.index({ userId: 1, courseId: 1 })

export const VideoBookmarkModel = mongoose.model<IVideoBookmark>('VideoBookmark', VideoBookmarkSchema)

/* ─────────────────────────────────────────────────────
   LEARNING PATH — ordered collection of courses (6.6)
   ─────────────────────────────────────────────────────
   courses[] is embedded with ordering + prereq flag.
   enrolledCount is denormalised for catalogue display.
───────────────────────────────────────────────────── */
export type LearningPathStatus = 'draft' | 'published'

export interface ILearningPathCourse {
  courseId:        Types.ObjectId
  order:           number    // display order (1-based)
  isPrerequisite:  boolean   // must complete this before the next
}

export interface ILearningPath extends Document {
  id:             string
  title:          string
  slug:           string
  description?:   string
  thumbnailUrl?:  string
  instructorId:   Types.ObjectId
  categoryId?:    Types.ObjectId
  status:         LearningPathStatus
  courses:        ILearningPathCourse[]
  enrolledCount:  number
  /* Owning academy (P-22). Optional on the interface only for rows that
     predate the field — the boot backfill in index.ts stamps them, and the
     `{org} OR {null}` filter convention keeps any stragglers reachable. */
  organizationId?: Types.ObjectId
  createdAt:      Date
  updatedAt:      Date
}

const LearningPathCourseSchema = new Schema<ILearningPathCourse>(
  {
    courseId:       { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    order:          { type: Number, required: true, min: 1 },
    isPrerequisite: { type: Boolean, default: false },
  },
  { _id: false },
)

const LearningPathSchema = new Schema<ILearningPath>(
  {
    title:         { type: String, required: true, trim: true, maxlength: 255 },
    slug:          { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 255 },
    description:   { type: String, maxlength: 5000 },
    thumbnailUrl:  { type: String, maxlength: 2048 },
    instructorId:  { type: Schema.Types.ObjectId, ref: 'User',     required: true },
    categoryId:    { type: Schema.Types.ObjectId, ref: 'Category' },
    status:        { type: String, enum: ['draft', 'published'], default: 'draft' },
    courses:       [LearningPathCourseSchema],
    enrolledCount: { type: Number, default: 0, min: 0 },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
  },
  baseSchemaOptions,
)

LearningPathSchema.index({ slug: 1 }, { unique: true })
LearningPathSchema.index({ status: 1 })
LearningPathSchema.index({ instructorId: 1 })
LearningPathSchema.index({ categoryId: 1 })
LearningPathSchema.index({ organizationId: 1 })

export const LearningPathModel = mongoose.model<ILearningPath>('LearningPath', LearningPathSchema)

/* ─────────────────────────────────────────────────────
   AUDIT LOG — admin action trail (8.11)
───────────────────────────────────────────────────── */
/* ─────────────────────────────────────────────────────
   IMPERSONATION SESSION  (M-04)
   ─────────────────────────────────────────────────────
   Impersonation used to be a bare JWT: no record of WHO was impersonating,
   and no way to stop it once issued. The token was the whole session, so
   "end impersonation" only meant the browser threw its copy away — anyone
   holding it kept full access to the target account until it expired.

   This record is the session. The token carries its id, every request
   re-checks it, and revoking the row ends the session immediately — for
   every holder of that token, not just the one who clicked the button.

   Rows are kept after they end, because the point of the actor trail is
   answering "who was in that account, and when" long after the fact.
───────────────────────────────────────────────────── */
export interface IImpersonationSession extends Document {
  id:             string
  actorId:        Types.ObjectId    // the staff member doing the impersonating
  actorEmail:     string            // denormalised — survives the actor being deleted
  targetId:       Types.ObjectId    // the account being impersonated
  targetEmail:    string
  organizationId?: Types.ObjectId
  expiresAt:      Date
  revokedAt?:     Date
  revokedBy?:     Types.ObjectId
  ip?:            string
  userAgent?:     string
  /* 'read' (the default, and every session before 2026-10-09): the client portal refuses every write.
     'write': changes are allowed — except the account's own security, deleting it, payments and ID documents
     (auth.middleware.ts IMPERSONATION_WRITE_BLOCKED) — and each one is audited as user.impersonate.write,
     naming the operator. Started as 'write' only on purpose (admin Users → View as student → Read & write, or
     the CS Portal's "Act as student"). */
  mode?:          'read' | 'write'
  createdAt:      Date
  updatedAt:      Date
}

const ImpersonationSessionSchema = new Schema<IImpersonationSession>(
  {
    actorId:        { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorEmail:     { type: String, required: true },
    targetId:       { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetEmail:    { type: String, required: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    expiresAt:      { type: Date, required: true },
    revokedAt:      { type: Date },
    revokedBy:      { type: Schema.Types.ObjectId, ref: 'User' },
    ip:             { type: String },
    userAgent:      { type: String },
    mode:           { type: String, enum: ['read', 'write'], default: 'read' },
  },
  baseSchemaOptions,
)

/* Looked up on EVERY request made with an impersonation token, so it must be
   an indexed point read. Deliberately no TTL index: an expired session is
   still evidence, and the expiry is enforced in code. */
ImpersonationSessionSchema.index({ actorId: 1, createdAt: -1 })
ImpersonationSessionSchema.index({ targetId: 1, createdAt: -1 })

export const ImpersonationSessionModel =
  mongoose.model<IImpersonationSession>('ImpersonationSession', ImpersonationSessionSchema)

/* ─────────────────────────────────────────────────────
   IMPERSONATION HANDOFF  (client-portal impersonation)
   ─────────────────────────────────────────────────────
   The admin and client portals are separate origins, and since M-21 the auth
   cookies are host-only — so the admin app cannot set the client's cookie and
   must not be given a way to. Instead it receives a one-time CODE and opens
   the client app with it; the client origin redeems the code for its own
   cookie.

   The row stores the code's HASH and the session id — never a token. The
   client token is minted at redemption, so nothing that grants access is ever
   at rest here, and a database read yields nothing usable.
───────────────────────────────────────────────────── */
export interface IImpersonationHandoff extends Document {
  id:        string
  codeHash:  string             // sha256 of the one-time code
  sessionId: Types.ObjectId     // -> ImpersonationSession
  expiresAt: Date
  usedAt?:   Date
  createdAt: Date
  updatedAt: Date
}

const ImpersonationHandoffSchema = new Schema<IImpersonationHandoff>(
  {
    codeHash:  { type: String, required: true, unique: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'ImpersonationSession', required: true },
    expiresAt: { type: Date, required: true },
    usedAt:    { type: Date },
  },
  baseSchemaOptions,
)

/* TTL sweeps spent codes. Mongo's monitor only runs about once a minute, so a
   row can outlive its expiry by a little — redemption therefore checks
   expiresAt itself rather than trusting the row's absence. */
ImpersonationHandoffSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const ImpersonationHandoffModel =
  mongoose.model<IImpersonationHandoff>('ImpersonationHandoff', ImpersonationHandoffSchema)

/* ─────────────────────────────────────────────────────
   ClassHandoff — one-time code for entering a class on CLT
   ─────────────────────────────────────────────────────
   The redirect flow needs to carry an identity across an origin boundary, and
   a signed ticket is a bearer credential: in a URL it lands in history, the
   Referer header, proxy logs and any shared screen. So the URL carries a
   meaningless code instead, and CLT exchanges it server-to-server.

   TWO deliberate choices about what is stored:

   1. The code is stored HASHED, like ImpersonationHandoff. A database read
      yields nothing that can be redeemed.

   2. The TICKET IS NOT STORED AT ALL. Only the intent is — who, which class,
      as host or student, visible or hidden — and the ticket is minted when CLT
      exchanges the code. That keeps a bearer credential out of the database
      entirely, re-runs the authorisation check at the moment of use rather
      than trusting one made a minute earlier, and starts the ticket's 90-second
      life when it is actually needed instead of burning it on a page load.
───────────────────────────────────────────────────── */
export type ClassHandoffKind = 'host' | 'student'

export interface IClassHandoff extends Document {
  id:          string
  codeHash:    string             // sha256 of the one-time code
  liveClassId: Types.ObjectId
  userId:      Types.ObjectId
  kind:        ClassHandoffKind
  visible?:    boolean            // host only; admins choose per entry
  expiresAt:   Date
  usedAt?:     Date
  createdAt:   Date
  updatedAt:   Date
}

const ClassHandoffSchema = new Schema<IClassHandoff>(
  {
    codeHash:    { type: String, required: true, unique: true },
    liveClassId: { type: Schema.Types.ObjectId, ref: 'LiveClass', required: true },
    userId:      { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind:        { type: String, enum: ['host', 'student'], required: true },
    visible:     { type: Boolean },
    expiresAt:   { type: Date, required: true },
    usedAt:      { type: Date },
  },
  baseSchemaOptions,
)

/* TTL sweeps spent codes. Mongo's monitor runs about once a minute, so a row
   can outlive its expiry briefly — redemption therefore checks expiresAt
   itself rather than trusting the row's absence. */
ClassHandoffSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const ClassHandoffModel =
  mongoose.model<IClassHandoff>('ClassHandoff', ClassHandoffSchema)

export type AuditAction =
  | 'course.create'   | 'course.update'   | 'course.delete'
  | 'course.publish'  | 'course.archive'
  | 'user.create'     | 'user.ban'        | 'user.unban'      | 'user.roleChange'
  | 'user.delete'     | 'user.impersonate' | 'user.reset2fa' | 'user.setPassword'
  | 'user.loginLink'   | 'user.moveAcademy'
  | 'user.merge'       | 'user.mergeUndo'   | 'user.duplicateDismiss'
  | 'user.impersonate.revoke'
  | 'user.impersonate.client'
  | 'user.impersonate.write'
  | 'recording.view'
  | 'booking.cancel'
  | 'booking.bulkAttendance'
  | 'review.delete'
  | 'coupon.create'   | 'coupon.delete'
  | 'order.refund'
  | 'category.create' | 'category.update' | 'category.delete'
  | 'bulk.publish'    | 'bulk.archive'    | 'bulk.delete'
  | 'course.import'   | 'course.export'
  | 'liveclass.create' | 'liveclass.update' | 'liveclass.delete' | 'liveclass.repeat'
  | 'liveclass.import' | 'liveclass.import.undo' | 'liveclass.backup-link'
  | 'exam.upsert'      | 'exam.delete'      | 'exam.grade'       | 'exam.reset'
  /* Operator switches. `settings.device-limit` disables a security control
     for every academy at once, so it is audited like an impersonation; so does
     `settings.finance-check`, whether approving asks finance first. */
  | 'settings.device-limit'
  | 'settings.finance-check'
  | 'class.verify'
  | 'class.outcome'
  | 'message.send'

export interface IAuditLog extends Document {
  id:         string
  actorId:    Types.ObjectId
  actorEmail: string
  actorRole:  string
  action:     AuditAction
  entity:     string             // e.g. "Course", "User"
  entityId?:  string
  meta?:      Record<string, unknown>   // extra context (e.g. old/new values)
  ip?:        string
  userAgent?: string
  /* Which academy the acting staff member belonged to (H-12). Optional: rows
     written before the field existed have none, and stay visible to everyone —
     `bun run migrate-audit-org` backfills them from the actor's record. */
  organizationId?: Types.ObjectId
  createdAt:  Date
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actorId:    { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorEmail: { type: String, required: true },
    actorRole:  { type: String, required: true },
    action:     { type: String, required: true },
    entity:     { type: String, required: true },
    entityId:   { type: String },
    meta:       { type: Schema.Types.Mixed },
    ip:         { type: String },
    userAgent:  { type: String },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { virtuals: true }, toObject: { virtuals: true } },
)

AuditLogSchema.index({ actorId: 1 })
AuditLogSchema.index({ organizationId: 1, createdAt: -1 })
AuditLogSchema.index({ action: 1 })
AuditLogSchema.index({ createdAt: -1 })
AuditLogSchema.index({ entity: 1, entityId: 1 })

export const AuditLogModel = mongoose.model<IAuditLog>('AuditLog', AuditLogSchema)

/* ─────────────────────────────────────────────────────
   EMAIL OUTBOX
   ─────────────────────────────────────────────────────
   Every outbound email is written here BEFORE it is attempted, and only marked
   sent once a transport accepts it. That ordering is the whole point: sends
   used to be fire-and-forget, so a transient SMTP failure — or the daily
   sending cap — silently destroyed the message. A password reset that Gmail
   refused at 2,001 emails was simply gone.

   Rows stay `pending` until delivered, so when the cap resets or the network
   recovers the drain job replays them. Nothing is lost, it is only late.

   `failed` is reserved for permanent rejections (no such mailbox) and for
   giving up after MAX_ATTEMPTS — both worth a human looking at.
───────────────────────────────────────────────────── */
export type EmailOutboxStatus = 'pending' | 'sent' | 'failed'

export interface IEmailOutbox extends Document {
  id:            string
  to:            string
  subject:       string
  html:          string
  text?:         string
  status:        EmailOutboxStatus
  attempts:      number
  nextAttemptAt: Date
  lastError?:    string
  sentVia?:      string        // which mailbox accepted it
  sentAt?:       Date
  /** 10 = urgent (password reset, sign-in code, verify, welcome): sent before any other mail. */
  priority?:     number
  /** A reminder is worthless after this — closed, not sent. */
  expiresAt?:    Date
  /** Send message attachments (2026-12-07): stored once, fetched by key when the email goes. */
  attachments?:  Array<{ key: string; filename: string; contentType: string; size: number }>
  createdAt:     Date
  updatedAt:     Date
}

const EmailOutboxSchema = new Schema<IEmailOutbox>(
  {
    to:            { type: String, required: true, trim: true },
    subject:       { type: String, required: true },
    html:          { type: String, required: true },
    text:          { type: String },
    status:        { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending', index: true },
    attempts:      { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    lastError:     { type: String, maxlength: 500 },
    sentVia:       { type: String },
    sentAt:        { type: Date },
    /* Urgent first (2026-10-17): a sign-in code or password reset must never wait behind thousands of class
       notices when the mailboxes are out of their daily allowance. */
    priority:      { type: Number, default: 0 },
    expiresAt:     { type: Date },
    attachments:   { type: [{ _id: false, key: String, filename: String, contentType: String, size: Number }], default: undefined },
  },
  baseSchemaOptions,
)

/* The drain query: urgent first, then oldest due work. */
EmailOutboxSchema.index({ status: 1, nextAttemptAt: 1 })
EmailOutboxSchema.index({ status: 1, priority: -1, nextAttemptAt: 1 })

/* Delivered mail is kept 30 days as a send log, then swept. Pending and failed
   rows are NEVER auto-removed — losing them is the failure this exists to
   prevent — so the TTL is on sentAt, which only a delivered row carries. */
EmailOutboxSchema.index({ sentAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })

export const EmailOutboxModel =
  mongoose.model<IEmailOutbox>('EmailOutbox', EmailOutboxSchema)

/* ─────────────────────────────────────────────────────
   WHATSAPP OUTBOX — same durability contract as EmailOutbox
   ─────────────────────────────────────────────────────
   A message-template send only ever reaches Creatyvot's Meta Cloud API proxy
   AFTER a row here is persisted, for the same reason EmailOutbox exists: a
   crashed process or a rejected send must leave something the drain cron can
   retry, not a message that silently never happened.

   `params` holds Meta's POSITIONAL template variables ({{1}}, {{2}}, …) in
   order — Meta's body component takes an ordered array, not named fields, so
   storing them as an ordered string[] matches exactly what gets replayed on
   retry. `category` is stored for visibility only — it does not change
   delivery, only how the row reads in an admin/ops query. Every template
   sent today is UTILITY (transactional, tied to an existing relationship);
   there is no MARKETING or AUTHENTICATION sender. */
export type WhatsAppOutboxStatus = 'pending' | 'sent' | 'failed'

export interface IWhatsAppOutbox extends Document {
  id:            string
  to:            string             // digits-only MSISDN, no '+'
  templateName:  string
  languageCode:  string
  params:        string[]
  /* A URL-button template's own parameter — a SEPARATE component from the
     body's, so it lives in its own field rather than getting tacked onto
     `params`. See whatsapp.service.ts's WhatsAppTemplateMessage. */
  buttonParam?:  string
  category?:     'utility'
  status:        WhatsAppOutboxStatus
  attempts:      number
  nextAttemptAt: Date
  lastError?:    string
  waMessageId?:  string             // Meta's message id, once accepted
  sentAt?:       Date
  createdAt:     Date
  updatedAt:     Date
}

const WhatsAppOutboxSchema = new Schema<IWhatsAppOutbox>(
  {
    to:            { type: String, required: true, trim: true },
    templateName:  { type: String, required: true },
    languageCode:  { type: String, required: true, default: 'en_US' },
    params:        [{ type: String }],
    buttonParam:   { type: String },
    category:      { type: String, enum: ['utility'] },
    status:        { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending', index: true },
    attempts:      { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    lastError:     { type: String, maxlength: 500 },
    waMessageId:   { type: String },
    sentAt:        { type: Date },
  },
  baseSchemaOptions,
)

WhatsAppOutboxSchema.index({ status: 1, nextAttemptAt: 1 })
WhatsAppOutboxSchema.index({ sentAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })

export const WhatsAppOutboxModel =
  mongoose.model<IWhatsAppOutbox>('WhatsAppOutbox', WhatsAppOutboxSchema)

/* ─────────────────────────────────────────────────────
   NOTIFICATION DIGEST QUEUE — Standard-tier events awaiting their daily mail
   ─────────────────────────────────────────────────────
   Phase 2 of the Class-Update Notification spec. Standard-tier events are
   queued per student as they happen and flushed once a day into a single
   "here's what changed in your classes today" email.

   Critical-tier events (cancellation, reschedule, mentor change) never come
   here — they bypass the queue entirely and send immediately, which is the
   whole point of having tiers.

   Deliberately NOT reusing EmailOutbox: that queue holds rendered messages
   waiting on a transport that failed, and its drain sends each row as its own
   email. These rows are the opposite — they are events waiting to be COMBINED
   into one message that does not exist yet. Putting them in the same
   collection would mean the outbox drain mails each one separately, which is
   precisely the behaviour this replaces.
───────────────────────────────────────────────────── */
export interface IDigestQueue extends Document {
  userId:      Types.ObjectId
  kind:        string
  title:       string
  body:        string
  link?:       string
  queuedAt:    Date
  sentAt?:     Date
  createdAt:   Date
  updatedAt:   Date
}

const DigestQueueSchema = new Schema<IDigestQueue>(
  {
    userId:   { type: Schema.Types.ObjectId, ref: 'User', required: true },
    /* What happened, for grouping and for anyone reading the queue later. */
    kind:     { type: String, required: true, maxlength: 60 },
    title:    { type: String, required: true, maxlength: 200 },
    body:     { type: String, required: true, maxlength: 500 },
    link:     { type: String, maxlength: 500 },
    queuedAt: { type: Date, default: () => new Date() },
    /* Null until the digest carrying this row is sent. The flush claims rows
       by stamping it, so a second run cannot re-send what the first took. */
    sentAt:   { type: Date, default: null },
  },
  baseSchemaOptions,
)

/* The flush's only query: everything still pending, oldest first, per student. */
DigestQueueSchema.index({ userId: 1, sentAt: 1, queuedAt: 1 })

/* Sent rows are a 30-day record of what each digest contained; pending rows
   are never swept, for the same reason the outbox never sweeps its own. */
DigestQueueSchema.index({ sentAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })

export const DigestQueueModel =
  mongoose.model<IDigestQueue>('DigestQueue', DigestQueueSchema)


/* ────────────────────────────────────────────────────
   CRITICAL MAIL — parked, merged, then sent (Phase 4)

   Critical-tier email no longer leaves from the request that caused it. Each
   recipient's mail waits here for a short buffer so that back-to-back
   corrections to the same session collapse into one, per §7 of the
   Class-Update Notification spec.

   Separate from DigestQueue on purpose. A digest row is a line in a message
   that does not exist yet; a row here IS a message, addressed and ready, that
   is deliberately not sent yet. They have different lifecycles: a digest row
   waits for a clock, this one waits for the admin to stop typing.

   Three terminal states, and the difference matters when reading the table:
     · sentAt set, foldedToDigest false — mailed
     · sentAt set, foldedToDigest true  — over the student's daily cap, so it
       went into the digest instead. Closed out, but never mailed.
     · supersededAt set                 — overtaken before it was sent. The
       only producer today is a cancellation, which makes every other pending
       fact about that session moot.

   `claimedAt` is not a fourth state: it is the lock a flush takes on a row
   before sending it, so two overlapping flushes cannot both deliver it.
─────────────────────────────────────────────────── */
export interface ICriticalMail extends Document {
  liveClassId:        Types.ObjectId
  userId:             Types.ObjectId
  email:              string
  name:               string
  kind:               'cancelled' | 'rescheduled' | 'instructor'
  title:              string
  scheduledStart?:    Date
  oldStart?:          Date
  newStart?:          Date
  oldInstructorName?: string
  newInstructorName?: string
  /* Who the notice is for: a student BOOKED on the class, or one ENROLLED in
     its course who has not booked it. The wording differs ("your booking"
     makes no sense to the second), and so does the send-time audience check. */
  audience?:          'booked' | 'enrolled'
  queuedAt:           Date
  dueAt:              Date
  sentAt?:            Date | null
  foldedToDigest?:    boolean
  supersededAt?:      Date | null
  claimedAt?:         Date | null
  createdAt:          Date
  updatedAt:          Date
}

const CriticalMailSchema = new Schema<ICriticalMail>(
  {
    liveClassId: { type: Schema.Types.ObjectId, ref: 'LiveClass', required: true },
    userId:      { type: Schema.Types.ObjectId, ref: 'User',      required: true },
    /* The address and name are COPIED rather than joined at send time: the
       mail is about what the student booked, and re-reading the user at flush
       time would only matter if they changed their address inside the buffer,
       which the account-change flow handles on its own. */
    email:  { type: String, required: true, maxlength: 320 },
    name:   { type: String, default: '',    maxlength: 200 },
    kind:   { type: String, required: true, enum: ['cancelled', 'rescheduled', 'instructor'] },
    title:  { type: String, required: true, maxlength: 255 },
    /* The class's own start time, so the flush can tell when waiting out the
       buffer would deliver the mail after the class it is about. */
    scheduledStart:    { type: Date },
    oldStart:          { type: Date },
    newStart:          { type: Date },
    oldInstructorName: { type: String, maxlength: 200 },
    newInstructorName: { type: String, maxlength: 200 },
    audience:          { type: String, enum: ['booked', 'enrolled'], default: 'booked' },
    queuedAt:          { type: Date, default: () => new Date() },
    /* Set once, from the FIRST edit, and never pushed back by a merge — a
       rolling window would let a stream of corrections delay a cancellation
       indefinitely. */
    dueAt:             { type: Date, required: true },
    sentAt:            { type: Date,    default: null },
    foldedToDigest:    { type: Boolean, default: false },
    supersededAt:      { type: Date,    default: null },
    /* Set by whichever flush takes this row, BEFORE it sends. Two flushes can
       overlap — the urgent path runs inside the admin's request on whatever
       instance served it, while the cron tick runs on instance 0 — and an
       in-process guard does not span processes. Without the claim both read
       the same pending rows and both send: a cancellation delivered twice.
       Cleared again if the send throws, so the next tick retries. */
    claimedAt:         { type: Date,    default: null },
  },
  baseSchemaOptions,
)

/* The flush's query: what is pending and ready. */
CriticalMailSchema.index({ sentAt: 1, supersededAt: 1, dueAt: 1 })

/* The merge lookup: is there already a pending row for this session, this
   student, this kind of change? */
CriticalMailSchema.index({ liveClassId: 1, userId: 1, kind: 1, sentAt: 1 })

/* The daily-cap count. */
CriticalMailSchema.index({ userId: 1, sentAt: 1 })

/* Sent rows are a 30-day record of what was mailed and what was capped;
   pending rows are never swept. */
CriticalMailSchema.index({ sentAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })

export const CriticalMailModel =
  mongoose.model<ICriticalMail>('CriticalMail', CriticalMailSchema)


/* ────────────────────────────────────────────────────
   SYSTEM SETTINGS — one row per switch, read through settings.service.ts

   Deliberately key/value rather than a column per feature. These are operator
   switches, not domain data: they are read constantly, written rarely, and the
   next one should not need a migration.

   `updatedBy` and `updatedAt` are the whole audit story for a switch that can
   disable a security control — whoever turns the device limit off should be
   answerable for it.
─────────────────────────────────────────────────── */
export interface ISystemSetting extends Document {
  key:        string
  value:      unknown
  updatedBy?: Types.ObjectId
  createdAt:  Date
  updatedAt:  Date
}

const SystemSettingSchema = new Schema<ISystemSetting>(
  {
    key:       { type: String, required: true, unique: true, maxlength: 100 },
    /* Mixed so a switch can grow from a boolean into an object without a
       migration. Readers are responsible for validating what they get. */
    value:     { type: Schema.Types.Mixed, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  baseSchemaOptions,
)

export const SystemSettingModel =
  mongoose.model<ISystemSetting>('SystemSetting', SystemSettingSchema)


/* ─────────────────────────────────────────────────────
   MENTOR AVAILABILITY — weekly recurring time slots
───────────────────────────────────────────────────── */
export interface IAvailabilitySlot {
  dayOfWeek:  number   // 0 = Sunday … 6 = Saturday
  startTime:  string   // "HH:MM" 24-hour
  endTime:    string   // "HH:MM" 24-hour
}

export interface IMentorAvailability extends Document {
  id:       string
  mentorId: Types.ObjectId
  slots:    IAvailabilitySlot[]
  createdAt: Date
  updatedAt: Date
}

const AvailabilitySlotSchema = new Schema<IAvailabilitySlot>(
  {
    dayOfWeek: { type: Number, required: true, min: 0, max: 6 },
    startTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    endTime:   { type: String, required: true, match: /^\d{2}:\d{2}$/ },
  },
  { _id: false },
)

const MentorAvailabilitySchema = new Schema<IMentorAvailability>(
  {
    mentorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    slots:    { type: [AvailabilitySlotSchema], default: [] },
  },
  baseSchemaOptions,
)

export const MentorAvailabilityModel = mongoose.model<IMentorAvailability>(
  'MentorAvailability',
  MentorAvailabilitySchema,
)

/* ─────────────────────────────────────────────────────
   MENTOR TIME OFF — "not available" from one moment to another (the user, 2026-10-23: mentors in the LMS and the
   CS Portal mark when they can't be booked, and no portal books them then). One-off, unlike the weekly slots
   above; nothing — a class, a programme, an import, a 1:1 meeting — is booked with the mentor inside one
   (services/mentorTimeOff.service.ts). Removed outright when the mentor is free again.
───────────────────────────────────────────────────── */
export interface IMentorTimeOff extends Document {
  id:             string
  mentorId:       Types.ObjectId
  startsAt:       Date
  endsAt:         Date
  /** Marked as whole days — how the calendars draw it; startsAt/endsAt are still the exact span. */
  allDay:         boolean
  /** For the mentor and the admins; everyone else sees "Not available". */
  reason:         string
  createdByEmail: string
  createdByName:  string
  createdAt:      Date
  updatedAt:      Date
}

const MentorTimeOffSchema = new Schema<IMentorTimeOff>(
  {
    mentorId:       { type: Schema.Types.ObjectId, ref: 'User', required: true },
    startsAt:       { type: Date, required: true },
    endsAt:         { type: Date, required: true },
    allDay:         { type: Boolean, default: false },
    reason:         { type: String, default: '', maxlength: 300 },
    createdByEmail: { type: String, default: '' },
    createdByName:  { type: String, default: '' },
  },
  baseSchemaOptions,
)
MentorTimeOffSchema.index({ mentorId: 1, startsAt: 1, endsAt: 1 })

export const MentorTimeOffModel = mongoose.model<IMentorTimeOff>('MentorTimeOff', MentorTimeOffSchema)

/* ── Program (CS Portal's user, 2026-10-09) ───────────────────────────
   A live class that repeats — weekly on chosen days, or monthly on a date — until an end date, for the students picked
   for it and nobody else. Made in the LMS admin (Programs) or from the CS Portal for a CS's students.
   Behind it: a hidden course (CourseModel.programId) the students are enrolled in, so every class of it admits them
   through the usual door; each occurrence is an ordinary LiveClass (programId) with a seat booked for each student.
   services/program.service.ts. */
export interface IProgram extends Document {
  id:              string
  title:           string
  description?:    string
  organizationId?: Types.ObjectId
  instructorId:    Types.ObjectId
  coInstructorIds?: Types.ObjectId[]
  meetingMode?:    'auto' | 'link' | 'app'
  meetingUrl?:     string
  language?:       string
  /** Its picture — also its hidden course's, which the student app shows on the class cards (2026-10-15). */
  thumbnailUrl?:   string
  /** The programme's shareable join link: {CLIENT_URL}/p/{joinCode}. */
  joinCode?:       string
  courseId:        Types.ObjectId
  repeat:          'weekly' | 'monthly'
  weekdays:        number[]          // weekly: 0 = Sunday … 6 = Saturday
  monthDay?:       number            // monthly: 1–31; a shorter month takes its last day
  startDate:       string            // YYYY-MM-DD, academy time
  endDate:         string            // YYYY-MM-DD, academy time, inclusive
  time:            string            // HH:MM, academy time
  timezone:        string
  durationMins:    number
  isOnline:        boolean
  location?:       string
  studentIds:      Types.ObjectId[]
  status:          'active' | 'stopped'
  createdById?:    Types.ObjectId
  createdByEmail?: string
  createdByName?:  string
  source:          'lms' | 'portal'
  createdAt:       Date
  updatedAt:       Date
}

const ProgramSchema = new Schema<IProgram>(
  {
    title:          { type: String, required: true, trim: true, maxlength: 200 },
    description:    { type: String, maxlength: 2000 },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    instructorId:   { type: Schema.Types.ObjectId, ref: 'User', required: true },
    coInstructorIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    /* How its classes meet: a Meet room made per class, the admin's own Meet link, or the in-app stream. */
    meetingMode:    { type: String, enum: ['auto', 'link', 'app'], default: 'auto' },
    meetingUrl:     { type: String, maxlength: 2048 },
    language:       { type: String, default: 'English', maxlength: 40 },
    thumbnailUrl:   { type: String, maxlength: 2048 },
    /* The shareable link (2026-10-17): {CLIENT_URL}/p/{joinCode} — a form for people without an LMS account. */
    joinCode:       { type: String, unique: true, sparse: true },
    courseId:       { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    repeat:         { type: String, enum: ['weekly', 'monthly'], required: true },
    weekdays:       { type: [Number], default: [] },
    monthDay:       { type: Number, min: 1, max: 31 },
    startDate:      { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    endDate:        { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    time:           { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    timezone:       { type: String, default: 'Asia/Dubai' },
    durationMins:   { type: Number, required: true, min: 15, max: 480 },
    isOnline:       { type: Boolean, default: true },
    location:       { type: String },
    studentIds:     [{ type: Schema.Types.ObjectId, ref: 'User' }],
    status:         { type: String, enum: ['active', 'stopped'], default: 'active' },
    createdById:    { type: Schema.Types.ObjectId, ref: 'User' },
    createdByEmail: { type: String },
    createdByName:  { type: String },
    source:         { type: String, enum: ['lms', 'portal'], default: 'lms' },
  },
  baseSchemaOptions,
)
ProgramSchema.index({ studentIds: 1 })

export const ProgramModel = mongoose.model<IProgram>('Program', ProgramSchema)

/* ─────────────────────────────────────────────────────
   PROGRAM GUEST — someone without an LMS account who opened a programme's
   link (/p/{joinCode}) and filled in its form (2026-10-17): kept for the
   programme's makers, never an account. One per programme and email.
───────────────────────────────────────────────────── */
export interface IProgramGuest extends Document {
  programId:   Types.ObjectId
  name:        string
  email:       string
  phone:       string
  joins:       number
  lastJoinAt?: Date
  createdAt:   Date
  updatedAt:   Date
}
const ProgramGuestSchema = new Schema<IProgramGuest>(
  {
    programId:  { type: Schema.Types.ObjectId, ref: 'Program', required: true },
    name:       { type: String, required: true, trim: true, maxlength: 120 },
    email:      { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    phone:      { type: String, required: true, trim: true, maxlength: 30 },
    joins:      { type: Number, default: 0 },
    lastJoinAt: { type: Date },
  },
  baseSchemaOptions,
)
ProgramGuestSchema.index({ programId: 1, email: 1 }, { unique: true })
export const ProgramGuestModel = mongoose.model<IProgramGuest>('ProgramGuest', ProgramGuestSchema)

/* ─────────────────────────────────────────────────────
   MENTOR MEETING — time booked with a mentor that is not a class

   A live class is course-bound, capacity-limited and something students book
   a seat in; creating one notifies the whole enrolled cohort. None of that
   fits a staff catch-up, a one-to-one with a student, or an hour sold to an
   outside client who has no account anywhere. Bending classes into that shape
   would have put strangers on course rosters and mailed cohorts about meetings
   that have nothing to do with them.

   So it is its own thing, and deliberately thin: who, when, how long, what
   kind, who is coming, and where to join.
───────────────────────────────────────────────────── */
export type MentorMeetingKind = 'staff' | 'student' | 'client'
/** What a meeting is for (the portal's categories, 2026-10-25) — beside its kind; optional, '' for none. */
/** course_upgrade (2026-11-09): a meeting about upgrading to a course, which `course` names. */
/** overall_assessment (2026-12-14): an overall assessment of the student. */
export const MENTOR_MEETING_CATEGORIES = ['course_pitch', 'overview', 'other', 'course_upgrade', 'overall_assessment'] as const
export type MentorMeetingCategory = (typeof MENTOR_MEETING_CATEGORIES)[number]

export interface IMentorMeeting extends Document {
  id:             string
  mentorId:       Types.ObjectId
  /* The other mentors in a staff meeting (the user, 2026-11-14: a Chief's staff meeting, "staff can be selected…
     if they have a meeting at that time it shows the specific mentor"). Each is busy then exactly as the meeting's
     own mentor is: it is on their calendar, and nothing else is booked with them over it. Empty for every other
     meeting — where the people met are names in `attendees`, with no diary of their own here. */
  staffIds?:      Types.ObjectId[]
  organizationId?: Types.ObjectId
  title:          string
  kind:           MentorMeetingKind
  category?:      MentorMeetingCategory | ''
  /** The course a Course Upgradation meeting is about (the portal's course names: DWT, MSNR, DSLP …), '' otherwise. */
  course?:        string
  scheduledStart: Date
  durationMins:   number
  /* Where to join. Pasted by whoever booked it, or minted as a Google Meet
     when they left it blank — and absent when neither worked, because a
     meeting with no link is still a meeting and losing the booking over it
     would be worse. */
  meetingUrl?:    string
  /* Online (somewhere to join) or in person (somewhere to be). Online unless
     somebody says otherwise, so every meeting booked before this existed — and
     every caller that never sends it — is exactly what it was. */
  isOnline:       boolean
  /* Where, for an in-person meeting: free text, as whoever booked it wrote it
     ("Dubai office, room 2"). Empty for an online one. */
  location?:      string
  /* Who the mentor is meeting — one or many.
     Free text on purpose: an outside client has no account here, and requiring
     one would make the commonest reason for this feature the one case it could
     not express. A list rather than a single name because a staff meeting is
     rarely two people, and everybody with an address on it gets the invitation
     and the joining link. */
  attendees:      { name: string; email?: string }[]
  notes?:         string
  /* Who booked it, in the portal. Kept as an address rather than a reference
     because they are an account in another system entirely. */
  bookedByEmail:  string
  /** Where it was booked (2026-10-24): the CS Portal, or LMS admin's Mentor Calendar. Absent on
      meetings booked before this was kept — the Bookings page infers it from who booked them. */
  bookedVia?:     'portal' | 'lms'
  /** A student meeting whose mentor fills in how it went once it is over (2026-10-27, meetingOutcome.service.ts):
      set by CS Portal's bookings, so the sales CRMs' and older meetings ask nothing. */
  askOutcome?:    boolean
  outcome?:       IMeetingOutcome | null
  cancelledAt?:   Date
  /** Why it was cancelled — CS Portal's meeting status check (2026-11-09). */
  cancelReason?:  string
  /** Who called it off — CS Portal's meeting status check (2026-11-09, mentor KPIs): only the mentor's count against them. */
  cancelledBy?:   MeetingCancelledBy
  /* The Google Meet room the LMS made for it (2026-12-14), as on a class: who owns it, so its recording can be read
     as that owner. Absent on a pasted link, an in-person meeting, and every meeting made before this was kept. */
  meetSpace?:     { name: string; host: string; cohost?: string; calendarEventId?: string }
  /* Its Google Meet recording, shared by link, once the recording job found it (meetingRecording.service.ts).
     Staff only — the LMS admin and CS Portal show it; students never see it. */
  recordingUrl?:  string
  createdAt:      Date
  updatedAt:      Date
}

/** Where the client stands after the meeting, as the mentor said (2026-10-27). */
export const MEETING_OUTCOME_STAGES = ['interested', 'follow_up', 'meeting_with', 'revision', 'not_interested'] as const
export type MeetingOutcomeStage = (typeof MEETING_OUTCOME_STAGES)[number]
export const MEETING_FOLLOW_UP_KINDS = ['cse_follow_up', 'revision_needed'] as const
/** How an interested client means to pay — the sales CRMs' methods (POS and Razorpay added 2026-11-13, Tamara KSA 2026-11-17, Tabby DGO 2026-11-18, as in every portal). */
export const MEETING_PAYMENT_MODES = ['Cash', 'Card', 'POS', 'Bank Transfer', 'Tabby', 'Tabby DGO', 'Tamara', 'Tamara KSA', 'INR Transfer', 'Razorpay', 'Payment link'] as const
/** How firm the student's payment was, as the mentor heard it (2026-11-09) — the CS verifies it with the student after. */
export const MEETING_PAYMENT_INTENTS = ['explicit_plan', 'interested_no_commitment', 'not_discussed'] as const
export const MEETING_NOT_INTERESTED_REASONS = ['Price', 'Time', 'Not convinced', 'Joined elsewhere', 'Other'] as const
/** The second step, about the client (2026-10-27). */
export const MEETING_EXPERIENCE = ['fresher', 'beginner', 'expert'] as const
export const MEETING_LOSS_WAYS = ['scammed', 'self_trading', 'money_management'] as const
export const MEETING_LOSS_CURRENCIES = ['AED', 'USD', 'INR'] as const

/** Who the client is, as the mentor learned it — the form's second step; the next meeting's starts from it. */
export interface IClientProfile {
  experience:    (typeof MEETING_EXPERIENCE)[number]
  /** Years trading — none for a fresher. */
  years?:        number | null
  hadLosses:     boolean
  lossAmount?:   number | null
  lossCurrency?: string
  /** How it was lost — any of MEETING_LOSS_WAYS. */
  lossHow?:      string[]
  country:       string
  familyInDubai: boolean
  occupation:    string
}

const ClientProfileSchema = new Schema<IClientProfile>({
  experience:    { type: String, enum: MEETING_EXPERIENCE, required: true },
  years:         { type: Number, default: null },
  hadLosses:     { type: Boolean, required: true },
  lossAmount:    { type: Number, default: null },
  lossCurrency:  { type: String, default: '' },
  lossHow:       { type: [String], default: [] },
  country:       { type: String, required: true, maxlength: 80 },
  familyInDubai: { type: Boolean, required: true },
  occupation:    { type: String, required: true, maxlength: 200 },
}, { _id: false })

export interface IMeetingOutcome {
  stage:         MeetingOutcomeStage
  /** Interested in / to revise (a course here). */
  courseId?:     Types.ObjectId | null
  courseTitle?:  string
  /** Interested: when and how they mean to pay. */
  paymentDate?:  string
  /** explicit_plan · interested_no_commitment · not_discussed (an interested outcome, 2026-11-09). */
  paymentIntent?: string
  paymentMode?:  string
  /** Follow-up: the CSE's follow-up or a revision, and when. */
  followUpKind?: string
  followUpDate?: string
  /** Meeting with — which mentor; revision — the mentor they would like. */
  withMentorId?:    Types.ObjectId | null
  withMentorName?:  string
  withMentorEmail?: string
  /** Revision: which module (a section of the course). */
  moduleId?:     Types.ObjectId | null
  moduleTitle?:  string
  /** Not interested: why. */
  reason?:       string
  /** What is holding the client back (2026-10-27). Absent on the first outcomes. */
  concern?:      string
  remark:        string
  /** The second step: who the client is (2026-10-27). Absent on the first outcomes. */
  profile?:      IClientProfile | null
  filledById?:   Types.ObjectId | null
  filledByName:  string
  filledByEmail: string
  /** Where it was filled: LMS admin, or CS Portal. */
  filledVia:     'lms' | 'portal'
  filledAt:      Date
}

const MeetingOutcomeSchema = new Schema<IMeetingOutcome>({
  stage:           { type: String, enum: MEETING_OUTCOME_STAGES, required: true },
  courseId:        { type: Schema.Types.ObjectId, ref: 'Course', default: null },
  courseTitle:     { type: String, default: '' },
  paymentDate:     { type: String, default: '' },
  paymentIntent:   { type: String, default: '' },
  paymentMode:     { type: String, default: '' },
  followUpKind:    { type: String, default: '' },
  followUpDate:    { type: String, default: '' },
  withMentorId:    { type: Schema.Types.ObjectId, ref: 'User', default: null },
  withMentorName:  { type: String, default: '' },
  withMentorEmail: { type: String, default: '' },
  moduleId:        { type: Schema.Types.ObjectId, ref: 'Section', default: null },
  moduleTitle:     { type: String, default: '' },
  reason:          { type: String, default: '' },
  concern:         { type: String, default: '', maxlength: 2000 },
  remark:          { type: String, required: true, maxlength: 2000 },
  profile:         { type: ClientProfileSchema, default: null },
  filledById:      { type: Schema.Types.ObjectId, ref: 'User', default: null },
  filledByName:    { type: String, default: '' },
  filledByEmail:   { type: String, default: '' },
  filledVia:       { type: String, enum: ['lms', 'portal'], required: true },
  filledAt:        { type: Date, required: true },
}, { _id: false })

const MentorMeetingSchema = new Schema<IMentorMeeting>(
  {
    mentorId:       { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    staffIds:       { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    title:          { type: String, required: true, trim: true, maxlength: 255 },
    kind:           { type: String, enum: ['staff', 'student', 'client'], required: true },
    category:       { type: String, enum: ['', ...MENTOR_MEETING_CATEGORIES], default: '' },
    course:         { type: String, default: '', trim: true, maxlength: 60 },
    scheduledStart: { type: Date, required: true, index: true },
    durationMins:   { type: Number, required: true, min: 5, max: 600 },
    meetingUrl:     { type: String, default: '' },
    isOnline:       { type: Boolean, default: true },
    location:       { type: String, default: '', trim: true, maxlength: 300 },
    attendees:      {
      type: [new Schema<{ name: string; email?: string }>({
        name:  { type: String, required: true, trim: true, maxlength: 255 },
        email: { type: String, default: '', lowercase: true, trim: true },
      }, { _id: false })],
      required: true,
      validate: {
        validator: (v: unknown[]) => Array.isArray(v) && v.length > 0,
        message: 'A meeting needs at least one attendee',
      },
    },
    notes:          { type: String, default: '', maxlength: 2000 },
    bookedByEmail:  { type: String, required: true, lowercase: true, trim: true },
    bookedVia:      { type: String, enum: ['portal', 'lms'] },
    askOutcome:     { type: Boolean, default: undefined },
    outcome:        { type: MeetingOutcomeSchema, default: null },
    cancelledAt:    { type: Date, default: null },
    cancelReason:   { type: String, default: "", trim: true, maxlength: 500 },
    cancelledBy:    { type: String, enum: MEETING_CANCELLED_BY },
    meetSpace: {
      type: new Schema({
        name:            { type: String, maxlength: 64,  required: true },
        host:            { type: String, maxlength: 255, required: true },
        cohost:          { type: String, maxlength: 255 },
        calendarEventId: { type: String, maxlength: 1024 },
      }, { _id: false }),
      default: undefined,
    },
    recordingUrl:   { type: String },
  },
  baseSchemaOptions,
)

/* The query this collection exists to answer: what is in front of this mentor
   between two dates. */
MentorMeetingSchema.index({ mentorId: 1, scheduledStart: 1 })
/* CS Portal reading the outcomes filled since it last looked. */
MentorMeetingSchema.index({ 'outcome.filledAt': 1 }, { partialFilterExpression: { askOutcome: true } })

export const MentorMeetingModel = mongoose.model<IMentorMeeting>(
  'MentorMeeting',
  MentorMeetingSchema,
)

/* ─────────────────────────────────────────────────────
   CLASS BOOKING — student books a specific session slot
───────────────────────────────────────────────────── */
export type BookingStatus = 'booked' | 'attended' | 'missed' | 'cancelled'

export interface IClassBooking extends Document {
  id:          string
  userId:      Types.ObjectId
  liveClassId: Types.ObjectId
  status:      BookingStatus
  bookedAt:    Date
  cancelledAt?: Date

  /* Attendance, reported by the meeting platform after the fact.
     Deliberately separate from `status`: a booking stays 'booked' whether or
     not the student turned up, and collapsing the two would destroy the
     difference between "cancelled in advance" and "no-showed". */
  attendedAt?:      Date
  /* 'livekit': the CLT participant.joined webhook — a real, in-the-moment
     presence signal. 'click': the gated hand-off in POST /live-classes/:id/
     join for an external (Zoom/Meet) class — the student already cleared
     booking/enrolment/module/academy/time-window checks to get here, so it
     is the strongest signal available for a provider the LMS never hears
     from again, just not as strong as an actual room-join event. */
  /* The mentor's note on this student, from Class Verification. */
  mentorNote?: string
  attendanceSource?: 'livekit' | 'click'
  /* When this student was asked to rate the class (reminders.job.ts
     runReviewRequestDispatch) — once per seat. */
  reviewRequestedAt?: Date

  /* WHICH DOOR THIS SEAT CAME THROUGH.

     A class can serve more than one academy, each through its own course and
     module, and each with its own floor of seats. These three record which one
     this student was admitted through.

     THE RELEASE PATH IS WHY seatOrganizationId EXISTS. A student's entitlement
     can change between booking and cancelling — moved between academies, a
     module revoked, the class un-shared — so re-deriving the door at cancel
     time can hand the seat back to the wrong academy's floor. The stamp is the
     record; it is read, never recomputed.

     THREE FIELDS, NOT ONE. classAssignment.service.ts copies courseId AND
     sectionId from the session when a student submits homework, and
     ClassAssignment.courseId is required — so a guest student's homework would
     otherwise be filed against the HOST's course with the HOST's module. The
     same three are what let a booking card be labelled in the caller's own
     catalogue language, and what make per-cohort reporting answerable without
     a join.

     Not required. Absent reads as "the class's host door", which is correct for
     every booking that exists today and is why no backfill is needed. */
  seatPoolKind?:       'flat' | 'host' | 'guest' | 'overflow'
  seatOrganizationId?: Types.ObjectId
  seatCourseId?:       Types.ObjectId
  seatSectionId?:      Types.ObjectId

  // Reminder flags
  reminderDayBeforeSent:  boolean
  reminderDayOfSent:      boolean
  reminderPreSessionSent: boolean   // 30-min reminder (no link)
  reminder5MinSent:       boolean   // 5-min reminder (with link)
  reminder1MinSent?:      boolean   // 1-min "join now" (bell + push, 2026-10-21)
  todaysNoticeSent?:      boolean   // in the morning "your classes today" (bell + push, 2026-10-21)
  todaysWhatsAppSent?:    boolean   // in the morning "today's classes" WhatsApp
  reminderAtTimeSent:     boolean   // at-time reminder (with link)
  /* A CMA class's seat the LMS booked by itself (2026-11-20, services/cmaAutoBook.service.ts), and when the student
     was told — one message for all of a sweep's new seats. */
  autoBookedAt?:     Date
  autoNoticeSentAt?: Date
  createdAt:   Date
  updatedAt:   Date
}

const ClassBookingSchema = new Schema<IClassBooking>(
  {
    userId:      { type: Schema.Types.ObjectId, ref: 'User',      required: true },
    liveClassId: { type: Schema.Types.ObjectId, ref: 'LiveClass', required: true },
    status:      { type: String, enum: ['booked', 'attended', 'missed', 'cancelled'], default: 'booked' },
    bookedAt:    { type: Date, default: Date.now },
    attendedAt:       { type: Date },
    attendanceSource: { type: String, enum: ['livekit', 'click'] },
    mentorNote:       { type: String, maxlength: 500 },
    reviewRequestedAt: { type: Date },
    cancelledAt: { type: Date },
    seatPoolKind:       { type: String, enum: ['flat', 'host', 'guest', 'overflow'] },
    seatOrganizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    seatCourseId:       { type: Schema.Types.ObjectId, ref: 'Course' },
    seatSectionId:      { type: Schema.Types.ObjectId, ref: 'Section' },
    reminderDayBeforeSent:  { type: Boolean, default: false },
    reminderDayOfSent:      { type: Boolean, default: false },
    reminderPreSessionSent: { type: Boolean, default: false },
    reminder5MinSent:       { type: Boolean, default: false },
    reminder1MinSent:       { type: Boolean },
    todaysNoticeSent:       { type: Boolean },
    todaysWhatsAppSent:     { type: Boolean, default: false },
    reminderAtTimeSent:     { type: Boolean, default: false },
    autoBookedAt:           { type: Date },
    autoNoticeSentAt:       { type: Date },
  },
  baseSchemaOptions,
)

// Prevent duplicate bookings; allow re-booking after cancel via the application layer
ClassBookingSchema.index({ userId: 1, liveClassId: 1 }, { unique: true })
ClassBookingSchema.index({ liveClassId: 1 })
ClassBookingSchema.index({ userId: 1, status: 1 })

export const ClassBookingModel = mongoose.model<IClassBooking>('ClassBooking', ClassBookingSchema)

/* ─────────────────────────────────────────────────────
   SESSION HOMEWORK — assigned post-class tasks
───────────────────────────────────────────────────── */
export interface ISessionHomework extends Document {
  id:          string
  liveClassId: Types.ObjectId
  assignedBy:  Types.ObjectId
  title:       string
  description: string
  dueDate?:    Date
  createdAt:   Date
  updatedAt:   Date
}

const SessionHomeworkSchema = new Schema<ISessionHomework>(
  {
    liveClassId: { type: Schema.Types.ObjectId, ref: 'LiveClass', required: true },
    assignedBy:  { type: Schema.Types.ObjectId, ref: 'User',      required: true },
    title:       { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '',   maxlength: 5000 },
    dueDate:     { type: Date },
  },
  baseSchemaOptions,
)

SessionHomeworkSchema.index({ liveClassId: 1 })
SessionHomeworkSchema.index({ assignedBy: 1 })

export const SessionHomeworkModel = mongoose.model<ISessionHomework>('SessionHomework', SessionHomeworkSchema)

/* ─────────────────────────────────────────────────────
   HOMEWORK SUBMISSION — student submits work
───────────────────────────────────────────────────── */
export type HomeworkSubmissionStatus = 'submitted' | 'graded' | 'returned'

export interface IHomeworkSubmission extends Document {
  id:              string
  homeworkId:      Types.ObjectId
  userId:          Types.ObjectId
  submissionText?: string
  submissionUrl?:  string
  grade?:          number
  feedback?:       string
  gradedAt?:       Date
  gradedBy?:       Types.ObjectId
  status:          HomeworkSubmissionStatus
  createdAt:       Date
  updatedAt:       Date
}

const HomeworkSubmissionSchema = new Schema<IHomeworkSubmission>(
  {
    homeworkId:      { type: Schema.Types.ObjectId, ref: 'SessionHomework', required: true },
    userId:          { type: Schema.Types.ObjectId, ref: 'User',            required: true },
    submissionText:  { type: String, maxlength: 10000 },
    submissionUrl:   { type: String, maxlength: 500 },
    grade:           { type: Number, min: 0, max: 100 },
    feedback:        { type: String, maxlength: 2000 },
    gradedAt:        { type: Date },
    gradedBy:        { type: Schema.Types.ObjectId, ref: 'User' },
    status:          { type: String, enum: ['submitted', 'graded', 'returned'], default: 'submitted' },
  },
  baseSchemaOptions,
)

HomeworkSubmissionSchema.index({ homeworkId: 1 })
HomeworkSubmissionSchema.index({ userId: 1 })
HomeworkSubmissionSchema.index({ homeworkId: 1, userId: 1 }, { unique: true })

export const HomeworkSubmissionModel = mongoose.model<IHomeworkSubmission>('HomeworkSubmission', HomeworkSubmissionSchema)

/* ── Class Feedback ─────────────────────────────────────────── */
export interface IClassFeedback extends Document {
  id: string
  liveClassId: Types.ObjectId
  userId:      Types.ObjectId
  rating:      number   // 1–5
  comment?:    string
  createdAt:   Date
  updatedAt:   Date
}

const ClassFeedbackSchema = new Schema<IClassFeedback>(
  {
    liveClassId: { type: Schema.Types.ObjectId, ref: 'LiveClass', required: true, index: true },
    userId:      { type: Schema.Types.ObjectId, ref: 'User',      required: true },
    rating:      { type: Number, min: 1, max: 5, required: true },
    comment:     { type: String, maxlength: 1000 },
  },
  { timestamps: true },
)
ClassFeedbackSchema.index({ liveClassId: 1, userId: 1 }, { unique: true })
ClassFeedbackSchema.virtual('id').get(function() { return this._id.toString() })
ClassFeedbackSchema.set('toJSON', { virtuals: true })

export const ClassFeedbackModel = mongoose.model<IClassFeedback>('ClassFeedback', ClassFeedbackSchema)

/* ─── Support Tickets ──────────────────────────────────────────────────── */

export type SupportTicketStatus = 'open' | 'pending' | 'resolved' | 'closed'
export type SupportCategory     = 'technical' | 'billing' | 'course' | 'account' | 'other'

export interface ISupportMessage {
  /* Absent on SYSTEM messages (e.g. the automatic welcome reply) — both UIs
     fall back to a "Support Team" label, and the performance metrics count
     only sender-bearing admin messages as real first responses. */
  senderId?:  Types.ObjectId
  senderRole: 'student' | 'admin'
  body:       string
  createdAt:  Date
}

export interface ISupportTicket extends Document {
  id:             string
  userId:         Types.ObjectId
  subject:        string
  category:       SupportCategory
  program?:       string
  status:         SupportTicketStatus
  messages:       ISupportMessage[]
  lastMessageAt:  Date
  lastSenderRole: 'student' | 'admin'
  userUnread:      boolean
  adminUnread:     boolean
  organizationId?: Types.ObjectId
  createdAt:       Date
  updatedAt:       Date
}

const SupportMessageSchema = new Schema<ISupportMessage>(
  {
    /* Optional so SYSTEM messages (auto welcome reply) can omit it — its
       absence is what marks a message as automated. Human paths always set it. */
    senderId:   { type: Schema.Types.ObjectId, ref: 'User', required: false },
    senderRole: { type: String, enum: ['student', 'admin'], required: true },
    body:       { type: String, required: true, maxlength: 5000 },
    createdAt:  { type: Date, default: () => new Date() },
  },
  { _id: true },
)

const SupportTicketSchema = new Schema<ISupportTicket>(
  {
    userId:         { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subject:        { type: String, required: true, trim: true, maxlength: 200 },
    category:       { type: String, enum: ['technical', 'billing', 'course', 'account', 'other'], default: 'other' },
    program:        { type: String },
    status:         { type: String, enum: ['open', 'pending', 'resolved', 'closed'], default: 'open', index: true },
    messages:       [SupportMessageSchema],
    lastMessageAt:  { type: Date, default: () => new Date(), index: true },
    lastSenderRole: { type: String, enum: ['student', 'admin'], default: 'student' },
    userUnread:     { type: Boolean, default: false },
    adminUnread:    { type: Boolean, default: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
  },
  baseSchemaOptions,
)

SupportTicketSchema.index({ organizationId: 1 })

export const SupportTicketModel = mongoose.model<ISupportTicket>('SupportTicket', SupportTicketSchema)

/* ─────────────────────────────────────────────────────
   CHAT — one conversation per (student, instructor), plan.md §11.
   ─────────────────────────────────────────────────────
   Messages live in their own collection rather than an embedded array (the
   support ticket's): a chat grows without bound. Unread counts are counters on
   the conversation — $inc on send, reset on read — so a badge never scans
   messages. */
export type ChatRole = 'student' | 'instructor'

export interface IChatConversation extends Document {
  id:                   string
  organizationId?:      Types.ObjectId
  studentId:            Types.ObjectId
  instructorId:         Types.ObjectId
  lastMessageAt:        Date
  lastMessagePreview:   string
  lastSenderRole:       ChatRole
  studentUnread:        number
  instructorUnread:     number
  studentLastReadAt?:   Date
  instructorLastReadAt?: Date
  /* When this side's current unread run began, and whether its "you have a
     message" email is still owed — sent by jobs/chatEmail.job.ts once the run
     is CHAT_EMAIL_DELAY_MINS old and still unread; reading clears it. */
  studentUnreadSince?:    Date
  instructorUnreadSince?: Date
  studentEmailDue?:       boolean
  instructorEmailDue?:    boolean
  createdAt:            Date
  updatedAt:            Date
}

const ChatConversationSchema = new Schema<IChatConversation>(
  {
    organizationId:       { type: Schema.Types.ObjectId, ref: 'Organization' },
    studentId:            { type: Schema.Types.ObjectId, ref: 'User', required: true },
    instructorId:         { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lastMessageAt:        { type: Date, required: true },
    lastMessagePreview:   { type: String, maxlength: 160, default: '' },
    lastSenderRole:       { type: String, enum: ['student', 'instructor'], required: true },
    studentUnread:        { type: Number, default: 0, min: 0 },
    instructorUnread:     { type: Number, default: 0, min: 0 },
    studentLastReadAt:    { type: Date },
    instructorLastReadAt: { type: Date },
    studentUnreadSince:    { type: Date },
    instructorUnreadSince: { type: Date },
    studentEmailDue:       { type: Boolean },
    instructorEmailDue:    { type: Boolean },
  },
  baseSchemaOptions,
)
/* The chat-email job's two sweeps. Sparse: only conversations owing a mail carry the flag. */
ChatConversationSchema.index({ instructorEmailDue: 1, instructorUnreadSince: 1 }, { sparse: true })
ChatConversationSchema.index({ studentEmailDue: 1, studentUnreadSince: 1 }, { sparse: true })
/* One conversation per pair — the first send's upsert relies on it. */
ChatConversationSchema.index({ studentId: 1, instructorId: 1 }, { unique: true })
ChatConversationSchema.index({ instructorId: 1, lastMessageAt: -1 })
ChatConversationSchema.index({ studentId: 1, lastMessageAt: -1 })
ChatConversationSchema.index({ organizationId: 1, lastMessageAt: -1 })

export const ChatConversationModel =
  mongoose.model<IChatConversation>('ChatConversation', ChatConversationSchema)

export interface IChatMessage extends Document {
  id:             string
  conversationId: Types.ObjectId
  senderId:       Types.ObjectId
  senderRole:     ChatRole
  body:           string
  clientMsgId?:   string
  createdAt:      Date
  updatedAt:      Date
}

const ChatMessageSchema = new Schema<IChatMessage>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: 'ChatConversation', required: true },
    senderId:       { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderRole:     { type: String, enum: ['student', 'instructor'], required: true },
    body:           { type: String, required: true, maxlength: 2000 },
    clientMsgId:    { type: String, maxlength: 64 },
  },
  baseSchemaOptions,
)
/* _id order is creation order — the `after`/`before` cursors page on it. */
ChatMessageSchema.index({ conversationId: 1, _id: -1 })
/* A retried send returns the original instead of a duplicate (plan §11.2 C7). */
ChatMessageSchema.index(
  { conversationId: 1, clientMsgId: 1 },
  { unique: true, partialFilterExpression: { clientMsgId: { $type: 'string' } } },
)

export const ChatMessageModel = mongoose.model<IChatMessage>('ChatMessage', ChatMessageSchema)

/* ─────────────────────────────────────────────────────
   MUTEX — a short-lived lock: one document per key, the unique index is the
   lock. Taken with create(), released with deleteOne(); expiresAt (TTL) frees
   a lock whose holder died. Used where a check and the write after it must
   not interleave — e.g. booking one twin of a hybrid class (bookings.routes).
───────────────────────────────────────────────────── */
export interface IMutex extends Document {
  key:       string
  expiresAt: Date
}
const MutexSchema = new Schema<IMutex>({
  key:       { type: String, required: true, maxlength: 200 },
  expiresAt: { type: Date, required: true },
})
MutexSchema.index({ key: 1 }, { unique: true })
MutexSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
export const MutexModel = mongoose.model<IMutex>('Mutex', MutexSchema)

/* ─────────────────────────────────────────────────────
   CLASS ASSIGNMENT  (student → instructor, after a live class)
   ─────────────────────────────────────────────────────
   Distinct from Assignment/AssignmentSubmission above, which is the
   instructor-authored, lesson-attached, 0-100 graded kind. This one is
   student-INITIATED and attached to a live SESSION: you attend a class, you
   send your work to the instructor, they approve it or send it back with a
   reason and you try again.

   The session carries the course, the module and the instructor, so the
   student picks ONE thing rather than three — and cannot assemble a
   combination that never existed. Those fields are still denormalised onto
   the row because a session can later be re-parented (P-16) and a submission
   must keep the context it was made in.
───────────────────────────────────────────────────── */
export type ClassAssignmentStatus = 'pending' | 'approved' | 'rejected'

export interface IClassAssignmentFile {
  url:      string      // own-storage reference, validated by documentRef
  name:     string
  mimeType: string
  sizeBytes: number
}

export interface IClassAssignmentReview {
  status:     'approved' | 'rejected'
  reason?:    string           // required by the route when rejecting
  reviewerId: Types.ObjectId
  attempt:    number           // which submission attempt this judged
  reviewedAt: Date
}

export interface IClassAssignment extends Document {
  id:             string
  studentId:      Types.ObjectId
  liveClassId:    Types.ObjectId
  courseId:       Types.ObjectId
  sectionId?:     Types.ObjectId          // the module, when the session has one
  instructorId:   Types.ObjectId
  organizationId?: Types.ObjectId
  title:          string
  note?:          string
  files:          IClassAssignmentFile[]
  status:         ClassAssignmentStatus
  attempt:        number                  // 1 on first send, +1 per resubmission
  reviews:        IClassAssignmentReview[]
  lastReason?:    string                  // the reason on the most recent rejection
  submittedAt:    Date
  reviewedAt?:    Date
  createdAt:      Date
  updatedAt:      Date
}

const ClassAssignmentFileSchema = new Schema<IClassAssignmentFile>(
  {
    url:       { type: String, required: true, maxlength: 2048 },
    name:      { type: String, required: true, maxlength: 255 },
    mimeType:  { type: String, required: true, maxlength: 100 },
    sizeBytes: { type: Number, required: true, min: 0 },
  },
  { _id: false },
)

const ClassAssignmentReviewSchema = new Schema<IClassAssignmentReview>(
  {
    status:     { type: String, enum: ['approved', 'rejected'], required: true },
    reason:     { type: String, maxlength: 2000 },
    reviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    attempt:    { type: Number, required: true, min: 1 },
    reviewedAt: { type: Date, default: () => new Date() },
  },
  { _id: false },
)

const ClassAssignmentSchema = new Schema<IClassAssignment>(
  {
    studentId:      { type: Schema.Types.ObjectId, ref: 'User',      required: true, index: true },
    liveClassId:    { type: Schema.Types.ObjectId, ref: 'LiveClass', required: true, index: true },
    courseId:       { type: Schema.Types.ObjectId, ref: 'Course',    required: true, index: true },
    sectionId:      { type: Schema.Types.ObjectId, ref: 'Section' },
    instructorId:   { type: Schema.Types.ObjectId, ref: 'User',      required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    title:          { type: String, required: true, trim: true, maxlength: 200 },
    note:           { type: String, maxlength: 5000 },
    files:          { type: [ClassAssignmentFileSchema], default: [] },
    status:         { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    attempt:        { type: Number, default: 1, min: 1 },
    reviews:        { type: [ClassAssignmentReviewSchema], default: [] },
    lastReason:     { type: String, maxlength: 2000 },
    submittedAt:    { type: Date, default: () => new Date(), index: true },
    reviewedAt:     { type: Date },
  },
  baseSchemaOptions,
)

/* The instructor's queue: their sessions, newest pending first. */
ClassAssignmentSchema.index({ instructorId: 1, status: 1, submittedAt: -1 })
/* The student's own list. */
ClassAssignmentSchema.index({ studentId: 1, submittedAt: -1 })
/* One submission per student per session — revisions bump `attempt` on the
   same row rather than adding another. The service checks this before writing;
   the index is what makes it true under two simultaneous requests. */
ClassAssignmentSchema.index({ studentId: 1, liveClassId: 1 }, { unique: true })

export const ClassAssignmentModel =
  mongoose.model<IClassAssignment>('ClassAssignment', ClassAssignmentSchema)

/* ─────────────────────────────────────────────────────
   INSTRUCTOR SCHEDULE MAIL — the 9 PM "your schedule for tomorrow" send log.

   One row per (instructor, day), claimed BEFORE the email is sent. The unique
   index is the whole point: the job runs every 15 minutes through the evening
   so a missed tick still sends, and a restart at 9 PM re-runs it — without this
   an instructor would get the same summary two or three times. Claiming first
   (rather than writing after the send) is what makes that true under a crash
   between the two.

   `forDate` is the day the schedule is FOR, as a calendar date in the
   instructor's own academy zone ('2026-09-26'), not a UTC instant — that is the
   key an instructor would recognise, and it cannot drift across midnight UTC.
───────────────────────────────────────────────────── */
export interface IInstructorScheduleMail extends Document {
  instructorId: Types.ObjectId
  forDate:      string   // YYYY-MM-DD in the instructor's academy zone
  itemCount:    number
  sentAt:       Date
  createdAt:    Date
  updatedAt:    Date
}

const InstructorScheduleMailSchema = new Schema<IInstructorScheduleMail>(
  {
    instructorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    forDate:      { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    itemCount:    { type: Number, default: 0, min: 0 },
    sentAt:       { type: Date, default: () => new Date() },
  },
  baseSchemaOptions,
)

InstructorScheduleMailSchema.index({ instructorId: 1, forDate: 1 }, { unique: true })

export const InstructorScheduleMailModel =
  mongoose.model<IInstructorScheduleMail>('InstructorScheduleMail', InstructorScheduleMailSchema)

/* ─────────────────────────────────────────────────────
   CLASS IMPORT — one run of "Import timetable" (classImport.service.ts).

   A spreadsheet row is ONE weekly session; the import expands it into one
   class per week for the chosen range. Each of those is an `item` here, so the
   job record is the whole plan: progress reads it, resume re-runs the items
   still `pending` or `failed`, and undo deletes the classes it created.

   `actor` is a snapshot of the admin who started it. The classes are created
   in the background, after the request that started them has returned, and
   every rule in the normal create path (programme scope, instructor validity,
   academy) is evaluated against this snapshot exactly as it would have been
   against the live request.
───────────────────────────────────────────────────── */
export type ClassImportStatus     = 'running' | 'completed' | 'interrupted' | 'undone'
export type ClassImportItemStatus = 'pending' | 'created' | 'skipped' | 'failed'
export type ClassImportPlatform   = 'meet' | 'inapp'

export interface IClassImportItem {
  _id:            Types.ObjectId
  sessionId:      string           // spreadsheet session_id, e.g. ENG-019
  seriesId:       Types.ObjectId   // shared by every week of one row
  dateKey:        string           // YYYY-MM-DD in the academy's zone
  scheduledStart: Date
  durationMins:   number
  title:          string
  instructorId:   Types.ObjectId
  sectionId?:     Types.ObjectId   // the course module; absent = General sessions
  platform:       ClassImportPlatform
  offline:        boolean          // in-person only: no link at all
  location?:      string
  room?:          string
  /* The row's own course (classImport.service.ts). Absent on items of a job
     started before rows had their own — they use the job's courseId. */
  courseId?:      Types.ObjectId
  importRef:      string
  status:         ClassImportItemStatus
  liveClassId?:   Types.ObjectId
  error?:         string
}

export interface IClassImport extends Document {
  id:             string
  createdBy:      Types.ObjectId
  actor:          { id: string; role: string; organizationId?: string; categoryScope?: string }
  organizationId?: Types.ObjectId
  courseId:       Types.ObjectId     // the course chosen on the form — the default for rows
  courseIds?:     Types.ObjectId[]   // every course the items went to
  fileName?:      string
  settings: {
    startDate:       string
    weeks:           number
    capacity:        number
    language:        string
    titleLabel?:     string
    location?:       string
    room?:           string
    defaultPlatform: ClassImportPlatform
  }
  status:         ClassImportStatus
  total:          number
  created:        number
  skipped:        number
  failed:         number
  items:          IClassImportItem[]
  startedAt:      Date
  finishedAt?:    Date
  undoneAt?:      Date
  undoneBy?:      Types.ObjectId
  summariesSentAt?: Date
  studentsNotifiedAt?: Date
  createdAt:      Date
  updatedAt:      Date
}

const ClassImportItemSchema = new Schema<IClassImportItem>({
  sessionId:      { type: String, required: true, maxlength: 100 },
  seriesId:       { type: Schema.Types.ObjectId, required: true },
  dateKey:        { type: String, required: true },
  scheduledStart: { type: Date, required: true },
  durationMins:   { type: Number, required: true },
  title:          { type: String, required: true, maxlength: 255 },
  instructorId:   { type: Schema.Types.ObjectId, ref: 'User', required: true },
  sectionId:      { type: Schema.Types.ObjectId, ref: 'Section' },
  platform:       { type: String, enum: ['meet', 'inapp'], required: true },
  offline:        { type: Boolean, default: false },
  location:       { type: String, maxlength: 500 },
  room:           { type: String, maxlength: 100 },
  courseId:       { type: Schema.Types.ObjectId, ref: 'Course' },
  importRef:      { type: String, required: true, maxlength: 200 },
  status:         { type: String, enum: ['pending', 'created', 'skipped', 'failed'], default: 'pending' },
  liveClassId:    { type: Schema.Types.ObjectId, ref: 'LiveClass' },
  error:          { type: String, maxlength: 500 },
}, { _id: true })

const ClassImportSchema = new Schema<IClassImport>(
  {
    createdBy:      { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actor: {
      id:             { type: String, required: true },
      role:           { type: String, required: true },
      organizationId: { type: String },
      categoryScope:  { type: String },
    },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    courseId:       { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    courseIds:      { type: [{ type: Schema.Types.ObjectId, ref: 'Course' }], default: undefined },
    fileName:       { type: String, maxlength: 255 },
    settings: {
      startDate:       { type: String, required: true },
      weeks:           { type: Number, required: true, min: 1, max: 52 },
      capacity:        { type: Number, required: true, min: 1, max: 500 },
      language:        { type: String, required: true },
      titleLabel:      { type: String, maxlength: 60 },
      location:        { type: String, maxlength: 500 },
      room:            { type: String, maxlength: 100 },
      defaultPlatform: { type: String, enum: ['meet', 'inapp'], required: true },
    },
    status:         { type: String, enum: ['running', 'completed', 'interrupted', 'undone'], default: 'running', index: true },
    total:          { type: Number, default: 0 },
    created:        { type: Number, default: 0 },
    skipped:        { type: Number, default: 0 },
    failed:         { type: Number, default: 0 },
    items:          { type: [ClassImportItemSchema], default: [] },
    startedAt:      { type: Date, default: () => new Date() },
    finishedAt:     { type: Date },
    undoneAt:       { type: Date },
    undoneBy:       { type: Schema.Types.ObjectId, ref: 'User' },
    summariesSentAt: { type: Date },
    studentsNotifiedAt: { type: Date },
  },
  baseSchemaOptions,
)
ClassImportSchema.index({ createdAt: -1 })

export const ClassImportModel = mongoose.model<IClassImport>('ClassImport', ClassImportSchema)

/* ─────────────────────────────────────────────────────
   ACCOUNT MERGE — one student with two accounts (a mistyped email, an import
   beside a sign-up) made into one by a super admin. See
   services/accountMerge.service.ts.

   `ops` is the journal, written as the merge goes, so a merge that stops
   halfway can be seen and undone, and a finished one undone too: every row
   moved (ids and the value it had), every row dropped as the losing copy of a
   pair (the whole row). `before` holds what the two accounts said before.
───────────────────────────────────────────────────── */
export interface IAccountMerge extends Document {
  id:          string
  primaryId:   Types.ObjectId
  secondaryId: Types.ObjectId
  primaryEmail:   string
  secondaryEmail: string
  picks:       Record<string, 'primary' | 'secondary'>
  /** The closed account's email was saved on the kept one as a secondary email. */
  keptSecondaryEmail?: boolean
  before:      { primary: Record<string, unknown>; secondary: Record<string, unknown> }
  ops:         Record<string, unknown>[]
  summary:     { model: string; label: string; moved: number; dropped: number }[]
  status:      'running' | 'done' | 'failed' | 'undone'
  error?:      string
  /** Absent when CS Portal asked for the merge (origin 'cs_portal'). */
  mergedBy?:   Types.ObjectId
  mergedByEmail?: string
  undoneAt?:   Date
  undoneBy?:   Types.ObjectId
  undoNotes?:  string[]
  /** Where the merge came from: this admin, or CS Portal merging two students (services/csPortalMerge.service.ts). */
  origin?:     'lms' | 'cs_portal'
  /** CS Portal's side: the CS chosen, and whether it has been told (pending / done / nothing / failed / not_linked) — or, from it, its merge id. */
  csPortal?:   Record<string, unknown>
  csPortalUndo?: Record<string, unknown>
  undoneFrom?: 'cs_portal'
  createdAt:   Date
  updatedAt:   Date
}

const AccountMergeSchema = new Schema<IAccountMerge>(
  {
    primaryId:      { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    secondaryId:    { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    primaryEmail:   { type: String, required: true },
    secondaryEmail: { type: String, required: true },
    picks:          { type: Schema.Types.Mixed, default: {} },
    keptSecondaryEmail: { type: Boolean },
    before:         { type: Schema.Types.Mixed, default: {} },
    ops:            { type: Schema.Types.Mixed, default: () => [] },
    summary:        { type: Schema.Types.Mixed, default: () => [] },
    status:         { type: String, enum: ['running', 'done', 'failed', 'undone'], default: 'running', index: true },
    error:          { type: String },
    mergedBy:       { type: Schema.Types.ObjectId, ref: 'User' },
    mergedByEmail:  { type: String },
    undoneAt:       { type: Date },
    undoneBy:       { type: Schema.Types.ObjectId, ref: 'User' },
    undoNotes:      { type: [String], default: undefined },
    origin:         { type: String, enum: ['lms', 'cs_portal'], default: 'lms' },
    csPortal:       { type: Schema.Types.Mixed },
    csPortalUndo:   { type: Schema.Types.Mixed },
    undoneFrom:     { type: String },
  },
  baseSchemaOptions,
)
AccountMergeSchema.index({ createdAt: -1 })
AccountMergeSchema.index({ 'csPortal.csMergeId': 1 }, { sparse: true })
AccountMergeSchema.index({ 'csPortal.state': 1, 'csPortal.nextAt': 1 }, { sparse: true })

export const AccountMergeModel = mongoose.model<IAccountMerge>('AccountMerge', AccountMergeSchema)

/* A group of accounts a super admin said are NOT one person (a family on one
   phone). `key` is their ids, sorted and joined: the same group stays hidden,
   and a new account joining it shows the group again. */
export interface IDuplicateDismissal extends Document {
  id:          string
  key:         string
  userIds:     Types.ObjectId[]
  dismissedBy: Types.ObjectId
  createdAt:   Date
}

const DuplicateDismissalSchema = new Schema<IDuplicateDismissal>(
  {
    key:         { type: String, required: true, unique: true },
    userIds:     [{ type: Schema.Types.ObjectId, ref: 'User' }],
    dismissedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { ...baseSchemaOptions, timestamps: { createdAt: true, updatedAt: false } },
)

export const DuplicateDismissalModel = mongoose.model<IDuplicateDismissal>('DuplicateDismissal', DuplicateDismissalSchema)

/* ─────────────────────────────────────────────────────
   REELS — short student videos, one academy's feed.
   A student posts; the reel stays `pending`, seen only by its author, until
   an admin of that academy approves it. Approved reels show to the academy's
   students, newest first. Counts are kept on the reel ($inc on a real
   insert/delete of the like or comment), so the feed reads one collection.
   The video itself is a storage key: the feed turns it into a short-lived
   signed link (R2) or the local /uploads address (development).
───────────────────────────────────────────────────── */
export type ReelStatus = 'pending' | 'approved' | 'rejected' | 'removed'

export interface IReel extends Document {
  id:             string
  authorId:       Types.ObjectId
  organizationId?: Types.ObjectId
  videoKey:       string
  contentType:    string
  sizeBytes:      number
  caption:        string
  status:         ReelStatus
  likeCount:      number
  commentCount:   number
  reportCount:    number
  reviewedBy?:    Types.ObjectId
  reviewedAt?:    Date
  rejectReason?:  string
  createdAt:      Date
  updatedAt:      Date
}

const ReelSchema = new Schema<IReel>(
  {
    authorId:       { type: Schema.Types.ObjectId, ref: 'User', required: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    videoKey:       { type: String, required: true, maxlength: 512 },
    contentType:    { type: String, required: true, maxlength: 64 },
    sizeBytes:      { type: Number, required: true, min: 0 },
    caption:        { type: String, default: '', maxlength: 300 },
    status:         { type: String, enum: ['pending', 'approved', 'rejected', 'removed'], default: 'pending', required: true },
    likeCount:      { type: Number, default: 0, min: 0 },
    commentCount:   { type: Number, default: 0, min: 0 },
    reportCount:    { type: Number, default: 0, min: 0 },
    reviewedBy:     { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt:     { type: Date },
    rejectReason:   { type: String, maxlength: 300 },
  },
  baseSchemaOptions,
)
/* The feed: one academy's approved reels, newest first. */
ReelSchema.index({ organizationId: 1, status: 1, createdAt: -1 })
/* "Your reels" and the daily posting cap. */
ReelSchema.index({ authorId: 1, createdAt: -1 })

export const ReelModel = mongoose.model<IReel>('Reel', ReelSchema)

export interface IReelLike extends Document {
  id: string; reelId: Types.ObjectId; userId: Types.ObjectId; createdAt: Date
}
const ReelLikeSchema = new Schema<IReelLike>(
  {
    reelId: { type: Schema.Types.ObjectId, ref: 'Reel', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { ...baseSchemaOptions, timestamps: { createdAt: true, updatedAt: false } },
)
/* One like per person per reel: the count only moves on a real insert. */
ReelLikeSchema.index({ reelId: 1, userId: 1 }, { unique: true })
ReelLikeSchema.index({ userId: 1, reelId: 1 })
export const ReelLikeModel = mongoose.model<IReelLike>('ReelLike', ReelLikeSchema)

export interface IReelComment extends Document {
  id: string; reelId: Types.ObjectId; userId: Types.ObjectId; body: string; createdAt: Date; updatedAt: Date
}
const ReelCommentSchema = new Schema<IReelComment>(
  {
    reelId: { type: Schema.Types.ObjectId, ref: 'Reel', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body:   { type: String, required: true, maxlength: 500 },
  },
  baseSchemaOptions,
)
ReelCommentSchema.index({ reelId: 1, createdAt: -1 })
export const ReelCommentModel = mongoose.model<IReelComment>('ReelComment', ReelCommentSchema)

export interface IReelReport extends Document {
  id: string; reelId: Types.ObjectId; userId: Types.ObjectId; reason: string; createdAt: Date
}
const ReelReportSchema = new Schema<IReelReport>(
  {
    reelId: { type: Schema.Types.ObjectId, ref: 'Reel', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, default: '', maxlength: 300 },
  },
  { ...baseSchemaOptions, timestamps: { createdAt: true, updatedAt: false } },
)
/* One report per person per reel. */
ReelReportSchema.index({ reelId: 1, userId: 1 }, { unique: true })
export const ReelReportModel = mongoose.model<IReelReport>('ReelReport', ReelReportSchema)
