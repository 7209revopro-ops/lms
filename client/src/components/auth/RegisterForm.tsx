'use client'

import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  User, Mail, Lock, Phone, AlertCircle, Eye, EyeOff,
  CloudUpload, ChevronRight, ChevronLeft, Check, CheckCheck, FileText, X,
  ChevronDown, Search, Calendar, CreditCard, GraduationCap, IdCard, KeyRound,
  Building2, ShieldCheck, Sparkles, Zap, type LucideIcon,
} from 'lucide-react'
import { api } from '@/lib/axios'
import { COUNTRIES, type Country } from '@/lib/countries'
import { returnTo } from '@/lib/safeRedirect'
import { cn } from '@/lib/utils'
import { TermsModal } from './TermsModal'
import Spinner from '@/components/ui/Spinner'
import { BigButton, CodeBoxes, Notice, fieldBox, fieldBoxBad, labelText } from './AuthParts'
import { PROGRAMS, PROGRAM_GROUPS, programLabel, CMA_PROGRAM_ID } from '@/lib/programs'
import { describeTransportError, describeStatus } from '@/lib/apiResponse'
import { uploadSignupDoc, holdInMemory, UnreadableFileError } from '@/lib/signupUpload'
import { compressImageIfNeeded } from '@/lib/imageCompression'
import { isValidPhoneNumber } from 'libphonenumber-js'

/* ── Types ─────────────────────────────────────────── */
/* What sign-up asks (the user, 2026-12-29): the same details as the sales CRMs' client details form, no more. */
interface FormData {
  name: string; email: string; phone: string
  gender: string; dateOfBirth: string; nationality: string
  idType: string; idFile: File | null
  learningMode: string; programs: string[]
  termsAccepted: boolean
}

const INITIAL: FormData = {
  name: '', email: '', phone: '', gender: '', dateOfBirth: '', nationality: '',
  idType: '', idFile: null, learningMode: '', programs: [], termsAccepted: false,
}

/* One topic a screen, as in the mobile app. Each page checks its own fields
   before it lets go; `emailCode` is not in FormData. */
type FieldKey = keyof FormData | 'emailCode'
type FieldErrors = Partial<Record<FieldKey, string>>
type PageKey = 'contact' | 'about' | 'identity' | 'learning' | 'finish'
const PAGES: { key: PageKey; name: string; fields: FieldKey[] }[] = [
  { key: 'contact',  name: 'Contact',         fields: ['name', 'email', 'phone'] },
  { key: 'about',    name: 'About you',       fields: ['gender', 'dateOfBirth', 'nationality'] },
  { key: 'identity', name: 'Your ID',         fields: ['idType', 'idFile'] },
  { key: 'learning', name: 'Learning',        fields: ['learningMode', 'programs'] },
  { key: 'finish',   name: 'Check and finish', fields: ['emailCode', 'termsAccepted'] },
]
const LAST_PAGE = PAGES.length - 1
const pageAt = (key: PageKey) => PAGES.findIndex(p => p.key === key)

/* The form no longer asks for an academy or a home country. Both follow the
   phone number's country code: India → Bangalore, anywhere else → Dubai; the
   server keeps the country only for an account that has none. */
const countryOfPhone = (phone: string) =>
  [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find(c => phone.startsWith(c.dial))?.name

const GENDER_OPTIONS = [
  { value: 'Male',              label: 'Male',              icon: '👨' },
  { value: 'Female',            label: 'Female',            icon: '👩' },
  { value: 'Prefer not to say', label: 'Prefer not to say', icon: '🤐' },
]

const LEARNING_MODES = ['In person', 'Online', 'Both']

const MONTHS_LONG  = ['January','February','March','April','May','June','July','August','September','October','November','December']
const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const WEEK_DAYS    = ['Su','Mo','Tu','We','Th','Fr','Sa']

/* ── Country data ───────────────────────────────────── */

/* ── Helpers (unchanged) ────────────────────────────── */
function getStrength(pw: string) {
  let s = 0
  if (pw.length >= 8)           s++
  if (/[A-Z]/.test(pw))        s++
  if (/[0-9]/.test(pw))        s++
  if (/[^A-Za-z0-9]/.test(pw)) s++
  const map = [
    { label: '',       color: 'var(--color-border)' },
    { label: 'Weak',   color: 'var(--color-danger)' },
    { label: 'Fair',   color: 'var(--color-warning)' },
    { label: 'Good',   color: 'var(--color-primary)' },
    { label: 'Strong', color: 'var(--color-success)' },
  ]
  return { score: s, ...map[s] }
}

const ID_TYPES = [
  { value: 'Emirates ID',  label: 'Emirates ID',  icon: '🇦🇪' },
  { value: 'Passport',     label: 'Passport',     icon: '🛂' },
  { value: 'Residence ID', label: 'Residence ID', icon: '🪪' },
]

const MAX_FILE_BYTES = 3 * 1024 * 1024 // 3 MB — enforced on all document uploads

/* Shown when the phone will not let the page read a file it just picked
   (a cloud-only gallery item, a revoked permission). Said at pick time, where
   choosing again is one tap away. */
const UNREADABLE_PICK = 'We could not read that file from your phone. Please choose it again (or pick a different copy).'

/** Copy the picked (and shrunk) file into memory so it can still be sent at
    Submit, some screens later — see holdInMemory. null when unreadable. */
async function keepPicked(f: File): Promise<File | null> {
  try { return await holdInMemory(f) } catch { return null }
}

/* The server's upload allow-lists (backend/src/middleware/upload.middleware.ts),
   applied here FIRST so a wrong file is refused where it was picked and the
   document is named. Without this a HEIC photo or a .docx "scan" sailed
   through two screens and was refused at Submit by a sentence that named
   neither the file nor the step. */
const DOC_TYPES   = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
function fileTypeProblem(f: File, allowed: string[], what: string): string | null {
  if (allowed.includes(f.type)) return null
  if (/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name)) {
    return `${what} is a HEIC photo, which we cannot accept. Please choose a JPEG or PNG (on iPhone: Settings → Camera → Formats → Most Compatible).`
  }
  return `${what} must be a ${allowed.includes('application/pdf') ? 'JPEG, PNG or WebP image, or a PDF' : 'JPEG, PNG or WebP image'}.`
}

/* The SAME rule the server applies (zod's .email(), copied from its source),
   so an address this form accepts is never refused at Submit — after three
   uploads — as "Request validation failed". The old check was looser and
   let "ahmed.@gmail.com" and "ahmed@gmail.com." through. */
const EMAIL_RE = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i

/* Where each field the API can refuse lives, in the form's own words. A 422
   names fields by their payload key; the student needs the label, and to be
   taken to the page that asks for it. */
const REGISTER_FIELD_META: Record<string, { label: string; page: PageKey }> = {
  name:         { label: 'Full name',               page: 'contact' },
  email:        { label: 'Email address',           page: 'contact' },
  phone:        { label: 'Phone / WhatsApp',        page: 'contact' },
  gender:       { label: 'Gender',                  page: 'about' },
  dateOfBirth:  { label: 'Date of birth',           page: 'about' },
  nationality:  { label: 'Nationality',             page: 'about' },
  idType:       { label: 'ID type',                 page: 'identity' },
  idDocUrl:     { label: 'Photo of your ID',        page: 'identity' },
  passportUrl:  { label: 'Photo of your ID',        page: 'identity' },
  learningMode: { label: 'Learning mode',           page: 'learning' },
  programs:     { label: 'Programs',                page: 'learning' },
  emailCode:    { label: 'Email verification code', page: 'finish' },
}

/* ── Design tokens ─────────────────────────────────── */
const inputBase = fieldBox
const inputErr = fieldBoxBad

/* ── Sub-components ─────────────────────────────────── */
function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="ml-0.5 text-[13px] font-bold text-[var(--color-text-secondary)]">{label}</label>
      {children}
      <AnimatePresence>
        {error && (
          <motion.p data-field-error
            initial={{ opacity: 0, y: -4, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -4, height: 0 }}
            transition={{ duration: 0.15 }}
            className="ml-0.5 flex items-center gap-1 text-[13px] font-semibold text-[#DC2626]">
            <AlertCircle size={13} strokeWidth={2.5} className="flex-shrink-0" />
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

function Input({ error, className, ...props }: { error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(error ? inputErr : inputBase, className)}
    />
  )
}

function Select({ error, children, ...props }: { error?: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        {...props}
        className={cn(
          error ? inputErr : inputBase,
          'appearance-none cursor-pointer pr-9',
          !props.value && 'text-[var(--color-text-muted)]',
        )}>
        {children}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
    </div>
  )
}

/* ── CustomSelect — animated dropdown to replace native <select> ── */
function CustomSelect({ options, value, onChange, error, placeholder, icon: FieldIcon }: {
  options: { value: string; label: string; icon?: string }[]
  value: string
  onChange: (v: string) => void
  error?: string
  placeholder?: string
  icon?: React.ComponentType<{ size?: number; className?: string }>
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const selected = options.find(o => o.value === value)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const triggerCls = cn(
    'flex w-full items-center gap-2.5 rounded-[16px] border-2 border-b-4 bg-[var(--color-bg-surface)] px-4 py-3 text-left text-[15px] font-medium transition-colors duration-150',
    error
      ? open ? 'border-[var(--color-danger)]' : 'border-[var(--color-danger)]'
      : open ? 'border-[var(--color-primary)]' : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
  )

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} className={triggerCls}>
        {FieldIcon && !selected?.icon && (
          <FieldIcon size={14} className="flex-shrink-0 text-[var(--color-text-muted)]" />
        )}
        {selected ? (
          <>
            {selected.icon && (
              <span style={{ fontSize: 16, lineHeight: 1, flexShrink: 0 }}>{selected.icon}</span>
            )}
            <span className="flex-1 truncate font-medium text-[var(--color-text-primary)]">{selected.label}</span>
          </>
        ) : (
          <span className="flex-1 truncate text-[var(--color-text-muted)]">{placeholder ?? 'Select…'}</span>
        )}
        <ChevronDown size={13} className={cn('flex-shrink-0 text-[var(--color-text-muted)] transition-transform duration-150', open && 'rotate-180')} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className="pop-sheet absolute left-0 right-0 top-full z-[999] mt-1.5 overflow-hidden rounded-[20px] border-2 border-b-[5px] border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-lg">
            {options.map(opt => (
              <button key={opt.value} type="button"
                onClick={() => { onChange(opt.value); setOpen(false) }}
                className={cn(
                  'flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm transition-colors',
                  opt.value === value ? 'bg-[var(--color-primary-light)]' : 'hover:bg-[var(--color-bg-muted)]'
                )}>
                {opt.icon && (
                  <span style={{ fontSize: 16, lineHeight: 1, flexShrink: 0 }}>{opt.icon}</span>
                )}
                <span className={cn('flex-1', opt.value === value ? 'font-semibold text-[var(--color-primary)]' : 'text-[var(--color-text-secondary)]')}>
                  {opt.label}
                </span>
                {opt.value === value && <Check size={13} className="flex-shrink-0 text-[var(--color-primary)]" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── DatePicker — custom calendar replacing native <input type="date"> ── */
type PickerMode = 'day' | 'month' | 'year'

function DatePicker({ value, onChange, error, min, max, placeholder = 'Select date' }: {
  value: string; onChange: (v: string) => void; error?: string
  min?: string; max?: string; placeholder?: string
}) {
  const todayObj = new Date(); todayObj.setHours(0,0,0,0)
  const parsed   = value ? new Date(value + 'T00:00:00') : null
  const selected = parsed && !isNaN(parsed.getTime()) ? parsed : null
  const minDate  = min ? new Date(min  + 'T00:00:00') : null
  const maxDate  = max ? new Date(max  + 'T00:00:00') : null

  const initRef  = selected ?? (maxDate ?? todayObj)
  const [open,      setOpen]      = useState(false)
  const [mode,      setMode]      = useState<PickerMode>('day')
  const [viewYear,  setViewYear]  = useState(initRef.getFullYear())
  const [viewMonth, setViewMonth] = useState(initRef.getMonth())
  const [yearPage,  setYearPage]  = useState(Math.floor(initRef.getFullYear() / 12) * 12)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false); setMode('day')
      }
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const handleOpen = () => {
    if (!open) {
      const ref = selected ?? (maxDate ?? todayObj)
      setViewYear(ref.getFullYear()); setViewMonth(ref.getMonth())
      setYearPage(Math.floor(ref.getFullYear() / 12) * 12)
      setMode('day')
    }
    setOpen(o => !o)
  }

  const toStr = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`

  const isDisabled = (d: Date) => !!(
    (minDate && d < minDate) || (maxDate && d > maxDate)
  )
  const isSelected = (d: Date) => !!(selected && toStr(d) === toStr(selected))
  const isToday    = (d: Date) => toStr(d) === toStr(todayObj)

  const handleSelect = (d: Date) => {
    if (isDisabled(d)) return
    onChange(toStr(d)); setOpen(false); setMode('day')
  }

  const prevMonth = () => viewMonth === 0  ? (setViewMonth(11), setViewYear(y=>y-1)) : setViewMonth(m=>m-1)
  const nextMonth = () => viewMonth === 11 ? (setViewMonth(0),  setViewYear(y=>y+1)) : setViewMonth(m=>m+1)

  const firstDow  = new Date(viewYear, viewMonth, 1).getDay()
  const daysInMon = new Date(viewYear, viewMonth + 1, 0).getDate()
  const cells: (Date|null)[] = [
    ...Array(firstDow).fill(null),
    ...Array.from({length: daysInMon}, (_,i) => new Date(viewYear, viewMonth, i+1)),
  ]

  const yearList = Array.from({length: 12}, (_, i) => yearPage + i)

  const displayValue = selected
    ? `${String(selected.getDate()).padStart(2,'0')} ${MONTHS_SHORT[selected.getMonth()]} ${selected.getFullYear()}`
    : ''

  const triggerCls = cn(
    'flex w-full items-center gap-2.5 rounded-[16px] border-2 border-b-4 bg-[var(--color-bg-surface)] px-4 py-3 text-left text-[15px] font-medium transition-colors duration-150',
    error
      ? open ? 'border-[var(--color-danger)]' : 'border-[var(--color-danger)]'
      : open ? 'border-[var(--color-primary)]' : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
  )

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" onClick={handleOpen} className={triggerCls}>
        <Calendar size={14} className="flex-shrink-0 text-[var(--color-text-muted)]" />
        {displayValue
          ? <span className="flex-1 font-medium text-[var(--color-text-primary)]">{displayValue}</span>
          : <span className="flex-1 text-[var(--color-text-muted)]">{placeholder}</span>
        }
        <ChevronDown size={13} className={cn('flex-shrink-0 text-[var(--color-text-muted)] transition-transform duration-150', open && 'rotate-180')} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className="pop-sheet absolute left-0 top-full z-[999] mt-1.5 w-80 max-w-[calc(100vw-2rem)] select-none overflow-hidden rounded-[20px] border-2 border-b-[5px] border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-lg">

            {mode === 'day' && (<>
              <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #F1F3F8' }}>
                <button type="button" onClick={prevMonth}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-secondary)]">
                  <ChevronLeft size={14} />
                </button>
                <button type="button"
                  onClick={() => { setYearPage(Math.floor(viewYear/12)*12); setMode('year') }}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-bold text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-muted)]">
                  {MONTHS_LONG[viewMonth]} {viewYear}
                  <ChevronDown size={11} className="text-[var(--color-text-muted)]" />
                </button>
                <button type="button" onClick={nextMonth}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-secondary)]">
                  <ChevronRight size={14} />
                </button>
              </div>
              <div className="grid grid-cols-7 px-3 pt-3 pb-1">
                {WEEK_DAYS.map(d => (
                  <div key={d} className="flex items-center justify-center text-[10px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5 px-3 pb-3">
                {cells.map((d, i) => {
                  if (!d) return <div key={`e${i}`} className="h-10" />
                  const dis = isDisabled(d), sel = isSelected(d), tod = isToday(d)
                  return (
                    <button key={d.getTime()} type="button" onClick={() => handleSelect(d)} disabled={dis}
                      className={cn(
                        /* 40px, not 32 — a date-of-birth picker gets scrubbed
                           through many months/years, and 32px cells packed
                           edge-to-edge are exactly the kind of target a thumb
                           mis-hits on a real phone. */
                        'mx-auto flex h-10 w-10 items-center justify-center rounded-full text-xs font-medium transition-all',
                        sel  ? 'bg-[var(--color-primary)] text-white'
                        : tod ? 'border-2 border-blue-500 text-[var(--color-primary)] hover:bg-[var(--color-hover)]'
                        : dis ? 'cursor-not-allowed text-gray-200'
                        :       'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]'
                      )}>
                      {d.getDate()}
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center justify-between px-4 py-2.5" style={{ borderTop: '1px solid #F1F3F8' }}>
                <button type="button" onClick={() => onChange('')}
                  className="text-xs text-[var(--color-text-muted)] transition-colors hover:text-red-400">Clear</button>
                <button type="button"
                  onClick={() => !isDisabled(todayObj) && handleSelect(todayObj)}
                  className={cn('text-xs font-semibold transition-colors',
                    isDisabled(todayObj) ? 'cursor-not-allowed text-[var(--color-text-muted)]' : 'text-[var(--color-primary)] hover:text-[var(--color-primary)]')}>
                  Today
                </button>
              </div>
            </>)}

            {mode === 'year' && (<>
              <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #F1F3F8' }}>
                <button type="button" onClick={() => setYearPage(p => p - 12)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-muted)]">
                  <ChevronLeft size={14} />
                </button>
                <span className="text-sm font-bold text-[var(--color-text-primary)]">{yearPage} – {yearPage + 11}</span>
                <button type="button" onClick={() => setYearPage(p => p + 12)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-muted)]">
                  <ChevronRight size={14} />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-4">
                {yearList.map(yr => (
                  <button key={yr} type="button"
                    onClick={() => { setViewYear(yr); setMode('month') }}
                    className={cn(
                      'rounded-xl py-2.5 text-sm font-semibold transition-all',
                      yr === viewYear ? 'bg-[var(--color-primary)] text-white shadow-sm' : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]'
                    )}>
                    {yr}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setMode('day')}
                className="w-full py-2 text-xs text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text-secondary)]"
                style={{ borderTop: '1px solid #F1F3F8' }}>
                ← Back to calendar
              </button>
            </>)}

            {mode === 'month' && (<>
              <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #F1F3F8' }}>
                <button type="button" onClick={() => setViewYear(y => y - 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-muted)]">
                  <ChevronLeft size={14} />
                </button>
                <span className="text-sm font-bold text-[var(--color-text-primary)]">{viewYear}</span>
                <button type="button" onClick={() => setViewYear(y => y + 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-muted)]">
                  <ChevronRight size={14} />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-4">
                {MONTHS_SHORT.map((m, i) => (
                  <button key={m} type="button"
                    onClick={() => { setViewMonth(i); setMode('day') }}
                    className={cn(
                      'rounded-xl py-2.5 text-sm font-semibold transition-all',
                      i === viewMonth && viewYear === (selected?.getFullYear() ?? -1)
                        ? 'bg-[var(--color-primary)] text-white shadow-sm'
                        : i === viewMonth
                        ? 'border border-blue-300 text-[var(--color-primary)]'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]'
                    )}>
                    {m}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setMode('year')}
                className="w-full py-2 text-xs text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text-secondary)]"
                style={{ borderTop: '1px solid #F1F3F8' }}>
                ← Back to years
              </button>
            </>)}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── PhoneInput ─────────────────────────────────────── */
function PhoneInput({ value, onChange, error, placeholder = '50 000 0000' }: {
  value: string; onChange: (v: string) => void; error?: string; placeholder?: string
}) {
  const hasErr = !!error
  const [open, setOpen]       = useState(false)
  const [search, setSearch]   = useState('')
  const [focused, setFocused] = useState(false)
  const wrapRef   = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const parsed = (() => {
    if (!value) return { dial: '+971', local: '' }
    const sorted = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length)
    for (const c of sorted) {
      if (value.startsWith(c.dial)) return { dial: c.dial, local: value.slice(c.dial.length) }
    }
    return { dial: '+971', local: value }
  })()

  const selectedCountry = COUNTRIES.find(c => c.dial === parsed.dial) ?? COUNTRIES.find(c => c.name === 'United Arab Emirates')!
  const filtered = COUNTRIES.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) || c.dial.includes(search)
  )

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false); setSearch('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    if (open) setTimeout(() => searchRef.current?.focus(), 40)
  }, [open])

  const handleLocal = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 13)
    onChange(parsed.dial + digits)
  }

  const handleDial = (dial: string) => {
    onChange(dial + parsed.local)
    setOpen(false); setSearch('')
  }

  const isActive = open || focused
  const wrapCls = cn(
    'flex rounded-[16px] border-2 border-b-4 bg-[var(--color-bg-surface)] transition-colors duration-150',
    hasErr
      ? isActive ? 'border-[var(--color-danger)]' : 'border-[var(--color-danger)]'
      : isActive ? 'border-[var(--color-primary)]' : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
  )

  return (
    <div ref={wrapRef} className="relative">
      <div className={wrapCls}>
        {/* Flag + dial code button */}
        <button type="button" onClick={() => setOpen(o => !o)}
          className="flex flex-shrink-0 items-center gap-1.5 rounded-l-[14px] bg-[var(--color-bg-muted)] px-3 py-3 transition-colors hover:bg-[var(--color-bg-muted)]"
          style={{ borderRight: '1px solid var(--color-border)' }}>
          <span style={{ fontSize: 16, lineHeight: 1 }}>{selectedCountry.flag}</span>
          <span className="text-sm font-semibold text-[var(--color-text-secondary)] tabular-nums">{parsed.dial}</span>
          <ChevronDown size={11} className={cn('text-[var(--color-text-muted)] transition-transform duration-150', open && 'rotate-180')} />
        </button>

        {/* Number input */}
        <input
          type="tel"
          value={parsed.local}
          placeholder={placeholder}
          onChange={e => handleLocal(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className="min-w-0 flex-1 rounded-r-[14px] border-0 bg-transparent px-3 py-3 text-[15px] font-medium text-[var(--color-text-primary)] outline-none placeholder:text-[var(--color-text-muted)]"
        />
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className="pop-sheet absolute left-0 top-full z-[999] mt-1.5 overflow-hidden rounded-[20px] border-2 border-b-[5px] border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-lg"
            /* A fixed 300px panel anchored to the field's left edge runs past
               the right edge of the viewport on a narrow phone (iPhone SE,
               older Android at 320-360px) once the field itself isn't flush
               against the screen edge. Clamping to the viewport keeps the
               whole search box and list reachable without horizontal scroll. */
            style={{ width: 300, maxWidth: 'calc(100vw - 2rem)' }}>
            {/* Search */}
            <div className="border-b border-[var(--color-border)] p-2.5">
              <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-muted)] px-2.5 py-1.5">
                <Search size={12} className="text-[var(--color-text-muted)] flex-shrink-0" />
                <input ref={searchRef} value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search country or code…"
                  inputMode="search" enterKeyHint="search"
                  className="min-w-0 flex-1 border-0 !bg-transparent text-xs text-[var(--color-text-secondary)] outline-none placeholder:text-[var(--color-text-muted)]" />
                {search && (
                  <button type="button" onClick={() => setSearch('')} aria-label="Clear search"
                    className="-mr-1 flex h-8 w-8 flex-shrink-0 items-center justify-center text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]">
                    <X size={11} />
                  </button>
                )}
              </div>
            </div>
            {/* List */}
            <div className="overflow-y-auto" style={{ maxHeight: 220 }}>
              {filtered.length === 0
                ? <p className="py-5 text-center text-xs text-[var(--color-text-muted)]">No results</p>
                : filtered.map(c => (
                  <button key={c.name} type="button" onClick={() => handleDial(c.dial)}
                    className={cn(
                      'flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors',
                      c.dial === parsed.dial ? 'bg-[var(--color-primary-light)]' : 'hover:bg-[var(--color-bg-muted)]'
                    )}>
                    <span style={{ fontSize: 16, lineHeight: 1, flexShrink: 0 }}>{c.flag}</span>
                    <span className="flex-1 truncate text-xs text-[var(--color-text-secondary)]">{c.name}</span>
                    <span className="font-mono text-[10px] text-[var(--color-text-muted)]">{c.dial}</span>
                    {c.dial === parsed.dial && <Check size={11} className="flex-shrink-0 text-[var(--color-primary)]" />}
                  </button>
                ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── CountryPicker ──────────────────────────────────── */
function CountryPicker({ value, onChange, error, placeholder = 'Search and select country…' }: {
  value: string; onChange: (v: string) => void; error?: string; placeholder?: string
}) {
  const hasErr = !!error
  const [open, setOpen]     = useState(false)
  const [search, setSearch] = useState('')
  const wrapRef   = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const selected = COUNTRIES.find(c => c.name === value)
  const filtered = COUNTRIES.filter(c => c.name.toLowerCase().includes(search.toLowerCase()))

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false); setSearch('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    if (open) setTimeout(() => searchRef.current?.focus(), 40)
  }, [open])

  const triggerCls = cn(
    'flex w-full items-center gap-2 rounded-[16px] border-2 border-b-4 bg-[var(--color-bg-surface)] px-4 py-3 text-left text-[15px] font-medium transition-colors duration-150',
    hasErr
      ? open ? 'border-[var(--color-danger)]' : 'border-[var(--color-danger)]'
      : open ? 'border-[var(--color-primary)]' : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
  )

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} className={triggerCls}>
        {selected ? (
          <>
            <span style={{ fontSize: 18, lineHeight: 1, flexShrink: 0 }}>{selected.flag}</span>
            <span className="flex-1 truncate text-[var(--color-text-primary)]">{selected.name}</span>
          </>
        ) : (
          <span className="flex-1 truncate text-[var(--color-text-muted)]">{placeholder}</span>
        )}
        <ChevronDown size={14} className={cn('flex-shrink-0 text-[var(--color-text-muted)] transition-transform duration-150', open && 'rotate-180')} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className="pop-sheet absolute left-0 right-0 top-full z-[999] mt-1.5 overflow-hidden rounded-[20px] border-2 border-b-[5px] border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-lg">
            {/* Search */}
            <div className="border-b border-[var(--color-border)] p-2.5">
              <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-muted)] px-2.5 py-1.5">
                <Search size={12} className="text-[var(--color-text-muted)] flex-shrink-0" />
                <input ref={searchRef} value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search country…"
                  inputMode="search" enterKeyHint="search"
                  className="min-w-0 flex-1 border-0 !bg-transparent text-xs text-[var(--color-text-secondary)] outline-none placeholder:text-[var(--color-text-muted)]" />
                {search && (
                  <button type="button" onClick={() => setSearch('')} aria-label="Clear search"
                    className="-mr-1 flex h-8 w-8 flex-shrink-0 items-center justify-center text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]">
                    <X size={11} />
                  </button>
                )}
              </div>
            </div>
            {/* List */}
            <div className="overflow-y-auto" style={{ maxHeight: 220 }}>
              {filtered.length === 0
                ? <p className="py-5 text-center text-xs text-[var(--color-text-muted)]">No countries found</p>
                : filtered.map(c => (
                  <button key={c.name} type="button"
                    onClick={() => { onChange(c.name); setOpen(false); setSearch('') }}
                    className={cn(
                      'flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors',
                      c.name === value ? 'bg-[var(--color-primary-light)]' : 'hover:bg-[var(--color-bg-muted)]'
                    )}>
                    <span style={{ fontSize: 17, lineHeight: 1, flexShrink: 0 }}>{c.flag}</span>
                    <span className="flex-1 text-sm text-[var(--color-text-secondary)]">{c.name}</span>
                    {c.name === value && <Check size={13} className="flex-shrink-0 text-[var(--color-primary)]" />}
                  </button>
                ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── FileDropzone ───────────────────────────────────── */
function FileDropzone({ label, accept, file, onFile, onClear, hint, processing, error, preview }: {
  label: string; accept: string; file: File | null
  /* Async: the caller compresses an oversized image before validating size,
     which takes real time on a phone — FileDropzone doesn't await this
     itself, it just shows `processing` while the caller's own state says so. */
  onFile: (f: File) => void | Promise<void>; onClear: () => void; hint?: string
  processing?: boolean; error?: string
  /** A picture of the chosen file. */
  preview?: string | null
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  return (
    <div className="flex flex-col gap-1.5">
      <span className={labelText}>{label}</span>
      <div className="relative">
        <button type="button" disabled={processing} onClick={() => ref.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
          className={cn(
            'flex w-full items-center gap-3 rounded-[16px] border-2 p-3 text-left transition-colors',
            file ? 'border-b-4 border-solid pr-14' : 'border-dashed',
            error ? 'border-[var(--color-danger)]' : dragging ? 'border-[var(--color-primary)]' : 'border-[var(--color-border-strong)] hover:border-[var(--color-primary)]',
            dragging ? 'bg-[var(--color-primary-light)]' : 'bg-[var(--color-bg-surface)]',
          )}>
          <span className={cn('flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden bg-[var(--color-primary-light)] text-[var(--color-primary)] rounded-xl')}>
            {processing ? <Spinner size={22} />
              /* eslint-disable-next-line @next/next/no-img-element -- a local preview (blob:) */
              : preview ? <img src={preview} alt="" className="h-full w-full object-cover" />
              : file ? <FileText size={24} /> : <CloudUpload size={26} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-bold text-[var(--color-text-primary)]">
              {processing ? 'Preparing…' : file ? file.name : dragging ? 'Drop it here' : 'Choose or drop a file'}
            </span>
            <span className="block text-xs font-medium text-[var(--color-text-muted)]">
              {file && !processing ? `${Math.max(1, Math.round(file.size / 1024))} KB · Replace` : hint}
            </span>
          </span>
        </button>
        {file && !processing && (
          <button type="button" onClick={onClear} aria-label={`Remove ${label}`}
            className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-red-50 hover:text-red-500">
            <X size={16} />
          </button>
        )}
      </div>
      {error && (
        <p data-field-error className="ml-0.5 flex items-center gap-1 text-[13px] font-semibold text-[#DC2626]">
          <AlertCircle size={13} strokeWidth={2.5} className="shrink-0" />{error}
        </p>
      )}
      {/* value reset: after Clear, or after a refused file, choosing the SAME
          file again fires no change event unless the input forgets it — the
          student saw an empty box, no message, and Continue said "required". */}
      <input ref={ref} type="file" accept={accept} className="hidden"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
    </div>
  )
}

/** A titled card that groups a page's fields. */
function Section({ icon: Icon, title, note, children }: { icon: LucideIcon; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="card-lip flex flex-col gap-3.5 p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-primary-light)] text-[var(--color-primary)]"><Icon size={17} /></span>
        <h2 className="flex-1 text-lg">{title}</h2>
        {note && <span className="text-xs font-bold text-[var(--color-primary)]">{note}</span>}
      </div>
      {children}
    </section>
  )
}

/** One segment a page, filling as you go. */
function Stepper({ page }: { page: number }) {
  return (
    <div role="progressbar" aria-valuemin={1} aria-valuemax={PAGES.length} aria-valuenow={page + 1} aria-label={`Page ${page + 1} of ${PAGES.length}`} className="flex flex-col gap-2.5">
      <div className="flex gap-1">
        {PAGES.map((p, i) => (
          <div key={p.key} className="h-2 flex-1 overflow-hidden rounded bg-[var(--color-border)]">
            <div className="h-full origin-left rounded bg-[var(--color-primary)] transition-transform duration-[420ms] ease-out" style={{ transform: `scaleX(${i <= page ? 1 : 0})` }} />
          </div>
        ))}
      </div>
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-bold uppercase tracking-[0.06em] text-[var(--color-primary)]">{PAGES[page].name}</span>
        <span className="text-[13px] font-medium text-[var(--color-text-muted)]">{page + 1} of {PAGES.length}</span>
      </div>
    </div>
  )
}

/* ── Main component ─────────────────────────────────── */
export function RegisterForm({ onSwitch, lockFull = false }: { onSwitch: () => void; lockFull?: boolean }) {
  const [page,          setPage]          = useState(0)
  const pg = PAGES[page].key
  const topRef = useRef<HTMLDivElement>(null)
  const [data,          setData]          = useState<FormData>(INITIAL)
  const [errors,        setErrors]        = useState<FieldErrors>({})
  const [loading,       setLoading]       = useState(false)
  const [apiErr,        setApiErr]        = useState<string | null>(null)
  /* The code behind apiErr. EMAIL_TAKEN is the one whose remedy is not on
     this form at all — it is the Sign in screen — so the banner offers it. */
  const [apiErrCode,    setApiErrCode]    = useState<string | null>(null)
  /* Email verification instead of a password (2026-10-23). */
  const [emailCode,   setEmailCode]   = useState('')
  const [codeSentTo,  setCodeSentTo]  = useState('')
  const [codeSending, setCodeSending] = useState(false)
  const [codeNote,    setCodeNote]    = useState('')
  const [idBusy,        setIdBusy]        = useState(false)
  const [idPreview,     setIdPreview]     = useState<string | null>(null)
  const [showTerms,     setShowTerms]     = useState(false)
  /* Which terms the dialog shows — kept after closing so the exit animation does not swap text. */
  const [termsVariant,  setTermsVariant]  = useState<'general' | 'cma'>('general')
  const openTerms = (v: 'general' | 'cma') => { setTermsVariant(v); setShowTerms(true) }

  /* Set by next()/submit() when validation refuses. The refused field can be a
     screen-height above the button on a phone, and with nothing scrolling it into view the button simply
     looked dead. The effect covers a refusal on the current page; the page
     panel's onAnimationComplete covers a guard that also changed the page,
     because the new page's fields do not exist until it has animated in. */
  const scrollToErrorRef = useRef(false)
  const scrollToFirstError = () => {
    if (!scrollToErrorRef.current) return
    const el = document.querySelector<HTMLElement>('[data-field-error]')
    if (!el) return
    scrollToErrorRef.current = false
    ;(el.parentElement ?? el).scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  useEffect(scrollToFirstError, [errors])

  // ── Registration mode ────────────────────────────────
  const [mode, setMode] = useState<'express' | 'full'>(lockFull ? 'full' : 'express')

  // ── Express account form state ───────────────────────
  const [expressData, setExpressData] = useState({
    name: '', email: '', organizationSlug: '' as '' | 'dubai' | 'bangalore', homeCountry: '', password: '', termsAccepted: false,
  })
  const [expressErrors, setExpressErrors] = useState<{
    name?: string; email?: string; organizationSlug?: string; homeCountry?: string;
    password?: string; termsAccepted?: string
  }>({})
  const [expressLoading, setExpressLoading] = useState(false)
  const [expressApiErr,  setExpressApiErr]  = useState<string | null>(null)
  const [expressShowPw,  setExpressShowPw]  = useState(false)

  const setEx = (k: keyof typeof expressData, v: unknown) => {
    setExpressData(d => ({ ...d, [k]: v }))
    setExpressErrors(e => ({ ...e, [k]: undefined }))
  }

  const set = (k: keyof FormData, v: unknown) => {
    setData(d => ({
      ...d, [k]: v,
      /* Picking CMA (US) after ticking the terms adds the CMA terms to what
         was agreed — so the tick has to be given again, against both. */
      ...(k === 'programs' && d.termsAccepted && !d.programs.includes(CMA_PROGRAM_ID) && (v as string[]).includes(CMA_PROGRAM_ID)
        ? { termsAccepted: false } : {}),
    }))
    setErrors(e => ({ ...e, [k]: undefined }))
  }
  const wantsCma = data.programs.includes(CMA_PROGRAM_ID)

  /* ── Validation ────────────────────────────────────── */
  function pageErrors(at: number): FieldErrors {
    const errs: FieldErrors = {}
    const key = PAGES[at].key

    if (key === 'contact') {
      const name = data.name.trim()
      if (!name) errs.name = 'Full name is required'
      else if (name.split(/\s+/).length < 2) errs.name = 'Enter your first and last name'
      else if (!/^[a-zA-Z\s\-'\.]+$/.test(name)) errs.name = 'Name must contain letters only'

      if (!data.email.trim()) errs.email = 'Email is required'
      else if (!EMAIL_RE.test(data.email.trim())) errs.email = 'Enter a valid email address'

      /* Real numbering-plan validation (libphonenumber-js): PhoneInput always
         produces a dial code + digits string, and a length guess let through
         numbers that were the wrong length for the selected country. */
      if (!data.phone) errs.phone = 'Phone number is required'
      else if (!isValidPhoneNumber(data.phone)) errs.phone = 'Enter a valid phone number for the selected country'
    }

    if (key === 'about') {
      if (!data.gender) errs.gender = 'Please select gender'
      if (!data.dateOfBirth) {
        errs.dateOfBirth = 'Date of birth is required'
      } else {
        const dob = new Date(data.dateOfBirth)
        const now = new Date()
        const age = now.getFullYear() - dob.getFullYear()
          - ((now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())) ? 1 : 0)
        if (isNaN(dob.getTime())) errs.dateOfBirth = 'Enter a valid date'
        else if (age < 10)        errs.dateOfBirth = 'You must be at least 10 years old'
        else if (age > 100)       errs.dateOfBirth = 'Enter a valid date of birth'
      }
      if (!data.nationality) errs.nationality = 'Please select your nationality'
    }

    if (key === 'identity') {
      if (!data.idType) errs.idType = 'Please select your ID'
      if (!data.idFile) errs.idFile = 'Add a photo of your ID'
      else if (data.idFile.size > MAX_FILE_BYTES) errs.idFile = 'The photo of your ID must not exceed 3 MB'
    }

    if (key === 'learning') {
      if (!data.learningMode) errs.learningMode = 'Please choose how you want to learn'
      if (data.programs.length === 0) errs.programs = 'Please select at least one program'
    }

    if (key === 'finish') {
      /* No password (2026-10-23): the emailed code proves the address instead. */
      if (!/^\d{6}$/.test(emailCode.trim())) errs.emailCode = codeSentTo ? 'Enter the 6-digit code from your email' : 'Verify your email — tap “Send code”'
      if (!data.termsAccepted) errs.termsAccepted = 'You must accept the terms to continue'
    }

    return errs
  }

  const goTo = (p: number) => { setPage(p); topRef.current?.scrollIntoView({ block: 'start' }) }

  function next() {
    const errs = pageErrors(page)
    setErrors(errs)
    if (Object.keys(errs).length) { scrollToErrorRef.current = true; return }
    setApiErr(null); setApiErrCode(null)
    goTo(page + 1)
  }
  function back() { setErrors({}); setApiErr(null); setApiErrCode(null); goTo(page - 1) }

  /* ── Submit ─────────────────────────────────────────── */
  async function submit() {
    /* Every page again — something may have changed since it was passed — and
       to the first with a problem. Nothing is uploaded before. */
    for (let p = 0; p <= LAST_PAGE; p++) {
      const errs = pageErrors(p)
      if (Object.keys(errs).length) {
        setErrors(errs); scrollToErrorRef.current = true
        if (p !== page) setPage(p)
        return
      }
    }
    if (!data.idFile) return // refused above; says so to the type checker

    setLoading(true); setApiErr(null); setApiErrCode(null)
    try {
      /* The ID goes up BEFORE the account is created (M-05): POST
         /uploads/signup-doc needs no session, and the register payload carries
         the reference, so a sign-up that returns no session (verification
         first) still keeps the document. `kyc` is the private prefix, never
         served directly. */
      const idUrl = await uploadSignupDoc(data.idFile, 'kyc', 'photo of your ID')

      /* Longer than the app's usual 15s: the last step of the form, on a
         connection that has just carried a file up; losing it to the clock
         discards everything the student typed. */
      const country = countryOfPhone(data.phone)
      const reg = await api.post('/auth/register', {
        name:             data.name.trim(),
        email:            data.email.trim().toLowerCase(),
        emailCode:        emailCode.trim(),
        organizationSlug: country === 'India' ? 'bangalore' : 'dubai',
        phoneCountry:     country,
        enrollmentApplication: {
          phone: data.phone, gender: data.gender, dateOfBirth: data.dateOfBirth,
          nationality: data.nationality, idType: data.idType,
          /* A passport is both documents, as the sales CRMs' sign-up has it. */
          idDocUrl: idUrl, ...(data.idType === 'Passport' ? { passportUrl: idUrl } : {}),
          learningMode: data.learningMode, programs: data.programs,
        },
      }, { timeout: 45_000 })

      /* Verification-first mode issues no session, and nothing after this point
         needs one — the ID was stored above and travelled in with the
         register payload, so both branches below are complete accounts. */
      if (reg.data?.data?.verificationRequired) {
        /* Keep where they were going (an /explore course's checkout) for after they sign in. */
        { const from = new URLSearchParams(window.location.search).get('from')
          window.location.href = `/login?verify=sent${from ? `&from=${encodeURIComponent(from)}` : ''}` }
        return
      }

      window.location.href = returnTo()
    } catch (err: unknown) {
      /* A picked file the phone will no longer let us read. Clear it and take
         the student to its box: choosing it again is the only fix. */
      if (err instanceof UnreadableFileError) {
        setApiErr(err.message); setApiErrCode(null); setLoading(false)
        set('idFile', null); setIdPreview(null)
        setErrors(e => ({ ...e, idFile: 'Please choose the photo of your ID again.' }))
        scrollToErrorRef.current = true; setPage(pageAt('identity'))
        return
      }
      const response = (err as { response?: { status?: number; data?: { error?: { message?: string; code?: string; details?: unknown } } } })?.response
      const resp = response?.data?.error
      const code = resp?.code
      /* A 422 puts the refused fields in details[] and the generic
         "Request validation failed" in message. Say which box, and open the
         page that asks for it: the student is on the last page and the box is
         usually on an early one. */
      const refused: number[] = []
      const named = [...new Set((Array.isArray(resp?.details) ? (resp.details as unknown[]) : [])
        .map(d => {
          const key  = String((d as { field?: unknown })?.field ?? '').replace(/^enrollmentApplication\./, '')
          const meta = REGISTER_FIELD_META[key]
          const why  = String((d as { message?: unknown })?.message ?? '').replace(/\.$/, '')
          if (meta) refused.push(pageAt(meta.page))
          return meta ? `${meta.label}${why ? ` — ${why}` : ''}` : ''
        })
        .filter(Boolean))]
      /* An error the API SENT wins: it knows what was wrong. Only when there
         is no response at all do we describe the transport, so the student
         never reads "Failed to fetch" or "Network Error" — neither of which
         is a sentence about them or their form. The uploader above already
         returns prose, so its message passes through untouched. A status with
         no envelope — nginx's 502 page, a proxy's text error — gets the
         sentence describeStatus already has, not axios's own "Request failed
         with status code 502". */
      const msg  = named.length
        ? `Please check ${named.join('; ')} — then submit again.`
        : resp?.message
          ?? describeTransportError(err)
          ?? (response?.status ? describeStatus(response.status) : undefined)
          ?? (err instanceof Error ? err.message : undefined)
          ?? 'Registration failed. Please try again.'
      /* The code is on this page: say it under its boxes. */
      if (code === 'INVALID_CODE') {
        setErrors({ emailCode: resp?.message ?? 'That code is not right.' }); setLoading(false)
        scrollToErrorRef.current = true
        return
      }
      /* Everything else goes beside the button, which is on screen on every page. */
      setApiErr(msg)
      setApiErrCode(code ?? null)
      setLoading(false)
      if (refused.length) goTo(Math.min(...refused))
    }
  }

  async function submitExpress() {
    const errs: typeof expressErrors = {}
    const name = expressData.name.trim()

    /* Name */
    if (!name) errs.name = 'Full name is required'
    else if (name.split(/\s+/).length < 2) errs.name = 'Enter your first and last name'
    else if (!/^[a-zA-Z\s\-'\.]+$/.test(name)) errs.name = 'Name must contain letters only'

    /* Email */
    if (!expressData.email.trim()) errs.email = 'Email is required'
    else if (!EMAIL_RE.test(expressData.email.trim())) errs.email = 'Enter a valid email address'

    /* Preferred learning center */
    if (!expressData.organizationSlug) errs.organizationSlug = 'Please select your preferred learning center'

    /* Country */
    if (!expressData.homeCountry) errs.homeCountry = 'Please select your country'

    /* Password */
    if (!expressData.password) errs.password = 'Password is required'
    else if (expressData.password.length < 8) errs.password = 'At least 8 characters required'
    else if (!/[A-Z]/.test(expressData.password)) errs.password = 'Must include an uppercase letter'
    else if (!/[0-9]/.test(expressData.password)) errs.password = 'Must include a number'

    /* Terms */
    if (!expressData.termsAccepted) errs.termsAccepted = 'You must accept the terms to continue'

    setExpressErrors(errs)
    if (Object.keys(errs).length > 0) return

    setExpressLoading(true)
    setExpressApiErr(null)
    try {
      const reg = await api.post('/auth/register', {
        name,
        email:            expressData.email.trim().toLowerCase(),
        password:         expressData.password,
        signupType:       'express',
        organizationSlug: expressData.organizationSlug,
        enrollmentApplication: {
          homeCountry: expressData.homeCountry,
        },
      })
      /* Verification-first mode returns no session (M-05) — the same answer a taken address gets. Send the user to sign-in with a note rather than to a page that would bounce them straight back. */
      if (reg.data?.data?.verificationRequired) {
        /* Keep where they were going (an /explore course's checkout) for after they sign in. */
        { const from = new URLSearchParams(window.location.search).get('from')
          window.location.href = `/login?verify=sent${from ? `&from=${encodeURIComponent(from)}` : ''}` }
        return
      }

      window.location.href = returnTo()
    } catch (err: unknown) {
      const response = (err as { response?: { status?: number; data?: { error?: { message?: string; code?: string } } } })?.response
      const resp = response?.data?.error
      const code = resp?.code
      const msg  = resp?.message
        ?? describeTransportError(err)
        ?? (response?.status ? describeStatus(response.status) : undefined)
        ?? (err instanceof Error ? err.message : undefined)
        ?? 'Registration failed. Please try again.'
      if (code === 'EMAIL_TAKEN') {
        setExpressErrors(e => ({ ...e, email: msg }))
      } else {
        setExpressApiErr(msg)
      }
      setExpressLoading(false)
    }
  }

  const sendEmailCode = async () => {
    const email = data.email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setCodeNote('Enter a valid email address first (Contact).'); return }
    setCodeSending(true); setCodeNote('')
    try {
      await api.post('/auth/register/code', { email })
      setCodeSentTo(email); setEmailCode('')
      setCodeNote('Code sent — check your inbox (and spam folder).')
    } catch (err: any) {
      setCodeNote(err?.response?.data?.error?.message ?? 'We could not send the code. Please try again in a minute.')
    } finally { setCodeSending(false) }
  }

  /* ── Step content ───────────────────────────────────── */
  const pickId = async (f: File) => {
    const fail = (text: string) => setErrors(e => ({ ...e, idFile: text }))
    const problem = fileTypeProblem(f, DOC_TYPES, 'The photo of your ID')
    if (problem) { fail(problem); return }
    setErrors(e => ({ ...e, idFile: undefined }))
    setIdBusy(true)
    const compressed = await compressImageIfNeeded(f, MAX_FILE_BYTES)
    setIdBusy(false)
    if (compressed.size > MAX_FILE_BYTES) { fail('The photo of your ID must not exceed 3 MB'); return }
    const held = await keepPicked(compressed)
    if (!held) { fail(UNREADABLE_PICK); return }
    set('idFile', held)
    setIdPreview(held.type.startsWith('image/') ? URL.createObjectURL(held) : null)
  }

  function renderPage() {
    if (pg === 'contact') return (
      <Section icon={User} title="Contact">
        <Field label="Full name" error={errors.name}>
          <Input error={errors.name} value={data.name} placeholder="e.g. Ahmed Al Mansouri" maxLength={120} aria-label="Full name"
            autoComplete="name" enterKeyHint="next" onChange={e => set('name', e.target.value)} />
        </Field>
        <Field label="Email address" error={errors.email}>
          <Input error={errors.email} value={data.email} type="email" placeholder="you@example.com" aria-label="Email address"
            autoComplete="email" inputMode="email" enterKeyHint="next" onChange={e => set('email', e.target.value)} />
        </Field>
        <Field label="Phone / WhatsApp" error={errors.phone}>
          <PhoneInput value={data.phone} onChange={v => set('phone', v)} error={errors.phone} />
        </Field>
      </Section>
    )

    if (pg === 'about') return (
      <Section icon={IdCard} title="About you">
        <Field label="Gender" error={errors.gender}>
          <CustomSelect options={GENDER_OPTIONS} value={data.gender} onChange={v => set('gender', v)}
            error={errors.gender} placeholder="Choose…" />
        </Field>
        <Field label="Date of birth" error={errors.dateOfBirth}>
          <DatePicker value={data.dateOfBirth} onChange={v => set('dateOfBirth', v)} error={errors.dateOfBirth}
            max={new Date(new Date().setFullYear(new Date().getFullYear() - 10)).toISOString().split('T')[0]}
            placeholder="Choose…" />
        </Field>
        <Field label="Nationality" error={errors.nationality}>
          <CountryPicker value={data.nationality} onChange={v => set('nationality', v)} error={errors.nationality} placeholder="Choose…" />
        </Field>
      </Section>
    )

    if (pg === 'identity') return (
      <Section icon={ShieldCheck} title="Your ID">
        <Field label="Which ID will you use?" error={errors.idType}>
          <CustomSelect options={ID_TYPES} value={data.idType} onChange={v => set('idType', v)}
            error={errors.idType} placeholder="Choose…" icon={CreditCard} />
        </Field>
        <FileDropzone label="Photo of your ID" accept=".pdf,.jpg,.jpeg,.png,.webp" file={data.idFile} preview={idPreview} processing={idBusy}
          error={errors.idFile} hint="The side with your photo, clear and in full (JPG, PNG or PDF, max 3 MB)"
          onFile={pickId} onClear={() => { set('idFile', null); setIdPreview(null) }} />
      </Section>
    )

    if (pg === 'learning') return (
      <div className="flex flex-col gap-4">
      <Section icon={GraduationCap} title="How you want to learn">
        <Field label="Preferred learning mode" error={errors.learningMode}>
          <div className="flex flex-wrap gap-2">
            {LEARNING_MODES.map(m => (
              <button key={m} type="button" aria-pressed={data.learningMode === m} className="chip-lip" onClick={() => set('learningMode', m)}>{m}</button>
            ))}
          </div>
        </Field>
      </Section>
      <Section icon={Sparkles} title="Programs" note={data.programs.length ? `${data.programs.length} chosen` : undefined}>
        <Field label="Choose one or more" error={errors.programs}>
          <div className="flex flex-col gap-3">
            {PROGRAM_GROUPS.map(group => (
              <div key={group} className="flex flex-col gap-1.5">
                <p className="text-xs font-bold uppercase tracking-[0.04em] text-[var(--color-text-muted)]">{group}</p>
                <div className="flex flex-wrap gap-2">
                  {PROGRAMS.filter(p => p.group === group).map(p => {
                    const active = data.programs.includes(p.id)
                    return (
                      <button key={p.id} type="button" aria-pressed={active} className="chip-lip text-left"
                        onClick={() => set('programs', active ? data.programs.filter(x => x !== p.id) : [...data.programs, p.id])}>
                        {p.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </Field>
      </Section>
      </div>
    )

    /* finish */
    const email = data.email.trim()
    const sent = !!codeSentTo && codeSentTo === email.toLowerCase()
    const review: [string, string, PageKey][] = [
      ['Full name', data.name, 'contact'], ['Email address', email, 'contact'], ['Phone / WhatsApp', data.phone, 'contact'],
      ['Gender', data.gender, 'about'],
      ['Date of birth', data.dateOfBirth && new Date(`${data.dateOfBirth}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }), 'about'],
      ['Nationality', data.nationality, 'about'], ['ID', data.idType, 'identity'],
      ['Learning mode', data.learningMode, 'learning'], ['Programs', data.programs.map(programLabel).join(', '), 'learning'],
    ]
    return (
      <div className="flex flex-col gap-4">
        <Section icon={CheckCheck} title="Check your details">
          <div className="flex flex-col">
            {review.map(([label, value, at]) => (
              <button key={label} type="button" onClick={() => { setErrors({}); goTo(pageAt(at)) }}
                className="flex min-h-[44px] items-center gap-2.5 py-1.5 text-left transition-opacity hover:opacity-80">
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-[var(--color-text-muted)]">{label}</span>
                  <span className="line-clamp-2 break-words text-[15px] font-semibold text-[var(--color-text-primary)]">{value || '—'}</span>
                </span>
                <span className="text-sm font-bold text-[var(--color-primary)]">Edit</span>
              </button>
            ))}
          </div>
        </Section>

        <Section icon={KeyRound} title="Finish up">
          {/* Verify the email (2026-10-23) — sign-up has no password: a 6-digit code proves the address. With an
              account already on it, the verified code updates that account instead of "email already exists". */}
          <Field label="Verify your email" error={errors.emailCode}>
            <div className={cn('flex flex-col gap-3 rounded-[20px] border-2 p-3.5', errors.emailCode ? 'border-[var(--color-danger)]' : 'border-[var(--color-border)]')}>
              <p className="break-words text-[13px] font-medium leading-5 text-[var(--color-text-secondary)]">
                {sent
                  ? <>We sent a code to <strong className="text-[var(--color-text-primary)]">{codeSentTo}</strong>. It works for 10 minutes.</>
                  : <>We will email a 6-digit code to <strong className="text-[var(--color-text-primary)]">{email || 'your email'}</strong>. Enter it here to finish.</>}
              </p>
              {sent && <CodeBoxes label="6-digit code" value={emailCode} invalid={!!errors.emailCode}
                onChange={e => { setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setErrors(p => ({ ...p, emailCode: undefined })) }} />}
              <BigButton tone={sent ? 'secondary' : 'primary'} loading={codeSending} disabled={!email} onClick={() => void sendEmailCode()}>
                {sent ? 'Send a new code' : 'Send code'}
              </BigButton>
              {codeNote && <p role="status" className="text-[13px] font-medium text-[var(--color-text-secondary)]">{codeNote}</p>}
              <p className="text-xs font-medium text-[var(--color-text-muted)]">You sign in with a code emailed to you each time — there is no password to remember.</p>
            </div>
          </Field>

          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={data.termsAccepted}
              onChange={e => set('termsAccepted', e.target.checked)}
              className={cn('mt-0.5 h-6 w-6 flex-shrink-0 cursor-pointer rounded-md border-2 text-[#0057b8]', errors.termsAccepted ? 'border-[var(--color-danger)]' : 'border-[var(--color-primary)]')} />
            <span className="text-sm font-medium leading-5 text-[var(--color-text-secondary)]">
              I agree to Delta Institutions&apos;{' '}
              <button type="button" onClick={e => { e.preventDefault(); openTerms('general') }} className="font-bold text-[var(--color-primary)] hover:opacity-80">
                Terms &amp; Conditions
              </button>
              {wantsCma && <>
                , the Delta Commerce Academy{' '}
                <button type="button" onClick={e => { e.preventDefault(); openTerms('cma') }} className="font-bold text-[var(--color-primary)] hover:opacity-80">
                  CMA (US) Terms &amp; Conditions
                </button>
              </>}
              , Privacy Policy, and KHDA training regulations.
              I confirm the information provided is accurate and complete.
            </span>
          </label>
          {errors.termsAccepted && (
            <p data-field-error className="ml-0.5 flex items-center gap-1 text-[13px] font-semibold text-[#DC2626]">
              <AlertCircle size={13} strokeWidth={2.5} />{errors.termsAccepted}
            </p>
          )}
        </Section>
      </div>
    )
  }

  /* ── Render ─────────────────────────────────────────── */
  const expressStrength = getStrength(expressData.password)

  return (
    <div ref={topRef} className="flex flex-1 scroll-mt-6 flex-col gap-4 lg:min-h-[600px] lg:flex-none">

      {/* ── Mode tab switcher — not shown with lockFull, so nothing can select Express ── */}
      {!lockFull && (
      <div className="flex gap-1.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-muted)] p-1">
        <button
          type="button"
          onClick={() => setMode('express')}
          className={cn(
            'relative flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition-all duration-200',
            mode === 'express'
              ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-sm'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]'
          )}>
          <Zap size={14} className={cn('shrink-0', mode === 'express' ? 'text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]')} />
          {/* The label is the one thing here that must never wrap: with the
              badge alongside it, "Express Account" would otherwise break
              across two lines and make this tab taller than its neighbour. */}
          <span className="whitespace-nowrap">Express Account</span>
          {/* Dropped on phones. With neither label wrapping, the two tabs plus
              this badge need ~373px; a 375px screen gives the row 306, so
              keeping it would trade the fixed line-break for a horizontal
              scrollbar. From `sm` up the column is 400px and it fits with room
              to spare. A badge on the tab that is already visibly selected is
              the right thing to lose first. */}
          {mode === 'express' && (
            <span className="hidden shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-bold tracking-wide sm:inline-block"
              style={{ background: 'var(--color-primary-light)', color: 'var(--color-primary)' }}>
              Recommended
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMode('full')}
          className={cn(
            'flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition-all duration-200',
            mode === 'full'
              ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-sm'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]'
          )}>
          <FileText size={14} className={cn('shrink-0', mode === 'full' ? 'text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]')} />
          <span className="whitespace-nowrap">Full Registration</span>
        </button>
      </div>
      )}

      <AnimatePresence mode="wait">

        {/* ── Express Account form ─────────────────────── */}
        {mode === 'express' && (
          <motion.div key="express-form"
            initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="flex flex-col gap-4">

            <div>
              <h2 className="text-base font-bold text-[var(--color-text-primary)]">Create your account</h2>
              <p className="text-sm text-[var(--color-text-muted)]">Quick setup — just the essentials to get started</p>
            </div>

            {/* Name */}
            <Field label="Full Name *" error={expressErrors.name}>
              <div className="relative">
                <User size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
                <Input error={expressErrors.name} value={expressData.name}
                  placeholder="e.g. Ahmed Al Mansouri" maxLength={120} className="pl-9"
                  onChange={e => setEx('name', e.target.value)} />
              </div>
            </Field>

            {/* Email */}
            <Field label="Email Address *" error={expressErrors.email}>
              <div className="relative">
                <Mail size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
                <Input error={expressErrors.email} value={expressData.email}
                  type="email" placeholder="you@example.com" className="pl-9"
                  onChange={e => setEx('email', e.target.value)} />
              </div>
            </Field>

            {/* Preferred Learning Center — decides which office/organization the student joins */}
            <Field label="Preferred Learning Center *" error={expressErrors.organizationSlug}>
              <CustomSelect
                options={[
                  { value: 'dubai',     label: 'Dubai, UAE' },
                  { value: 'bangalore', label: 'Bangalore, India' },
                ]}
                value={expressData.organizationSlug}
                onChange={v => setEx('organizationSlug', v)}
                error={expressErrors.organizationSlug}
                placeholder="Select your preferred learning center…"
                icon={Building2}
              />
            </Field>

            {/* Country of Residence */}
            <Field label="Country of Residence *" error={expressErrors.homeCountry}>
              <CountryPicker value={expressData.homeCountry}
                onChange={v => setEx('homeCountry', v)}
                error={expressErrors.homeCountry}
                placeholder="Select your country of residence…" />
            </Field>

            {/* Password */}
            <Field label="Password *" error={expressErrors.password}>
              <div className="relative">
                <Lock size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
                <input
                  type={expressShowPw ? 'text' : 'password'}
                  value={expressData.password}
                  placeholder="Min. 8 chars, uppercase + number"
                  onChange={e => setEx('password', e.target.value)}
                  className={cn(expressErrors.password ? inputErr : inputBase, 'pl-9 pr-10')}
                />
                <button type="button" onClick={() => setExpressShowPw(x => !x)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)] transition-colors">
                  {expressShowPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              {expressData.password && (
                <div className="flex items-center gap-2 pt-0.5">
                  <div className="flex flex-1 gap-1">
                    {[1,2,3,4].map(i => (
                      <div key={i} className="h-1.5 flex-1 rounded-full transition-all duration-300"
                        style={{ background: i <= expressStrength.score ? expressStrength.color: 'var(--color-border)' }} />
                    ))}
                  </div>
                  <span className="text-[10px] font-bold" style={{ color: expressStrength.color }}>
                    {expressStrength.label}
                  </span>
                </div>
              )}
            </Field>

            {/* Terms */}
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-muted)] p-3.5 hover:border-blue-200 hover:bg-[var(--color-hover)]/40 transition-all">
              <input type="checkbox" checked={expressData.termsAccepted}
                onChange={e => setEx('termsAccepted', e.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 cursor-pointer rounded accent-blue-600" />
              <span className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
                I agree to Delta Institutions&apos;{' '}
                <button type="button" onClick={e => { e.preventDefault(); openTerms('general') }}
                  className="font-semibold transition-colors hover:opacity-80" style={{ color: 'var(--color-primary)' }}>
                  Terms &amp; Conditions
                </button>
                , Privacy Policy, and KHDA training regulations.
              </span>
            </label>
            {expressErrors.termsAccepted && (
              <p className="flex items-center gap-1 text-[11px] font-medium text-red-500">
                <AlertCircle size={10} strokeWidth={2.5} />{expressErrors.termsAccepted}
              </p>
            )}

            {/* API error */}
            <AnimatePresence>
              {expressApiErr && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                  className="flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
                  <AlertCircle size={15} className="flex-shrink-0" />
                  {expressApiErr}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Submit */}
            <button type="button" onClick={submitExpress} disabled={expressLoading}
              className="flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: 'var(--color-primary)', boxShadow: '0 4px 14px rgba(0,87,184,0.3)' }}>
              {expressLoading ? <><Spinner size={14} /> Creating Account…</> : 'Create Account & Continue'}
            </button>

          </motion.div>
        )}

        {/* ── Full Registration form ───────────────────── */}
        {mode === 'full' && (
          <motion.div key="full-form" exit={{ opacity: 0 }} className="flex flex-1 flex-col gap-4">
            <h1 className="text-[28px] leading-[34px]">Create your account</h1>
            <Stepper page={page} />

            <AnimatePresence mode="wait">
              <motion.div key={page}
                initial={{ opacity: 0, x: 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                onAnimationComplete={scrollToFirstError}>
                {renderPage()}
              </motion.div>
            </AnimatePresence>

            {page === 0 && (
              <button type="button" onClick={onSwitch} className="min-h-[44px] self-center px-4 text-[15px] font-bold text-[var(--color-primary)]">
                Already have an account? Sign in
              </button>
            )}

            {/* Back / Continue stay in reach however long the page is. */}
            <div className="sticky bottom-0 z-20 -mx-5 mt-auto space-y-3 border-t-2 border-[var(--color-border)] bg-[var(--color-bg-page)] px-5 pb-[calc(16px+env(safe-area-inset-bottom,0px))] pt-3 sm:mx-0 sm:px-0 lg:border-t-0 lg:pb-3">
              {/* API error. "Please sign in" with nowhere to do it is a dead end, so EMAIL_TAKEN carries the way there. */}
            {apiErr && (
              <Notice action={apiErrCode === 'EMAIL_TAKEN' && (
                <button type="button" onClick={onSwitch}
                  className="shrink-0 rounded-xl border-2 border-b-4 border-[#EF444433] bg-white px-3 py-1.5 text-[13px] font-bold">Sign in</button>
              )}>{apiErr}</Notice>
            )}
              <div className="flex gap-3">
              {page > 0 && (
                <BigButton tone="secondary" className="flex-1 px-3" disabled={loading} onClick={back}>
                  <ChevronLeft size={18} />Back
                </BigButton>
              )}
              {page < LAST_PAGE
                ? <BigButton className="flex-[2]" disabled={idBusy} onClick={next}>Continue<ChevronRight size={18} /></BigButton>
                : <BigButton className="flex-[2] px-3" loading={loading} disabled={idBusy} onClick={() => void submit()}>{loading ? 'Submitting…' : 'Submit application'}</BigButton>}
              </div>
            </div>
          </motion.div>
        )}

      </AnimatePresence>

      {/* ── Terms modal — always mounted so it can open from any step ── */}
      <TermsModal open={showTerms} variant={termsVariant} onClose={() => setShowTerms(false)} />
    </div>
  )
}
