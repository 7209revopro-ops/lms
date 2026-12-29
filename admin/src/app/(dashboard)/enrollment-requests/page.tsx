'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  AlertCircle, AlertTriangle, BookOpen, Check, CheckCircle2, ChevronDown, Cpu, CreditCard, ExternalLink, FileText, ImageIcon,
  MapPin, Megaphone, Plus, RotateCcw, ShieldCheck, ShieldOff, Trash2, TrendingUp, Upload, User, X, XCircle, ZoomIn,
} from 'lucide-react'
import { useExpressMembersCount, useExpressMembersStats } from '@/lib/api/expressMembers'
import {
  useEnrollmentRequestCount, useSalesStatuses, SALES_WHOLE, useApproveEnrollment, useRejectEnrollment, useRemoveEnrollmentCategory,
  useRevokeToViewer, useToggleBlock, useFinanceCheck, useFinanceCheckSetting, useSetFinanceCheck,
  type EnrollmentRequest, type EnrollmentRequestStatus, type ProgramCategory, type SalesAnswer,
} from '@/lib/api/enrollmentRequests'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useSettled } from '@/hooks/useSettled'
import { useToast } from '@/store/ui.store'
import { api } from '@/lib/axios'
import { useQueryClient } from '@tanstack/react-query'
import { useDeleteUser } from '@/lib/api/users'
import { useDocumentUrl, type ResolvedDocument } from '@/lib/api/documents'
import Spinner from '@/components/ui/Spinner'
import { programLabel } from '@/lib/programs'
// Scope now has ONE source for every staff role — see lib/programScope.ts.
import { categoryScopeOf } from '@/lib/programScope'
import { useBackdropClose } from '@/hooks/useBackdropClose'
import { useSalesStatus, type FinanceRequestFilter, type SalesStatus } from '@/lib/api/salesStatus'
import { SalesStatusTags } from '@/components/ui/SalesStatusTags'
import { OnboardedTag, onboardedLabel } from '@/components/ui/OnboardedTag'
import { CsTag } from '@/components/ui/CsTag'
import { KFilters, DataGrid, KButton, KEmpty, KIconButton, KMenu, KPageHeader, KSearch, KSegment, KSelect, KStatus, KSwitch, ask, useServerRows, type GridColumn } from '@/components/kit'
import { ExpressTable } from '@/components/viewers/ExpressTable'
import { PersonCell, Tiles, csColumn, dayText, errorText, stamp } from '@/components/viewers/parts'

/* ── Constants ─────────────────────────────────────── */
const CATEGORY_META: Record<ProgramCategory, { label: string; color: string; bg: string; Icon: React.ComponentType<{ size?: number }> }> = {
  '4x-trading':        { label: 'FOREX Trading',     color: 'var(--k-green)', bg: 'var(--k-green-bg)',  Icon: TrendingUp },
  'jura':              { label: 'JURA',              color: 'var(--k-violet)', bg: 'var(--k-violet-bg)', Icon: TrendingUp },
  'cma':               { label: 'CMA',              color: 'var(--k-teal)', bg: 'var(--k-teal-bg)', Icon: TrendingUp },
  'digital-marketing': { label: 'Digital Marketing', color: 'var(--k-link)', bg: 'var(--k-tint)', Icon: Megaphone  },
  'ai':                { label: 'AI',                 color: 'var(--k-violet)', bg: 'var(--k-violet-bg)', Icon: Cpu        },
}

const ALL_CATEGORIES: ProgramCategory[] = ['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']

const ROLE_LABEL: Record<string, string> = {
  super_admin:             'Super Admin',
  admin:                   'Admin',
  sub_admin:               'Sub Admin',
}

/* ── Category badge (plain) ─────────────────────────── */
function CategoryBadge({ cat }: { cat: ProgramCategory }) {
  const m = CATEGORY_META[cat]
  return (
    <span className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold"
      style={{ background: m.bg, color: m.color }}>
      <m.Icon size={10} />{m.label}
    </span>
  )
}

/* ── Multi-category select ──────────────────────────── */
function CategorySelect({ value, onChange, disabled }: {
  value:    ProgramCategory[]
  onChange: (cats: ProgramCategory[]) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const toggle = (cat: ProgramCategory) => {
    onChange(value.includes(cat) ? value.filter(c => c !== cat) : [...value, cat])
  }
  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-all"
        style={{
          background: 'var(--k-raise)',
          border: `1px solid ${open ? 'var(--k-green-line)' : 'var(--k-line)'}`,
          boxShadow: open ? '0 0 0 3px var(--k-green-line)' : 'none',
          color: 'var(--k-ink)',
        }}
      >
        <span className="flex flex-wrap gap-1">
          {value.length === 0
            ? <span style={{ color: 'var(--k-mute)' }}>Select categories…</span>
            : value.map(c => <CategoryBadge key={c} cat={c} />)}
        </span>
        <ChevronDown size={13} style={{ color: 'var(--k-mute)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />
      </button>
      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: -4, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.97 }}
              transition={{ duration: 0.1 }}
              className="k-menu absolute left-0 bottom-full z-[71] mb-1 w-full overflow-hidden rounded-xl py-1"
              style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)' }}
            >
              {ALL_CATEGORIES.map(cat => {
                const m = CATEGORY_META[cat]
                const selected = value.includes(cat)
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggle(cat)}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm transition-colors hover:bg-k-raise"
                  >
                    <div className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded"
                      style={{ background: selected ? m.bg : 'var(--k-raise)', border: `1px solid ${selected ? m.color : 'var(--k-line)'}` }}>
                      {selected && <Check size={10} style={{ color: m.color }} />}
                    </div>
                    <span className="flex items-center gap-1.5" style={{ color: selected ? m.color : 'var(--k-ink2)' }}>
                      <m.Icon size={10} />{m.label}
                    </span>
                  </button>
                )
              })}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── Finance's answer, in the Approve dialog ──────────── */
/* A student is approved only when finance has a customer with their email.
   Shown before anybody clicks; when finance cannot be asked, Approve stays on
   and the server — which asks again — decides. */
function FinanceStatus({ email, check }: { email: string; check: ReturnType<typeof useFinanceCheck> }) {
  // The check is switched off: finance wasn't asked, and approving won't ask it.
  if (check.data?.enforced === false) return null
  const box = (color: string, bg: string, Icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>, children: React.ReactNode) => (
    <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs" style={{ background: bg, border: `1px solid color-mix(in srgb, ${color} 20%, transparent)`, color }}>
      <Icon size={14} style={{ marginTop: 1, flexShrink: 0 }} />
      <div>{children}</div>
    </div>
  )
  if (check.isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--k-mute)' }}>
        <Spinner size={12} />Checking finance…
      </div>
    )
  }
  if (check.data?.exists) {
    return box('var(--k-green)', 'var(--k-green-bg)', ShieldCheck, <>
      <span className="font-semibold">In finance</span>
      {check.data.organizations.length > 0 && <> — {check.data.organizations.join(', ')}</>}
    </>)
  }
  if (check.data && !check.data.exists) {
    return box('var(--k-red)', 'var(--k-red-bg)', XCircle, <>
      <span className="font-semibold">Not in finance</span> — {email} has no customer in finance, so they can&apos;t be approved.
      Check the email, or enrol them through the sales CRM so the sale reaches finance first.
    </>)
  }
  const message = (check.error as { response?: { data?: { error?: { message?: string } } } } | null)?.response?.data?.error?.message
  return box('var(--k-amber)', 'var(--k-amber-bg)', AlertTriangle, <>
    <span className="font-semibold">Couldn&apos;t check finance</span> — {message || 'approving will ask finance again.'}
  </>)
}

/* ── The finance check's switch ─────────────────────── */
/* Whether approving asks finance first. One switch for every academy: shown to
   every admin so they know whether approvals are checked, flipped only by a
   super admin (the server enforces the same). Hidden on a server that doesn't
   have the switch yet — that one always asks finance. */
function FinanceCheckSwitch() {
  const { data: me } = useCurrentUser()
  const { data: state } = useFinanceCheckSetting()
  const setCheck = useSetFinanceCheck()
  const toast    = useToast()

  if (!state) return null
  const isSuper = me?.role === 'super_admin'
  const on      = state.enabled

  async function flip() {
    if (!isSuper || setCheck.isPending) return
    try {
      const next = await setCheck.mutateAsync(!on)
      toast.success(next.enabled
        ? 'Finance check is on: a student is approved only when finance knows their email'
        : 'Finance check is off: approving no longer asks finance')
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message
      toast.error(msg ?? 'Could not change the setting.')
    }
  }

  return (
    <section aria-label="Finance check" className="flex items-start justify-between gap-4 rounded-[14px] border border-k-line bg-k-card p-4">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold">Finance check <KStatus tone={on ? 'green' : 'amber'}>{on ? 'On' : 'Off'}</KStatus></p>
        <p className="mt-1 text-[13px] text-k-mute">
          {on
            ? 'A student is approved only when finance has a customer with their email.'
            : 'Approving does not ask finance. Students are approved without it.'}
          {state.updatedByName && ` Changed by ${state.updatedByName}${state.updatedAt ? ` on ${dayText(state.updatedAt)}` : ''}.`}
          {!isSuper && ' Only a super admin can change this.'}
        </p>
      </div>
      <span title={isSuper ? (on ? 'Turn the finance check off' : 'Turn the finance check on') : 'Only a super admin can change this'} className="flex min-h-11 flex-none items-center">
        <KSwitch label="Finance check on approval" checked={on} disabled={!isSuper || setCheck.isPending} onChange={() => void flip()} />
      </span>
    </section>
  )
}

/* ── Approve dialog ─────────────────────────────────── */
function ApproveDialog({ user, scopeCategory, onClose, onConfirm, loading }: {
  user:          EnrollmentRequest
  scopeCategory: ProgramCategory | null
  onClose:       () => void
  onConfirm:     (cats: ProgramCategory[]) => void
  loading:       boolean
}) {
  const backdrop = useBackdropClose(onClose)
  const [cats, setCats] = useState<ProgramCategory[]>(
    scopeCategory ? [scopeCategory] : (user.categories.length ? user.categories : []),
  )
  /* With the finance check off, finance isn't asked: no preview, and nothing
     greys out Approve. An older server has no switch (its read fails), and
     always asks — so then the preview runs as before. */
  const financeOff = useFinanceCheckSetting().data?.enabled === false
  const finance = useFinanceCheck(financeOff ? null : user.id)
  const notInFinance = !financeOff && finance.data?.exists === false

  return (
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="absolute inset-0"
        style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
        {...backdrop} />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className="relative w-full max-w-md rounded-2xl"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)', zIndex: 1 }}
      >
        <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--k-line)' }}>
          <p className="text-xs font-semibold" style={{ color: 'var(--k-green)' }}>Approve student</p>
          <h2 className="mt-0.5 text-base font-bold text-k-ink">{user.name}</h2>
          <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{user.email}</p>
          <CsTag cs={user.tetraCs} />
        </div>
        <div className="p-5 space-y-4">
          {!financeOff && <FinanceStatus email={user.email} check={finance} />}
          <div>
            <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
              Assign program category {scopeCategory ? '(auto-set for your role)' : '(select one or more)'}
            </label>
            {scopeCategory ? (
              <div className="flex items-center gap-2 rounded-xl px-3 py-2.5"
                style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                <CategoryBadge cat={scopeCategory} />
                <span className="text-xs" style={{ color: 'var(--k-mute)' }}>locked to your program</span>
              </div>
            ) : (
              <CategorySelect value={cats} onChange={setCats} />
            )}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-medium transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)' }}>Cancel</button>
            <button
              onClick={() => cats.length > 0 && !notInFinance && onConfirm(cats)}
              disabled={loading || cats.length === 0 || notInFinance}
              title={notInFinance ? 'Not in finance — this student cannot be approved' : undefined}
              className="flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
              style={{ background: 'var(--k-green-fill)', boxShadow: 'none' }}>
              {loading && <Spinner size={13} />}
              <CheckCircle2 size={13} />
              Approve
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}

/* ── Reject / Revoke dialog ─────────────────────────── */
function RejectDialog({ user, isRevoke, onClose, onConfirm, loading }: {
  user:      EnrollmentRequest
  isRevoke?: boolean
  onClose:   () => void
  onConfirm: (reason: string) => void
  loading:   boolean
}) {
  const backdrop = useBackdropClose(onClose)
  const [reason, setReason] = useState('')

  return (
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="absolute inset-0"
        style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
        {...backdrop} />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className="relative w-full max-w-md rounded-2xl"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)', zIndex: 1 }}
      >
        <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--k-line)' }}>
          <p className="text-xs font-semibold" style={{ color: 'var(--k-red)' }}>
            {isRevoke ? 'Revoke All Access' : 'Reject Request'}
          </p>
          <h2 className="mt-0.5 text-base font-bold text-k-ink">{user.name}</h2>
          <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{user.email}</p>
          <CsTag cs={user.tetraCs} />
        </div>
        <div className="p-5">
          <div className="mb-4 flex items-center gap-2 rounded-xl p-3"
            style={{ background: 'var(--k-red-bg)', border: '1px solid var(--k-red-line)' }}>
            <AlertCircle size={14} style={{ color: 'var(--k-red)', flexShrink: 0 }} />
            <p className="text-xs" style={{ color: 'var(--k-ink2)' }}>
              {isRevoke
                ? 'This will remove all program assignments and unenroll this student from every course. They will become a viewer with no access. This cannot be undone without re-approving.'
                : 'The student will be notified by email. They can be re-approved later.'}
            </p>
          </div>
          <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
            {isRevoke ? 'Reason for revoking access' : 'Reason for rejection'}
          </label>
          <textarea
            value={reason} onChange={e => setReason(e.target.value)}
            placeholder={isRevoke ? 'e.g. Account policy violation…' : 'e.g. Incomplete information — please resubmit with valid details…'}
            rows={4}
            className="w-full resize-none rounded-xl px-3 py-2.5 text-sm text-k-ink outline-none transition-all placeholder:text-k-mute"
            style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
            onFocus={e => { e.currentTarget.style.border = '1px solid var(--k-red-line)'; e.currentTarget.style.boxShadow = '0 0 0 3px var(--k-red-line)' }}
            onBlur={e => { e.currentTarget.style.border = '1px solid var(--k-line)'; e.currentTarget.style.boxShadow = 'none' }}
          />
          <p className="mt-1 text-xs" style={{ color: 'var(--k-mute)' }}>{reason.length}/1000</p>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-medium transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)' }}>Cancel</button>
            <button
              onClick={() => reason.trim().length >= 5 && onConfirm(reason.trim())}
              disabled={loading || reason.trim().length < 5}
              className="flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
              style={{ background: 'var(--k-red-fill)' }}>
              {loading && <Spinner size={13} />}
              {isRevoke ? 'Revoke All Access' : 'Confirm rejection'}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}

/* ── Document viewer with lightbox + admin upload ────── */
const ID_DOC_LABEL: Record<string, string> = {
  'Emirates ID':  'Emirates ID',
  'Passport':     'Passport (ID)',
  'Residence ID': 'Residence ID',
  'Aadhaar Card': 'Aadhaar Card',
  'Other':        'Govt. ID',
}

function DocumentsSection({ passportUrl: rawPassportUrl, idDocUrl: rawIdDocUrl, photoUrl, userId, idType }: {
  passportUrl?: string
  idDocUrl?:    string
  photoUrl?:    string
  userId:       string
  idType?:      string
}) {
  /* Identity scans are stored as bare keys and exchanged for a short-lived
     signed link (H-11). The photo is public and passes through unchanged. */
  const passportDoc = useDocumentUrl(userId, 'passport', rawPassportUrl)
  const idDocDoc    = useDocumentUrl(userId, 'idDoc',    rawIdDocUrl)

  const [lightbox,    setLightbox]    = useState<string | null>(null)
  const [pdfView,     setPdfView]     = useState<'passport' | 'idDoc' | 'photo' | null>(null)
  const [uploading,   setUploading]   = useState<'passport' | 'idDoc' | 'photo' | null>(null)
  const passportRef = useRef<HTMLInputElement>(null)
  const idDocRef    = useRef<HTMLInputElement>(null)
  const photoRef    = useRef<HTMLInputElement>(null)
  const toast       = useToast()
  const qc          = useQueryClient()

  const isImage = (url: string) => /\.(jpg|jpeg|png|webp)$/i.test(url)

  async function handleUpload(file: File, field: 'passport' | 'idDoc' | 'photo') {
    setUploading(field)
    try {
      const fd = new FormData()
      fd.append('file', file)
      /* Identity scans go to the gated kyc/ prefix; the photo is the public
         avatar and stays where it is (H-11). */
      const endpoint = field === 'photo' ? '/uploads/document' : '/uploads/kyc'
      const uploadRes = await api.post<{ success: true; data: { url: string } }>(endpoint, fd, {
        headers: { 'Content-Type': undefined },
      })
      const url = uploadRes.data.data.url

      const body = field === 'passport' ? { passportUrl: url }
        : field === 'idDoc' ? { idDocUrl: url }
        : { photoUrl: url }
      await api.patch(`/admin/enrollment-requests/${userId}/docs`, body)

      const label = field === 'passport' ? 'Passport' : field === 'idDoc' ? (ID_DOC_LABEL[idType ?? ''] ?? 'ID Document') : 'Photo'
      toast.success(`${label} uploaded`)
      qc.invalidateQueries({ queryKey: ['admin', 'enrollment-requests'] })
    } catch {
      toast.error('Upload failed. Please try again.')
    } finally {
      setUploading(null)
    }
  }

  function DocCard({ label, doc, field }: {
    label: string
    doc:   ResolvedDocument
    field: 'passport' | 'idDoc' | 'photo'
  }) {
    const url = doc.url
    const inputRef = field === 'passport' ? passportRef : field === 'idDoc' ? idDocRef : photoRef
    const isLoading = uploading === field

    /* A document that exists but whose link did not resolve must never read as
       "not submitted": the reviewer would upload a replacement over the
       student's file believing none was there. Say what happened and offer a
       retry instead. */
    if (doc.state === 'loading' || doc.state === 'error') {
      const failed = doc.state === 'error'
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{label}</p>
          <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-xl px-3 text-center"
            style={{
              background: failed ? 'var(--k-red-bg)' : 'var(--k-card)',
              border: `1px solid ${failed ? 'var(--k-red-line)' : 'var(--k-line)'}`,
            }}>
            {failed ? (
              <>
                <AlertCircle size={18} style={{ color: 'var(--k-red)' }} />
                <span className="text-xs" style={{ color: 'var(--k-red)' }}>
                  Submitted, but the link would not load
                </span>
                <button type="button" onClick={doc.retry}
                  className="text-xs underline transition-opacity hover:opacity-80"
                  style={{ color: 'var(--k-link)' }}>
                  Try again
                </button>
              </>
            ) : (
              <>
                <Spinner size={18} variant="muted" />
                <span className="text-xs" style={{ color: 'var(--k-mute)' }}>
                  Loading document…
                </span>
              </>
            )}
          </div>
        </div>
      )
    }

    if (!url) {
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{label}</p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isLoading}
            className="flex h-36 flex-col items-center justify-center gap-2 rounded-xl transition-all hover:brightness-110 disabled:opacity-50"
            style={{ background: 'var(--k-card)', border: '1px dashed var(--k-line)', cursor: 'pointer' }}>
            {isLoading ? (
              <Spinner size={18} variant="muted" />
            ) : (
              <Upload size={18} style={{ color: 'var(--k-mute)' }} />
            )}
            <span className="text-xs" style={{ color: 'var(--k-mute)' }}>
              {isLoading ? 'Uploading…' : 'Not submitted — click to upload'}
            </span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f, field); e.target.value = '' }}
          />
        </div>
      )
    }

    if (isImage(url)) {
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{label}</p>
          <div className="group relative h-36 cursor-zoom-in overflow-hidden rounded-xl"
            style={{ border: '1px solid var(--k-line)' }}
            onClick={() => setLightbox(url)}>
            <img src={url} alt={label} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
            <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100"
              style={{ background: 'rgba(0,0,0,0.5)' }}>
              <ZoomIn size={22} className="text-white" />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <a href={url} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80"
              style={{ color: 'var(--k-link)' }}>
              <ExternalLink size={10} />Open full size
            </a>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={isLoading}
              className="flex items-center gap-1 text-xs transition-colors hover:opacity-80 disabled:opacity-40"
              style={{ color: 'var(--k-mute)' }}>
              {isLoading ? <Spinner size={9} /> : <Upload size={9} />}
              Replace
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f, field); e.target.value = '' }}
            />
          </div>
        </div>
      )
    }

    /* PDF */
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{label}</p>
        {pdfView === field ? (
          <div className="flex flex-col gap-1">
            <iframe src={url} className="h-48 w-full rounded-xl" style={{ border: '1px solid var(--k-line)', background: '#fff' }} />
            <button onClick={() => setPdfView(null)} className="text-xs" style={{ color: 'var(--k-mute)' }}>Close preview</button>
          </div>
        ) : (
          <div className="flex h-36 flex-col items-center justify-center gap-3 rounded-xl"
            style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
            <FileText size={24} style={{ color: 'var(--k-link)' }} />
            <div className="flex flex-col items-center gap-1.5">
              <button onClick={() => setPdfView(field)}
                className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:opacity-80"
                style={{ background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }}>
                Preview PDF
              </button>
              <a href={url} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs transition-colors hover:opacity-80"
                style={{ color: 'var(--k-mute)' }}>
                <ExternalLink size={9} />Open in new tab
              </a>
            </div>
          </div>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isLoading}
            className="flex items-center gap-1 text-xs transition-colors hover:opacity-80 disabled:opacity-40"
            style={{ color: 'var(--k-mute)' }}>
            {isLoading ? <Spinner size={9} /> : <Upload size={9} />}
            Replace
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f, field); e.target.value = '' }}
          />
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="rounded-xl p-4" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
        <div className="mb-3 flex items-center gap-2">
          <ImageIcon size={13} style={{ color: 'var(--k-mute)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>Submitted Documents</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <DocCard label="Passport Copy"                                doc={passportDoc} field="passport" />
          <DocCard label={ID_DOC_LABEL[idType ?? ''] ?? 'ID Document'} doc={idDocDoc}    field="idDoc"    />
          {/* The photo is public and never signed, so it is always resolved. */}
          <DocCard label="Profile Photo"
            doc={{ url: photoUrl || undefined, state: photoUrl ? 'ready' : 'absent' }}
            field="photo" />
        </div>
      </div>

      {/* Lightbox */}
      {lightbox && (
        <div className="k-sheet k-pop fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true"
          onClick={() => setLightbox(null)}>
          <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.92)' }} />
          <div className="relative z-10 max-h-[90vh] max-w-4xl" onClick={e => e.stopPropagation()}>
            <img src={lightbox} alt="Document" className="max-h-[85vh] max-w-full rounded-xl object-contain"
              style={{ boxShadow: 'var(--k-shadow)' }} />
            <button onClick={() => setLightbox(null)}
              className="absolute -right-3 -top-3 flex h-8 w-8 items-center justify-center rounded-full text-k-ink transition-colors hover:bg-k-raise"
              style={{ background: 'var(--k-raise)', border: '1px solid var(--k-line)' }}>
              <X size={14} />
            </button>
            <a href={lightbox} target="_blank" rel="noopener noreferrer"
              className="absolute -bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-1.5 text-xs"
              style={{ color: 'var(--k-mute)' }}>
              <ExternalLink size={11} />Open original
            </a>
          </div>
        </div>
      )}
    </>
  )
}

/* ── Application detail modal ───────────────────────── */
function ApplicationDetailModal({ user, scopeCategory, onClose, onApprove, onReject, approveLoading, rejectLoading }: {
  user:           EnrollmentRequest
  scopeCategory:  ProgramCategory | null
  onClose:        () => void
  onApprove:      () => void
  onReject:       () => void
  approveLoading: boolean
  rejectLoading:  boolean
}) {
  const backdrop = useBackdropClose(onClose)
  const app = user.enrollmentApplication
  const sales = useSalesStatus([user.id])
  const isPending  = user.enrollmentStatus === 'pending'
  const isApproved = user.enrollmentStatus === 'approved'
  const isRejected = user.enrollmentStatus === 'rejected' || user.enrollmentStatus === 'cancelled'

  function Row({ label, value }: { label: string; value?: string | null }) {
    if (!value) return null
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{label}</span>
        <span className="text-sm" style={{ color: 'var(--k-ink)' }}>{value}</span>
      </div>
    )
  }

  function Section({ icon: Icon, title, children }: { icon: React.ComponentType<{ size?: number; style?: React.CSSProperties; className?: string }>; title: string; children: React.ReactNode }) {
    return (
      <div className="rounded-xl p-4" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
        <div className="mb-3 flex items-center gap-2">
          <Icon size={13} style={{ color: 'var(--k-mute)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{title}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">{children}</div>
      </div>
    )
  }

  return (
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="absolute inset-0"
        style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)' }}
        {...backdrop} />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        className="relative flex w-full max-w-2xl flex-col rounded-2xl overflow-hidden"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)', zIndex: 1, maxHeight: '90vh' }}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 flex-shrink-0" style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full"
              style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
              <span className="text-sm font-bold" style={{ color: 'var(--k-link)' }}>{user.name[0]?.toUpperCase() ?? '?'}</span>
            </div>
            <div>
              <h2 className="text-base font-bold text-k-ink">{user.name}</h2>
              <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{user.email}</p>
              <CsTag cs={user.tetraCs} />
            </div>
          </div>
          <KIconButton label="Close" onClick={onClose}><X size={18} /></KIconButton>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {/* Which sales CRM has them, and their enrolment in finance (2026-10-13): in full here, a line each in the table. */}
          <div className="rounded-xl p-4" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
            <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>Sales CRM and finance</p>
            <SalesStatusTags status={sales.data?.[user.id]} loading={sales.isLoading} />
          </div>
          {/* Why this student was rejected.

              The reason was already stored and already shown as a truncated
              line in the table, but the panel — the place an admin opens to
              decide whether to re-approve — never said it. Re-approving is
              exactly the moment you want to read why somebody said no. */}
          {isRejected && (
            <div className="rounded-xl p-4"
              style={{ background: 'var(--k-red-bg)', border: '1px solid var(--k-red-line)' }}>
              <div className="mb-2 flex items-center gap-2">
                <XCircle size={13} style={{ color: 'var(--k-red)' }} />
                <span className="text-xs font-semibold" style={{ color: 'var(--k-red)' }}>
                  {user.enrollmentStatus === 'cancelled' ? 'Enrollment cancelled' : 'Request rejected'}
                </span>
              </div>
              <p className="text-sm" style={{ color: 'var(--k-ink)' }}>
                {user.rejectionReason || 'No reason was recorded.'}
              </p>
              {(user.rejectedByName || user.rejectedByEmail || user.rejectedAt) && (
                <p className="mt-2 text-xs" style={{ color: 'var(--k-mute)' }}>
                  {(user.rejectedByName || user.rejectedByEmail) && `by ${user.rejectedByName ?? user.rejectedByEmail}`}
                  {user.rejectedAt && ` on ${new Date(user.rejectedAt).toLocaleDateString('en-US', {
                    year: 'numeric', month: 'short', day: 'numeric',
                  })}`}
                </p>
              )}
              {/* Rejection deletes every course enrolment and decrements the
                  course counters. Re-approving restores the account, not the
                  seats — say so before the button is pressed rather than
                  leaving an admin to discover it from a confused student. */}
              <p className="mt-3 text-xs" style={{ color: 'var(--k-mute)' }}>
                Re-approving restores access to the portal. Course enrollments were
                removed when the student was rejected and are not restored — they
                need to be assigned again.
              </p>
            </div>
          )}

          {!app ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center" style={{ color: 'var(--k-mute)' }}>
              <FileText size={28} className="opacity-40" />
              <p className="text-sm">No enrollment form data submitted</p>
              <p className="text-xs" style={{ color: 'var(--k-mute)' }}>This account was created before the enrollment form was introduced.</p>
            </div>
          ) : (
            <>
              <Section icon={User} title="Personal Information">
                <Row label="Phone / WhatsApp" value={app.phone} />
                <Row label="Emergency contact" value={app.emergencyContact} />
                <Row label="Gender" value={app.gender} />
                <Row label="Date of birth" value={app.dateOfBirth} />
                <Row label="Nationality" value={app.nationality} />
                <Row label="Home country" value={app.homeCountry} />
                <Row label="Occupation" value={app.occupation} />
                {(app.idType || app.idNumber) ? (
                  <>
                    <Row label="ID type"   value={app.idType} />
                    <Row label="ID number" value={app.idNumber} />
                  </>
                ) : (
                  <Row label="Emirates ID" value={app.emiratesId} />
                )}
              </Section>

              <Section icon={MapPin} title="Address">
                <Row label="Country of attendance" value={app.countryAttendance} />
                <Row label="Villa / apartment" value={app.villa} />
                <Row label="City" value={app.city} />
                <Row label="Country" value={app.addressCountry} />
              </Section>

              <Section icon={BookOpen} title="Program Preferences">
                <Row label="Learning mode" value={app.learningMode} />
                <Row label="Experience level" value={app.experienceLevel} />
                <Row label="Preferred start date" value={app.preferredStartDate} />
                <Row label="How did you hear" value={app.hearAboutUs} />
                {app.referralName && <Row label="Referral name" value={app.referralName} />}
                {app.programs && app.programs.length > 0 && (
                  <div className="col-span-2 flex flex-col gap-0.5">
                    <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>Selected Programs</span>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {app.programs.map(p => (
                        <span key={p} className="rounded-lg px-2.5 py-1 text-xs font-medium"
                          style={{ background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }}>
                          {programLabel(p)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </Section>

              <Section icon={CreditCard} title="Payment">
                <Row label="Payment method" value={app.paymentMethod} />
              </Section>

              {/* Documents — always shown */}
              <DocumentsSection passportUrl={app.passportUrl} idDocUrl={app.idDocUrl} photoUrl={app.photoUrl} userId={user.id} idType={app.idType} />
            </>
          )}
        </div>

        {/* Footer actions */}
        {(isPending || isRejected) && (
          <div className="flex items-center justify-end gap-2 px-6 py-4 flex-shrink-0" style={{ borderTop: '1px solid var(--k-line)' }}>
            {isPending && (
              <>
                <button onClick={onReject} disabled={rejectLoading}
                  className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
                  style={{ background: 'var(--k-red-fill)' }}>
                  {rejectLoading && <Spinner size={13} />}
                  <XCircle size={13} />Reject
                </button>
                <button onClick={onApprove} disabled={approveLoading}
                  className="flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
                  style={{ background: 'var(--k-green-fill)', boxShadow: 'none' }}>
                  {approveLoading && <Spinner size={13} />}
                  <CheckCircle2 size={13} />Approve
                </button>
              </>
            )}
            {isRejected && (
              <button onClick={onApprove} disabled={approveLoading}
                className="flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
                style={{ background: 'var(--k-green-fill)', boxShadow: 'none' }}>
                {approveLoading && <Spinner size={13} />}
                <CheckCircle2 size={13} />Re-approve
              </button>
            )}
          </div>
        )}
        {isApproved && (
          <div className="flex items-center justify-between px-6 py-3 flex-shrink-0" style={{ borderTop: '1px solid var(--k-line)' }}>
            <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--k-green)' }}>
              <CheckCircle2 size={13} />Student is approved
            </span>
            <button onClick={onReject} disabled={rejectLoading}
              className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
              style={{ background: 'var(--k-red-fill)' }}>
              {rejectLoading && <Spinner size={12} />}
              <XCircle size={11} />Reject Student
            </button>
          </div>
        )}
      </motion.div>
    </div>
  )
}

/* ── The table's words ─────────────────────────────── */
const programmesOf = (r: EnrollmentRequest): ProgramCategory[] => r.categories?.length ? r.categories : r.category ? [r.category] : []
const isTurnedAway = (r: EnrollmentRequest) => r.enrollmentStatus === 'rejected' || r.enrollmentStatus === 'cancelled'
const STATUS = { pending: ['amber', 'Pending'], approved: ['green', 'Approved'], rejected: ['red', 'Rejected'], cancelled: ['red', 'Rejected'] } as const
/** A pending student signs in as a viewer until they are approved. */
const accessOf = (r: EnrollmentRequest) => !r.isActive ? 'Blocked' : r.enrollmentStatus === 'pending' ? 'Viewer mode' : 'Allowed'
const deciderOf = (r: EnrollmentRequest) => r.enrollmentStatus === 'approved'
  ? [r.approvedByName ?? r.approvedByEmail, r.approvedByName && r.approvedByEmail, r.approvedByRole && (ROLE_LABEL[r.approvedByRole] ?? r.approvedByRole)]
  : isTurnedAway(r) ? [r.rejectedByName ?? r.rejectedByEmail] : []
const decidedAt = (r: EnrollmentRequest) => r.enrollmentStatus === 'approved' ? r.approvedAt : isTurnedAway(r) ? r.rejectedAt : undefined

/** One line for the sales CRMs or finance, with the rest of it on hover; the student's panel has it in full. */
interface Line { text: string; color: string; more?: string }
const WAITING: Record<Exclude<SalesAnswer, SalesStatus>, Line> = {
  unasked: { text: 'Not checked yet', color: 'text-k-mute' }, checking: { text: 'Checking', color: 'text-k-mute' }, failed: { text: 'Could not check', color: 'text-k-amber' }, none: { text: '', color: '' },
}
function crmLine(a: SalesAnswer): Line {
  if (typeof a === 'string') return WAITING[a]
  if (a.crm.state !== 'ok') return { text: 'Could not check', color: 'text-k-amber', more: a.crm.message }
  const [m, ...rest] = a.crm.matches
  if (!m) return { text: 'Not in any sales CRM', color: 'text-k-mute' }
  return { text: [m.crmName, m.assignedTo || 'unassigned', m.statusLabel].join(', ') + (m.matchedBy === 'phone' ? ' (by phone)' : '') + (rest.length ? ` and ${rest.length} more` : ''), color: 'text-k-link',
    more: a.crm.matches.map(x => `${x.crmName}: lead "${x.leadName}", ${x.statusLabel}, ${x.assignedTo ? `with ${x.assignedTo}` : 'unassigned'}, matched by ${x.matchedBy}`).join('\n') }
}
function financeLine(a: SalesAnswer): Line {
  if (typeof a === 'string') return WAITING[a]
  if (a.finance.state !== 'ok') return { text: 'Could not check', color: 'text-k-amber', more: a.finance.message }
  const r = a.finance.requests[0]
  if (!r) return { text: a.finance.inFinance ? 'Not raised, a customer there' : 'Not raised', color: 'text-k-mute' }
  const more = `${r.course}, closed in ${r.crm ? `${r.crm[0]!.toUpperCase()}${r.crm.slice(1)} CRM` : 'a CRM'}${r.closedBy ? ` by ${r.closedBy}` : ''}`
  if (r.approval === 'approved') return { text: `Approved, ${r.invoiceNumber}`, color: 'text-k-green', more }
  if (r.approval === 'returned') return { text: `Sent back${r.returnedReason ? `: ${r.returnedReason}` : ''}`, color: 'text-k-red', more }
  return { text: `Waiting for approval, ${r.invoiceNumber}`, color: 'text-k-amber', more }
}
/** Drawn only for the rows on screen, which is what asks about them where the list is long. */
function SalesLine({ id, line, need }: { id: string; line: Line; need: (id: string) => void }) {
  useEffect(() => need(id), [need, id])
  return <span className={line.color || 'text-k-mute'} title={[line.text, line.more].filter(Boolean).join('\n')}>{line.text || '—'}</span>
}

/* ── Main page ─────────────────────────────────────── */
export default function EnrollmentRequestsPage() {
  const { data: me } = useCurrentUser()
  const toast        = useToast()

  /* Every filter in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [statusFilter]                      = useQueryState<EnrollmentRequestStatus | 'all'>('status', 'pending')
  const [search,         setSearch]         = useQueryState('q', '', { history: 'replace' })
  const [approveTarget,  setApproveTarget]  = useState<EnrollmentRequest | null>(null)
  const [rejectTarget,   setRejectTarget]   = useState<EnrollmentRequest | null>(null)
  const [detailTarget,   setDetailTarget]   = useState<EnrollmentRequest | null>(null)
  const [blockFilter,    setBlockFilter]    = useQueryState<'all' | 'blocked' | 'unblocked'>('block', 'all')
  const [accountType]                       = useQueryState<'full' | 'express'>('type', 'full')
  /* Where the enrolment stands in finance (2026-10-13) — the backend asks finance. */
  const [financeFilter,  setFinanceFilter]  = useQueryState<FinanceRequestFilter | ''>('finance', '')
  const full = accountType === 'full'

  const approve = useApproveEnrollment()
  const reject  = useRejectEnrollment()

  // Scope lives on `program` for every scoped admin now — one source, shared.
  const scopeCategory: ProgramCategory | null = categoryScopeOf(me) ?? null

  const pending = useEnrollmentRequestCount('pending').data, approved = useEnrollmentRequestCount('approved').data
  const rejected = useEnrollmentRequestCount('rejected').data, all = useEnrollmentRequestCount('all').data
  const { data: expressStats } = useExpressMembersStats(!full)
  const { data: expressTotal = 0 } = useExpressMembersCount()

  const canBlockFilter = statusFilter === 'pending' || statusFilter === 'rejected'

  const handleApprove = async (cats: ProgramCategory[]) => {
    if (!approveTarget) return
    try {
      await approve.mutateAsync({ userId: approveTarget.id, categories: cats })
      toast.success(`${approveTarget.name} approved`, `Assigned to: ${cats.map(c => CATEGORY_META[c].label).join(', ')}`)
      setApproveTarget(null)
    } catch (err) {
      toast.error('Approval failed', errorText(err))
    }
  }

  const handleReject = async (reason: string) => {
    if (!rejectTarget) return
    try {
      await reject.mutateAsync({ userId: rejectTarget.id, reason })
      toast.success(
        rejectTarget.enrollmentStatus === 'approved' ? 'Student rejected' : 'Request rejected',
        rejectTarget.enrollmentStatus === 'approved'
          ? `${rejectTarget.name} removed from all programs and courses.`
          : `${rejectTarget.name} has been notified.`,
      )
      setRejectTarget(null)
    } catch (err) {
      toast.error('Action failed', errorText(err))
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Student requests" note={scopeCategory
        ? `Review sign-up requests. Your approvals assign students to ${CATEGORY_META[scopeCategory].label}.`
        : 'Review and approve sign-up requests across all programmes.'}>
        <div className="scrollbar-none max-w-full overflow-x-auto">
          <KSegment label="Kind of account" value={accountType} onChange={t => setQueryParams({ type: t === 'full' ? null : t, block: null, page: null })}
            options={[['full', `Full registration${pending ? ` (${pending})` : ''}`], ['express', `Express${expressTotal ? ` (${expressTotal})` : ''}`]]} />
        </div>
      </KPageHeader>

      {full && <FinanceCheckSwitch />}
      <Tiles items={full ? [['Pending', pending], ['Approved', approved], ['Rejected', rejected], ['Total', all]] : [['Total', expressStats?.total], ['Active', expressStats?.active], ['Blocked', expressStats?.blocked]]} />

      <div className="flex flex-wrap items-center gap-2.5">
        {full && <KSegment label="Status" value={statusFilter} onChange={v => setQueryParams({ status: v === 'pending' ? null : v, block: null })} options={[['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']]} />}
        <KSearch label="Search name or email" value={search} onChange={setSearch} className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-64" />
        <KFilters on={[financeFilter, blockFilter !== 'all'].filter(Boolean).length}>
        {/* Where the enrolment stands in finance (2026-10-13) */}
        {full && (
          <KSelect aria-label="Finance request" value={financeFilter} onChange={e => setFinanceFilter(e.target.value as FinanceRequestFilter | '')} className="w-auto">
            <option value="">Any finance</option><option value="none">Not raised</option><option value="pending">Finance pending</option><option value="returned">Sent back</option><option value="approved">Finance approved</option>
          </KSelect>
        )}
        {(!full || canBlockFilter) && (
          <KSelect aria-label="Blocked or not" value={blockFilter} onChange={e => setBlockFilter(e.target.value as typeof blockFilter)} className="w-auto">
            <option value="all">Blocked or not</option><option value="unblocked">Not blocked</option><option value="blocked">Blocked</option>
          </KSelect>
        )}
        </KFilters>
      </div>

      {!full ? <ExpressTable status={blockFilter === 'blocked' ? 'blocked' : blockFilter === 'unblocked' ? 'active' : 'all'} search={search} /> : (
        <RequestTable status={statusFilter} finance={financeFilter} search={search} block={canBlockFilter ? blockFilter : 'all'}
          scopeCategory={scopeCategory} onOpen={setDetailTarget} onApprove={setApproveTarget} onReject={setRejectTarget} />
      )}

      {/* Approve dialog */}
      <AnimatePresence>
        {approveTarget && (
          <ApproveDialog
            user={approveTarget}
            scopeCategory={scopeCategory}
            onClose={() => setApproveTarget(null)}
            onConfirm={handleApprove}
            loading={approve.isPending}
          />
        )}
      </AnimatePresence>

      {/* Reject / Revoke dialog */}
      <AnimatePresence>
        {rejectTarget && (
          <RejectDialog
            user={rejectTarget}
            isRevoke={rejectTarget.enrollmentStatus === 'approved'}
            onClose={() => setRejectTarget(null)}
            onConfirm={handleReject}
            loading={reject.isPending}
          />
        )}
      </AnimatePresence>

      {/* Application detail modal */}
      <AnimatePresence>
        {detailTarget && (
          <ApplicationDetailModal
            user={detailTarget}
            scopeCategory={scopeCategory}
            onClose={() => setDetailTarget(null)}
            onApprove={() => {
              setApproveTarget(detailTarget)
              setDetailTarget(null)
            }}
            onReject={() => {
              setRejectTarget(detailTarget)
              setDetailTarget(null)
            }}
            approveLoading={approve.isPending}
            rejectLoading={reject.isPending}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── The table: a page of requests at a time ───────── */
function RequestTable({ status, finance, search, block, scopeCategory, onOpen, onApprove, onReject }: {
  status: EnrollmentRequestStatus | 'all'; finance: FinanceRequestFilter | ''; search: string; block: 'all' | 'blocked' | 'unblocked'
  scopeCategory: ProgramCategory | null; onOpen: (r: EnrollmentRequest) => void; onApprove: (r: EnrollmentRequest) => void; onReject: (r: EnrollmentRequest) => void
}) {
  const asked = useSettled(search.trim())
  const server = useServerRows<EnrollmentRequest>({ id: 'enrollment-requests', queryKey: ['admin', 'enrollment-requests'], url: '/admin/enrollment-requests', params: {
    status, ...(finance ? { finance } : {}), ...(asked ? { search: asked } : {}), ...(block === 'all' ? {} : { blocked: block === 'blocked' ? 'yes' : 'no' }),
  } })

  /* Which sales CRM has each of them, and their enrolment in finance. In a long list only the rows on screen are asked
     about, and a filter by the answers would leave out students nobody asked about. */
  const ids = useMemo(() => server.rows.map(r => r.id), [server.rows])
  const { need, answerOf } = useSalesStatuses(ids), long = server.total > SALES_WHOLE

  const columns = useMemo<GridColumn<EnrollmentRequest>[]>(() => {
    const decided = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Decided'
    return [
      { id: 'name', header: 'Student', main: true, width: 200, value: r => r.name, cell: r => <PersonCell name={r.name} /> },
      /* Beside the name, not at the far end: approving is what this page is for. */
      { id: 'actions', header: 'Actions', noFilter: true, width: 225, value: () => '', cell: r => <RowActions r={r} scopeCategory={scopeCategory} onApprove={onApprove} onReject={onReject} /> },
      { id: 'status', header: 'Status', width: 115, value: r => STATUS[r.enrollmentStatus][1], cell: r => <KStatus tone={STATUS[r.enrollmentStatus][0]}>{STATUS[r.enrollmentStatus][1]}</KStatus> },
      { id: 'programmes', header: 'Programmes', width: 190, value: r => programmesOf(r).map(c => CATEGORY_META[c].label).join(', '), cell: r => (programmesOf(r).length ? <span className="flex gap-1">{programmesOf(r).map(c => <CategoryBadge key={c} cat={c} />)}</span> : <span className="text-k-mute">Not assigned</span>) },
      { id: 'crm', header: 'Sales CRM', width: 230, noFilter: long, value: r => crmLine(answerOf(r.id)).text, cell: r => <SalesLine id={r.id} line={crmLine(answerOf(r.id))} need={need} /> },
      { id: 'finance', header: 'Finance', width: 200, noFilter: long, value: r => financeLine(answerOf(r.id)).text, cell: r => <SalesLine id={r.id} line={financeLine(answerOf(r.id))} need={need} /> },
      ...(status === 'pending' ? [] : [
        { id: 'by', header: `${decided} by`, width: 210, value: r => deciderOf(r).filter(Boolean).join(', '), cell: r => { const t = deciderOf(r).filter(Boolean).join(', '); return t ? <span title={t}>{t}</span> : <span className="text-k-mute">—</span> } },
        { id: 'on', header: `${decided} on`, type: 'date', width: 130, value: r => stamp(decidedAt(r)), text: r => dayText(decidedAt(r)) },
      ] satisfies GridColumn<EnrollmentRequest>[]),
      ...(status === 'rejected' || status === 'all' ? [
        { id: 'reason', header: 'Reason', width: 230, value: r => (isTurnedAway(r) ? r.rejectionReason : ''), cell: r => (isTurnedAway(r) && r.rejectionReason ? <span title={r.rejectionReason}>{r.rejectionReason}</span> : <span className="text-k-mute">—</span>) },
      ] satisfies GridColumn<EnrollmentRequest>[] : []),
      { id: 'email', header: 'Email', width: 240, value: r => r.email },
      { id: 'country', header: 'Country', width: 150, value: r => r.enrollmentApplication?.homeCountry },
      { id: 'joined', header: 'Signed up', type: 'date', width: 130, value: r => stamp(r.createdAt), text: r => dayText(r.createdAt) },
      { id: 'access', header: 'Sign-in', width: 130, value: accessOf, cell: r => <KStatus tone={r.isActive ? 'grey' : 'red'}>{accessOf(r)}</KStatus> },
      csColumn<EnrollmentRequest>(),
      { id: 'onboarded', header: 'Onboarded', width: 185, value: r => onboardedLabel(r.tetraCs) || 'Not in Tetra', cell: r => <OnboardedTag cs={r.tetraCs} variant="cell" /> },
    ]
  }, [status, scopeCategory, long, need, answerOf, onApprove, onReject])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <DataGrid id="enrollment-requests" label="Student requests" server={server} columns={columns} rowId={r => r.id} onOpen={onOpen} sort={{ id: 'joined', dir: 'desc' }}
        exportName={`requests-${status}`}
        empty={<KEmpty title={finance || asked || block !== 'all' ? 'No requests match' : status === 'all' ? 'No requests' : `No ${status} requests`} body={finance || asked || block !== 'all' ? 'Try other words or fewer filters.' : undefined} />} />
    </div>
  )
}

/* ── What can be done with one request ─────────────── */
function RowActions({ r, scopeCategory, onApprove, onReject }: { r: EnrollmentRequest; scopeCategory: ProgramCategory | null; onApprove: (r: EnrollmentRequest) => void; onReject: (r: EnrollmentRequest) => void }) {
  const { data: me } = useCurrentUser()
  const toast           = useToast()
  const approve         = useApproveEnrollment()
  const revokeToViewer  = useRevokeToViewer()
  const removeCategory  = useRemoveEnrollmentCategory()
  const toggleBlock     = useToggleBlock()
  const deleteUser      = useDeleteUser()

  // Full admins (admin/super_admin) have no scope restriction
  const isFullAdmin = me?.role === 'super_admin' || me?.role === 'admin'

  // super_admin/admin: always yes
  // category admin: only if student has exactly 1 category matching their scope
  // (multi-category students are protected — remove other categories first)
  const canRevokeStudent = (displayCats: ProgramCategory[]) =>
    isFullAdmin || (!!scopeCategory && displayCats.length === 1 && displayCats[0] === scopeCategory)

  // Can current admin remove a specific category from a student?
  const canRemoveCategory = (cat: ProgramCategory): boolean => {
    if (isFullAdmin) return true
    if (scopeCategory) return cat === scopeCategory
    return false
  }

  const handleToggleBlock = async () => {
    try {
      await toggleBlock.mutateAsync({ userId: r.id, isActive: !r.isActive })
      toast.success(
        r.isActive ? `${r.name} blocked` : `${r.name} unblocked`,
        r.isActive ? 'User can no longer log in.' : 'User can now log in again.',
      )
    } catch (err) {
      toast.error('Action failed', errorText(err))
    }
  }

  const handleRevokeToViewer = async () => {
    if (!await ask(`Move ${r.name} back to viewer? Every programme is taken off them and they wait for approval again.`, 'Move to viewer')) return
    try {
      await revokeToViewer.mutateAsync({ userId: r.id })
      toast.success('Reverted to viewer', `${r.name} is now in viewer mode and pending re-approval.`)
    } catch (err) {
      toast.error('Action failed', errorText(err))
    }
  }

  const handleAddCategory = async (cat: ProgramCategory) => {
    try {
      await approve.mutateAsync({ userId: r.id, categories: [cat] })
      toast.success(`Added to ${CATEGORY_META[cat].label}`, `${r.name} now has access to this program.`)
    } catch (err) {
      toast.error('Failed to add program', errorText(err))
    }
  }

  const handleRemoveCategory = async (cat: ProgramCategory) => {
    if (!await ask(`Remove ${r.name} from ${CATEGORY_META[cat].label}? Without any programme left, they move to Rejected.`, 'Remove')) return
    try {
      const result = await removeCategory.mutateAsync({ userId: r.id, category: cat })
      if (result.enrollmentStatus === 'rejected') {
        toast.success('Category removed', `${r.name} had no remaining programs and has been moved to rejected.`)
      } else {
        toast.success(`Removed from ${CATEGORY_META[cat].label}`, `${r.name} still has access to other programs.`)
      }
    } catch (err) {
      toast.error('Remove failed', errorText(err))
    }
  }

  const handleDelete = async () => {
    if (!await ask(`Delete ${r.name}? The account will be permanently removed.`, 'Delete')) return
    try {
      await deleteUser.mutateAsync(r.id)
      toast.success('User deleted', 'The account has been permanently removed.')
    } catch (err) {
      toast.error('Delete failed', errorText(err))
    }
  }

  const isApproved  = r.enrollmentStatus === 'approved'
  const displayCats = programmesOf(r)
  // Admin/super_admin add any missing programme; a category admin only their own.
  const canAdd = ALL_CATEGORIES.filter(c => !displayCats.includes(c) && (isFullAdmin || c === scopeCategory))
  const busy = approve.isPending || revokeToViewer.isPending || removeCategory.isPending || toggleBlock.isPending || deleteUser.isPending

  return (
    <span className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
      {!isApproved && <KButton small icon={<CheckCircle2 size={14} className="text-k-green" />} onClick={() => onApprove(r)} className="max-md:min-h-11">{isTurnedAway(r) ? 'Approve again' : 'Approve'}</KButton>}
      {!isTurnedAway(r) && <KButton small tone="danger" onClick={() => onReject(r)} className="max-md:min-h-11">Reject</KButton>}
      {busy ? <span className="grid h-9 w-9 place-items-center"><Spinner size={14} /></span> : (
        <KMenu label={`More actions for ${r.name}`} items={isApproved ? [
          ...canAdd.map(c => ({ label: `Add to ${CATEGORY_META[c].label}`, icon: <Plus size={16} />, onSelect: () => void handleAddCategory(c) })),
          ...displayCats.filter(canRemoveCategory).map(c => ({ label: `Remove from ${CATEGORY_META[c].label}`, icon: <X size={16} />, onSelect: () => void handleRemoveCategory(c) })),
          /* Revoke to viewer: admin/super_admin always; category admin only if the student is in exactly their 1 category. */
          canRevokeStudent(displayCats) && { label: 'Move back to viewer', icon: <RotateCcw size={16} />, danger: true, onSelect: () => void handleRevokeToViewer() },
        ] : [
          { label: r.isActive ? 'Block' : 'Unblock', icon: r.isActive ? <ShieldOff size={16} /> : <ShieldCheck size={16} />, danger: r.isActive, onSelect: () => void handleToggleBlock() },
          isFullAdmin && { label: 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: () => void handleDelete() },
        ]} />
      )}
    </span>
  )
}
