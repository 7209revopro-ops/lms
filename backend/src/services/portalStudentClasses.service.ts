/* ────────────────────────────────────────────────────────────────────────────
   A student's classes for a sales CRM's enrolment page (2026-12-28): the ones
   coming up, and any running now, exactly as their own upcoming feed builds
   them (GET /live-classes/upcoming, liveClass.controller.ts upcomingForMe) —
   the programmes they approved into or study, their own academy's door, and
   only classes they may get into. Read only; looked up by email, since that
   is what the CRM knows. Nothing of the Meet link: the CRM only shows when.
──────────────────────────────────────────────────────────────────────────── */

import { Types } from 'mongoose'
import { UserModel, ClassBookingModel } from '@/models/schema.ts'
import { LiveClassService } from '@/services/liveClass.service.ts'
import { enrolledProgramsOf } from '@/utils/enrolledPrograms.ts'
import { resolveLiveStatus } from '@/utils/liveStatus.ts'

export interface StudentClass {
  id: string
  title: string
  course: string
  instructor: string
  start: string
  durationMins: number
  /** live: running now (or about to open); scheduled: later. */
  status: 'live' | 'scheduled'
  /** They hold a seat. */
  booked: boolean
  online: boolean
}

const LIMIT = 20

export async function studentClassesForPortal(query: Record<string, unknown>): Promise<{ found: boolean; classes: StudentClass[] }> {
  const email = String(query['email'] ?? '').trim().toLowerCase().slice(0, 200)
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return { found: false, classes: [] }
  const user = await UserModel.findOne({ email }).select('_id role category categories organizationId').lean() as
    { _id: Types.ObjectId; role?: string; category?: string; categories?: string[]; organizationId?: Types.ObjectId } | null
  if (!user || user.role !== 'student') return { found: false, classes: [] }

  const id = String(user._id)
  const approved = user.categories?.length ? user.categories : (user.category ? [user.category] : [])
  const programmes = [...new Set([...approved, ...await enrolledProgramsOf(id)])]
  const rows = await new LiveClassService().listUpcomingForUser(id, LIMIT, programmes, user.organizationId ? String(user.organizationId) : null)
  const seats = await ClassBookingModel.find({ userId: user._id, status: { $in: ['booked', 'attended'] } }, { liveClassId: 1 }).lean()
  const booked = new Set(seats.map((b: any) => String(b.liveClassId)))

  const now = Date.now()
  const classes = rows
    .filter((r) => r.isEntitled)
    .map((r) => {
      const c = r as any
      const status = resolveLiveStatus(String(c.status), c.scheduledStart, Number(c.durationMins) || 60, now)
      return {
        id: String(c._id),
        title: String(c.title ?? ''),
        course: String(c.courseId?.title ?? ''),
        instructor: String(c.instructorId?.name ?? ''),
        start: new Date(c.scheduledStart).toISOString(),
        durationMins: Number(c.durationMins) || 60,
        status: status === 'live' ? 'live' : 'scheduled',
        booked: booked.has(String(c._id)),
        online: c.isOnline !== false,
        _ended: status === 'ended' || status === 'cancelled',
      }
    })
    .filter((c) => !c._ended)
    .map(({ _ended, ...c }) => c as StudentClass)
  return { found: true, classes }
}
