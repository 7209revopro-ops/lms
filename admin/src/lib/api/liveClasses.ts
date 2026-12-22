'use client'
import { keepPreviousData, useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, apiGet, apiPost, apiPatch } from '@/lib/axios'
import { allPages, type AllRows } from '@/lib/api/allPages'
import type { TetraCs } from '@/lib/api/tetraCs'

export type LiveClassStatus = 'scheduled' | 'live' | 'ended' | 'cancelled'
export type LiveClassType   = 'external' | 'internal'

/* ── CROSS-ACADEMY COHORTS ──────────────────────────────────────────────
   One class, more than one academy. Each cohort is a DOOR: the academy whose
   students may come in, the course of THEIRS they must be enrolled in, and
   optionally the module of that course.

   The backend has emitted these on every live-class DTO since phase 2. They
   were simply not declared here, so the data arrived over the wire and
   TypeScript made it invisible to every consumer. */
/** An online class's HRMS meeting pod: booked (roomName is it), no_room (every pod taken then), error (the HRMS
    could not be reached — tried again). */
export interface ClassPod {
  state:     'booked' | 'no_room' | 'error'
  roomName?: string
  note?:     string
}

export interface GuestCohort {
  organizationId:    string
  organizationSlug?: string
  courseId:          string
  sectionId?:        string
  /** Seats reserved for this academy that nobody else may take. */
  seatFloor:         number
  /** Counts DOWN as that academy books. seatFloor - seatsLeft is what it holds. */
  seatsLeft?:        number
}

/** What the form sends. No seatsLeft — that is the server's to keep. */
export interface GuestCohortInput {
  organizationId: string
  courseId:       string
  sectionId?:     string
  seatFloor:      number
}

export interface LiveClass {
  /** Set on rows from the academy schedule (another mentor's class): view only, no links. */
  readOnly?:      boolean
  id:             string
  courseId:       string
  course?:        { id: string; title: string; slug: string; thumbnailUrl?: string }
  instructorId:   string
  instructor?:    { id: string; name: string; avatarUrl?: string }
  title:          string
  description?:   string
  scheduledStart: string
  durationMins:   number

  type:           LiveClassType
  status:         LiveClassStatus

  /* External-only */
  meetingUrl?:    string
  /* The one link to copy or share for this class — meetingUrl when the class
     is external and has one, else the class's own landing page. Present only
     for staff callers (admin/instructor), never sent to students. */
  shareUrl?:      string
  /* CLT's own no-login "join by code" link — internal classes only, and only
     once the room has been provisioned. Skips every LMS entitlement check;
     for admissions prospects and other non-students, never the default share
     link. See the backend DTO comment for the full reasoning. */
  admissionJoinUrl?: string
  /* Set once the class was switched to a backup link because the instructor
     could not get into its room — see BackupLinkModal. */
  backupLink?:    { mode: 'generated' | 'pasted'; at: string; previousType: LiveClassType }

  /* Internal-only (Mux) */
  muxPlaybackId?: string
  /* Which in-app engine backs an `internal` class. Absent on older rows,
     which are all Mux. */
  provider?:      'mux' | 'livekit'
  /* Present only when a CLT room exists — see isInteractiveRoom below. */
  cltRoomName?:   string
  /* 'embed' renders the room inside the admin panel; 'redirect' hands the
     browser to the meeting platform. Server-decided, so both apps agree. */
  joinMode?:      'embed' | 'redirect'
  playbackUrl?:   string
  thumbnailUrl?:  string
  recordingUrl?:  string
  mentorNotes?:   string
  viewerCount:    number
  startedAt?:     string
  endedAt?:       string

  /* Module link */
  sectionId?:      string | { id: string; title: string }
  /* The module itself, when the list populated it (sectionId is then its id). */
  section?:        { id: string; title: string }
  sessionCapacity: number

  /* Cross-academy. Empty on every class that is not shared. */
  guestCohorts?:      GuestCohort[]
  hostSeatsLeft?:     number
  overflowSeatsLeft?: number
  /** Every academy this class serves, owner first. At least one entry. */
  servesAcademies?:   string[]
  bookedCount:     number

  language:       string

  /* Offline support */
  isOnline?:          boolean
  location?:          string
  room?:              string
  /** The HRMS meeting pod held for an online class (2026-10-18): which, or why none. */
  pod?:               ClassPod
  rescheduledReason?: string
  /* Cancelled classes (2026-10-27): why — students see it — and, for staff, who and when. */
  cancelReason?:      string
  cancelledAt?:       string
  cancelledByName?:   string
  /* Who caused it (2026-11-09) — only the mentor's own count against them in Root's mentor KPIs. */
  cancelCause?:       CancelCause

  /* Weekly-repeat grouping tag — shared by every class generated from
     the same "repeat weekly" action. Absent on one-off classes. */
  seriesId?:      string
  /** Hybrid class (plan.md §12): an in-person class and its online twin share it. */
  hybridPairId?:  string

  /* WHICH ACADEMY'S WALL CLOCK THIS CLASS IS READ IN.

     The panel pins all formatting to ONE zone — the viewer's academy — which
     was indistinguishable from correct while every class a viewer could see
     was their own academy's. A LENT instructor sees both academies' classes in
     one list, so the viewer's zone is the wrong frame for the borrowed ones.

     Pass it through zoneOf() in lib/timezone, never straight into
     orgTimeZone(): an unknown or absent value must fall back to the viewer's
     zone, and orgTimeZone() falls back to Asia/Dubai instead. Never use
     organizationId here — it is an id, orgTimeZone is keyed by SLUG, and an id
     resolves silently to the Dubai default. */
  organizationId?:   string
  organizationSlug?: 'dubai' | 'bangalore'

  createdAt:      string
  updatedAt:      string
}

export interface StreamCredentials {
  rtmpUrl:    string
  streamKey:  string
  playbackId: string
}

export const liveClassKeys = {
  forCourse:   (courseId: string) => ['admin', 'live-classes', courseId] as const,
  byId:        (id: string)       => ['admin', 'live-classes', 'detail', id] as const,
  credentials: (id: string)       => ['admin', 'live-classes', id, 'credentials'] as const,
}

/* GET /admin/live-classes — all classes across all courses (global overview page) */
/** A window of class START times, ISO instants: [from, to). */
export interface ClassWindow { from: string; to: string }

/* Midnight on the browser's clock, `days` from today — stable for the whole
   day, so a window built from it keeps one query key (and one cache entry)
   instead of a new one every render. */
export function dayFromToday(days: number): Date {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d
}

/* What a list with no date filter of its own asks for: the last 14 days and
   the next 45. ~60 classes a day in November 2026 puts that near 3,500 —
   inside the server's 5,000 for a windowed ask. */
export function defaultClassWindow(): ClassWindow {
  return { from: dayFromToday(-14).toISOString(), to: dayFromToday(46).toISOString() }
}

/* The days a 42-cell month grid shows, a day of slack each side: the grid is
   built on the browser's clock and each chip lands on its academy's. */
export function gridClassWindow(gridStart: Date): ClassWindow {
  const from = new Date(gridStart); from.setDate(from.getDate() - 1)
  const to   = new Date(gridStart); to.setDate(to.getDate() + 43)
  return { from: from.toISOString(), to: to.toISOString() }
}

export function useAllLiveClasses(status: string = 'all', window?: ClassWindow) {
  return useQuery({
    queryKey:        ['admin', 'live-classes', 'all', status, window?.from ?? '', window?.to ?? ''],
    /* limit is a guard-rail, not pagination. The server sorts farthest date
       first and stops at the limit, so an UNWINDOWED list drops the nearest
       classes once there are more upcoming than the limit — November 2026's
       in-person copies did exactly that, and the calendar went blank from
       today to a week out. Screens pass the dates they show (`window`) so
       everything in view arrives; the sidebar's live badge needs none. */
    queryFn:         () => apiGet<LiveClass[]>('/admin/live-classes',
      window ? { status, limit: 5000, from: window.from, to: window.to } : { status, limit: 1000 }),
    staleTime:       10_000,
    refetchInterval: 15_000,   // refresh so live status pulses update
  })
}

/* GET /admin/live-classes/academy-schedule — every mentor's classes in the
   caller's academy, READ-ONLY (no links, no students): Timetable → All mentors. */
export function useAcademySchedule(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'live-classes', 'academy-schedule'],
    queryFn:  () => apiGet<LiveClass[]>('/admin/live-classes/academy-schedule'),
    enabled,
    staleTime: 30_000,
  })
}

/* GET /admin/live-classes/:id — single class, used by monitor page */
export function useLiveClassById(id: string | undefined) {
  return useQuery({
    queryKey: liveClassKeys.byId(id ?? ''),
    queryFn:  () => apiGet<LiveClass>(`/admin/live-classes/${id}`),
    enabled:  !!id,
    staleTime: 5_000,
    refetchInterval: 10_000,   // poll so status changes (scheduled→live→ended) are reflected
  })
}

export function useLiveClassesForCourse(courseId: string | undefined) {
  return useQuery({
    queryKey: liveClassKeys.forCourse(courseId ?? ''),
    queryFn:  () => apiGet<LiveClass[]>(`/admin/courses/${courseId}/live-classes`),
    enabled:  !!courseId,
    staleTime: 15_000,
    refetchInterval: 15_000,   // poll for status updates while on the page
  })
}

export function useStreamCredentials(id: string | undefined) {
  return useQuery({
    queryKey: liveClassKeys.credentials(id ?? ''),
    queryFn:  () => apiGet<StreamCredentials>(`/admin/live-classes/${id}/stream-credentials`),
    enabled:  false,           // only fetched when instructor clicks "Show credentials"
    staleTime: Infinity,       // credentials don't change
  })
}

export interface CreateLiveClassInput {
  courseId:         string
  title:            string
  description?:     string
  scheduledStart:   string       // ISO
  durationMins:     number
  type:             LiveClassType
  /* NOT ACCEPTED ON CREATE, and this type said otherwise for a long time.
     liveCreateSchema does not name meetingUrl — the server mints the Google
     Meet link itself for an external session — and validate() strips what a
     schema does not name, so a caller supplying a link had it silently dropped
     and got a different one back. Kept here, documented, rather than deleted:
     the field IS accepted on UPDATE, so somebody reading the two types side by
     side needs to see why they differ.
     @deprecated on create — omit it; the server generates the link. */
  meetingUrl?:      never
  sectionId?:       string       // optional course module/section link
  instructorId?:    string       // optional override; defaults to current user
  sessionCapacity?: number       // max bookings
  language?:        string
  isOnline?:        boolean      // false = offline physical session
  location?:        string       // venue address (offline only)
  room?:            string       // classroom number (offline only)
  /** Hybrid class: with isOnline:false, also create a linked online twin at the
      same time (plan.md §12). The response then carries it as `twin`. */
  alsoOnline?:      { type: LiveClassType; provider?: 'mux' | 'livekit'; sessionCapacity?: number }
  /* Super admin only — the backend answers CROSS_ACADEMY_FORBIDDEN otherwise,
     and only when the list is non-empty. */
  guestCohorts?:    GuestCohortInput[]
  /** Seats promised to nobody, which any academy may draw on once its own
      floor is gone. Only meaningful alongside guestCohorts. */
  overflowSeats?:   number
  /** A course shared by both academies: open this class to the other academy
      too (the server builds the guest entry). Admin or super admin. */
  bothAcademies?:   boolean
}

export interface UpdateLiveClassInput {
  bothAcademies?:    boolean
  /* Sending the stored set unchanged is a no-op any editor may perform;
     CHANGING it is a super admin's decision. */
  guestCohorts?:     GuestCohortInput[]
  /** Seats promised to nobody, set when a class is FIRST shared. The backend
      accepts it only while the class has no pools yet and answers
      OVERFLOW_NOT_EDITABLE afterwards (moving seats around an allocated class
      goes through a floor change, which has a donor). This type omitted it, so
      a class shared for the first time through the Edit modal — rather than at
      creation — was permanently stuck with an overflow of zero. */
  overflowSeats?:    number
  courseId?:         string
  sectionId?:        string
  title?:            string
  description?:      string
  scheduledStart?:   string
  durationMins?:     number
  type?:             LiveClassType
  meetingUrl?:       string
  recordingUrl?:     string
  sessionCapacity?:  number
  status?:           LiveClassStatus
  mentorNotes?:      string
  instructorId?:     string
  language?:         string
  isOnline?:         boolean
  location?:         string
  room?:             string
  rescheduleReason?: string
  /* Required by the server when this update cancels the class. */
  cancelReason?:     string
  /* Also required then (2026-11-09): who caused it. */
  cancelCause?:      CancelCause
  /* Cancelling one half of an online + offline pair (2026-12-17): false cancels only this half; else both. */
  cancelPair?:       boolean
}

/** Who caused a class's cancellation (2026-11-09, Root's mentor KPIs — only the mentor's own count against them). */
export type CancelCause = 'mentor' | 'student' | 'admin' | 'system'
export const CANCEL_CAUSES: { value: CancelCause; label: string }[] = [
  { value: 'mentor',  label: 'The mentor' },
  { value: 'student', label: 'Students / low booking' },
  { value: 'admin',   label: 'Admin / schedule change' },
  { value: 'system',  label: 'System / technical' },
]

/* ── Availability types ─────────────────────── */
export interface AvailabilitySlot {
  dayOfWeek: number   // 0=Sun … 6=Sat
  startTime: string   // HH:MM
  endTime:   string   // HH:MM
}

export interface MentorAvailability {
  mentorId: string
  slots:    AvailabilitySlot[]
}

/* ── Booking types (admin view) ─────────────── */
export type BookingStatus = 'booked' | 'attended' | 'missed' | 'cancelled'

export interface ClassBooking {
  id:          string
  userId:      { id: string; name: string; email: string; avatarUrl?: string; tetraCs?: TetraCs | null }
  liveClassId: {
    id:             string
    title:          string
    scheduledStart: string
    durationMins:   number
    language?:      string
    isOnline?:      boolean
    location?:      string
    room?:          string
    courseId?:      { id: string; title: string }
    sectionId?:     { id: string; title: string }
    instructorId?:  { id: string; name: string; avatarUrl?: string }
  }
  status:      BookingStatus
  bookedAt:    string
  cancelledAt?: string
  /** Set automatically when the student pressed Join / entered the room. */
  attendedAt?:       string
  attendanceSource?: 'click' | 'livekit'
}

export function useCreateLiveClass() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: CreateLiveClassInput) =>
      apiPost<LiveClass>('/admin/live-classes', data),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: liveClassKeys.forCourse(vars.courseId) })
    },
  })
}

export function useUpdateLiveClass(courseId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateLiveClassInput }) =>
      apiPatch<LiveClass>(`/admin/live-classes/${id}`, data),
    onSuccess: (_, vars) => {
      if (courseId) qc.invalidateQueries({ queryKey: liveClassKeys.forCourse(courseId) })
      qc.invalidateQueries({ queryKey: liveClassKeys.byId(vars.id) })
      qc.invalidateQueries({ queryKey: ['admin', 'live-classes', 'all'] })
    },
  })
}

/* ── Backup link — the instructor cannot get into the class's room ──────
   Mirrors LiveClassService.backupLinkInfo / switchToBackupLink. */
export interface BackupLinkInfo {
  current:    { type: LiveClassType; provider?: string; meetingUrl?: string }
  instructor: { name: string; email: string | null; meetEmail: string | null; via: 'meet-email' | 'login-email' | null; organizer: boolean } | null
  backupLink?: { mode: 'generated' | 'pasted'; at: string; previousType: LiveClassType }
  canSwitch:  boolean
  reason?:    string
}
export interface BackupLinkSwitched {
  id: string; url: string; mode: 'generated' | 'pasted'; previousType: LiveClassType
  cohost: string | null; instructorEmailed: boolean
}

export function useBackupLinkInfo(id: string) {
  return useQuery({
    queryKey: ['admin', 'live-classes', 'backup-link', id],
    queryFn:  () => apiGet<BackupLinkInfo>(`/admin/live-classes/${id}/backup-link`),
    staleTime: 0,
  })
}

export function useSwitchBackupLink() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & ({ mode: 'generate' } | { mode: 'paste'; url: string })) =>
      apiPost<BackupLinkSwitched>(`/admin/live-classes/${id}/backup-link`, body),
    onSuccess: (_, vars) => {
      /* Every list that shows this class: the row, the course page, the day panel. */
      qc.invalidateQueries({ queryKey: ['admin', 'live-classes'] })
      qc.invalidateQueries({ queryKey: liveClassKeys.byId(vars.id) })
    },
  })
}

export function useStartLiveStream(courseId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiPost<LiveClass>(`/admin/live-classes/${id}/start`, {}),
    onSuccess: () => {
      if (courseId) qc.invalidateQueries({ queryKey: liveClassKeys.forCourse(courseId) })
    },
  })
}

export function useEndLiveStream(courseId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiPost<LiveClass>(`/admin/live-classes/${id}/end`, {}),
    onSuccess: () => {
      if (courseId) qc.invalidateQueries({ queryKey: liveClassKeys.forCourse(courseId) })
    },
  })
}

/* Start/End mutations that also invalidate the byId cache — used by monitor page */
export function useStartLiveStreamById(id: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiPost<LiveClass>(`/admin/live-classes/${id}/start`, {}),
    onSuccess: () => {
      if (id) qc.invalidateQueries({ queryKey: liveClassKeys.byId(id) })
    },
  })
}

export function useEndLiveStreamById(id: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiPost<LiveClass>(`/admin/live-classes/${id}/end`, {}),
    onSuccess: () => {
      if (id) qc.invalidateQueries({ queryKey: liveClassKeys.byId(id) })
    },
  })
}

export function useRecreateLiveStream(id: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiPost<LiveClass>(`/admin/live-classes/${id}/recreate`, {}),
    onSuccess: (data) => {
      if (id) qc.invalidateQueries({ queryKey: liveClassKeys.byId(id) })
      /* Also invalidate the course-level list so credentials panel refreshes */
      const courseId = data?.courseId
      if (courseId) qc.invalidateQueries({ queryKey: liveClassKeys.forCourse(courseId) })
      /* Invalidate stream credentials cache so next reveal fetches fresh key */
      if (id) qc.removeQueries({ queryKey: liveClassKeys.credentials(id) })
    },
  })
}

export function useDeleteLiveClass(courseId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => { await api.delete(`/admin/live-classes/${id}`) },
    onSuccess: () => {
      if (courseId) qc.invalidateQueries({ queryKey: liveClassKeys.forCourse(courseId) })
      qc.invalidateQueries({ queryKey: ['admin', 'live-classes', 'all'] })
    },
  })
}

export function useRepeatLiveClassWeekly(courseId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, weeks }: { id: string; weeks: number }) => {
      /* The backend mints one Google Meet link per generated week (~1s each),
         so a long series overruns the instance-default 15s timeout. Aborting
         here doesn't stop the server — it kept creating while the UI showed
         an error, and re-submitting then produced duplicate series. */
      const res = await api.post<{ success: true; data: LiveClass[] }>(
        `/admin/live-classes/${id}/repeat`, { weeks }, { timeout: 120_000 })
      return res.data.data
    },
    onSuccess: () => {
      if (courseId) qc.invalidateQueries({ queryKey: liveClassKeys.forCourse(courseId) })
      qc.invalidateQueries({ queryKey: ['admin', 'live-classes', 'all'] })
    },
  })
}

/* ── Mentor Availability ────────────────────────── */
const availabilityKeys = {
  forMentor: (mentorId: string) => ['admin', 'availability', mentorId] as const,
  me: () => ['admin', 'availability', 'me'] as const,
}

export function useMentorAvailability(mentorId: string | undefined) {
  return useQuery({
    queryKey: availabilityKeys.forMentor(mentorId ?? ''),
    queryFn:  () => apiGet<MentorAvailability>(`/admin/mentors/${mentorId}/availability`),
    enabled:  !!mentorId,
    staleTime: 60_000,
  })
}

export function useMyAvailability() {
  return useQuery({
    queryKey: availabilityKeys.me(),
    queryFn:  () => apiGet<MentorAvailability>('/admin/availability/me'),
    staleTime: 60_000,
  })
}

export function useUpdateMentorAvailability(mentorId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (slots: AvailabilitySlot[]) => {
      const res = await api.put<{ success: true; data: MentorAvailability }>(
        `/admin/mentors/${mentorId}/availability`, { slots },
      )
      return res.data.data
    },
    onSuccess: () => {
      if (mentorId) qc.invalidateQueries({ queryKey: availabilityKeys.forMentor(mentorId) })
    },
  })
}

export function useUpdateMyAvailability() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (slots: AvailabilitySlot[]) => {
      const res = await api.put<{ success: true; data: MentorAvailability }>(
        '/admin/availability/me', { slots },
      )
      return res.data.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: availabilityKeys.me() })
    },
  })
}

/* ── Admin Booking Roster ───────────────────────── */
const bookingKeys = {
  list: (p: object) => ['admin', 'bookings', p] as const,
}

export interface BookingMeta {
  page:        number
  per_page:    number
  total_count: number
  total_pages: number
}

/* Search and delivery are SERVER-side parameters. They used to be applied in
   the browser over the single page it held, so a student whose booking sat on
   page 2 came back as "No bookings found". */
export interface AdminBookingParams {
  liveClassId?:  string
  userId?:       string
  status?:       BookingStatus
  instructorId?: string
  courseId?:     string
  language?:     string
  dateFrom?:     string
  dateTo?:       string
  q?:            string
  isOnline?:     'true' | 'false'
  /* `booked` seats whose session has already run. A status AND a tense, so it
     cannot be expressed through `status` alone. */
  needsMarking?: 'true'
  /* scheduledStart lives on the class, so the server resolves those two through
     an aggregate. The console groups by session day, so it asks for them. */
  sort?:         '-bookedAt' | 'bookedAt' | 'status' | 'scheduledStart' | '-scheduledStart'
  page?:         number
  per_page?:     number
}

/* Every booking matching a filter, not just the page on screen.

   Export used to serialise the loaded array, so a filter matching 2,340 rows
   produced a 150-row file with nothing to say it had been truncated — and
   unlike a short page on screen, a short CSV leaves the building.

   Paged rather than served as one server-side CSV because the admin renders
   times in the ACTIVE ACADEMY's timezone, which only the browser knows; a CSV
   built on the server would have to duplicate that rule and would drift from
   what the table shows. `hardCap` keeps a runaway filter from exhausting
   memory, and the caller is told when it bites. */
export async function fetchAllAdminBookings(
  params: AdminBookingParams,
  opts: { onProgress?: (loaded: number, total: number) => void; hardCap?: number } = {},
): Promise<{ docs: ClassBooking[]; total: number; truncated: boolean }> {
  const PER  = 200
  const cap  = opts.hardCap ?? 20_000
  const docs: ClassBooking[] = []
  let page  = 1
  let total = 0

  for (;;) {
    const res = await api.get<{ success: true; data: ClassBooking[]; meta: BookingMeta }>(
      '/admin/bookings', { params: { ...params, page, per_page: PER } },
    )
    const batch = res.data.data ?? []
    total = res.data.meta?.total_count ?? batch.length
    docs.push(...batch)
    opts.onProgress?.(docs.length, total)

    /* Stop on a short page as well as on the page count: if the two ever
       disagree, trusting total_pages alone would spin forever. */
    if (batch.length < PER) break
    if (page >= (res.data.meta?.total_pages ?? 1)) break
    if (docs.length >= cap) return { docs, total, truncated: true }
    page++
  }
  return { docs, total, truncated: false }
}

export function useAdminBookings(params: AdminBookingParams = {}) {
  return useQuery({
    queryKey: bookingKeys.list(params),
    queryFn:  async () => {
      const res = await api.get<{ success: true; data: ClassBooking[]; meta: BookingMeta }>(
        '/admin/bookings', { params },
      )
      return { docs: res.data.data, meta: res.data.meta }
    },
    staleTime: 30_000,
  })
}

/** Every booking of the filter, for a class's register (200 a page is the route's maximum). */
export function useEveryBooking(params: Omit<AdminBookingParams, 'page' | 'per_page'>, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'bookings', 'every', params],
    queryFn:  () => allPages<ClassBooking>('/admin/bookings', params, 200),
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
}

/* One seat changed: written into the rows already loaded. A page is asked again; a list of every row is only marked
   stale, because asking for thousands of them after every click would keep the table busy. */
function seatChanged(qc: QueryClient, id: string, change: Partial<ClassBooking>) {
  const whole = (key: readonly unknown[]) => key[2] === 'every' || key.at(-1) === 'all'
  qc.setQueriesData<AllRows<ClassBooking>>({ queryKey: ['admin', 'bookings'], predicate: q => q.queryKey[2] === 'every' || q.queryKey[2] === 'rows' }, d => d && { ...d, rows: d.rows.map(b => (b.id === id ? { ...b, ...change } : b)) })
  void qc.invalidateQueries({ queryKey: ['admin', 'bookings'], predicate: q => whole(q.queryKey), refetchType: 'none' })
  void qc.invalidateQueries({ queryKey: ['admin', 'bookings'], predicate: q => !whole(q.queryKey) })
}

export interface AdminBookingStats {
  total: number; booked: number; attended: number; missed: number
  cancelled: number; attendanceRate: number
  /* `booked` split by the session's start time: upcoming + unmarked === booked.
     Optional because a cached response from before the split has neither. */
  upcoming?: number; unmarked?: number
}

/* Totals for the CURRENT FILTER, computed server-side.

   The stats strip used to be derived from the loaded page, so a filter matching
   2,340 bookings reported "150" — and reported "150" again on the next page. */
export function useAdminBookingStats(params: AdminBookingParams = {}) {
  /* Paging cannot change a total, so it is not part of the key — otherwise
     every page turn refetched identical numbers. */
  const { page: _p, per_page: _pp, ...filters } = params
  return useQuery({
    queryKey: ['admin', 'bookings', 'stats', filters],
    queryFn:  async () => {
      const res = await api.get<{ success: true; data: AdminBookingStats }>(
        '/admin/bookings/stats', { params: filters },
      )
      return res.data.data
    },
    staleTime: 30_000,
  })
}

export function useUpdateAttendance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'attended' | 'missed' }) =>
      apiPatch<ClassBooking>(`/admin/bookings/${id}/attendance`, { status }),
    onSuccess: (_, { id, status }) => seatChanged(qc, id, { status }),
  })
}

/* Mark a whole selection in one request.

   Not a loop of useUpdateAttendance: a partial failure halfway through would
   leave the roster split between marked and unmarked with nothing to say where
   it stopped, and the cache would be invalidated once per seat. */
export function useBulkAttendance() {
  const qc = useQueryClient()
  return useMutation({
    /* 200 seats is the most one request takes. If a later one fails, `done` says how many were marked before it. */
    mutationFn: async ({ ids, status }: { ids: string[]; status: 'attended' | 'missed' }) => {
      const sum = { updated: 0, skipped: 0 }
      for (let i = 0; i < ids.length; i += 200) {
        try {
          const r = await apiPatch<{ updated: number; skipped: number }>('/admin/bookings/bulk-attendance', { ids: ids.slice(i, i + 200), status })
          sum.updated += r.updated; sum.skipped += r.skipped
        } catch (e) { throw Object.assign(e as Error, { done: sum.updated }) }
      }
      return sum
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'bookings'] })
    },
  })
}

/* Release a seat on a student's behalf. There was no admin path to do this at
   all, so a seat taken by mistake kept a session full for ever. */
export function useCancelBooking() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiPatch<null>(`/admin/bookings/${id}/cancel`, {}),
    onSuccess: (_, id) => seatChanged(qc, id, { status: 'cancelled', cancelledAt: new Date().toISOString() }),
  })
}

/* Is this the CLT/LiveKit interactive room, rather than a Mux broadcast?
 *
 * TWO signals on purpose. `provider` is the intended answer, but it is a field
 * that can go missing — it was once absent from a DTO entirely, and any stale
 * or partial payload drops it too. When it is absent the reader falls back to
 * 'mux', so a LiveKit class silently renders the Mux surface: an OBS stream
 * key for the instructor, a dead video player for the student.
 *
 * `cltRoomName` is only ever written when a CLT room is provisioned, so its
 * presence is proof on its own — and a genuine legacy Mux class never has one,
 * so it cannot produce a false positive. Either signal is enough.
 */
export function isInteractiveRoom(
  l: { provider?: string; cltRoomName?: string; type?: string } | null | undefined,
): boolean {
  if (!l) return false
  /* A class switched to a backup link keeps its room's fields, but its room
     is abandoned — it is a link class now (BackupLinkModal). */
  if (l.type === 'external') return false
  return l.provider === 'livekit' || !!l.cltRoomName
}

/* ── Mentor no-show detection: click-to-join proxy ──────────────────────
   External (Zoom/Meet) classes have no webhook — the meeting happens
   entirely off-platform — so this click is the only signal
   reminders.job.ts's mentor no-show jobs have to work with for these. Fired
   best-effort on every Join click regardless of who's clicking; the server
   only actually records it when the caller IS the assigned instructor
   (POST /live-classes/:id/mark-joined), so an admin observer's click is a
   harmless no-op. Never blocks or delays opening the meeting link. */
export function markInstructorJoined(liveClassId: string): void {
  void apiPost(`/live-classes/${liveClassId}/mark-joined`).catch(() => {
    /* Best-effort. A failed write here should never stop the instructor
       from actually joining their class — the link has already opened by
       the time this fires. */
  })
}

/* ── Mentor meetings ──────────────────────────────────────
   Time booked with a mentor from the Root portal: a staff catch-up, one
   student, or an outside client. Not classes — nobody enrols, no cohort is
   told — but they occupy the same hours, so the calendar that shows one has to
   show the other or it is quietly lying about who is free. */
export interface MentorMeeting {
  id:            string
  title:         string
  kind:          'staff' | 'student' | 'client'
  startsAt:      string
  durationMins:  number
  attendees:     { name: string; email: string }[]
  meetingUrl:    string
  notes:         string
  bookedByEmail: string
}

export const meetingKeys = {
  mine: (id: string | undefined) => ['mentor-meetings', id] as const,
}

export function useMyMeetings(mentorId: string | undefined) {
  return useQuery({
    queryKey: meetingKeys.mine(mentorId),
    enabled:  Boolean(mentorId),
    queryFn:  () => apiGet<MentorMeeting[]>(`/admin/mentors/${mentorId}/meetings`),
    staleTime: 60_000,
    /* One failure should not colour the whole page red. A deployment where the
       endpoint is not there yet must cost the meeting chips and nothing else —
       the classes beside them are the reason most people opened this. */
    retry: false,
  })
}
