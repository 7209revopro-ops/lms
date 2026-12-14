/* ─────────────────────────────────────────────────────────────
   Mentor meeting recordings (the user, 2026-12-14: meeting recordings are not
   showing in the LMS).

   Every Google Meet room the LMS makes records itself (googleMeet.service.ts
   meetAutoRecord), meetings' rooms included — but only classes had anything
   that went and got the file. This does for a meeting what the class
   recording job does for a class, through the same function
   (fetchMeetRecordingUrl): find the meeting's finished recording in the room
   owner's Drive, share it "anyone with the link", save the link on the
   meeting. Staff see it (LMS admin, CS Portal); students never do.

   Which room, and read as whom:
     · the room kept with the meeting (meetSpace, since 2026-12-14) — as its owner;
     · else the code in a meet.google.com link — as the mentor when they are in
       the Workspace (their room is on their own calendar), else as the host
       mailbox that makes everyone else's rooms. A pasted link to somebody
       else's room is simply never found.
───────────────────────────────────────────────────────────── */
import type { MeetSpaceRecord, RecordingSubject } from '@/services/googleMeet.service.ts'

/** The meeting code of a Google Meet link, or null for anything else (Zoom, Teams, a typo). */
export function meetCodeOf(url: unknown): string | null {
  const m = /^https?:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:[/?#]|$)/i.exec(String(url ?? '').trim())
  return m ? m[1]!.toLowerCase() : null
}

type MeetingRow = {
  _id: unknown
  title?: string
  scheduledStart: Date
  durationMins: number
  meetingUrl?: string
  meetSpace?: { name?: string; host?: string } | null
  mentorId?: { email?: string } | null
}

/** What fetchMeetRecordingUrl is asked about this meeting, or null when there is no Google room to ask about. */
export function meetingRecordingSubject(m: MeetingRow, hostMailbox: string | undefined, workspaceDomain: string): RecordingSubject | null {
  const base = { scheduledStart: m.scheduledStart, durationMins: m.durationMins }
  if (m.meetSpace?.name && m.meetSpace.host) {
    return { ...base, meetSpace: { name: m.meetSpace.name, host: m.meetSpace.host } as MeetSpaceRecord }
  }
  const code = meetCodeOf(m.meetingUrl)
  if (!code) return null
  const mentor = m.mentorId?.email?.toLowerCase()
  const owner = mentor && mentor.endsWith(`@${workspaceDomain}`) ? mentor : hostMailbox
  if (!owner) return null
  return { ...base, googleMeetCode: code, instructorEmail: owner }
}

export type FetchRecording = (subject: RecordingSubject) => Promise<string | null>

/**
 * Look for the recordings of the online meetings held between two times that have none yet, and save each found.
 * Called by the job every 15 minutes for the last 48 hours, and by scripts/meeting-recording-backfill.ts for older ones.
 */
export async function findMeetingRecordings(opts: {
  from: Date
  to: Date
  limit?: number
  pauseMs?: number
  fetch?: FetchRecording
  onFound?: (m: MeetingRow) => void
}): Promise<{ looked: number; found: number }> {
  const { MentorMeetingModel } = await import('@/models/schema.ts')
  const g = await import('@/services/googleMeet.service.ts')
  const fetch = opts.fetch ?? g.fetchMeetRecordingUrl
  const host = g.meetHostMailbox()
  const domain = process.env.GOOGLE_WORKSPACE_DOMAIN ?? 'deltagroups.ae'
  const now = Date.now()

  const rows = (await MentorMeetingModel.find({
    isOnline: { $ne: false },
    cancelledAt: null,
    recordingUrl: { $exists: false },
    meetingUrl: { $regex: /meet\.google\.com\//i },
    scheduledStart: { $gte: opts.from, $lt: opts.to },
  }).select('title scheduledStart durationMins meetingUrl meetSpace mentorId')
    .populate('mentorId', 'email').sort({ scheduledStart: 1 }).lean<MeetingRow[]>())
    .filter(m => new Date(m.scheduledStart).getTime() + (m.durationMins ?? 0) * 60_000 < now)
  const todo = rows.slice(0, opts.limit && opts.limit > 0 ? opts.limit : undefined)

  let looked = 0
  let found = 0
  for (const m of todo) {
    const subject = meetingRecordingSubject(m, host, domain)
    if (!subject) continue
    looked++
    const url = await fetch(subject)
    if (url) {
      /* Only if still empty: the job and a backfill may both be looking. */
      const r = await MentorMeetingModel.updateOne({ _id: m._id, recordingUrl: { $exists: false } }, { $set: { recordingUrl: url } })
      if (r.modifiedCount) { found++; opts.onFound?.(m) }
    }
    if (opts.pauseMs) await new Promise(r => setTimeout(r, opts.pauseMs))
  }
  return { looked, found }
}
