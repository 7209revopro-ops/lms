import { Types } from 'mongoose'
import {
  ClassAssignmentModel, ClassBookingModel, LiveClassModel, SessionHomeworkModel,
  type IClassMaterial,
} from '@/models/schema.ts'
import { NotificationService } from '@/services/notification.service.ts'
import { logger } from '@/utils/logger.ts'

/* ─────────────────────────────────────────────────────
   After a class (the user, 2026-12-30)
   ─────────────────────────────────────────────────────
   When a live class ends, its assignment and its study materials open for the
   students who held a seat:

     • attended, or attendance was never taken  → open as soon as the class ends
     • missed                                   → open once they have opened the
                                                  recording (or straight away when
                                                  the class has no recording)
     • the class has not ended                  → locked, "opens after the class"

   Nothing is stored about a lock: it is worked out from the class, the seat and
   the clock each time, so every way a class can end (the mentor, Meet, the
   provider's webhook, the reminders job) unlocks it without being told to.

   The assignment is the class's homework (SessionHomework: the mentor's task and
   due date) and the student's hand-in is the class assignment (ClassAssignment:
   files, approve or redo). A homework with no due date is due DUE_DAYS after the
   class ended. Late work is still taken; it is only shown as late.
───────────────────────────────────────────────────── */

export const DUE_DAYS = 3
const DAY = 86_400_000
/** How far back the student's list goes, and how far ahead it shows what is still locked. */
const BACK_DAYS = 120
const AHEAD_DAYS = 30
/** Seats that count: kept, attended or missed, not given up. */
const SEATS = ['booked', 'attended', 'missed']

export type AfterClassState = 'upcoming' | 'unlocked' | 'needs_recording'

export interface AfterClassRow {
  id:             string
  title:          string
  scheduledStart: string
  endedAt:        string | null
  course:         { id: string; title: string } | null
  module:         { id: string; title: string } | null
  state:          AfterClassState
  attended:       boolean
  hasRecording:   boolean
  /** Played on our watch page (a class streamed here). Otherwise the recording is an outside link, on the schedule. */
  recordingOnPage: boolean
  /** How many materials the class holds: shown while they are still locked. */
  materialCount:  number
  /** Only when unlocked. */
  materials:      { id: string; title: string; kind: string; url: string; name?: string; mimeType?: string; sizeBytes?: number }[]
  /** The mentor's tasks. The words are held back until the class is unlocked. */
  tasks:          { id: string; title: string; description: string; dueAt: string | null }[]
  taskCount:      number
  /** The student's hand-in for this class, if any. */
  submission:     { id: string; status: 'pending' | 'approved' | 'rejected'; reason?: string; submittedAt: string } | null
  /** When the work is due: the earliest task's date. Null while locked or with no task. */
  dueAt:          string | null
  late:           boolean
}

const idOf = (v: unknown): string => String((v as { _id?: unknown } | null)?._id ?? v ?? '')
const named = (v: unknown): { id: string; title: string } | null => {
  const o = v as { _id?: unknown; title?: string } | null
  return o && typeof o === 'object' && o.title ? { id: String(o._id), title: o.title } : null
}

/** Has this class ended, as far as a student is concerned? Ended by any hand, or its time is long over. */
export function classIsOver(c: { status?: string; endedAt?: Date | string | null; scheduledStart: Date | string; durationMins: number }, now: Date): boolean {
  if (c.status === 'cancelled') return false
  if (c.status === 'ended') return true
  /* A class nobody ended: the same grace the rest of the app gives it (two hours past its time). */
  return new Date(c.scheduledStart).getTime() + (c.durationMins + 120) * 60_000 < now.getTime()
}

export function stateOf(
  c: { status?: string; endedAt?: Date | string | null; scheduledStart: Date | string; durationMins: number; recordingUrl?: string | null; muxAssetId?: string | null; cltRecordingId?: number | null },
  seat: { status: string; recordingWatchedAt?: Date | null },
  now: Date,
): AfterClassState {
  if (!classIsOver(c, now)) return 'upcoming'
  if (seat.status !== 'missed' || seat.recordingWatchedAt) return 'unlocked'
  return hasRecording(c) ? 'needs_recording' : 'unlocked'
}

const hasRecording = (c: { recordingUrl?: string | null; muxAssetId?: string | null; cltRecordingId?: number | null }) =>
  !!(c.recordingUrl || c.muxAssetId || c.cltRecordingId)

export class AfterClassService {
  private readonly notifications = new NotificationService()

  /** Everything after-class for one student: newest ended class first, then what is still locked. */
  async forStudent(studentId: string, now = new Date()): Promise<AfterClassRow[]> {
    if (!Types.ObjectId.isValid(studentId)) return []
    const seats = await ClassBookingModel.find({ userId: studentId, status: { $in: SEATS } })
      .select('liveClassId status recordingWatchedAt').lean()
    if (!seats.length) return []
    const seatOf = new Map(seats.map(s => [String(s.liveClassId), s]))

    const classes = await LiveClassModel.find({
      _id: { $in: seats.map(s => s.liveClassId) },
      status: { $ne: 'cancelled' },
      scheduledStart: { $gte: new Date(now.getTime() - BACK_DAYS * DAY), $lte: new Date(now.getTime() + AHEAD_DAYS * DAY) },
    })
      .select('title scheduledStart durationMins status endedAt courseId sectionId materials recordingUrl muxAssetId cltRecordingId type')
      .populate('courseId', 'title').populate('sectionId', 'title')
      .lean()
    if (!classes.length) return []

    const ids = classes.map(c => c._id)
    const [tasks, handIns] = await Promise.all([
      SessionHomeworkModel.find({ liveClassId: { $in: ids } }).select('liveClassId title description dueDate').sort({ createdAt: 1 }).lean(),
      ClassAssignmentModel.find({ studentId, liveClassId: { $in: ids } }).select('liveClassId status lastReason submittedAt').lean(),
    ])
    const tasksOf = new Map<string, typeof tasks>()
    for (const t of tasks) { const k = String(t.liveClassId); tasksOf.set(k, [...(tasksOf.get(k) ?? []), t]) }
    const handInOf = new Map(handIns.map(h => [String(h.liveClassId), h]))

    const rows: AfterClassRow[] = classes.map(c => {
      const id = String(c._id), seat = seatOf.get(id)!
      /* Nothing to hold back (no task, no material): a missed class is not shown as locked. */
      const held = (tasksOf.get(id)?.length ?? 0) + (c.materials?.length ?? 0) > 0
      const raw = stateOf(c, seat, now)
      const state: AfterClassState = raw === 'needs_recording' && !held ? 'unlocked' : raw
      const open = state === 'unlocked'
      const ended = c.endedAt ? new Date(c.endedAt) : new Date(new Date(c.scheduledStart).getTime() + c.durationMins * 60_000)
      const mine = tasksOf.get(id) ?? []
      const due = mine.map(t => (t.dueDate ? new Date(t.dueDate) : new Date(ended.getTime() + DUE_DAYS * DAY)))
      const dueAt = open && due.length ? new Date(Math.min(...due.map(d => d.getTime()))) : null
      const h = handInOf.get(id)
      const materials = (c.materials ?? []) as IClassMaterial[]
      return {
        id, title: c.title,
        scheduledStart: new Date(c.scheduledStart).toISOString(),
        endedAt: state === 'upcoming' ? null : ended.toISOString(),
        course: named(c.courseId), module: named(c.sectionId),
        state, attended: seat.status === 'attended', hasRecording: hasRecording(c),
        recordingOnPage: (c as { type?: string }).type === 'internal',
        materialCount: materials.length,
        materials: open ? materials.map(m => ({ id: idOf(m), title: m.title, kind: m.kind, url: m.url, name: m.name, mimeType: m.mimeType, sizeBytes: m.sizeBytes })) : [],
        taskCount: mine.length,
        tasks: open ? mine.map((t, i) => ({ id: String(t._id), title: t.title, description: t.description ?? '', dueAt: due[i]!.toISOString() })) : [],
        submission: h ? { id: String(h._id), status: h.status, reason: h.status === 'rejected' ? h.lastReason : undefined, submittedAt: new Date(h.submittedAt).toISOString() } : null,
        dueAt: dueAt ? dueAt.toISOString() : null,
        late: !!dueAt && !h && dueAt.getTime() < now.getTime(),
      }
    })
    /* Ended classes newest first, then the locked ones, soonest first. */
    const t = (r: AfterClassRow) => new Date(r.scheduledStart).getTime()
    return rows.sort((a, b) => (a.state === 'upcoming' ? 1 : 0) - (b.state === 'upcoming' ? 1 : 0) || (a.state === 'upcoming' ? t(a) - t(b) : t(b) - t(a)))
  }

  /** A student opened the recording of a class they hold a seat on. True when that seat exists. */
  async recordingWatched(studentId: string, liveClassId: string, now = new Date()): Promise<boolean> {
    if (!Types.ObjectId.isValid(studentId) || !Types.ObjectId.isValid(liveClassId)) return false
    const seat = await ClassBookingModel.findOne({ userId: studentId, liveClassId, status: { $in: SEATS } }).select('recordingWatchedAt').lean()
    if (!seat) return false
    if (!seat.recordingWatchedAt) await ClassBookingModel.updateOne({ _id: seat._id, recordingWatchedAt: { $exists: false } }, { $set: { recordingWatchedAt: now } })
    return true
  }

  /* ── Staff: the class's study materials ── */
  async materials(liveClassId: string): Promise<IClassMaterial[]> {
    const c = await LiveClassModel.findById(liveClassId).select('materials').lean()
    return (c?.materials ?? []) as IClassMaterial[]
  }

  async setMaterials(liveClassId: string, materials: Omit<IClassMaterial, '_id'>[]): Promise<IClassMaterial[]> {
    const c = await LiveClassModel.findByIdAndUpdate(liveClassId, { $set: { materials } }, { new: true, runValidators: true }).select('materials').lean()
    return (c?.materials ?? []) as IClassMaterial[]
  }

  /* ── The "class complete" notice ──
     One pass: every class that ended in the last day, holds a task or a material, and has not been
     told about yet. Claimed with the flag first, so two passes can never tell the same class twice. */
  async sendNotices(now = new Date()): Promise<{ classes: number; notices: number }> {
    const since = new Date(now.getTime() - DAY)
    const ended = await LiveClassModel.find({ status: 'ended', endedAt: { $gte: since, $lte: now }, afterClassNotifiedAt: { $exists: false } })
      .select('title materials').limit(200).lean()
    let classes = 0, notices = 0
    for (const c of ended) {
      const taskCount = await SessionHomeworkModel.countDocuments({ liveClassId: c._id })
      const materialCount = (c.materials ?? []).length
      const claimed = await LiveClassModel.updateOne({ _id: c._id, afterClassNotifiedAt: { $exists: false } }, { $set: { afterClassNotifiedAt: now } })
      if (!claimed.modifiedCount || (!taskCount && !materialCount)) continue
      classes++
      const seats = await ClassBookingModel.find({ liveClassId: c._id, status: { $in: SEATS } }).select('userId status').lean()
      const opened = [taskCount ? 'your assignment' : '', materialCount ? `${materialCount} study material${materialCount === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')
      for (const s of seats) {
        const missed = s.status === 'missed'
        try {
          await this.notifications.create(String(s.userId), {
            kind: 'class-reminder',
            title: missed ? `You missed ${c.title}` : `Class complete: ${c.title}`,
            body: missed ? `Watch the recording to open ${opened}.` : `Just opened for you: ${opened}.`,
            link: '/study-materials',
          })
          notices++
        } catch (err) { logger.warn({ err, liveClassId: String(c._id) }, 'After-class notice failed') }
      }
    }
    return { classes, notices }
  }
}
