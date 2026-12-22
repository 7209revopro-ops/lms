'use client'

import { useState, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, ChevronDown, Check, Camera } from 'lucide-react'
import { useUpdateUser, type AdminUser, type AdminUserRole } from '@/lib/api/users'
import Spinner from '@/components/ui/Spinner'
import { useToast } from '@/store/ui.store'
import { api } from '@/lib/axios'
import type { CurrentAdmin } from '@/lib/api/user'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { useBackdropClose } from '@/hooks/useBackdropClose'
import { MeetEmailField } from '@/components/users/MeetEmailField'

/* ── Custom dark select ──────────────────────────── */
function SelectField<T extends string>({
  label, value, options, onChange, disabled, error,
}: {
  label:    string
  value:    T
  options:  { value: T; label: string }[]
  onChange: (v: T) => void
  disabled?: boolean
  error?:   string
}) {
  const [open, setOpen] = useState(false)
  const current = options.find(o => o.value === value)

  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
        {label}
      </label>
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(v => !v)}
          className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-all"
          style={{
            background: disabled ? 'var(--k-card)' : 'var(--k-raise)',
            border: `1px solid ${error ? 'var(--k-red)' : open ? 'var(--k-blue-line)' : 'var(--k-line)'}`,
            boxShadow: open ? '0 0 0 3px var(--k-blue-line)' : 'none',
            color: disabled ? 'var(--k-mute)' : value ? 'var(--k-ink)' : 'var(--k-mute)',
          }}
        >
          <span>{current?.label ?? `Select ${label.toLowerCase()}…`}</span>
          {!disabled && (
            <ChevronDown size={13} style={{
              color: 'var(--k-mute)',
              transform: open ? 'rotate(180deg)' : 'none',
              transition: 'transform 0.15s',
              flexShrink: 0,
            }} />
          )}
        </button>

        {/* Outside AnimatePresence on purpose — see the note in AddUserModal:
            a fragment hides the panel from AnimatePresence's key tracking and
            kills its exit animation. */}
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

/* ── Toggle switch ───────────────────────────────── */
function Toggle({ label, checked, onChange, color }: {
  label:    string
  checked:  boolean
  onChange: (v: boolean) => void
  color:    string
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex min-h-10 flex-1 items-center gap-2.5 px-3 py-2 text-left hover:bg-k-raise">
      <span className="relative h-6 w-[42px] flex-none rounded-full transition-colors" style={{ background: checked ? color : 'var(--k-strong)' }}>
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform" style={{ transform: checked ? 'translateX(18px)' : 'none' }} />
      </span>
      <span className="text-sm font-medium">{label}</span>
    </button>
  )
}

/* ── Role options ────────────────────────────────── */
const ROLE_OPTIONS_BY_EDITOR: Record<string, { value: AdminUserRole; label: string }[]> = {
  super_admin: [
    { value: 'super_admin', label: 'Super Admin' },
    { value: 'admin',       label: 'Admin' },
    { value: 'sub_admin',   label: 'Sub Admin' },
    { value: 'instructor',  label: 'Instructor' },
  ],
  admin: [
    { value: 'sub_admin',  label: 'Sub Admin' },
    { value: 'instructor', label: 'Instructor' },
  ],
}

const ALL_ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  admin:       'Admin',
  sub_admin:   'Sub Admin',
  instructor:  'Instructor',
  support:     'Support Staff',
  student:     'Student',
}

const PROGRAM_OPTIONS: { value: 'ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma'; label: string }[] = [
  { value: 'ai',                label: 'AI' },
  { value: 'digital_marketing', label: 'Digital Marketing' },
  { value: 'forex',             label: 'FOREX Trading' },
  { value: 'jura',              label: 'JURA' },
  { value: 'cma',               label: 'CMA' },
]

const PROGRAM_TO_CATEGORY: Record<string, '4x-trading' | 'digital-marketing' | 'ai' | 'jura' | 'cma'> = {
  ai:                'ai',
  digital_marketing: 'digital-marketing',
  forex:             '4x-trading',
  jura:              'jura',
  cma:               'cma', 
}

const CATEGORY_TO_PROGRAM: Record<string, 'ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma'> = {
  'ai':                'ai',
  'digital-marketing': 'digital_marketing',
  '4x-trading':        'forex',
  'jura':              'jura',
  'cma':               'cma', 
}

function needsProgram(role: AdminUserRole) {
  return role === 'sub_admin' || role === 'instructor'
}

/* ── Modal ───────────────────────────────────────── */
interface Props {
  user:      AdminUser
  me:        CurrentAdmin
  onClose:   () => void
  onSuccess: () => void
}

export function EditUserModal({ user, me, onClose, onSuccess }: Props) {
  const backdrop = useBackdropClose(onClose)
  const [name,          setName]          = useState(user.name)
  const [email,         setEmail]         = useState(user.email)
  const [phone,         setPhone]         = useState(user.phone ?? '')
  const [role,          setRole]          = useState<AdminUserRole>(user.role)
  const [program,       setProgram]       = useState<'ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma' | ''>(() => {
    if (user.role === 'instructor' && user.category) {
      return CATEGORY_TO_PROGRAM[user.category] ?? ''
    }
    if (user.role === 'sub_admin' && user.program) {
      return user.program
    }
    return ''
  })
  const [isActive,      setIsActive]      = useState(user.isActive)
  const [isVerified,    setIsVerified]    = useState(user.isVerified)
  /* A sub admin who also teaches classes (lib/teaching.ts). */
  const [alsoTeaches,   setAlsoTeaches]   = useState(user.alsoTeaches === true)
  const [meetEmail,     setMeetEmail]     = useState(user.meetEmail ?? '')
  const [avatarPreview, setAvatarPreview] = useState<string | null>(user.avatarUrl ?? null)
  const [avatarFile,    setAvatarFile]    = useState<File | null>(null)
  const [uploading,     setUploading]     = useState(false)
  const [errors,        setErrors]        = useState<Record<string, string>>({})
  const fileRef = useRef<HTMLInputElement>(null)

  const updateUser = useUpdateUser()
  const toast      = useToast()

  const roleOptions = ROLE_OPTIONS_BY_EDITOR[me.role] ?? []
  const canEditRole = roleOptions.length > 0

  const activeRole = canEditRole ? role : user.role

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const errs: Record<string, string> = {}
    if (needsProgram(activeRole) && !program) errs.program = 'Program is required'
    setErrors(errs)
    if (Object.keys(errs).length > 0) return

    try {
      let avatarUrl: string | undefined
      if (avatarFile) {
        setUploading(true)
        try {
          const fd = new FormData()
          fd.append('file', avatarFile)
          const r = await api.post<{ success: true; data: { url: string } }>('/uploads/document', fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
          avatarUrl = r.data.data.url
        } finally {
          setUploading(false)
        }
      }

      const dto: Parameters<typeof updateUser.mutateAsync>[0] = {
        id: user.id, name: name.trim(), email: email.trim(), isActive, isVerified,
      }
      if (canEditRole && role !== user.role) dto.role = role
      if (avatarUrl) (dto as any).avatarUrl = avatarUrl
      if (phone.trim() !== (user.phone ?? '')) dto.phone = phone.trim()

      /* Program / category mapping */
      if (needsProgram(activeRole) && program) {
        if (activeRole === 'instructor') {
          dto.category = PROGRAM_TO_CATEGORY[program]
        } else {
          dto.program = program as 'ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma'
        }
      } else if (!needsProgram(activeRole)) {
        dto.category = null
      }
      /* Also teaches — sub admins only; the server switches it off on any
         other role. A teaching sub admin also carries their department as a
         mentor's category, which is what chat, the mentor pickers and the
         timetable import match mentors on. */
      if (activeRole === 'sub_admin') {
        if (alsoTeaches !== (user.alsoTeaches === true)) dto.alsoTeaches = alsoTeaches
        if (alsoTeaches && program) dto.category = PROGRAM_TO_CATEGORY[program]
      }
      if (meetEmail.trim() !== (user.meetEmail ?? '')) dto.meetEmail = meetEmail.trim()

      await updateUser.mutateAsync(dto)
      toast.success('User updated')
      onSuccess()
    } catch (err: any) {
      toast.error('Update failed', err?.response?.data?.error?.message)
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

  return (
    <AnimatePresence>
      <div className="k-sheet k-pop fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" role="dialog" aria-modal="true">
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="absolute inset-0"
          style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
          {...backdrop}
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
          /* Same missing scroll container as AddUserModal — see the note there.
             This panel is taller still (it carries the toggles as well), so it
             overflowed a laptop viewport even before the phone case. */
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
              <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--k-link)' }}>Edit user</p>
              <h2 className="mt-0.5 text-base font-bold text-k-ink">{user.name}</h2>
              <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{user.email}</p>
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
              {/* Avatar photo */}
              <div className="flex items-center gap-4 pb-1">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    setAvatarFile(f)
                    setAvatarPreview(URL.createObjectURL(f))
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="group relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-full transition-all"
                  style={{
                    border: avatarPreview ? '2px solid var(--k-blue-line)' : '2px dashed var(--k-line)',
                    background: 'var(--k-raise)',
                  }}
                >
                  <AvatarImg src={avatarPreview} className="h-full w-full object-cover"
                    fallback={
                      <div className="flex h-full w-full items-center justify-center">
                        <Camera size={18} style={{ color: 'var(--k-mute)' }} />
                      </div>
                    } />
                  <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                    <Camera size={14} className="text-white" />
                  </div>
                </button>
                <div>
                  <p className="text-xs font-medium" style={{ color: 'var(--k-ink2)' }}>Profile photo</p>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="mt-1 text-xs transition-colors hover:opacity-80"
                    style={{ color: 'var(--k-link)' }}
                  >
                    {avatarPreview ? 'Change photo' : 'Upload photo'}
                  </button>
                </div>
              </div>

              {/* Name */}
              <div>
                <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>Name</label>
                <input
                  value={name} onChange={e => setName(e.target.value)} required
                  className="w-full rounded-xl px-3 py-2.5 text-sm text-k-ink transition-all"
                  style={inputStyle} {...focusStyle}
                />
              </div>

              {/* Email */}
              <div>
                <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>Email</label>
                <input
                  type="email" value={email} onChange={e => setEmail(e.target.value)} required
                  className="w-full rounded-xl px-3 py-2.5 text-sm text-k-ink transition-all"
                  style={inputStyle} {...focusStyle}
                />
              </div>

              {/* Phone / WhatsApp — optional, same number doubles as WhatsApp */}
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

              {/* Role */}
              {canEditRole ? (
                <SelectField
                  label="Role"
                  value={role}
                  options={roleOptions}
                  onChange={v => { setRole(v); setProgram(''); setErrors({}) }}
                />
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>Role</label>
                  <div className="rounded-xl px-3 py-2.5 text-sm"
                    style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', color: 'var(--k-mute)' }}>
                    {ALL_ROLE_LABELS[user.role] ?? user.role}
                  </div>
                </div>
              )}

              {/* Program — for sub_admin and instructor */}
              {needsProgram(activeRole) && (
                <SelectField
                  label="Program"
                  value={program}
                  options={PROGRAM_OPTIONS}
                  onChange={v => { setProgram(v); setErrors(prev => ({ ...prev, program: '' })) }}
                  error={errors.program}
                />
              )}

              {/* Also teaches — a sub admin who takes classes too */}
              {activeRole === 'sub_admin' && (
                <div className="rounded-xl px-3 py-2.5" style={{ background: 'var(--k-raise)', border: '1px solid var(--k-line)' }}>
                  <Toggle label="Also teaches classes" checked={alsoTeaches} onChange={setAlsoTeaches} color="var(--k-violet)" />
                  <p className="mt-1 text-xs" style={{ color: 'var(--k-mute)' }}>
                    Counts as a mentor too: can be given classes, gets the class-end questions, mentor chat and schedule emails.
                  </p>
                </div>
              )}

              {/* Google account for Meet — instructors, and sub admins who teach */}
              {(activeRole === 'instructor' || (activeRole === 'sub_admin' && alsoTeaches)) && (
                <MeetEmailField
                  value={meetEmail}
                  onChange={setMeetEmail}
                  loginEmail={email}
                  inputStyle={inputStyle}
                  focusStyle={focusStyle}
                />
              )}

              {/* Toggles */}
              <div className="flex gap-2 rounded-xl p-0.5" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                <Toggle label="Active"   checked={isActive}   onChange={setIsActive}   color="var(--k-green)" />
                <div className="w-px self-stretch" style={{ background: 'var(--k-raise)' }} />
                <Toggle label="Verified" checked={isVerified} onChange={setIsVerified} color="var(--k-link)" />
              </div>
            </div>

            {/* Actions */}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={onClose}
                className="rounded-xl px-4 py-2 text-sm font-medium transition-colors hover:bg-k-raise"
                style={{ color: 'var(--k-mute)' }}>
                Cancel
              </button>
              <button type="submit" disabled={updateUser.isPending || uploading}
                className="flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-50"
                style={{ background: 'var(--k-blue)', boxShadow: 'none' }}>
                {(updateUser.isPending || uploading) && <Spinner size={13} />}
                {uploading ? 'Uploading…' : 'Save changes'}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
