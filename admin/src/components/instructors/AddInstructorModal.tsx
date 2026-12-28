'use client'

import { useState, useRef, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, User, Mail, Lock, Eye, EyeOff, FileText,
  AlertCircle, CheckCircle2, GraduationCap, Camera,
  TrendingUp, Cpu, BarChart2, ShieldCheck, Building2,
} from 'lucide-react'
import { useCreateInstructor } from '@/lib/api/instructors'
import { useOrganizations } from '@/lib/api/organizations'
import { useCurrentUser } from '@/lib/api/user'
import { categoryScopeOf, isProgrammeScoped } from '@/lib/programScope'
import { useOrgStore } from '@/store/org.store'
import Spinner from '@/components/ui/Spinner'
import { api } from '@/lib/axios'
import { meetEmailHint } from '@/components/users/MeetEmailField'
import { useBackdropClose } from '@/hooks/useBackdropClose'

/* ── Validation schema ──────────────────────────────── */
const schema = z.object({
  name:     z.string().min(2, 'Name must be at least 2 characters').max(100),
  email:    z.string().email('Enter a valid email address'),
  /* The Google account they join Meet with, when the login email is not one. */
  meetEmail: z.string().trim().email('Enter a valid email address').or(z.literal('')).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  headline: z.string().max(255).optional(),
  bio:      z.string().max(2000).optional(),
  role:     z.enum(['instructor', 'admin']).default('instructor'),
  category: z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma'], { required_error: 'Please select a program category' }),
  /* Lend this instructor to the other academy. Only an admin or super admin
     may set it — the API rejects it from anyone else rather than silently
     dropping it, so the form hides it instead of letting it fail. */
  sharedAcrossOrgs: z.boolean().optional(),
})
type Values = z.infer<typeof schema>

/* ── Category options ───────────────────────────────── */
const CATS = [
  { value: '4x-trading',        label: 'FOREX Trading',     color: 'var(--k-amber)', Icon: TrendingUp },
  { value: 'jura',              label: 'JURA',              color: 'var(--k-violet)', Icon: TrendingUp },
  { value: 'cma',               label: 'CMA',              color: 'var(--k-teal)', Icon: TrendingUp },
  { value: 'digital-marketing', label: 'Digital Marketing', color: 'var(--k-link)', Icon: BarChart2 },
  { value: 'ai',                label: 'AI',                color: 'var(--k-violet)', Icon: Cpu },
] as const

/* ── Dark field wrapper ─────────────────────────────── */
function DField({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-widest"
        style={{ color: 'var(--k-mute)' }}>{label}</label>
      {children}
      <AnimatePresence>
        {error && (
          <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="mt-1 flex items-center gap-1 text-xs" style={{ color: 'var(--k-red)' }}>
            <AlertCircle size={10} />{error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

const inpBase = 'w-full rounded-xl px-3 py-2.5 text-sm text-k-ink outline-none placeholder:text-k-mute transition-all'
const inpStyle = { background: 'var(--k-card)', border: '1px solid var(--k-line)' } as const

/* ── Modal component ────────────────────────────────── */
interface AddInstructorModalProps {
  open:    boolean
  onClose: () => void
}

export function AddInstructorModal({ open, onClose }: AddInstructorModalProps) {
  const [showPw, setShowPw]               = useState(false)
  const [success, setSuccess]             = useState(false)
  const [avatarFile, setAvatarFile]       = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [avatarError, setAvatarError]     = useState<string | null>(null)
  const [uploading, setUploading]         = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const { mutateAsync, isPending, error: apiError } = useCreateInstructor()

  /* Academy - see the note in AddStudentModal. A super admin working from
     "All Orgs" has no implicit academy, so without this the account is
     created belonging to none. Required for them, absent for everyone else. */
  const { data: me } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  const activeOrgId = useOrgStore(st => st.activeOrgId)
  const { data: orgs } = useOrganizations(isSuper)
  const [orgId, setOrgId] = useState<string>('')
  const [orgError, setOrgError] = useState<string | null>(null)
  useEffect(() => {
    if (isSuper && activeOrgId && !orgId) setOrgId(activeOrgId)
  }, [isSuper, activeOrgId, orgId])

  const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    /* Mentors serve both academies by default; untick to keep one to this academy. */
    defaultValues: { role: 'instructor', sharedAcrossOrgs: true },
  })

  /* A department's sub_admin creates instructors for its own department only
     — the server stamps it regardless (plan.md §10) — so the picker shows,
     and pre-selects, that one department instead of all four. */
  const myDepartment = isProgrammeScoped(me) ? categoryScopeOf(me) : undefined
  useEffect(() => {
    if (myDepartment) setValue('category', myDepartment as Values['category'], { shouldValidate: true })
  }, [myDepartment, setValue])
  const shownCats = isProgrammeScoped(me) ? CATS.filter(c => c.value === myDepartment) : CATS

  const roleVal      = watch('role')
  const categoryVal  = watch('category') ?? ''
  const emailVal     = watch('email') ?? ''
  const meetEmailVal = watch('meetEmail') ?? ''

  const serverError = (() => {
    if (!apiError) return null
    const e = apiError as { response?: { data?: { error?: { message?: string } } } }
    return e.response?.data?.error?.message ?? 'Failed to create instructor. Please try again.'
  })()

  const onSubmit = async (values: Values) => {
    if (!avatarFile) { setAvatarError('Profile photo is required'); return }
    setAvatarError(null)
    setUploading(true)
    let avatarUrl = ''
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
    if (isSuper && !orgId) { setOrgError('Select which academy this account belongs to'); return }
    setOrgError(null)
    await mutateAsync({
      name:     values.name,
      email:    values.email,
      password: values.password,
      role:     values.role,
      headline: values.headline || undefined,
      bio:      values.bio      || undefined,
      category: values.category,
      avatarUrl,
      ...(values.meetEmail ? { meetEmail: values.meetEmail.toLowerCase() } : {}),
      /* Only from an admin or super admin — the box is hidden from a
         sub-admin, whose request the API would refuse with it. */
      ...(values.sharedAcrossOrgs && values.role === 'instructor' && (me?.role === 'admin' || me?.role === 'super_admin')
        ? { sharedAcrossOrgs: true } : {}),
      ...(isSuper && orgId ? { organizationId: orgId } : {}),
    })
    setSuccess(true)
    setTimeout(() => {
      setSuccess(false)
      reset()
      setAvatarFile(null)
      setAvatarPreview(null)
      onClose()
    }, 1800)
  }

  const handleClose = () => {
    if (isPending || uploading) return
    reset()
    setSuccess(false)
    setAvatarFile(null)
    setAvatarPreview(null)
    setAvatarError(null)
    onClose()
  }
  const backdrop = useBackdropClose(handleClose)

  const isSubmitting = isPending || uploading

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="add-instructor-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="k-sheet fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true"
          style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(4px)' }}
          {...backdrop}
        >
          <motion.div
            key="add-instructor-modal"
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 16 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="w-full max-w-lg overflow-y-auto rounded-2xl shadow-2xl"
            style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', maxHeight: '92vh' }}
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center gap-3 px-6 py-4"
              style={{ borderBottom: '1px solid var(--k-line)' }}>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
                <GraduationCap size={18} style={{ color: 'var(--k-link)' }} />
              </div>
              <div>
                <p className="text-sm font-bold text-k-ink">Add instructor</p>
                <p className="text-xs" style={{ color: 'var(--k-mute)' }}>Create a new instructor account</p>
              </div>
              <button onClick={handleClose}
                className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-k-raise"
                style={{ color: 'var(--k-mute)' }}>
                <X size={15} />
              </button>
            </div>

            {/* Success */}
            <AnimatePresence>
              {success && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex flex-col items-center gap-3 px-6 py-12"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-full"
                    style={{ background: 'var(--k-green-bg)', border: '1px solid var(--k-green-line)' }}>
                    <CheckCircle2 size={30} style={{ color: 'var(--k-green)' }} />
                  </div>
                  <p className="text-sm font-semibold text-k-ink">Instructor created!</p>
                  <p className="text-xs text-center" style={{ color: 'var(--k-mute)' }}>
                    The new instructor can now log in to the admin portal.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Form */}
            {!success && (
              <form onSubmit={handleSubmit(onSubmit)} className="px-6 py-5 space-y-4">

                {/* Server error */}
                <AnimatePresence>
                  {serverError && (
                    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      className="flex items-start gap-2.5 rounded-xl px-4 py-3 text-xs"
                      style={{ background: 'var(--k-red-bg)', border: '1px solid var(--k-red-line)', color: 'var(--k-red)' }}>
                      <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />{serverError}
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Avatar */}
                <div className="flex flex-col items-center gap-2 pb-1">
                  <input ref={fileRef} type="file" accept="image/*" className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      setAvatarFile(f)
                      setAvatarPreview(URL.createObjectURL(f))
                      setAvatarError(null)
                    }} />
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="group relative h-24 w-24 overflow-hidden rounded-full transition-all"
                    style={{
                      border: avatarError
                        ? '2px solid var(--k-red-line)'
                        : avatarPreview
                        ? '2px solid var(--k-link)'
                        : '2px dashed var(--k-line)',
                      background: avatarPreview ? 'transparent' : 'var(--k-raise)',
                      boxShadow: avatarPreview ? '0 0 0 4px var(--k-blue-line)' : undefined,
                    }}
                  >
                    {avatarPreview
                      ? <img src={avatarPreview} alt="Preview" className="h-full w-full object-cover" />
                      : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5">
                          <Camera size={20} style={{ color: avatarError ? 'var(--k-red)' : 'var(--k-mute)' }}
                            className="transition-colors group-hover:!text-k-link" />
                          <span className="text-xs font-medium uppercase tracking-wider"
                            style={{ color: 'var(--k-mute)' }}>Upload</span>
                        </div>
                      )
                    }
                    <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                      <Camera size={18} className="text-white" />
                    </div>
                  </button>
                  <p className="text-xs" style={{ color: 'var(--k-mute)' }}>
                    Profile photo <span style={{ color: 'var(--k-red)' }}>*</span>
                  </p>
                  <AnimatePresence>
                    {avatarError && (
                      <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        className="flex items-center gap-1 text-xs" style={{ color: 'var(--k-red)' }}>
                        <AlertCircle size={10} />{avatarError}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>

                {/* Name */}
                <DField label="Full name *" error={errors.name?.message}>
                  <div className="relative">
                    <User size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--k-mute)' }} />
                    <input {...register('name')} placeholder="Jane Doe"
                      className={`${inpBase} pl-9`} style={inpStyle} />
                  </div>
                </DField>

                {/* Role toggle */}
                <DField label="Role *" error={errors.role?.message}>
                  <div className="flex gap-1.5 rounded-xl p-1.5"
                    style={{ background: 'var(--k-raise)', border: '1px solid var(--k-line)' }}>
                    {(['instructor', 'admin'] as const).map(r => (
                      <button key={r} type="button"
                        onClick={() => {
                          setValue('role', r, { shouldValidate: true })
                          /* The "Available to both organizations" box is only
                             rendered for an instructor, but unmounting a
                             checkbox does not clear the form value behind it —
                             so ticking it, switching to Admin and saving sent
                             sharedAcrossOrgs:true with role 'admin', which the
                             API refuses with INVALID_SHARED_ROLE. The error
                             named a control that was no longer on the screen.

                             setValue, not a DOM write: React Hook Form does not
                             see `input.value = x` (CLAUDE.md). */
                          setValue('sharedAcrossOrgs', r === 'instructor')
                        }}
                        className="flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition-all"
                        style={roleVal === r
                          ? {
                              background: r === 'instructor'
                                ? 'var(--k-blue)'
                                : 'var(--k-violet-fill)',
                              color: '#fff',
                              boxShadow: r === 'instructor'
                                ? 'none'
                                : 'none',
                            }
                          : { color: 'var(--k-mute)' }
                        }
                      >
                        {r === 'instructor'
                          ? <GraduationCap size={12} />
                          : <ShieldCheck size={12} />}
                        {r === 'instructor' ? 'Instructor' : 'Admin'}
                      </button>
                    ))}
                  </div>
                </DField>

                {/* Academy - super admins only */}
                {isSuper && (
                  <DField label="Academy *" error={orgError ?? undefined}>
                    <div className="flex flex-wrap gap-2">
                      {(orgs ?? []).map(o => {
                        const active = orgId === o.id
                        return (
                          <button key={o.id} type="button"
                            onClick={() => { setOrgError(null); setOrgId(o.id) }}
                            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
                            style={active
                              ? { background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)', color: 'var(--k-link)' }
                              : { background: 'var(--k-raise)', border: '1px solid var(--k-line)', color: 'var(--k-mute)' }
                            }>
                            <Building2 size={11} />{o.name}
                          </button>
                        )
                      })}
                    </div>
                  </DField>
                )}

                {/* Category chips */}
                <DField label="Program category *" error={errors.category?.message}>
                  <div className="flex flex-wrap gap-2">
                    {shownCats.map(({ value, label, color, Icon }) => {
                      const active = categoryVal === value
                      return (
                        <button key={value} type="button"
                          onClick={() => setValue('category', value as Values['category'], { shouldValidate: true })}
                          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
                          style={active
                            ? { background: `color-mix(in srgb, ${color} 9%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 27%, transparent)`, color }
                            : { background: 'var(--k-raise)', border: '1px solid var(--k-line)', color: 'var(--k-mute)' }
                          }
                        >
                          <Icon size={11} />{label}
                        </button>
                      )
                    })}
                  </div>
                </DField>

                {/* Email */}
                <DField label="Email address *" error={errors.email?.message}>
                  <div className="relative">
                    <Mail size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--k-mute)' }} />
                    <input {...register('email')} type="email" placeholder="jane@example.com"
                      className={`${inpBase} pl-9`} style={inpStyle} />
                  </div>
                </DField>

                {/* Gmail for Google Meet */}
                <DField label="Gmail for Google Meet (optional)" error={errors.meetEmail?.message}>
                  <div className="relative">
                    <Mail size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--k-mute)' }} />
                    <input {...register('meetEmail')} type="email" placeholder="name@gmail.com"
                      className={`${inpBase} pl-9`} style={inpStyle} />
                  </div>
                  <p className="mt-1 text-xs" style={{ color: meetEmailHint(meetEmailVal, emailVal).color }}>
                    {meetEmailHint(meetEmailVal, emailVal).text}
                  </p>
                </DField>

                {/* Password */}
                <DField label="Password *" error={errors.password?.message}>
                  <div className="relative">
                    <Lock size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--k-mute)' }} />
                    <input {...register('password')} type={showPw ? 'text' : 'password'}
                      placeholder="Min. 8 characters"
                      className={`${inpBase} pl-9 pr-9`} style={inpStyle} />
                    <button type="button" onClick={() => setShowPw(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 transition-opacity hover:opacity-70"
                      style={{ color: 'var(--k-mute)' }}>
                      {showPw ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                </DField>

                {/* Available to both academies.

                    Shown only to roles the API will actually accept it from —
                    a sub-admin who ticked it would get a 403, so the control
                    is hidden rather than offered and then refused. Instructors
                    only: the API rejects it on any other role. */}
                {(me?.role === 'admin' || me?.role === 'super_admin') && roleVal === 'instructor' && (
                  <label
                    className="flex items-start gap-3 rounded-xl px-3 py-3 cursor-pointer transition-colors"
                    style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                    <input
                      type="checkbox"
                      {...register('sharedAcrossOrgs')}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 cursor-pointer accent-k-blue"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold" style={{ color: 'var(--k-ink)' }}>
                        Available to both organizations
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed" style={{ color: 'var(--k-mute)' }}>
                        Both academies can see this instructor and schedule classes for them.
                        This account still belongs to the academy creating it.
                      </span>
                    </span>
                  </label>
                )}

                {/* Headline */}
                <DField label="Headline" error={errors.headline?.message}>
                  <div className="relative">
                    <FileText size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--k-mute)' }} />
                    <input {...register('headline')} placeholder="e.g. Senior Trader & Educator"
                      className={`${inpBase} pl-9`} style={inpStyle} />
                  </div>
                </DField>

                {/* Bio */}
                <DField label="Bio" error={errors.bio?.message}>
                  <textarea {...register('bio')} rows={3} placeholder="Short instructor bio…"
                    className={`${inpBase} resize-none`} style={inpStyle} />
                </DField>

                {/* Actions */}
                <div className="flex items-center justify-end gap-3 pt-1">
                  <button type="button" onClick={handleClose} disabled={isSubmitting}
                    className="rounded-xl px-4 py-2.5 text-sm font-medium transition-colors hover:bg-k-raise disabled:opacity-50"
                    style={{ color: 'var(--k-mute)' }}>
                    Cancel
                  </button>
                  <motion.button
                    type="submit" disabled={isSubmitting}
                    whileHover={{ y: -1, boxShadow: 'none' }}
                    whileTap={{ scale: 0.98 }}
                    className="flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                    style={{ background: 'var(--k-blue)' }}>
                    {isSubmitting
                      ? <><Spinner size={14} variant="white" />{uploading ? 'Uploading…' : 'Creating…'}</>
                      : <>Add the instructor</>}
                  </motion.button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
