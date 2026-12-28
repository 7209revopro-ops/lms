'use client'

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import Link from 'next/link'
import { X, ChevronDown, Check, Eye, EyeOff, Camera, ShieldAlert } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import Spinner from '@/components/ui/Spinner'
import { useBackdropClose } from '@/hooks/useBackdropClose'
import { api } from '@/lib/axios'
import { useToast } from '@/store/ui.store'
import { useOrgStore } from '@/store/org.store'
import { useOrganizations } from '@/lib/api/organizations'
import type { CurrentAdmin } from '@/lib/api/user'
import type { AdminUserRole } from '@/lib/api/users'

/* ── Custom dark select ──────────────────────────── */
function SelectField<T extends string>({
  label, value, options, onChange, locked, error,
}: {
  label:    string
  value:    T
  options:  { value: T; label: string }[]
  onChange: (v: T) => void
  locked?:  boolean
  error?:   string
}) {
  const [open, setOpen] = useState(false)
  const current = options.find(o => o.value === value)

  if (locked) {
    return (
      <div>
        <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>{label}</label>
        <div className="rounded-xl px-3 py-2.5 text-sm"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', color: 'var(--k-mute)' }}>
          {current?.label ?? '—'}
        </div>
      </div>
    )
  }

  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
        {label}
      </label>
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-all"
          style={{
            background: 'var(--k-raise)',
            border: `1px solid ${error ? 'var(--k-red)' : open ? 'var(--k-blue-line)' : 'var(--k-line)'}`,
            boxShadow: open ? '0 0 0 3px var(--k-blue-line)' : 'none',
            color: value ? 'var(--k-ink)' : 'var(--k-mute)',
          }}
        >
          <span>{current?.label ?? `Select ${label.toLowerCase()}…`}</span>
          <ChevronDown size={13} style={{
            color: 'var(--k-mute)',
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.15s',
            flexShrink: 0,
          }} />
        </button>

        {/* The click-catcher sits OUTSIDE AnimatePresence deliberately.
            AnimatePresence tracks its direct children by key, and these two
            used to share a fragment — which hid the panel behind it, so the
            exit animation never ran and the menu blinked out instead of
            fading. The catcher wants to disappear at once anyway; only the
            panel should animate away. */}
        {open && <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} />}
        <AnimatePresence>
          {open && (
            <motion.div
              key="menu"
              initial={{ opacity: 0, y: -4, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.97 }}
              transition={{ duration: 0.1 }}
              className="k-menu absolute left-0 bottom-full z-[61] mb-1 w-full overflow-hidden rounded-xl py-1"
              style={{
                background: 'var(--k-card)',
                border: '1px solid var(--k-line)',
                boxShadow: 'var(--k-shadow)',
              }}
            >
              {options.map(o => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => { onChange(o.value); setOpen(false) }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-k-raise"
                  style={{ color: o.value === value ? 'var(--k-link)' : 'var(--k-ink)' }}
                >
                  <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center">
                    {o.value === value && <Check size={12} />}
                  </span>
                  {o.label}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {error && <p className="mt-1 text-xs" style={{ color: 'var(--k-red)' }}>{error}</p>}
    </div>
  )
}

/* ── Role + program data ─────────────────────────── */
/* Who may create whom, in the order the dropdown lists them. Mirrors the
   guard on POST /admin/users: only a super admin may mint another super
   admin, and an admin may not mint an admin.

   Instructors are deliberately absent. They are created from the Instructors
   page, whose form carries the programme category and the cross-academy
   toggle this one never had — an instructor made here arrived without
   either. A sub-admin's ONLY creatable role was instructor, so for them this
   modal has nothing left to offer, and the Users page sends them to the
   Instructors page instead of opening an empty form. */
export const STAFF_ROLE_OPTIONS_BY_CREATOR: Record<string, { value: AdminUserRole; label: string }[]> = {
  super_admin: [
    { value: 'super_admin', label: 'Super Admin' },
    { value: 'admin',       label: 'Admin' },
    { value: 'sub_admin',   label: 'Sub Admin' },
  ],
  admin: [
    { value: 'sub_admin',   label: 'Sub Admin' },
  ],
}

/** The staff roles this person may create here. Empty means: not this form. */
export function creatableStaffRoles(creatorRole: string) {
  return STAFF_ROLE_OPTIONS_BY_CREATOR[creatorRole] ?? []
}

const PROGRAM_OPTIONS: { value: 'ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma'; label: string }[] = [
  { value: 'ai',                label: 'AI' },
  { value: 'digital_marketing', label: 'Digital Marketing' },
  { value: 'forex',             label: 'FOREX Trading' },
  { value: 'jura',              label: 'JURA' },
  { value: 'cma',               label: 'CMA' },
]

function needsProgram(role: AdminUserRole) {
  return role === 'sub_admin'
}

/* ── Modal ───────────────────────────────────────── */
interface Props {
  me:      CurrentAdmin
  open:    boolean
  onClose: () => void
}

export function AddUserModal({ me, open, onClose }: Props) {
  const backdrop = useBackdropClose(onClose)
  const roleOptions = creatableStaffRoles(me.role)
  /* Admin, not the first entry: the most privileged role in the list must be
     chosen on purpose, never landed on. */
  const defaultRole: AdminUserRole =
    (roleOptions.find(o => o.value === 'admin') ?? roleOptions[0])?.value ?? 'admin'

  /* Which academy. The API resolves it from the org switcher for a super
     admin, but the switcher's default is "All Orgs", which sends nothing —
     and then answered "Select an academy for this account" to a form that
     had no academy field. A super admin now picks it here, prefilled from
     the switcher when one is selected. A super admin being created needs
     none: that is the one role that belongs to every academy. */
  const isSuper     = me.role === 'super_admin'
  const activeOrgId = useOrgStore(st => st.activeOrgId)
  const { data: orgs } = useOrganizations(isSuper)
  const [orgId, setOrgId] = useState<string>('')

  const [name,          setName]          = useState('')
  const [email,         setEmail]         = useState('')
  const [phone,         setPhone]         = useState('')
  const [password,      setPassword]      = useState('')
  const [showPass,      setShowPass]      = useState(false)
  const [role,          setRole]          = useState<AdminUserRole>(defaultRole)
  const [program,       setProgram]       = useState<'ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma' | ''>('')
  const [avatarFile,    setAvatarFile]    = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [uploading,     setUploading]     = useState(false)
  const [loading,       setLoading]       = useState(false)
  const [errors,        setErrors]        = useState<Record<string, string>>({})

  const fileRef = useRef<HTMLInputElement>(null)
  const qc      = useQueryClient()
  const toast   = useToast()

  useEffect(() => {
    if (open) {
      setName(''); setEmail(''); setPhone(''); setPassword(''); setShowPass(false)
      setRole(defaultRole); setProgram('')
      setOrgId(activeOrgId ?? '')
      setAvatarFile(null); setAvatarPreview(null)
      setErrors({})
    }
  }, [open, defaultRole, activeOrgId])

  const needsOrg = isSuper && role !== 'super_admin'

  const validate = () => {
    const e: Record<string, string> = {}
    if (!avatarFile) e.avatar = 'Profile photo is required'
    if (needsProgram(role) && !program) e.program = 'Program is required'
    if (needsOrg && !orgId) e.org = 'Select which academy this account belongs to'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setLoading(true)
    try {
      let avatarUrl: string | undefined
      if (avatarFile) {
        setUploading(true)
        const fd = new FormData()
        fd.append('file', avatarFile)
        const r = await api.post<{ success: true; data: { url: string } }>('/uploads/document', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        avatarUrl = r.data.data.url
        setUploading(false)
      }

      const body: Record<string, unknown> = {
        name: name.trim(), email: email.trim(), password, role,
      }
      if (phone.trim()) body.phone = phone.trim()
      if (avatarUrl) body.avatarUrl = avatarUrl
      if (needsProgram(role) && program) body.program = program
      if (needsOrg && orgId) body.organizationId = orgId

      await api.post('/admin/users', body)
      qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] })
      toast.success(`${name.trim()} created successfully`)
      onClose()
    } catch (err: any) {
      setUploading(false)
      toast.error('Creation failed', err?.response?.data?.error?.message)
    } finally {
      setLoading(false)
    }
  }

  const inputStyle: React.CSSProperties = {
    background: 'var(--k-raise)',
    border: '1px solid var(--k-line)',
    outline: 'none',
  }

  const focusStyle = {
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.border = '1px solid var(--k-blue-line)'
      e.currentTarget.style.boxShadow = '0 0 0 3px var(--k-blue-line)'
    },
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.border = '1px solid var(--k-line)'
      e.currentTarget.style.boxShadow = 'none'
    },
  }

  if (!open || roleOptions.length === 0) return null

  return (
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" role="dialog" aria-modal="true">
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }}
        className="absolute inset-0"
        style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
        {...backdrop}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        /* `overflow-y-auto` + a max height, the same pair every other modal in
           the app already carries. Without them this panel had no scroll
           container at all: six fields, an avatar well and a submit button come
           to roughly 650px, and a `fixed inset-0` backdrop does not scroll. On
           anything shorter — a 1366x768 laptop, a phone held sideways, a phone
           once the keyboard is up — the overflow simply had nowhere to go and
           the top of the form was unreachable. */
        className="relative w-full max-w-md overflow-y-auto rounded-2xl"
        style={{
          background: 'var(--k-card)',
          border: '1px solid var(--k-line)',
          boxShadow: 'var(--k-shadow)',
          zIndex: 1,
          maxHeight: '90vh',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--k-link)' }}>Add user</p>
            <h2 className="mt-0.5 text-base font-bold text-k-ink">New staff account</h2>
          </div>
          <button onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-xl transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-mute)' }}>
            <X size={15} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5">
          <div className="space-y-3">

            {/* Avatar upload — required */}
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
                Profile photo <span style={{ color: 'var(--k-red)' }}>*</span>
              </label>
              <div className="flex items-center gap-4">
                <input
                  ref={fileRef} type="file" accept="image/*" className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    setAvatarFile(f)
                    setAvatarPreview(URL.createObjectURL(f))
                    setErrors(prev => ({ ...prev, avatar: '' }))
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="group relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-full transition-all"
                  style={{
                    border: errors.avatar
                      ? '2px solid var(--k-red)'
                      : avatarPreview
                        ? '2px solid var(--k-blue-line)'
                        : '2px dashed var(--k-line)',
                    background: 'var(--k-raise)',
                  }}
                >
                  {avatarPreview
                    ? <img src={avatarPreview} alt="" className="h-full w-full object-cover" />
                    : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Camera size={18} style={{ color: errors.avatar ? 'var(--k-red)' : 'var(--k-mute)' }} />
                      </div>
                    )
                  }
                  <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                    <Camera size={14} className="text-white" />
                  </div>
                </button>
                <div>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="text-sm font-medium transition-colors hover:opacity-80"
                    style={{ color: errors.avatar ? 'var(--k-red)' : 'var(--k-link)' }}
                  >
                    {avatarPreview ? 'Change photo' : 'Upload photo'}
                  </button>
                  {errors.avatar
                    ? <p className="mt-0.5 text-xs" style={{ color: 'var(--k-red)' }}>{errors.avatar}</p>
                    : <p className="mt-0.5 text-xs" style={{ color: 'var(--k-mute)' }}>JPG, PNG, WebP</p>
                  }
                </div>
              </div>
            </div>

            {/* Name */}
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>Full name</label>
              <input
                value={name} onChange={e => setName(e.target.value)}
                required placeholder="e.g. John Smith"
                className="w-full rounded-xl px-3 py-2.5 text-sm text-k-ink transition-all placeholder:text-k-mute"
                style={inputStyle} {...focusStyle}
              />
            </div>

            {/* Email */}
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>Email address</label>
              <input
                type="email" value={email} onChange={e => setEmail(e.target.value)}
                required placeholder="user@example.com"
                className="w-full rounded-xl px-3 py-2.5 text-sm text-k-ink transition-all placeholder:text-k-mute"
                style={inputStyle} {...focusStyle}
              />
            </div>

            {/* Phone / WhatsApp — optional. Same number doubles as their
                WhatsApp number (e.g. a new-support-ticket alert); there is no
                separate WhatsApp identity anywhere else in this app either. */}
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
                Phone / WhatsApp number <span style={{ color: 'var(--k-mute)' }}>(optional)</span>
              </label>
              <input
                type="tel" value={phone} onChange={e => setPhone(e.target.value)}
                placeholder="e.g. +971 50 123 4567"
                className="w-full rounded-xl px-3 py-2.5 text-sm text-k-ink transition-all placeholder:text-k-mute"
                style={inputStyle} {...focusStyle}
              />
            </div>

            {/* Password */}
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>Password</label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  value={password} onChange={e => setPassword(e.target.value)}
                  required minLength={8} placeholder="Min 8 characters"
                  className="w-full rounded-xl py-2.5 pl-3 pr-10 text-sm text-k-ink transition-all placeholder:text-k-mute"
                  style={inputStyle} {...focusStyle}
                />
                <button
                  type="button"
                  onClick={() => setShowPass(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                  style={{ color: 'var(--k-mute)' }}>
                  {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            {/* Role */}
            <SelectField
              label="Role"
              value={role}
              options={roleOptions}
              onChange={v => { setRole(v); setProgram(''); setErrors(prev => ({ ...prev, program: '', org: '' })) }}
              locked={roleOptions.length <= 1}
            />

            {/* Said once, where the choice is made: nothing outranks this role,
                so nobody is above the person about to be created. */}
            {role === 'super_admin' && (
              <p className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs leading-relaxed"
                style={{ background: 'var(--k-violet-bg)', border: '1px solid var(--k-violet-line)', color: 'var(--k-violet)' }}>
                <ShieldAlert size={13} className="mt-px flex-shrink-0" />
                <span>A super admin sees and manages every academy and every account — including other super admins. Nothing outranks this role.</span>
              </p>
            )}

            {/* Academy — a super admin creating an admin or sub-admin */}
            {needsOrg && (
              <SelectField
                label="Academy"
                value={orgId}
                options={(orgs ?? []).map(o => ({ value: o.id, label: o.name }))}
                onChange={v => { setOrgId(v); setErrors(prev => ({ ...prev, org: '' })) }}
                error={errors.org}
              />
            )}

            {/* Program — required for sub_admin */}
            {needsProgram(role) && (
              <SelectField
                label="Program"
                value={program}
                options={PROGRAM_OPTIONS}
                onChange={v => { setProgram(v); setErrors(prev => ({ ...prev, program: '' })) }}
                error={errors.program}
              />
            )}
          </div>

          <p className="mt-4 text-xs leading-relaxed" style={{ color: 'var(--k-mute)' }}>
            Instructors are added from the{' '}
            <Link href="/instructors?add=1" onClick={onClose} className="font-medium hover:underline" style={{ color: 'var(--k-link)' }}>
              Instructors page
            </Link>
            , where their programme and academy availability are set.
          </p>

          {/* Actions */}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-medium transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)' }}>
              Cancel
            </button>
            <button type="submit" disabled={loading || uploading}
              className="flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-50"
              style={{ background: 'var(--k-blue)', boxShadow: 'none' }}>
              {(loading || uploading) && <Spinner size={13} />}
              {uploading ? 'Uploading…' : loading ? 'Creating…' : 'Create the account'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  )
}
