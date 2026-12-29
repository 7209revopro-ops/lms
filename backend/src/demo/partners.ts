import { Types } from 'mongoose'
import { EnrollmentModel, LiveClassModel, MentorMeetingModel, OrderModel, OrganizationModel, UserModel } from '@/models/schema.ts'

/*
 * What the other Delta systems would say to the demo (demo/child.ts answers with this instead of calling out): the
 * HRMS about My Wallet and the pods, Root about the mentors' KPIs, the CS Portal about meetings and commission. All of
 * it is worked out from the demo's own made-up records, so these pages agree with the rest of the app.
 */
const DAY = 86_400_000, TZ = 4 * 3_600_000, USD = 3.67
export const PODS = ['Pod 4', 'Pod 6', 'Pod 7', 'Pod 8', 'Pod 9'].map((name, i) => ({ id: `pod-${i + 1}`, name, capacity: 2, location: 'Dubai office' }))
export const ROOMS = ['Class Room 1', 'Class Room 2', 'Ball Room 1'].map((name, i) => ({ id: `room-${i + 1}`, name, capacity: 24, location: 'Dubai office' }))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
const dayOf = (d: Date) => new Date(d.getTime() + TZ).toISOString().slice(0, 10)
/** The same number for the same words, from 0 up to n. */
const pickNumber = (words: string, n: number) => { let h = 7; for (const c of words) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % n }
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0)
const round2 = (n: number) => Math.round(n * 100) / 100

const ok = (data: unknown) => Response.json({ success: true, data })
const no = (status: number, message: string) => Response.json({ success: false, message, error: { code: 'DEMO', message } }, { status })

export async function partners(url: URL, init?: RequestInit): Promise<Response> {
  const path = url.pathname.replace(/^\/api\/v1/, ''), q = url.searchParams, method = (init?.method ?? 'GET').toUpperCase()
  let body: Row = {}
  try { body = JSON.parse(String(init?.body ?? '{}')) as Row } catch { /* none sent */ }
  if (path === '/integrations/wallet') return ok(await wallet(q.get('email') ?? '', q.get('month') ?? dayOf(new Date()).slice(0, 7)))
  if (path === '/integrations/meetings/pods') { const want = (q.get('names') ?? '').split(','); return ok([...PODS, ...ROOMS].filter(p => want.includes(p.name))) }
  if (path === '/integrations/meetings/pod-bookings') return ok(await bookings(new Date(q.get('from')!), new Date(q.get('to')!), (q.get('rooms') ?? '').split(',')))
  if (path.startsWith('/integrations/meetings/class-pods')) return method === 'PUT' ? ok(await hold(path.split('/').pop()!, body)) : ok([])
  if (path === '/integrations/directory/work-modes') return ok((body['people'] as Row[]).map(p => ({ email: p['email'], matchedBy: 'email', hrmsEmail: p['email'], hrmsName: p['name'] ?? null, workMode: 'office', location: 'dubai', status: 'active', designation: 'Mentor' })))
  if (path === '/service/mentor-kpis/scores') return ok(await scores(q.get('month')!, (q.get('emails') ?? '').split(',')))
  if (path === '/service/mentor-kpis/mentor') return ok(await mentorMonth(q.get('month')!, q.get('email') ?? ''))
  if (path === '/service/mentor-kpis/corrections') return ok({ status: 'pending' })
  if (path === '/integrations/lms/mentor-meetings') return csPortal(String(body['email'] ?? ''), String(body['action'] ?? ''), (body['body'] ?? {}) as Row)
  if (path === '/integrations/lms/student-cs') {
    const s = await UserModel.findOne({ email: body['email'] }).select('tetraCs').lean(), t = s?.tetraCs
    return ok({ found: !!t?.name, cs: t?.name ?? '', team: t?.team ?? '', code: t?.code ?? '', open: !!t?.open, onboarded: !!t?.onboarded })
  }
  return no(404, 'The demo reaches no other system')
}

// ─── The HRMS ─────────────────────────────────────────────────────────────────

async function wallet(email: string, month: string) {
  const u = await UserModel.findOne({ email }).select('name role').lean(), today = dayOf(new Date()), [y, m] = month.split('-').map(Number) as [number, number]
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate(), monthly = 9000, perDay = round2(monthly / length), current = month === today.slice(0, 7)
  const days = Array.from({ length }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`, weekday = new Date(`${date}T00:00:00Z`).getUTCDay(), n = pickNumber(email + date, 20), later = date > today
    const kind = later ? 'upcoming' : weekday === 0 ? 'rest_day' : n === 3 ? 'late' : n === 7 ? 'paid_leave' : n === 11 ? 'wfh' : 'on_time'
    const off = kind === 'late' ? round2(perDay / 8) : 0, came = ['on_time', 'late', 'wfh'].includes(kind)
    return {
      date, kind, label: { upcoming: 'Still to come', rest_day: 'Weekly rest', late: 'Late', paid_leave: 'Paid leave', wfh: 'Worked from home', on_time: 'On time' }[kind], checkIn: came ? (kind === 'late' ? '10:25' : '09:55') : null, checkOut: came && date !== today ? '19:05' : null,
      lateMinutes: kind === 'late' ? 25 : 0, workedMinutes: came && date !== today ? 540 : 0, credit: later ? 0 : perDay, counted: !later, deductions: off ? [{ kind: 'late', days: 0.125, amount: off, reason: '25 minutes late' }] : [], note: null,
    }
  })
  const commission = 650, deducted = round2(sum(days, d => sum(d.deductions, x => x.amount))), credited = round2(sum(days, d => d.credit) + commission), net = round2(credited - deducted), paid = current ? 0 : net
  return {
    employee: { _id: 'demo', name: u?.name ?? 'Demo', employeeCode: 'D-001', designation: u?.role === 'instructor' ? 'Mentor' : 'Administrator' }, month, currency: 'AED', status: current ? 'in_progress' : 'paid', today, firstMonth: dayOf(new Date(Date.now() - 180 * DAY)).slice(0, 7), complete: !current,
    salary: { monthly, perDay, monthTotal: monthly, structureName: 'Monthly', employedShare: 1, daysInMonth: length }, muted: null, payslip: current ? null : { status: 'paid', netPay: net, issuedAt: `${month}-${length}`, paidAt: `${month}-${length}` }, days, reconcile: [], items: [],
    commission: [{ source: 'cs', name: 'Meetings that led to a course', detail: null, currency: 'AED', amount: commission, state: current ? 'earned' : 'paid', waiting: 0, note: null, inBalance: true }],
    payments: current ? [] : [{ date: `${month}-${length}`, source: 'payroll', label: 'Salary', method: 'Bank transfer', account: 'Demo account', reference: `DEMO-${month}`, amount: net, reversed: false, note: null }],
    totals: { credited, deducted, net, paid, balance: round2(net - paid), financePayable: null }, finance: { connected: true, error: null, crmError: null, runNumbers: [], onHold: null },
  }
}

/** Who has the pods and rooms: the classes that hold one, and a staff meeting every weekday. */
async function bookings(from: Date, to: Date, rooms: string[]) {
  const held = await LiveClassModel.find({ 'pod.state': 'booked', status: { $ne: 'cancelled' }, scheduledStart: { $gte: new Date(from.getTime() - DAY), $lt: new Date(to.getTime() + DAY) } }).select('title pod instructorId').populate('instructorId', 'name').lean() as Row[]
  const out = held.map(c => { const [start, end] = String(c['pod'].for).split('|'); return { id: c['pod'].bookingId, roomId: c['pod'].roomId, roomName: c['pod'].roomName, start: start!, end: end!, title: `Class: ${c['title']}`, holder: c['instructorId']?.name ?? '', classRef: String(c['_id']) as string | null } })
  for (let t = from.getTime(); t < to.getTime(); t += DAY) {
    const day = dayOf(new Date(t)), start = new Date(`${day}T10:00:00Z`)
    if (start.getUTCDay() !== 0) out.push({ id: `staff-${day}`, roomId: 'room-2', roomName: 'Class Room 2', start: start.toISOString(), end: new Date(start.getTime() + 3_600_000).toISOString(), title: 'Team catch-up', holder: 'Front desk', classRef: null })
  }
  return out.filter(b => rooms.includes(b.roomId) && new Date(b.start) < to && new Date(b.end) > from)
}
async function hold(classId: string, ask: Row) {
  const start = new Date(ask['start']), end = new Date(ask['end']), rooms = ask['rooms'] as string[], busy = (await bookings(start, end, rooms)).filter(b => b.classRef !== classId)
  const free = rooms.find(id => !busy.some(b => b.roomId === id)), room = [...PODS, ...ROOMS].find(p => p.id === free)
  if (!room) return { ok: false, reason: 'no_room', message: 'Every room is booked then' }
  return { ok: true, changed: true, booking: { id: `b-${classId}`, roomId: room.id, roomName: room.name, start: ask['start'], end: ask['end'], title: ask['title'], holder: ask['label'], classRef: classId } }
}

// ─── Root: the mentors' KPIs ──────────────────────────────────────────────────

const PLAN = [
  { key: 'teaching', name: 'Teaching', weight: 60, sub: 'Classes', kpis: [['attendance', 'Students who came', '%', 85], ['rating', 'Average rating', '', 4.5], ['on_time', 'Classes started on time', '%', 95]] },
  { key: 'students', name: 'Students', weight: 40, sub: 'Care', kpis: [['homework', 'Homework graded in two days', '%', 90], ['meetings', 'Student meetings held', '', 8]] },
] as const
const kpis = (email: string, month: string) => PLAN.map(c => {
  const rows = c.kpis.map(([metric, name, unit, target]) => {
    const part = 0.78 + pickNumber(`${email}${month}${metric}`, 30) / 100, value = unit === '%' ? Math.min(100, Math.round(target * part)) : round2(Math.min(metric === 'rating' ? 5 : 99, target * part))
    return { metric, name, unit, direction: 'up', mode: 'scored', share: Math.round(100 / c.kpis.length), value, target, targetFrom: 'role', effectiveTarget: target, score: Math.min(100, Math.round(value / target * 100)), status: 'scored', note: '', corrected: null }
  })
  const score = Math.round(sum(rows, x => x.score) / rows.length)
  return { key: c.key, name: c.name, weight: c.weight, score, subs: [{ key: `${c.key}-all`, name: c.sub, score, kpis: rows }] }
})
const total = (cs: Array<{ weight: number; score: number }>) => Math.round(sum(cs, c => c.weight * c.score) / 100)
const names = async (emails: string[]) => (await UserModel.find({ email: { $in: emails } }).select('name email role').sort({ name: 1 }).lean()) as Row[]

async function scores(month: string, emails: string[]) {
  return {
    month, observationUntil: null, snapshot: null, categories: PLAN.map(c => ({ key: c.key, name: c.name, share: c.weight })),
    mentors: (await names(emails)).map(u => { const cs = kpis(u['email'], month); return { email: u['email'], name: u['name'], roleLabel: 'Mentor', score: total(cs), coverage: 100, categories: cs.map(({ key, score }) => ({ key, score })) } }),
  }
}
async function mentorMonth(month: string, email: string) {
  const [u] = await names([email]), categories = kpis(email, month), today = dayOf(new Date()), current = month === today.slice(0, 7), [y, m] = month.split('-').map(Number) as [number, number]
  const before = (n: number) => new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7)
  return { month, elapsed: current ? Math.round(Number(today.slice(8)) / new Date(Date.UTC(y, m, 0)).getUTCDate() * 100) : 100, observationUntil: null, snapshot: null, statusLabels: {}, mentor: { email, name: u?.['name'] ?? email, roleLabel: 'Mentor', score: total(categories), coverage: 100, categories }, trend: [3, 2, 1, 0].map(n => ({ month: before(n), score: total(kpis(email, before(n))) })), corrections: [] }
}

// ─── The CS Portal: meetings and commission ───────────────────────────────────

const TEAMS = [{ id: 't-dubai', name: 'Dubai mentors', location: 'dubai' }, { id: 't-bangalore', name: 'Bangalore mentors', location: 'bangalore' }]
/** Requests made here since the demo started. */
const asked: Row[] = []

interface Credit { id: string; at: Date; usd: number; base: number; pct: number; type: 'BONUS' | 'DEPOSIT'; pool: string; person: Row; student: Row; course: string; ref: string; meeting: Row | null; order: Row }
/** Two in five paid courses earned the student's mentor a share, and one in three of those a pool share as well. */
async function credits(): Promise<Credit[]> {
  const orders = await OrderModel.find({ status: 'paid' }).populate('userId', 'name email tetraCs').populate({ path: 'courseId', select: 'title instructorId', populate: { path: 'instructorId', select: 'name email organizationId' } }).sort({ createdAt: -1 }).lean() as Row[]
  const met = await MentorMeetingModel.find({ kind: 'student', cancelledAt: null }).select('attendees scheduledStart outcome').sort({ scheduledStart: -1 }).lean() as Row[]
  return orders.flatMap((o, i) => {
    const person = o['courseId']?.instructorId as Row | undefined, student = o['userId'] as Row | undefined
    if (!person || !student || pickNumber(String(o['_id']), 5) > 1 + (i < 6 ? 5 : 0)) return []
    const base = round2(o['amount'] / 100 / (o['currency'] === 'INR' ? 83 : USD)), type = i % 4 === 3 ? 'DEPOSIT' as const : 'BONUS' as const
    const one = { at: o['createdAt'] as Date, base, type, person, student, course: o['courseId'].title, ref: `PAY-${String(o['_id']).slice(-6).toUpperCase()}`, meeting: met.find(x => x['attendees'][0]?.email === student['email']) ?? null, order: o }
    return [{ ...one, id: String(o['_id']), pct: 4, usd: round2(base * 0.04), pool: '' }, ...(i % 3 ? [] : [{ ...one, id: `${o['_id']}-p`, pct: 1, usd: round2(base * 0.01), pool: 'Senior' }])]
  })
}
const studentOf = (s: Row | null | undefined) => ({ id: String(s?.['_id'] ?? ''), name: s?.['name'] ?? '', code: s?.['tetraCs']?.code ?? '', cs_name: s?.['tetraCs']?.name ?? '' })

async function requests(): Promise<Row[]> {
  const students = await UserModel.find({ role: 'student', enrollmentStatus: 'approved' }).sort({ _id: 1 }).limit(24).select('name email tetraCs organizationId').lean() as Row[], mentors = await UserModel.find({ role: 'instructor', isActive: true }).sort({ _id: 1 }).select('name email organizationId').lean() as Row[]
  const states = [['pending', 'needs_review'], ['pending', 'needs_review'], ['approved', 'scheduled'], ['approved', 'held'], ['rejected', 'rejected'], ['approved', 'follow_up'], ['approved', 'converted']] as const
  return [...asked, ...students.map((s, i) => {
    const [status, view] = states[i % states.length]!, from = new Date(Date.now() - (i * 9 + 3) * 3_600_000), team = mentors.filter(m => String(m['organizationId']) === String(s['organizationId'])), m = team[i % team.length] ?? mentors[0]!, soon = new Date(Date.now() + (view === 'scheduled' ? 2 : -1) * DAY)
    return request({ id: `r-${s['_id']}`, number: `MR-${100 + i}`, status, view, student: s, mentor: m, category: ['overview', 'overall_assessment', 'other'][i % 3]!, mode: i % 4 ? 'online' : 'offline', from, start: status === 'approved' ? soon : null, reason: status === 'rejected' ? 'They met last week' : '' })
  })]
}
const request = (x: { id: string; number: string; status: string; view: string; student: Row; mentor: Row; category: string; course?: string; mins?: number; mode: string; location?: string; notes?: string; from: Date; start: Date | null; reason: string }) => ({
  id: x.id, number: x.number, status: x.status, view: x.view, blocked: null, escalated: null, override_reason: '', override_by_name: '', student: studentOf(x.student), mentor: { id: String(x.mentor['_id']), name: x.mentor['name'], email: x.mentor['email'] },
  category: x.category, course: x.course ?? '', duration_mins: x.mins ?? 30, in_person: x.mode === 'offline', location: x.location ?? '', notes: x.notes ?? '', mode: x.mode, requested_at: x.from.toISOString(), scheduled_start: x.start?.toISOString() ?? null, decided_at: x.status === 'pending' ? null : x.from.toISOString(), decided_by_name: x.status === 'pending' ? '' : x.student['tetraCs']?.name ?? '', reason: x.reason, title: `Meeting with ${x.student['name']}`,
})

async function csPortal(email: string, action: string, b: Row): Promise<Response> {
  const me = await UserModel.findOne({ email }).select('name role').lean(), all = me?.role !== 'instructor', id = String(b['id'] ?? '')
  const within = (d: Date) => (!b['from'] || dayOf(d) >= b['from']) && (!b['to'] || dayOf(d) <= b['to'])
  const mine = <T extends { mentor: { email: string } }>(xs: T[]) => (all ? xs : xs.filter(x => x.mentor.email === email))
  if (action === 'me') return ok(all
    ? { mentor: false, viewer: true, requests: 'to_decide', name: me?.name, meetings_done: ['meetings', 'commission'], commission_report: true }
    : { mentor: true, role: 'chief_mentor', requests: 'mine', name: me?.name, asks: false, meetings_done: ['meetings', 'commission'], commission_report: true, staff_meeting: { may: true, team: null } })
  if (action === 'listMeetingRequests') { const rows = mine(await requests() as Array<Row & { mentor: { email: string } }>), counts: Record<string, number> = { all: rows.length }; for (const r of rows as Row[]) counts[r['view']] = (counts[r['view']] ?? 0) + 1; return ok({ requests: rows, counts }) }
  if (action === 'getMeetingRequestReview') { const r = (await requests()).find(x => x['id'] === id); return r ? ok({ request: r, eligibility: { blocked: false, lms_checked: true, allowed_from: null, message: 'No other mentor meeting in the last seven days', last: null, upcoming: [] } }) : no(404, 'No such request') }
  if (action === 'cancelMeetingRequest') { const r = asked.find(x => x['id'] === id); if (!r) return no(400, 'Only a request made in this demo can be taken back'); r['status'] = r['view'] = 'cancelled'; return ok({ ok: true }) }
  if (action === 'searchMeetingStudents') { const rx = new RegExp(String(b['q'] ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); return ok({ students: (await UserModel.find({ role: 'student', enrollmentStatus: 'approved', $or: [{ name: rx }, { email: rx }, { 'tetraCs.code': rx }] }).limit(20).lean() as Row[]).map(s => ({ ...studentOf(s), email: s['email'] })) }) }
  if (action === 'createMeetingRequest') {
    const [s, m] = Types.ObjectId.isValid(String(b['studentId'])) ? await Promise.all([UserModel.findById(b['studentId']).lean(), UserModel.findOne({ email }).lean()]) : [null, null]
    if (!s || !m) return no(400, 'Pick a student')
    const r = request({ id: `a-${asked.length + 1}`, number: `MR-${200 + asked.length}`, status: 'pending', view: 'needs_review', student: s, mentor: m, category: String(b['category'] ?? 'other'), course: String(b['course'] ?? ''), mins: Number(b['durationMins']) || 30, mode: String(b['mode'] ?? 'online'), location: String(b['location'] ?? ''), notes: String(b['notes'] ?? ''), from: new Date(), start: null, reason: '' })
    asked.unshift(r)
    return ok({ ok: true, request: r })
  }
  if (action === 'getStudentMeetingHistory') {
    const s = Types.ObjectId.isValid(String(b['studentId'])) ? await UserModel.findById(b['studentId']).select('email').lean() : null
    const met = s ? await MentorMeetingModel.find({ 'attendees.email': s.email }).populate('mentorId', 'name').sort({ scheduledStart: -1 }).limit(20).lean() as Row[] : []
    return ok({ meetings: met.map(x => ({ kind: 'held', at: x['scheduledStart'], mentor: x['mentorId']?.name ?? '', category: x['category'], course: x['course'], outcome: x['outcome']?.stage, remark: x['outcome']?.remark })) })
  }
  if (action === 'getMeetingsDone') {
    const met = await MentorMeetingModel.find({ kind: { $in: ['student', 'client'] } }).populate('mentorId', 'name email').sort({ scheduledStart: -1 }).lean() as Row[], now = Date.now(), byEmail = new Map((await UserModel.find({ role: 'student' }).select('name email tetraCs').lean() as Row[]).map(s => [s['email'], s])), paid = await EnrollmentModel.find({ 'feeSummary.invoiceId': { $exists: true } }).select('userId feeSummary enrolledAt').populate('courseId', 'title').lean() as Row[]
    const rows = mine(met.filter(x => within(x['scheduledStart'])).map(x => {
      const s = byEmail.get(x['attendees'][0]?.email), status = x['cancelledAt'] ? 'cancelled' : x['scheduledStart'].getTime() + x['durationMins'] * 60_000 < now ? (x['outcome'] ? 'done' : 'waiting') : 'upcoming', p = status === 'done' && x['outcome']?.stage === 'interested' && s ? paid.find(e => String(e['userId']) === String(s['_id'])) : null
      return { id: String(x['_id']), meeting_id: String(x['_id']), starts_at: x['scheduledStart'].toISOString(), title: x['title'], category: x['category'], status, stage: x['outcome']?.stage ?? '', summary: x['outcome']?.remark ?? '', mentor: { name: x['mentorId']?.name ?? '', email: x['mentorId']?.email ?? '' }, attendee: x['attendees'][0]?.name ?? '', converted: !!p, student: s ? { ...studentOf(s), cs: s['tetraCs']?.name ?? '', team: s['tetraCs']?.team ?? '' } : null,
        payment: p ? { id: p['feeSummary'].invoiceId, aed: round2(p['feeSummary'].paidMinor / 100 * (p['feeSummary'].currency === 'INR' ? USD / 83 : 1)), product: p['courseId']?.title ?? '', date: p['enrolledAt'].toISOString(), status: 'approved', linked: true } : null, cs_status: null, cancel_reason: x['cancelReason'] ?? '' }
    }))
    const want = String(b['status'] ?? 'all'), fits = (x: { status: string; converted: boolean }) => want === 'all' || (want === 'held' ? ['done', 'waiting'].includes(x.status) : want === 'converted' ? x.converted : x.status === want)
    return ok({ rows: rows.filter(x => fits(x) && (!b['mentor'] || b['mentor'] === 'all' || x.mentor.email === b['mentor'])), mentors: [...new Map(rows.map(x => [x.mentor.email, x.mentor])).values()] })
  }
  if (action === 'getMeetingCommissions') {
    const rows = (await credits()).filter(c => !c.pool && within(c.at) && (all || c.person['email'] === email)).map(c => ({ id: c.id, txn_id: c.ref, requested_at: c.at.toISOString(), course: c.course, paid_aed: round2(c.base * USD), payment_status: 'APPROVED', student: studentOf(c.student), mentor: { id: String(c.person['_id']), name: c.person['name'] }, pct: c.pct, commission_aed: round2(c.usd * USD), status: Date.now() - c.at.getTime() > 35 * DAY ? 'paid' : Date.now() - c.at.getTime() > 14 * DAY ? 'released' : 'accrued', meeting: c.meeting ? { id: String(c.meeting['_id']), starts_at: c.meeting['scheduledStart'].toISOString(), stage: c.meeting['outcome']?.stage ?? '', how: 'linked' } : null }))
    const shown = rows.filter(x => !b['mentor'] || b['mentor'] === 'all' || x.mentor.id === b['mentor']), by: Record<string, number> = {}
    for (const x of shown) by[x.status] = round2((by[x.status] ?? 0) + x.commission_aed)
    return ok({ rows: shown, totals: { count: shown.length, aed: round2(sum(shown, x => x.commission_aed)), by_status: by }, mentors: [...new Map(rows.map(x => [x.mentor.id, x.mentor])).values()], sees: all ? 'everyone' : 'own' })
  }
  if (action === 'getReportFilters' || action === 'getCommissionReport') return ok(await report(action, b, all ? null : email))
  return no(404, 'The demo has no such page')
}

async function report(action: string, b: Row, only: string | null) {
  const dubai = String((await OrganizationModel.findOne({ slug: 'dubai' }).select('_id').lean())?._id ?? '')
  const teamOf = (p: Row) => TEAMS[String(p['organizationId']) === dubai ? 0 : 1]!, scope = only ? 'own' : 'all', mine = (await credits()).filter(c => !only || c.person['email'] === only)
  if (action === 'getReportFilters') return { scope, locked_location: null, teams: TEAMS, people: [...new Map(mine.map(c => [String(c.person['_id']), { id: String(c.person['_id']), name: c.person['name'], team_id: teamOf(c.person).id }])).values()] }
  const today = dayOf(new Date()), month = today.slice(0, 7), period = String(b['period'] ?? 'month'), q = Math.floor((Number(month.slice(5)) - 1) / 3) * 3 + 1
  const since = period === 'month' ? `${month}-01` : period === 'quarter' ? `${month.slice(0, 4)}-${String(q).padStart(2, '0')}-01` : period === 'year' ? `${month.slice(0, 4)}-01-01` : period === 'custom' ? String(b['from']) : null, until = period === 'custom' ? String(b['to']) : null
  const any = (v: unknown, x: string) => !v || v === 'all' || v === x
  const rows = mine.filter(c => (!since || dayOf(c.at) >= since) && (!until || dayOf(c.at) <= until) && any(b['location'], teamOf(c.person).location) && any(b['team'], teamOf(c.person).id) && any(b['cs'], String(c.person['_id'])))
  const part = (xs: Credit[]) => ({ count: xs.length, usd: round2(sum(xs, c => c.usd)) }), IN: Record<string, (c: Credit) => boolean> = { count: () => true, own: c => !c.pool, pool: c => !!c.pool, bonus: c => c.type === 'BONUS', deposit: c => c.type === 'DEPOSIT' }
  const pick = b['details'] as { bucket: string; view: string; key: string } | undefined
  if (pick) return { details: rows.filter(c => (IN[pick.bucket] ?? IN['count']!)(c) && (pick.view === 'person' ? String(c.person['_id']) === pick.key : pick.view === 'team' ? teamOf(c.person).id === pick.key : pick.view === 'month' ? dayOf(c.at).slice(0, 7) === pick.key : true)).map(c => ({ id: c.id, student_id: String(c.student['_id']), student_name: c.student['name'], student_code: c.student['tetraCs']?.code ?? '', at: c.at.toISOString(), usd: c.usd, base_usd: c.base, pct: c.pct, position: 'Mentor', level: 1, pool: c.pool, course: c.course, ref: c.ref, type: c.type, initiator: c.person['name'], plan: '', status: 'released', raised_by: c.person['name'], team: teamOf(c.person).name })) }
  const sums = (xs: Credit[]) => { const of = (k: string) => part(xs.filter(IN[k]!)); return { ...part(xs), own: of('own').count, own_usd: of('own').usd, pool: of('pool').count, pool_usd: of('pool').usd, bonus: of('bonus').count, bonus_usd: of('bonus').usd, deposit: of('deposit').count, deposit_usd: of('deposit').usd, students: new Set(xs.map(c => String(c.student['_id']))).size } }
  const group = (key: (c: Credit) => string, named: (c: Credit) => Row) => { const m = new Map<string, Credit[]>(); for (const c of rows) m.set(key(c), [...(m.get(key(c)) ?? []), c]); return [...m.values()].map(xs => ({ ...named(xs[0]!), ...sums(xs) })).sort((a, z) => z.usd - a.usd) }
  return { period, since, until, scope, locked_location: null, total: sums(rows), people: group(c => String(c.person['_id']), c => ({ id: String(c.person['_id']), name: c.person['name'], team_id: teamOf(c.person).id, team: teamOf(c.person).name, location: teamOf(c.person).location })), teams: group(c => teamOf(c.person).id, c => ({ team_id: teamOf(c.person).id, team: teamOf(c.person).name, location: teamOf(c.person).location })), months: group(c => dayOf(c.at).slice(0, 7), c => ({ month: dayOf(c.at).slice(0, 7) })) }
}
