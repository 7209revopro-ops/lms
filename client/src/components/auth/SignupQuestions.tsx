'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, ChevronLeft, CornerDownLeft, FileText, Pencil, Upload } from 'lucide-react'
import { isValidPhoneNumber } from 'libphonenumber-js'
import { api } from '@/lib/axios'
import { COUNTRIES } from '@/lib/countries'
import { returnTo as afterSignIn } from '@/lib/safeRedirect'
import { cn } from '@/lib/utils'
import { PROGRAMS, PROGRAM_GROUPS, programLabel, CMA_PROGRAM_ID } from '@/lib/programs'
import { TERMS_SECTIONS } from '@/lib/legal/terms'
import { CMA_TERMS_INTRO, CMA_TERMS_SECTIONS } from '@/lib/legal/cmaTerms'
import { describeTransportError, describeStatus } from '@/lib/apiResponse'
import { uploadSignupDoc, holdInMemory, UnreadableFileError } from '@/lib/signupUpload'
import { compressImageIfNeeded } from '@/lib/imageCompression'
import Spinner from '@/components/ui/Spinner'
import { BigButton, CodeBoxes, fieldBox, fieldBoxBad } from './AuthParts'

/* Sign-up, one question a screen (the user, 2026-12-29): the same details, asked the same way, as the sales CRMs'
   client details form (components/client-details/ClientForm.tsx there). A choice moves on by itself, Enter and
   A, B, C work on a keyboard, the browser's Back goes one question back. Before finishing they see every answer
   and can change any. What is typed, and the question they are on, is kept in this tab until the account is made:
   going to the email app for the code can make a phone reload the page. The photo can't be kept: it is asked again.
   The email code comes LAST, unlike the CRM's form: here it is checked only when the account is made, and it
   works for 10 minutes. */

export const SIGNUP_PARTS = ['About you', 'Your ID', 'Learning', 'Check and finish'] as const

const STEPS = ['name', 'email', 'phone', 'gender', 'dob', 'nationality', 'idType', 'idFile', 'learningMode', 'programs', 'review', 'terms', 'code'] as const
type Step = (typeof STEPS)[number]
const PART_OF: Record<Step, number> = { name: 0, email: 0, phone: 0, gender: 0, dob: 0, nationality: 0, idType: 1, idFile: 1, learningMode: 2, programs: 2, review: 3, terms: 3, code: 3 }

interface Values { name: string; email: string; phone: string; gender: string; dob: string; nationality: string; idType: string; learningMode: string; programs: string[] }
const EMPTY: Values = { name: '', email: '', phone: '', gender: '', dob: '', nationality: '', idType: '', learningMode: '', programs: [] }
type Answers = { v: Values; file: File | null; terms: boolean }

const CHOICES: Partial<Record<Step, string[]>> = {
  gender: ['Male', 'Female', 'Prefer not to say'],
  idType: ['Emirates ID', 'Passport', 'Residence ID'],
  learningMode: ['In person', 'Online', 'Both'],
}
const TITLE: Record<Step, string> = {
  name: 'What is your full name?', email: 'What is your email?', phone: 'What is your phone or WhatsApp number?',
  gender: 'What is your gender?', dob: 'When were you born?', nationality: 'What is your nationality?',
  idType: 'Which ID will you use?', idFile: 'Add a photo of your ID', learningMode: 'How do you want to learn?',
  programs: 'Which programs are you joining?', review: 'Is everything right?', terms: 'Terms and conditions',
  code: 'Enter the code we emailed you',
}
const HINT: Partial<Record<Step, string>> = {
  name: 'As it is written on your ID.', email: 'You will sign in with it: we email you a code, there is no password.',
  phone: 'Start with your country code.', idFile: 'The side with your photo, clear and in full. JPG, PNG or PDF, up to 3 MB.',
  programs: 'Choose one or more.', review: 'Choose an answer to change it.', terms: 'Please read them before you accept.',
}
const REVIEW: [Step, string][] = [['name', 'Full name'], ['email', 'Email'], ['phone', 'Phone / WhatsApp'], ['gender', 'Gender'], ['dob', 'Date of birth'], ['nationality', 'Nationality'], ['idType', 'ID'], ['idFile', 'Photo of your ID'], ['learningMode', 'Learning mode'], ['programs', 'Programs']]
/** The API's names for what it can refuse, by the question that asks it. */
const STEP_OF_FIELD: Record<string, Step> = { name: 'name', email: 'email', phone: 'phone', gender: 'gender', dateOfBirth: 'dob', nationality: 'nationality', idType: 'idType', idDocUrl: 'idFile', passportUrl: 'idFile', learningMode: 'learningMode', programs: 'programs', emailCode: 'code' }

const MAX_FILE_BYTES = 3 * 1024 * 1024
const DOC_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
/* The rule the server applies (zod's .email()), so an address accepted here is never refused at the end. */
const EMAIL_RE = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i
const NATIONS = COUNTRIES.map(c => c.name)
const phoneOf = (typed: string) => { const d = typed.replace(/\D/g, '').replace(/^00/, ''); return d ? `+${d}` : '' }
/* Nobody is asked for an academy or a home country: both follow the phone's country code (India → Bangalore,
   anywhere else → Dubai). The server keeps the country only for an account that has none. */
const countryOfPhone = (phone: string) => [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find(c => phone.startsWith(c.dial))?.name
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })

/** What is still wrong with one question; the server checks everything again. */
function problemOf(s: Step, a: Answers): string {
  const v = a.v
  switch (s) {
    case 'name': {
      const x = v.name.trim()
      return !x ? 'Enter your full name' : x.split(/\s+/).length < 2 ? 'Enter your first and last name' : /^[\p{L}\s\-'.]+$/u.test(x) ? '' : 'Use letters only in your name'
    }
    case 'email': return EMAIL_RE.test(v.email.trim()) ? '' : 'Enter a full email address, like name@example.com'
    case 'phone': return isValidPhoneNumber(phoneOf(v.phone)) ? '' : 'Enter your number with its country code, like +971 50 123 4567'
    case 'dob': {
      const d = new Date(`${v.dob}T00:00:00Z`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dob) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v.dob) return 'Enter your real date of birth: day, month and year'
      const age = (Date.now() - d.getTime()) / (365.25 * 86_400_000)
      return age < 10 ? 'You must be at least 10 years old' : age > 100 ? 'Enter your real date of birth: day, month and year' : ''
    }
    case 'nationality': return NATIONS.includes(v.nationality) ? '' : 'Choose your country from the list'
    case 'gender': case 'idType': case 'learningMode': return v[s] ? '' : 'Choose one'
    case 'idFile': return !a.file ? 'Add a photo of your ID' : a.file.size > MAX_FILE_BYTES ? 'The photo is over 3 MB. Choose a smaller one.' : ''
    case 'programs': return v.programs.length ? '' : 'Choose at least one program'
    case 'terms': return a.terms ? '' : 'Accept the terms and conditions to go on'
    default: return ''
  }
}
const firstProblem = (before: Step, a: Answers) => STEPS.slice(0, STEPS.indexOf(before)).find(s => problemOf(s, a))

const DRAFT = 'lms-signup-answers'
const LINE = '!py-3.5 !text-xl font-semibold sm:max-w-lg'
const BOX = 'rounded-[20px] border-2 border-b-4 border-[var(--color-border)] bg-[var(--color-bg-surface)]'

export function SignupQuestions({ onSwitch, onPart }: { onSwitch: () => void; onPart?: (part: number) => void }) {
  const [v, setV] = useState<Values>(EMPTY)
  const [step, setStep] = useState<Step>('name')
  const [file, setFile] = useState<File | null>(null)
  const [fileBusy, setFileBusy] = useState(false)
  const [terms, setTerms] = useState(false)
  const [error, setError] = useState('')
  /** Set while one answer is being changed: where to go on to after it. */
  const [returnTo, setReturnTo] = useState<Step | null>(null)
  const [code, setCode] = useState('')
  const [codeFor, setCodeFor] = useState('')
  const [sending, setSending] = useState(false)
  const [saving, setSaving] = useState(false)

  const a: Answers = useMemo(() => ({ v, file, terms }), [v, file, terms])
  const address = v.email.trim().toLowerCase()
  const box = useRef<HTMLFormElement>(null)
  const moving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const shown = useRef<Step>('name')
  useEffect(() => { shown.current = step; onPart?.(PART_OF[step]) }, [step, onPart])

  /* What this tab kept: read after the page is drawn, so the server's page and the browser's agree. */
  const [ready, setReady] = useState(false)
  useEffect(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(DRAFT) ?? '{}') as { v?: Partial<Values>; step?: Step }
      const values = { ...EMPTY, ...kept.v, programs: Array.isArray(kept.v?.programs) ? kept.v.programs : [] }
      // The photo is gone with the page: no further than the question that asks for it.
      const stop = STEPS.find(s => problemOf(s, { v: values, file: null, terms: false })) ?? 'idFile'
      setV(values)
      if (kept.step && STEPS.includes(kept.step)) setStep(STEPS.indexOf(kept.step) <= STEPS.indexOf(stop) ? kept.step : stop)
    } catch { /* nothing kept */ }
    setReady(true)
  }, [])
  useEffect(() => { if (ready) try { sessionStorage.setItem(DRAFT, JSON.stringify({ v, step })) } catch { /* private mode: not kept */ } }, [v, step, ready])

  const go = useCallback((to: Step, problem = '') => {
    clearTimeout(moving.current)
    setError(problem)
    if (shown.current !== to) window.history.pushState({ signupStep: to }, '')
    setStep(to)
  }, [])
  // The browser's Back: one question back, not out of the form.
  useEffect(() => {
    const back = (e: PopStateEvent) => { clearTimeout(moving.current); setError(''); setStep((e.state as { signupStep?: Step } | null)?.signupStep ?? 'name') }
    window.addEventListener('popstate', back)
    return () => { window.removeEventListener('popstate', back); clearTimeout(moving.current) }
  }, [])

  // Each question starts at its field, or at its words where there is nothing to type. Not when the page opens.
  const opened = useRef(false)
  useEffect(() => {
    if (!ready) return
    if (!opened.current) { opened.current = true; return }
    box.current?.closest('.overflow-y-auto')?.scrollTo(0, 0)
    ;(box.current?.querySelector<HTMLElement>('[data-first]') ?? box.current?.querySelector<HTMLElement>('h1'))?.focus({ preventScroll: true })
  }, [step, ready])

  const set = <K extends keyof Values>(k: K, value: Values[K]) => { setV(x => ({ ...x, [k]: value })); setError('') }

  /** On from a question, once it is answered. `over`: what has just been answered, before the page knows it. */
  function next(from: Step, over: Partial<Answers> = {}) {
    const now = { ...a, ...over }
    const problem = problemOf(from, now)
    if (problem) { setError(problem); return }
    if (returnTo) {
      const missing = firstProblem(returnTo, now)
      if (!missing) setReturnTo(null)
      go(missing ?? returnTo)
      return
    }
    go(STEPS[STEPS.indexOf(from) + 1] ?? 'code')
  }
  const before = STEPS[STEPS.indexOf(step) - 1]

  /** A choice shows as chosen for a moment, then the next question comes. */
  function choose(value: string) {
    const answered = { ...v, [step]: value }
    setV(answered); setError('')
    clearTimeout(moving.current)
    moving.current = setTimeout(() => next(step, { v: answered }), 280)
  }
  const change = (s: Step) => { setReturnTo('review'); go(s) }

  async function pickFile(f: File) {
    if (!DOC_TYPES.includes(f.type)) {
      setError(/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name)
        ? 'That is a HEIC photo, which we cannot accept. Please choose a JPEG or PNG (on iPhone: Settings → Camera → Formats → Most Compatible).'
        : 'The photo must be a JPEG, PNG or WebP image, or a PDF.')
      return
    }
    setError(''); setFileBusy(true)
    const small = await compressImageIfNeeded(f, MAX_FILE_BYTES)
    /* Copied into memory so it can still be sent at the end, some screens later. */
    const held = small.size > MAX_FILE_BYTES ? null : await holdInMemory(small).catch(() => null)
    setFileBusy(false)
    if (small.size > MAX_FILE_BYTES) { setError('The photo is over 3 MB. Choose a smaller one.'); return }
    if (!held) { setError('We could not read that file from your phone. Please choose it again (or pick a different copy).'); return }
    setFile(held)
  }

  async function sendCode() {
    if (sending || saving) return
    setSending(true); setError(''); setCode('')
    try {
      await api.post('/auth/register/code', { email: address })
      setCodeFor(address)
    } catch (err) {
      const r = (err as { response?: { status?: number; data?: { error?: { message?: string } } } })?.response
      setError(r?.data?.error?.message ?? describeTransportError(err) ?? (r?.status ? describeStatus(r.status) : 'We could not send the code. Please try again.'))
    } finally { setSending(false) }
  }
  // The code goes out when its question is reached, once for an address.
  useEffect(() => {
    if (ready && step === 'code' && codeFor !== address && !sending && !saving && !error && !firstProblem('code', a)) void sendCode()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, ready])

  async function submit(emailCode: string) {
    if (saving) return
    const missing = firstProblem('code', a)
    if (missing) { setReturnTo('code'); go(missing, missing === 'idFile' ? 'Please add the photo of your ID again' : problemOf(missing, a)); return }
    if (!file) return
    setSaving(true); setError('')
    try {
      /* The ID goes up BEFORE the account is made (M-05): the upload needs no session and the sign-up carries its
         reference, so nothing depends on being signed in. `kyc` is the private store, never served directly. */
      const idUrl = await uploadSignupDoc(file, 'kyc', 'photo of your ID')
      const phone = phoneOf(v.phone), country = countryOfPhone(phone)
      const reg = await api.post('/auth/register', {
        name: v.name.trim(), email: address, emailCode,
        organizationSlug: country === 'India' ? 'bangalore' : 'dubai', phoneCountry: country,
        enrollmentApplication: {
          phone, gender: v.gender, dateOfBirth: v.dob, nationality: v.nationality, idType: v.idType,
          /* A passport is both documents, as the sales CRMs' sign-up has it. */
          idDocUrl: idUrl, ...(v.idType === 'Passport' ? { passportUrl: idUrl } : {}),
          learningMode: v.learningMode, programs: v.programs,
        },
      }, { timeout: 45_000 })
      try { sessionStorage.removeItem(DRAFT) } catch { /* nothing kept */ }
      if (reg.data?.data?.verificationRequired) {
        const from = new URLSearchParams(window.location.search).get('from')
        window.location.href = `/login?verify=sent${from ? `&from=${encodeURIComponent(from)}` : ''}`
        return
      }
      window.location.href = afterSignIn()   // stays busy while the next page loads
    } catch (err) {
      setSaving(false); setCode('')
      if (err instanceof UnreadableFileError) { setFile(null); setReturnTo('code'); go('idFile', 'Please add the photo of your ID again'); return }
      const response = (err as { response?: { status?: number; data?: { error?: { message?: string; code?: string; details?: unknown } } } })?.response
      const resp = response?.data?.error
      if (resp?.code === 'INVALID_CODE') { setError(resp.message ?? 'That code is not right.'); return }
      /* Any other refusal came after the code was used up: a new one is needed for the next try. */
      setCodeFor('')
      const refused = (Array.isArray(resp?.details) ? resp.details as { field?: unknown; message?: unknown }[] : [])
        .map(d => ({ step: STEP_OF_FIELD[String(d?.field ?? '').replace(/^enrollmentApplication\./, '')], why: String(d?.message ?? '') }))
        .find(d => d.step && d.step !== 'code')
      if (refused?.step) { setReturnTo('code'); go(refused.step, refused.why || problemOf(refused.step, a) || 'Please check this answer'); return }
      setError(resp?.message ?? describeTransportError(err) ?? (response?.status ? describeStatus(response.status) : undefined) ?? 'We could not create your account. Please try again.')
    }
  }

  // A, B, C choose; Enter goes on where no field or button takes it.
  const options = CHOICES[step]
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest?.('input,textarea,select')) return
      const at = options && e.key.length === 1 ? 'abcdefgh'.indexOf(e.key.toLowerCase()) : -1
      if (options && at >= 0 && at < options.length) { e.preventDefault(); choose(options[at]!); return }
      if (e.key !== 'Enter' || (e.target as HTMLElement).closest?.('button,a,label')) return
      if (options || step === 'idFile' || step === 'programs') next(step)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  })

  const at = STEPS.indexOf(step)
  const wantsCma = v.programs.includes(CMA_PROGRAM_ID)
  const answerOf = (s: Step): string =>
    s === 'idFile' ? file?.name ?? '' : s === 'dob' ? (problemOf('dob', a) ? '' : longDate(v.dob))
      : s === 'programs' ? v.programs.map(programLabel).join(', ') : s === 'phone' ? (problemOf('phone', a) ? '' : phoneOf(v.phone))
      : s in v ? String(v[s as keyof Values]) : ''
  const text = (k: 'name' | 'email' | 'phone', props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input id="f-answer" data-first value={v[k]} onChange={e => set(k, e.target.value)} aria-labelledby="q" aria-invalid={!!error} aria-describedby={error ? 'e' : 'h'}
      enterKeyHint="next" {...props} className={cn(error ? fieldBoxBad : fieldBox, LINE)} />
  )
  const Go = ({ children, busy, onClick, enter = true }: { children: React.ReactNode; busy?: boolean; onClick?: () => void; enter?: boolean }) => (
    <div className="mt-8 flex items-center gap-3">
      <BigButton type={onClick ? 'button' : 'submit'} onClick={onClick} loading={busy} className="!w-auto min-w-[120px] !px-8 text-[17px]">{children}</BigButton>
      {enter && !busy && <span className="flex items-center gap-1 text-sm text-[var(--color-text-muted)] [@media(pointer:coarse)]:hidden">press <b>Enter</b><CornerDownLeft size={14} aria-hidden /></span>}
    </div>
  )

  return (
    <div className="flex flex-1 flex-col">
      {/* Back, how far they are, which question. */}
      <header className="sticky top-0 z-10 -mx-5 bg-[var(--color-bg-page)] px-5 pb-3 pt-1 sm:mx-0 sm:px-0 lg:pt-4">
        <div className="flex items-center gap-3">
          <button type="button" aria-label="Previous question" disabled={!before || saving} onClick={() => before && go(before)}
            className={cn(BOX, 'flex h-11 w-11 shrink-0 items-center justify-center !rounded-2xl text-[var(--color-text-secondary)] transition-transform active:translate-y-0.5 disabled:opacity-40')}>
            <ChevronLeft size={20} strokeWidth={2.5} aria-hidden />
          </button>
          <div role="progressbar" aria-label="How far you are" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at / (STEPS.length - 1) * 100)} className="h-4 flex-1 overflow-hidden rounded-full bg-[var(--color-border)]">
            <div className="relative h-full min-w-4 rounded-full bg-[#0057b8] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${at / (STEPS.length - 1) * 100}%` }}>
              <span className="absolute inset-x-2 top-[3px] h-1 rounded-full bg-white/30" />
            </div>
          </div>
          <p className="min-w-11 text-right text-sm font-bold tabular-nums text-[var(--color-text-secondary)]"><span className="sr-only">Question </span>{at + 1}/{STEPS.length}</p>
        </div>
      </header>

      <form key={step} ref={box} noValidate className="auth-in flex flex-1 flex-col pb-10 pt-6 lg:justify-center lg:pb-20"
        onSubmit={e => { e.preventDefault(); if (step === 'name' || step === 'email' || step === 'phone' || step === 'dob') next(step) }}>
        <p className="text-xs font-bold uppercase tracking-[0.06em] text-[var(--color-primary)] lg:hidden">{SIGNUP_PARTS[PART_OF[step]]}</p>
        <div className="mt-2 flex gap-3.5 lg:mt-0">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#0057b8] text-lg font-bold tabular-nums text-white shadow-[0_3px_0_#003d80]" style={{ fontFamily: 'var(--font-display)' }}>{at + 1}</span>
          <div className="min-w-0">
            <h1 id="q" tabIndex={-1} className="text-balance text-[26px] leading-8 !outline-none sm:text-3xl">{TITLE[step]}</h1>
            {step === 'code'
              ? <p id="h" className="mt-2 text-lg text-[var(--color-text-secondary)]">{codeFor === address ? <>We sent it to <span className="break-words font-bold text-[var(--color-text-primary)]">{address}</span>. It works for 10 minutes.</> : sending ? 'Sending it now…' : <>It goes to <span className="break-words font-bold text-[var(--color-text-primary)]">{address}</span>.</>}</p>
              : HINT[step] && <p id="h" className="mt-2 text-lg text-[var(--color-text-secondary)]">{HINT[step]}</p>}
          </div>
        </div>

        <div className="mt-7 sm:mt-8">
          {step === 'name' && text('name', { autoComplete: 'name', maxLength: 120, placeholder: 'Type your name here' })}
          {step === 'email' && text('email', { type: 'email', inputMode: 'email', autoComplete: 'email', maxLength: 200, placeholder: 'name@example.com' })}
          {step === 'phone' && text('phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 25, placeholder: '+971 50 123 4567' })}
          {step === 'dob' && <BirthDate value={v.dob} invalid={!!error} onChange={d => set('dob', d)} />}
          {step === 'nationality' && <Nation value={v.nationality} invalid={!!error} onTyping={() => { if (v.nationality) set('nationality', ''); else setError('') }}
            onPick={c => { const answered = { ...v, nationality: c }; setV(answered); next('nationality', { v: answered }) }} />}
          {step === 'idFile' && <Photo file={file} busy={fileBusy} onFile={f => void pickFile(f)} />}

          {options && (
            <div role="group" aria-labelledby="q" className="grid gap-3 sm:max-w-lg">
              {options.map((name, i) => {
                const on = v[step as 'gender' | 'idType' | 'learningMode'] === name
                return (
                  <button key={name} type="button" aria-pressed={on} onClick={() => choose(name)}
                    className={cn('flex min-h-16 items-center gap-3.5 rounded-2xl border-2 border-b-4 px-4 py-3 text-left text-lg font-bold transition-[transform,border-color,background-color] active:translate-y-0.5',
                      on ? 'border-[var(--color-primary)] bg-[var(--color-primary-light)] text-[var(--color-primary)]' : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]')}>
                    <span aria-hidden className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-bold', on ? 'bg-[#0057b8] text-white' : 'bg-[var(--color-bg-muted)] text-[var(--color-text-secondary)]')}>{'ABCDEFGH'[i]}</span>
                    <span className="min-w-0 flex-1">{name}</span>
                    {on && <Check size={24} strokeWidth={3} className="shrink-0" aria-hidden />}
                  </button>
                )
              })}
            </div>
          )}

          {step === 'programs' && (
            <div className="flex flex-col gap-4">
              {PROGRAM_GROUPS.map(group => (
                <div key={group} role="group" aria-label={group} className="flex flex-col gap-2">
                  <p className="text-xs font-bold uppercase tracking-[0.04em] text-[var(--color-text-muted)]">{group}</p>
                  <div className="flex flex-wrap gap-2">
                    {PROGRAMS.filter(p => p.group === group).map(p => {
                      const on = v.programs.includes(p.id)
                      return (
                        <button key={p.id} type="button" aria-pressed={on} className="chip-lip !min-h-11 !px-4 !text-base text-left"
                          onClick={() => { set('programs', on ? v.programs.filter(x => x !== p.id) : [...v.programs, p.id]); setTerms(false) }}>
                          {on && <Check size={16} strokeWidth={3} aria-hidden />}{p.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {step === 'review' && (
            <ul className={cn(BOX, 'divide-y-2 divide-[var(--color-border)] overflow-hidden')}>
              {REVIEW.map(([s, label]) => (
                <li key={s}>
                  <button type="button" onClick={() => change(s)} aria-label={`${label}: ${answerOf(s) || 'missing'}. Change`}
                    className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--color-primary-light)] focus-visible:bg-[var(--color-primary-light)] focus-visible:outline-none">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-bold text-[var(--color-text-muted)]">{label}</span>
                      <span className={cn('block break-words text-lg font-semibold', answerOf(s) ? 'text-[var(--color-text-primary)]' : 'text-[#DC2626]')}>{answerOf(s) || 'Missing'}</span>
                    </span>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-primary-light)] text-[var(--color-primary)]"><Pencil size={16} aria-hidden /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {step === 'terms' && (
            <div tabIndex={0} role="region" aria-label="The terms and conditions"
              className={cn(BOX, 'max-h-[48dvh] space-y-4 overflow-y-auto p-4 text-base leading-relaxed text-[var(--color-text-secondary)] focus-visible:border-[var(--color-primary)] focus-visible:outline-none sm:p-5')}>
              {TERMS_SECTIONS.map((s, i) => <section key={s.title}><h2 className="!text-base font-bold">{i + 1}. {s.title}</h2>{s.content.map(p => <p key={p} className="mt-1.5">{p}</p>)}</section>)}
              {/* Picking CMA (US) adds the Delta Commerce Academy terms to what is agreed. */}
              {wantsCma && <>
                <h2 className="border-t-2 border-[var(--color-border)] pt-4 !text-lg font-bold">Delta Commerce Academy: CMA (US) terms</h2>
                <p>{CMA_TERMS_INTRO}</p>
                {CMA_TERMS_SECTIONS.map((s, i) => <section key={s.title}><h2 className="!text-base font-bold">{i + 1}. {s.title}</h2>{s.content.map(p => <p key={p} className="mt-1.5">{p}</p>)}</section>)}
              </>}
            </div>
          )}

          {step === 'code' && (
            <div className="flex items-center gap-3">
              <div className="w-full max-w-sm">
                <CodeBoxes label="6-digit code" data-first value={code} invalid={!!error} readOnly={saving || sending}
                  onChange={e => { const c = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(c); setError(''); if (c.length === 6) void submit(c) }} />
              </div>
              {(saving || sending) && <Spinner size={24} />}
            </div>
          )}

          {error && (
            <p id="e" role="alert" className="mt-4 flex items-start gap-2.5 rounded-2xl border-2 border-b-4 border-[#EF444433] bg-[#FEF2F2] p-3.5 text-base font-semibold leading-snug text-[#DC2626] sm:max-w-lg">
              <AlertCircle size={20} className="mt-0.5 shrink-0" aria-hidden /><span className="min-w-0 break-words">{error}</span>
            </p>
          )}

          {step === 'code' ? (
            <div className="mt-6 space-y-1 text-base">
              <p className="text-[var(--color-text-secondary)]">{saving ? 'Creating your account…' : 'Not there? Look in your spam folder.'}</p>
              <button type="button" disabled={saving || sending} onClick={() => void sendCode()} className="min-h-11 pr-4 font-bold text-[var(--color-primary)] underline-offset-4 hover:underline disabled:opacity-50">Send a new code</button>
              <button type="button" disabled={saving} onClick={() => { setReturnTo('code'); go('email') }} className="min-h-11 font-bold text-[var(--color-primary)] underline-offset-4 hover:underline disabled:opacity-50">Change my email</button>
            </div>
          )
            : step === 'review' ? <Go enter={false} onClick={() => { const m = firstProblem('review', a); if (m) { setReturnTo('review'); go(m, problemOf(m, a)) } else go('terms') }}>All correct</Go>
            : step === 'terms' ? <Go enter={false} onClick={() => { setTerms(true); next('terms', { terms: true }) }}>I have read and accept them</Go>
            // Nothing to press before a choice: choosing goes on by itself.
            : options ? v[step as 'gender' | 'idType' | 'learningMode'] && <Go onClick={() => next(step)}>OK</Go>
            : step === 'nationality' ? null
            : step === 'idFile' || step === 'programs' ? <Go busy={fileBusy} onClick={() => next(step)}>OK</Go>
            : <Go>OK</Go>}

          {step === 'name' && (
            <button type="button" onClick={onSwitch} className="mt-8 min-h-11 text-[15px] font-bold text-[var(--color-primary)] underline-offset-4 hover:underline">
              Already have an account? Sign in
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

/* ── Ways to answer ── */

/** Day, month and year typed one after another: quicker than turning a calendar back to one's birth. */
function BirthDate({ value, invalid, onChange }: { value: string; invalid: boolean; onChange: (iso: string) => void }) {
  const [p, setP] = useState(() => { const [y = '', m = '', d = ''] = value.split('-'); return { d, m, y } })
  const boxes = useRef<Record<'d' | 'm' | 'y', HTMLInputElement | null>>({ d: null, m: null, y: null })
  const PARTS = [['d', 'Day', 'DD', 2, 'bday-day'], ['m', 'Month', 'MM', 2, 'bday-month'], ['y', 'Year', 'YYYY', 4, 'bday-year']] as const
  return (
    <div role="group" aria-labelledby="q" className="flex items-end gap-3">
      {PARTS.map(([k, label, hint, len, auto], i) => (
        <label key={k} className="block">
          <span className="mb-1.5 ml-0.5 block text-[13px] font-bold text-[var(--color-text-secondary)]">{label}</span>
          <input ref={el => { boxes.current[k] = el }} {...(i === 0 ? { 'data-first': true } : {})} inputMode="numeric" autoComplete={auto} maxLength={len} placeholder={hint} value={p[k]}
            aria-invalid={invalid} aria-describedby={invalid ? 'e' : undefined} enterKeyHint={i < 2 ? 'next' : 'done'}
            onChange={e => {
              const x = e.target.value.replace(/\D/g, '').slice(0, len), now = { ...p, [k]: x }
              setP(now)
              onChange(now.d && now.m && now.y.length === 4 ? `${now.y}-${now.m.padStart(2, '0')}-${now.d.padStart(2, '0')}` : '')
              // On by itself once no other digit can follow: "31", or "4" for the 4th.
              if (i < 2 && x.length > p[k].length && (x.length === len || Number(x) > (k === 'd' ? 3 : 1))) boxes.current[PARTS[i + 1]![0]]?.focus()
            }}
            onKeyDown={e => { if (e.key === 'Backspace' && !p[k] && i > 0) { e.preventDefault(); boxes.current[PARTS[i - 1]![0]]?.focus() } }}
            className={cn(invalid ? fieldBoxBad : fieldBox, '!px-2 !py-3.5 text-center !text-xl font-semibold tabular-nums', len === 4 ? '!w-28' : '!w-20')} />
        </label>
      ))}
    </div>
  )
}

/** A country typed or picked: the list narrows as they type, Enter takes the first match. */
function Nation({ value, invalid, onPick, onTyping }: { value: string; invalid: boolean; onPick: (country: string) => void; onTyping: () => void }) {
  const [typed, setTyped] = useState(value)
  const [at, setAt] = useState(0)
  const id = useId()
  const list = useRef<HTMLUListElement>(null)
  const plain = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const q = plain(typed.trim())
  const found = useMemo(() => {
    if (!q || typed === value) return COUNTRIES
    const has = COUNTRIES.filter(c => plain(c.name).includes(q))
    return [...has.filter(c => plain(c.name).startsWith(q)), ...has.filter(c => !plain(c.name).startsWith(q))]
  }, [q, typed, value])
  useEffect(() => { if (q) list.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at, q])
  const pick = (c: string) => { setTyped(c); onPick(c) }
  return (
    <div className="sm:max-w-lg">
      <input data-first role="combobox" aria-expanded aria-controls={id} aria-activedescendant={q && found.length ? `${id}-${at}` : undefined} aria-labelledby="q" aria-invalid={invalid}
        aria-describedby={invalid ? 'e' : undefined} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="Type or choose a country" value={typed}
        onChange={e => { setTyped(e.target.value); setAt(0); onTyping() }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt(x => Math.min(found.length - 1, Math.max(0, x + (e.key === 'ArrowDown' ? 1 : -1)))) }
          if (e.key === 'Enter') { e.preventDefault(); if (typed === value && value) onPick(value); else if (q && found[at]) pick(found[at]!.name) }
        }}
        className={cn(invalid ? fieldBoxBad : fieldBox, LINE)} />
      <ul id={id} ref={list} role="listbox" aria-label="Countries" className={cn(BOX, 'mt-3 max-h-60 overflow-y-auto p-1.5')}>
        {found.map((c, i) => (
          <li key={c.name} id={`${id}-${i}`} role="option" aria-selected={c.name === value} onClick={() => pick(c.name)}
            className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-lg font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-primary-light)]', q && i === at && 'bg-[var(--color-primary-light)]', c.name === value && 'font-bold !text-[var(--color-primary)]')}>
            <span aria-hidden>{c.flag}</span><span className="min-w-0 flex-1">{c.name}</span>{c.name === value && <Check size={20} strokeWidth={3} aria-hidden />}
          </li>
        ))}
        {!found.length && <li className="px-3 py-3 text-[var(--color-text-secondary)]">No country matches. Check the spelling.</li>}
      </ul>
    </div>
  )
}

function Photo({ file, busy, onFile }: { file: File | null; busy: boolean; onFile: (f: File) => void }) {
  const [over, setOver] = useState(false)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) { setUrl(''); return }
    const u = URL.createObjectURL(file); setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return (
    <label onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
      className={cn('flex min-h-52 cursor-pointer flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed p-5 text-center transition-colors focus-within:border-solid focus-within:border-[var(--color-primary)] sm:max-w-lg',
        over ? 'border-[var(--color-primary)] bg-[var(--color-primary-light)]' : 'border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-light)]')}>
      {busy ? <Spinner size={32} />
        /* eslint-disable-next-line @next/next/no-img-element -- a local preview (blob:) */
        : url ? <img src={url} alt="The photo you chose" className="max-h-48 rounded-2xl object-contain" />
        : <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-primary-light)] text-[var(--color-primary)]">{file ? <FileText size={28} aria-hidden /> : <Upload size={28} aria-hidden />}</span>}
      <span className="max-w-full break-words text-lg font-bold" style={{ color: 'var(--color-heading)' }}>{busy ? 'Preparing…' : file ? file.name : 'Take or choose a photo'}</span>
      <span className="text-base text-[var(--color-text-secondary)]">{file ? 'Choose another to replace it' : <span className="[@media(pointer:coarse)]:hidden">or drop it here</span>}</span>
      <input type="file" accept="image/*,application/pdf" aria-label="Photo of your ID" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
    </label>
  )
}
