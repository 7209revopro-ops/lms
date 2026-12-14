/* ─────────────────────────────────────────────────────────────
   Mentor meeting recordings (2026-12-14, meetingRecording.service.ts):
     A. a meet.google.com link's code; nothing for Zoom or junk
     B. which room is asked about, as whom: the kept room as its owner; else the
        link's code as a Workspace mentor or the host mailbox
     C. the job's pick: ended, online, not cancelled, a Meet link, no recording yet —
        found ones saved, a second run looks at nothing it already has
   Run: bun --no-env-file src/tests/meetingrecording.suite.ts
───────────────────────────────────────────────────────────── */
process.env.DATABASE_URL = process.env.MEETINGREC_DB_URL || 'mongodb://localhost:27017/lms_meetingrecording'
process.env.NODE_ENV = 'test'
process.env.SMTP_HOST = ''; process.env.SMTP_USER = ''; process.env.SMTP_PASS = ''; process.env.EMAIL_FROM = ''
process.env.JWT_ACCESS_SECRET  ??= 'meetingrecording-suite-access-secret-0123456789'
process.env.JWT_REFRESH_SECRET ??= 'meetingrecording-suite-refresh-secret-0123456789'
process.env.GOOGLE_MEET_HOST_EMAIL = 'host@ws.local'
process.env.GOOGLE_WORKSPACE_DOMAIN = 'ws.local'

export {}

let pass = 0, fail = 0
function check(label: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  PASS  ${label}`) } else { fail++; console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`) }
}

const mongoose = (await import('mongoose')).default
mongoose.set('autoIndex', false)
const M = await import('@/models/schema.ts')
const R = await import('@/services/meetingRecording.service.ts')
await mongoose.connect(process.env.DATABASE_URL!)
if (mongoose.connection.db!.databaseName !== 'lms_meetingrecording') { console.error('REFUSING TO RUN'); process.exit(1) }
await mongoose.connection.db!.dropDatabase()

try {
  check('A. Meet link → code', R.meetCodeOf('https://meet.google.com/abc-defg-hij?authuser=0') === 'abc-defg-hij')
  check('A. Zoom / junk → none', R.meetCodeOf('https://zoom.us/j/123') === null && R.meetCodeOf('') === null && R.meetCodeOf('https://meet.google.com/abc') === null)

  const at = new Date('2026-12-01T10:00:00Z')
  const kept = R.meetingRecordingSubject({ _id: 1, scheduledStart: at, durationMins: 30, meetingUrl: 'https://meet.google.com/abc-defg-hij', meetSpace: { name: 'spaces/x1', host: 'host@ws.local' } }, 'host@ws.local', 'ws.local')
  check('B. kept room asked about as its owner', kept?.meetSpace?.name === 'spaces/x1' && kept?.meetSpace?.host === 'host@ws.local' && !kept?.googleMeetCode, JSON.stringify(kept))
  const outsider = R.meetingRecordingSubject({ _id: 2, scheduledStart: at, durationMins: 30, meetingUrl: 'https://meet.google.com/abc-defg-hij', mentorId: { email: 'tony@zoho.local' } }, 'host@ws.local', 'ws.local')
  check('B. old meeting, outside mentor: by code, as the host mailbox', outsider?.googleMeetCode === 'abc-defg-hij' && outsider?.instructorEmail === 'host@ws.local', JSON.stringify(outsider))
  const insider = R.meetingRecordingSubject({ _id: 3, scheduledStart: at, durationMins: 30, meetingUrl: 'https://meet.google.com/abc-defg-hij', mentorId: { email: 'Raj@ws.local' } }, 'host@ws.local', 'ws.local')
  check('B. old meeting, Workspace mentor: as the mentor', insider?.instructorEmail === 'raj@ws.local', JSON.stringify(insider))
  check('B. a Zoom link: nothing to ask', R.meetingRecordingSubject({ _id: 4, scheduledStart: at, durationMins: 30, meetingUrl: 'https://zoom.us/j/1' }, 'host@ws.local', 'ws.local') === null)

  const org = await M.OrganizationModel.collection.insertOne({ name: 'Dubai', slug: 'dubai' })
  const mentor = await M.UserModel.collection.insertOne({ name: 'Tony', email: 'tony@zoho.local', role: 'instructor', isActive: true })
  const now = Date.now()
  const mk = (title: string, minsAgo: number, extra: Record<string, unknown> = {}) => M.MentorMeetingModel.collection.insertOne({
    mentorId: mentor.insertedId, organizationId: org.insertedId, title, kind: 'student', scheduledStart: new Date(now - minsAgo * 60_000), durationMins: 30,
    meetingUrl: 'https://meet.google.com/abc-defg-hij', isOnline: true, attendees: [{ name: 'S' }], bookedByEmail: 'cs@x.local', cancelledAt: null,
    createdAt: new Date(), updatedAt: new Date(), ...extra,
  })
  await mk('ended', 120)
  await mk('kept room', 90, { meetSpace: { name: 'spaces/k', host: 'host@ws.local' } })
  await mk('still on', 10)
  await mk('cancelled', 120, { cancelledAt: new Date() })
  await mk('in person', 120, { isOnline: false, meetingUrl: '' })
  await mk('zoom', 120, { meetingUrl: 'https://zoom.us/j/1' })
  await mk('has one', 120, { recordingUrl: 'https://drive.google.com/old' })
  await mk('too old', 60 * 72)

  const asked: string[] = []
  const r1 = await R.findMeetingRecordings({
    from: new Date(now - 48 * 3_600_000), to: new Date(now),
    fetch: async (s) => { asked.push(s.meetSpace?.name ?? s.googleMeetCode ?? '?'); return s.meetSpace ? 'https://drive.google.com/file/d/k/view' : null },
  })
  check('C. only the 2 ended online Meet meetings with none yet are looked at', r1.looked === 2 && asked.length === 2, JSON.stringify({ r1, asked }))
  const saved = await M.MentorMeetingModel.findOne({ title: 'kept room' }).lean()
  const notYet = await M.MentorMeetingModel.findOne({ title: 'ended' }).lean()
  check('C. the found one saved; the other still empty', r1.found === 1 && saved?.recordingUrl === 'https://drive.google.com/file/d/k/view' && !notYet?.recordingUrl, JSON.stringify({ r1, saved: saved?.recordingUrl }))
  const r2 = await R.findMeetingRecordings({ from: new Date(now - 48 * 3_600_000), to: new Date(now), fetch: async () => null })
  check('C. a second run looks only at the one still without', r2.looked === 1 && r2.found === 0, JSON.stringify(r2))
  const old = await M.MentorMeetingModel.findOne({ title: 'has one' }).lean()
  check('C. a recording already there is never replaced', old?.recordingUrl === 'https://drive.google.com/old')

  const { meetingsForPortal } = await import('@/services/meetingOutcome.service.ts')
  await M.MentorMeetingModel.updateOne({ title: 'kept room' }, { $set: { askOutcome: true } })
  const feed = await meetingsForPortal({ from: new Date(now - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }), to: new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }) })
  const row = feed.meetings.find((m: any) => m.title === 'kept room') as any
  check('D. CS Portal feed carries the recording', row?.recordingUrl === 'https://drive.google.com/file/d/k/view', JSON.stringify(row ?? feed).slice(0, 200))
} catch (err) {
  fail++; console.log('  FAIL  threw', err)
} finally {
  await mongoose.connection.db!.dropDatabase()
  await mongoose.disconnect()
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
