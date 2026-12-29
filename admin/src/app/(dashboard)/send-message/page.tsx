'use client'

/* ─────────────────────────────────────────────────────────────
   Send message — a WhatsApp template and/or an email to a course's students
   (?courseId=) or a live session's booked students (?liveClassId=).
   Preview first (who, how many, the message as the first student sees it),
   then confirm with the count. Admin / super admin; below super admin only
   their own academy's students (the server decides).
───────────────────────────────────────────────────────────── */
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Eye, Paperclip, Send, X } from 'lucide-react'
import { api } from '@/lib/axios'
import { isProgramCourse, useCourses } from '@/lib/api/courses'
import { useCourseOutline } from '@/lib/api/outline'
import { useOrganizations } from '@/lib/api/organizations'
import { useCurrentUser } from '@/lib/api/user'
import { useSendableTemplates, previewBroadcast, useSendBroadcast, uploadMessageAttachment, ATTACHMENT_ACCEPT, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_TOTAL_BYTES,
  type BroadcastInput, type BroadcastPreview, type MessageAttachment } from '@/lib/api/broadcast'
import Spinner from '@/components/ui/Spinner'
import { useQueryState } from '@/lib/useQueryState'
import { KButton, KEmpty, KField, KIconButton, KInput, KNotice, KPageHeader, KSelect, ask } from '@/components/kit'

const TOKENS_COURSE = ['{name}', '{course}']
const TOKENS_SESSION = ['{name}', '{course}', '{class}', '{day}', '{time}', '{when}', '{mentor}']

const CARD = 'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-[14px] border border-k-line bg-k-card p-4 sm:p-5'
const AREA = 'w-full rounded-[10px] border border-k-line bg-k-card px-3 py-2.5 text-sm text-k-ink placeholder:text-k-mute'

const sizeOf = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
const errorOf = (e: unknown) => (e as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Something went wrong.'

function SendMessage() {
  const sp = useSearchParams()
  const liveClassId = sp.get('liveClassId') ?? ''
  /* The chosen course stays in ?courseId (it already arrives there) so a reload keeps it. */
  const [courseId, setCourseId] = useQueryState('courseId', '', { history: 'replace' })
  const audience = liveClassId ? 'session' : 'course'

  const { data: me } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  const { data: orgs = [] } = useOrganizations(isSuper)
  const { data: coursesData } = useCourses({ per_page: 200 })
  const courses = coursesData?.docs ?? []
  const { data: live } = useQuery({
    queryKey: ['admin', 'live-class', liveClassId],
    enabled: !!liveClassId,
    queryFn: async () => (await api.get<{ success: true; data: { id: string; title: string; scheduledStart: string; courseId: any } }>(`/admin/live-classes/${liveClassId}`)).data.data,
  })
  const { data: outline } = useCourseOutline(audience === 'course' ? courseId : '')
  const { data: templates = [] } = useSendableTemplates(audience)

  const [orgId, setOrgId] = useState('')
  const [sectionId, setSectionId] = useState('')
  const [useWa, setUseWa] = useState(true)
  const [useEmail, setUseEmail] = useState(false)
  const [template, setTemplate] = useState('')
  const [values, setValues] = useState<string[]>([])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  /* Attachments (2026-12-07): uploaded as they are picked, sent with every student's email. */
  const [files, setFiles] = useState<MessageAttachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const totalBytes = files.reduce((n, f) => n + f.size, 0)
  const addFiles = async (picked: FileList | null) => {
    setFileError(null)
    const list = Array.from(picked ?? [])
    if (!list.length) return
    if (files.length + list.length > MAX_ATTACHMENTS) { setFileError(`Attach ${MAX_ATTACHMENTS} files at most.`); return }
    if (list.some(f => f.size > MAX_ATTACHMENT_BYTES)) { setFileError('Each file can be 10 MB at most.'); return }
    if (totalBytes + list.reduce((n, f) => n + f.size, 0) > MAX_ATTACHMENTS_TOTAL_BYTES) { setFileError('The attachments can be 15 MB together at most.'); return }
    setUploading(true)
    try {
      for (const f of list) { const up = await uploadMessageAttachment(f); setFiles(cur => [...cur, up]) }
    } catch (e) { setFileError(errorOf(e)) } finally { setUploading(false) }
  }
  const [preview, setPreview] = useState<BroadcastPreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ whatsapp: number; email: number } | null>(null)
  const send = useSendBroadcast()

  const tpl = templates.find(t => t.name === template)
  /* Pick the first template, and reset its values when it changes. */
  useEffect(() => { if (!template && templates[0]) setTemplate(templates[0].name) }, [templates, template])
  useEffect(() => { if (tpl) setValues(tpl.defaults) }, [tpl?.name])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!subject) setSubject(audience === 'session' ? 'About your class {class}' : 'An update about {course}')
    if (!body) setBody('Hi {name},\n\n')
  }, [audience])  // eslint-disable-line react-hooks/exhaustive-deps

  const input: BroadcastInput = useMemo(() => ({
    audience,
    ...(audience === 'session' ? { liveClassId } : { courseId }),
    ...(audience === 'course' && orgId ? { organizationId: orgId } : {}),
    ...(audience === 'course' && sectionId ? { sectionId } : {}),
    ...(useWa && template ? { whatsapp: { template, values } } : {}),
    ...(useEmail ? { email: { subject, body, ...(files.length ? { attachments: files } : {}) } } : {}),
  }), [audience, liveClassId, courseId, orgId, sectionId, useWa, template, values, useEmail, subject, body, files])
  /* Any change invalidates the preview: what was confirmed is what is sent. */
  useEffect(() => { setPreview(null) }, [input])

  const runPreview = async () => {
    setError(null); setPreviewing(true)
    try { setPreview(await previewBroadcast(input)) } catch (e) { setError(errorOf(e)) } finally { setPreviewing(false) }
  }
  const runSend = async () => {
    if (!await ask(`Send to ${students(preview?.total ?? 0)} now? This cannot be recalled.`, 'Yes, send', 'Cancel')) return
    setError(null)
    try { const r = await send.mutateAsync(input); setDone({ whatsapp: r.whatsapp, email: r.email }) } catch (e) { setError(errorOf(e)) }
  }

  const tokens = audience === 'session' ? TOKENS_SESSION : TOKENS_COURSE
  const target = audience === 'session'
    ? (live ? `${live.title}, ${new Date(live.scheduledStart).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Loading…')
    : null
  const willReach = preview ? Math.max(preview.whatsapp?.willSend ?? 0, preview.email?.willSend ?? 0) : 0

  if (done) {
    return (
      <div className="mx-auto w-full max-w-xl rounded-[14px] border border-k-line bg-k-card">
        <KEmpty icon={<CheckCircle2 size={32} className="text-k-green" />} title="Sending"
          body={`${done.whatsapp ? `${done.whatsapp} WhatsApp` : ''}${done.whatsapp && done.email ? ' and ' : ''}${done.email ? `${done.email} email` : ''} message(s) are going out now. Follow them on WhatsApp logs and Email logs.`}
          action={<KButton tone="main" onClick={() => { setDone(null); setPreview(null); setFiles([]) }}>Send another</KButton>} />
      </div>
    )
  }

  const channel = (name: string, on: boolean, set: (v: boolean) => void) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base font-bold"><input type="checkbox" className="h-5 w-5" checked={on} onChange={e => set(e.target.checked)} />{name}</label>
  )

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Send message" note={`${audience === 'session' ? 'To the students booked on this live session.' : "To a course's active students."} WhatsApp uses an approved template; email is your own text.`} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 content-start gap-4">
          <section className={CARD}>
            <h2 className="text-base font-bold">Who</h2>
            {audience === 'session' ? (
              <p>Booked students of <b>{target}</b></p>
            ) : (
              <>
                <KField label="Course">
                  <KSelect value={courseId} onChange={e => { setCourseId(e.target.value); setSectionId('') }}>
                    <option value="">Select a course</option>
                    {courses.filter(c => !isProgramCourse(c.title)).map(c => <option key={c.id} value={c.id}>{c.title}{(c as any).sharedAcademies ? ', both academies' : ''}</option>)}
                    {/* A programme's students are written to from here only, so programmes stay, under their own heading. */}
                    {courses.some(c => isProgramCourse(c.title)) && (
                      <optgroup label="Programs">
                        {courses.filter(c => isProgramCourse(c.title)).map(c => <option key={c.id} value={c.id}>{c.title.replace(/^Program: /, '')}</option>)}
                      </optgroup>
                    )}
                  </KSelect>
                </KField>
                <div className="grid gap-4 sm:grid-cols-2">
                  {isSuper && (
                    <KField label="Academy">
                      <KSelect value={orgId} onChange={e => setOrgId(e.target.value)}>
                        <option value="">Every academy</option>
                        {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </KSelect>
                    </KField>
                  )}
                  <KField label="Only students with this module open">
                    <KSelect value={sectionId} onChange={e => setSectionId(e.target.value)} disabled={!courseId}>
                      <option value="">Any module</option>
                      {(outline?.sections ?? []).map((s: any) => <option key={s.id ?? s._id} value={s.id ?? s._id}>{s.title}</option>)}
                    </KSelect>
                  </KField>
                </div>
              </>
            )}
          </section>

          <section className={CARD}>
            {channel('WhatsApp', useWa, setUseWa)}
            {useWa && (
              <>
                <KField label="Template" hint={tpl?.note ?? undefined}>
                  <KSelect value={template} onChange={e => setTemplate(e.target.value)}>
                    {templates.map(t => <option key={t.name} value={t.name}>{t.label} ({t.name})</option>)}
                  </KSelect>
                </KField>
                {tpl?.body && <p className="whitespace-pre-wrap break-words rounded-[10px] bg-k-raise p-3 text-k-ink2">{tpl.body}</p>}
                {tpl?.params.map((p, i) => (
                  <KField key={i} label={`{{${i + 1}}} ${p}`}>
                    {p === 'Message' ? (
                      <textarea value={values[i] ?? ''} onChange={e => setValues(v => v.map((x, j) => j === i ? e.target.value : x))} rows={3} maxLength={900}
                        className={AREA} placeholder="Write the update in one paragraph (WhatsApp joins lines)" />
                    ) : (
                      <KInput value={values[i] ?? ''} onChange={e => setValues(v => v.map((x, j) => j === i ? e.target.value : x))} />
                    )}
                  </KField>
                ))}
                {tpl?.button && <p className="text-[13px] text-k-mute">Button: each student's own {tpl.button === 'join' ? 'one-tap join link' : 'one-tap sign-in link'}.</p>}
              </>
            )}
          </section>

          <section className={CARD}>
            {channel('Email', useEmail, setUseEmail)}
            {useEmail && (
              <>
                <KField label="Subject"><KInput value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} /></KField>
                <KField label="Message" hint={`A blank line starts a new paragraph. A button to ${audience === 'session' ? 'the class' : 'the course'} (their own sign-in link) is added at the end.`}>
                  <textarea value={body} onChange={e => setBody(e.target.value)} rows={8} maxLength={10000} className={AREA} />
                </KField>
                <div className="grid min-w-0 gap-2">
                  <h3 className="text-[13px] font-semibold">Attachments</h3>
                  {files.length > 0 && (
                    <ul className="grid gap-1.5">
                      {files.map(f => (
                        <li key={f.key} className="flex items-center gap-2 rounded-[10px] bg-k-raise pl-3 pr-1">
                          <Paperclip size={14} aria-hidden className="flex-none text-k-mute" /><span className="min-w-0 flex-1 truncate">{f.filename}</span>
                          <span className="text-[13px] text-k-mute">{sizeOf(f.size)}</span>
                          <KIconButton label={`Remove ${f.filename}`} onClick={() => setFiles(cur => cur.filter(x => x.key !== f.key))} className="max-md:h-11 max-md:w-11"><X size={15} /></KIconButton>
                        </li>
                      ))}
                    </ul>
                  )}
                  {files.length < MAX_ATTACHMENTS && (
                    <label className="inline-flex min-h-10 w-fit cursor-pointer items-center gap-2 rounded-[10px] border border-k-line bg-k-card px-3.5 font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-k-link hover:bg-k-raise max-md:min-h-11">
                      {uploading ? <Spinner size={14} /> : <Paperclip size={15} aria-hidden />}{uploading ? 'Uploading' : 'Attach files'}
                      <input type="file" multiple accept={ATTACHMENT_ACCEPT} className="sr-only" disabled={uploading}
                        onChange={e => { void addFiles(e.target.files); e.target.value = '' }} />
                    </label>
                  )}
                  {fileError && <p role="alert" className="text-[13px] text-k-red">{fileError}</p>}
                  <p className="text-[13px] text-k-mute">Up to {MAX_ATTACHMENTS} files, 10 MB each and 15 MB together: PDF, Word, Excel, PowerPoint, HTML or images. Sent with every student's email.{files.length ? ` ${sizeOf(totalBytes)} attached.` : ''}</p>
                </div>
              </>
            )}
          </section>

          <p className="text-[13px] text-k-mute">Filled in per student: {tokens.join('  ')}</p>
        </div>

        {/* Preview + send */}
        <section aria-label="Preview and send" className={`${CARD} lg:sticky lg:top-[76px] lg:self-start`}>
          <KButton onClick={() => void runPreview()} busy={previewing} icon={<Eye size={16} />} disabled={(audience === 'course' && !courseId) || (!useWa && !useEmail)} className="w-full max-md:min-h-11">Preview</KButton>
          {!preview && !error && <p className="text-[13px] text-k-mute">{audience === 'course' && !courseId ? 'Choose a course first.' : 'See who gets it and how it reads. You can send after that.'}</p>}
          {error && <KNotice tone="red">{error}</KNotice>}
          {preview && (
            <>
              <div>
                <p className="text-2xl font-bold">{students(preview.total)}</p>
                {preview.whatsapp && <p className="text-k-ink2">WhatsApp to {preview.whatsapp.willSend}, no phone for {preview.whatsapp.noPhone}</p>}
                {preview.email && <p className="text-k-ink2">Email to {preview.email.willSend}, no email for {preview.email.noEmail}</p>}
                {preview.names.length > 0 && <p className="mt-1.5 text-[13px] text-k-mute">{preview.names.join(', ')}{preview.total > preview.names.length ? ` and ${preview.total - preview.names.length} more` : ''}</p>}
              </div>
              {preview.sample?.whatsapp && (
                <div>
                  <p className="mb-1 text-[13px] text-k-mute">WhatsApp to {preview.sample.name}</p>
                  <p className="whitespace-pre-wrap break-words rounded-[14px] rounded-tl-[4px] bg-k-green-bg px-3.5 py-2.5">
                    {preview.sample.whatsapp.text?.replace(/\*([^*]+)\*/g, '$1') ?? preview.sample.whatsapp.values.map(v => `${v.name}: ${v.value}`).join('\n')}
                  </p>
                </div>
              )}
              {preview.sample?.email && (
                <div>
                  <p className="mb-1 text-[13px] text-k-mute">Email to {preview.sample.name}</p>
                  <div className="rounded-[10px] bg-k-raise px-3.5 py-2.5">
                    <p className="font-semibold">{preview.sample.email.subject}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-k-ink2">{preview.sample.email.body}</p>
                    {(preview.email?.attachments ?? []).map(a => (
                      <p key={a.filename} className="mt-1.5 flex items-center gap-1.5 text-[13px] text-k-mute"><Paperclip size={13} aria-hidden className="flex-none" /><span className="min-w-0 truncate">{a.filename}</span>{sizeOf(a.size)}</p>
                    ))}
                  </div>
                </div>
              )}
              {willReach > 0 && <KButton tone="main" busy={send.isPending} icon={<Send size={16} />} onClick={() => void runSend()} className="w-full max-md:min-h-11">Send to {students(preview.total)}</KButton>}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

const students = (n: number) => `${n} student${n === 1 ? '' : 's'}`

export default function SendMessagePage() {
  return <Suspense fallback={<div className="py-16 text-center"><Spinner size={18} /></div>}><SendMessage /></Suspense>
}
