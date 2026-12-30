'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, AlertCircle, User, Mail,
  Lock, Unlock, BookOpen, Plus, Trash2,
  ChevronDown, ChevronUp, FileText, ExternalLink,
  Phone, MapPin, CreditCard, ClipboardList, Camera,
  TrendingUp, Cpu, BarChart2, KeyRound, Eye, EyeOff, Copy, Wand2, Building2,
} from 'lucide-react'
import { api } from '@/lib/axios'
import Spinner from '@/components/ui/Spinner'
import {
  useUpdateUser, useStudentEnrollments, useUpdateEnrollmentAccess,
  useEnrollStudent, useRemoveEnrollment, type AdminUser, useSetStudentPassword,
  useMoveStudentAcademy,
} from '@/lib/api/users'
import { useCourseOutline } from '@/lib/api/outline'
import { useCourses } from '@/lib/api/courses'
import { useOrganizations } from '@/lib/api/organizations'
import { useCurrentUser } from '@/lib/api/user'
import { useToast } from '@/store/ui.store'
import { Button, MotionButton } from '@/components/ui/button'
import { useDocumentUrl } from '@/lib/api/documents'
import { programLabel } from '@/lib/programs'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { useBackdropClose } from '@/hooks/useBackdropClose'
import { CsTag } from '@/components/ui/CsTag'
import { categoryScopeOf } from '@/lib/programScope'

/* ── Custom dark course picker (avoids native white dropdown) ── */
function CourseSelect({
  value, onChange, courses, placeholder = 'Select a course to enroll…',
}: {
  value: string
  onChange: (v: string) => void
  courses: { id: string; title: string; note?: string }[]
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const selected = courses.find(c => c.id === value)

  return (
    <div ref={ref} className="relative flex-1">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs outline-none"
        style={{
          background: 'var(--k-raise)',
          border: '1px solid var(--k-line)',
          color: value ? 'var(--k-ink)' : 'var(--k-mute)',
        }}
      >
        <span className="truncate">{selected?.title ?? placeholder}</span>
        <ChevronDown size={12} className="ml-2 flex-shrink-0 opacity-50" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.12 }}
            className="k-menu absolute left-0 right-0 top-full z-50 mt-1 max-h-52 overflow-y-auto rounded-xl py-1"
            style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)' }}
          >
            {courses.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => { onChange(c.id); setOpen(false) }}
                className="w-full px-3 py-2 text-left text-xs transition-colors hover:bg-k-raise"
                style={{ color: c.id === value ? 'var(--k-link)' : 'var(--k-ink)' }}
              >
                {c.title}
                {c.note && <span className="ml-1.5 text-xs font-semibold" style={{ color: 'var(--k-amber)' }}>{c.note}</span>}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── Module-access panel — section-level toggle ── */
function ModuleAccessPanel({
  courseId,
  blockedSections,
  onToggle,
  onBlockAll,
  onAllowAll,
}: {
  courseId:        string
  blockedSections: Set<string>
  onToggle:        (sectionId: string) => void
  onBlockAll:      (sectionIds: string[]) => void
  onAllowAll:      () => void
}) {
  const { data: outline, isLoading } = useCourseOutline(courseId)

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-4 py-3 text-xs" style={{ color: 'var(--k-mute)' }}>
        <Spinner size={11} />Loading modules…
      </div>
    )
  }

  const sections = outline?.sections ?? []

  if (sections.length === 0) {
    return <p className="px-4 py-3 text-xs" style={{ color: 'var(--k-mute)' }}>No modules in this course.</p>
  }

  const allBlocked  = sections.every(s => blockedSections.has(s.id))
  const noneBlocked = sections.every(s => !blockedSections.has(s.id))

  return (
    <div className="px-3 pb-3 pt-2 space-y-1.5">
      {/* Select-all / deselect-all row */}
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>
          Modules
        </span>
        <div className="flex items-center gap-1.5">
          <Button type="button" variant="ghost" size="sm" onClick={onAllowAll} disabled={noneBlocked}
            className="rounded-md px-2 py-0.5 text-xs font-semibold transition-all disabled:opacity-30 hover:brightness-110 h-auto"
            style={{ background: 'var(--k-green-bg)', color: 'var(--k-green)', border: '1px solid var(--k-green-line)' }}>
            Allow all
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onBlockAll(sections.map(s => s.id))} disabled={allBlocked}
            className="rounded-md px-2 py-0.5 text-xs font-semibold transition-all disabled:opacity-30 hover:brightness-110 h-auto"
            style={{ background: 'var(--k-red-bg)', color: 'var(--k-red)', border: '1px solid var(--k-red-line)' }}>
            Block all
          </Button>
        </div>
      </div>

      {sections.map(section => {
        const isBlocked = blockedSections.has(section.id)
        return (
          <Button
            key={section.id}
            type="button"
            variant="ghost"
            onClick={() => onToggle(section.id)}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-all hover:brightness-110 h-auto justify-start"
            style={{
              background: isBlocked ? 'var(--k-red-bg)' : 'var(--k-green-bg)',
              border:     isBlocked ? '1px solid var(--k-red-line)' : '1px solid var(--k-green-line)',
            }}
          >
            {/* Checkbox */}
            <div className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded"
              style={{
                background: isBlocked ? 'var(--k-red-bg)' : 'var(--k-green-bg)',
                border:     isBlocked ? '1px solid var(--k-red-line)' : '1px solid var(--k-green-line)',
              }}>
              {isBlocked
                ? <Lock   size={10} style={{ color: 'var(--k-red)' }} />
                : <Unlock size={10} style={{ color: 'var(--k-green)' }} />}
            </div>

            <span className="flex-1 truncate font-medium"
              style={{ color: isBlocked ? 'var(--k-red)' : 'var(--k-ink)' }}>
              {section.title}
            </span>

            <span className="flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-bold"
              style={{
                background: isBlocked ? 'var(--k-red-bg)' : 'var(--k-green-bg)',
                color:      isBlocked ? 'var(--k-red)' : 'var(--k-green)',
              }}>
              {isBlocked ? 'Blocked' : 'Allowed'}
            </span>
          </Button>
        )
      })}
    </div>
  )
}

/* ── Props ──────────────────────────────────────────── */
interface Props {
  user:      AdminUser
  onClose:   () => void
  onSuccess: () => void
}


/* Identity scans are stored as bare keys and exchanged for a short-lived
   signed link (H-11). Its own component so the hook has a stable home. */
function KycThumb({ userId, field, stored, label }: {
  userId: string; field: 'passport' | 'idDoc'; stored?: string; label: string
}) {
  const url = useDocumentUrl(userId, field, stored).url
  if (!stored) return null
  const isImage = /\.(jpg|jpeg|png|webp)$/i.test(stored)
  return (
    <div>
      <p className="mb-1 text-xs" style={{ color: 'var(--k-mute)' }}>{label}</p>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {isImage ? (
            <img src={url} alt={label} className="h-20 w-full rounded-lg object-cover transition-opacity hover:opacity-80"
              style={{ border: '1px solid var(--k-line)' }} />
          ) : (
            <span className="flex h-20 w-full items-center justify-center rounded-lg text-xs"
              style={{ border: '1px solid var(--k-line)', color: 'var(--k-mute)' }}>Open</span>
          )}
        </a>
      ) : (
        <span className="flex h-20 w-full items-center justify-center rounded-lg text-xs"
          style={{ border: '1px dashed var(--k-line)', color: 'var(--k-mute)' }}>Loading…</span>
      )}
    </div>
  )
}

export function EditStudentModal({ user, onClose, onSuccess }: Props) {
  const backdrop        = useBackdropClose(onClose)
  const update         = useUpdateUser()
  const updateAccess   = useUpdateEnrollmentAccess()
  const enrollStudent  = useEnrollStudent()
  const removeEnroll   = useRemoveEnrollment()
  const toast          = useToast()

  /* Profile fields */
  const [name,  setName]  = useState(user.name)
  const [email, setEmail] = useState(user.email)
  /* The student's WhatsApp number — the application's, else the account's. */
  const initialPhone = user.enrollmentApplication?.phone ?? user.phone ?? ''
  const [phone, setPhone] = useState(initialPhone)
  const [error, setError] = useState<string | null>(null)

  /* Categories — multi-select for students */
  const initCats = () => {
    const arr = user.categories && user.categories.length > 0
      ? user.categories
      : user.category ? [user.category] : []
    return new Set(arr)
  }
  const [categories,    setCategories]    = useState<Set<string>>(initCats)
  const [categoryError, setCategoryError] = useState<string | null>(null)

  /* Photo upload */
  const [avatarFile,    setAvatarFile]    = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(user.avatarUrl ?? null)
  const [uploading,     setUploading]     = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setAvatarFile(file)
    setAvatarPreview(URL.createObjectURL(file))
  }

  /* Course access — localBlocked stores SECTION IDs (not lesson IDs) */
  const { data: enrollments, isLoading: enrollmentsLoading, isError: enrollmentsError, error: enrollmentsErr } = useStudentEnrollments(user.id)
  const [localBlocked, setLocalBlocked] = useState<Record<string, Set<string>>>({})
  const [expandedEnrollments, setExpandedEnrollments] = useState<Set<string>>(new Set())

  /* All courses for the "add" picker — real courses only: programmes' hidden "Program: …" courses are left out, as
     on the Courses page (2026-12-28). Students join a programme from the Programmes page. */
  const { data: coursesData } = useCourses({ per_page: 200, programs: 'exclude' })
  const allCourses = coursesData?.docs ?? []
  const [addCourseId, setAddCourseId] = useState('')

  /* Seed localBlocked once enrollments load */
  useEffect(() => {
    if (!enrollments) return
    setLocalBlocked(prev => {
      const next = { ...prev }
      enrollments.forEach(e => {
        const eid = String((e as any)._id ?? e.id)
        if (!(eid in next)) next[eid] = new Set(e.blockedLessons)
      })
      return next
    })
  }, [enrollments])

  /* Courses the student is NOT yet enrolled in.

     Each academy can have a course of the same name ("MARKET BREAK-OUT TRADING
     PROGRAM" in Dubai and in Bangalore), and a super admin's list holds both —
     so each one names its academy, the student's own academy comes first, and
     another academy's course is flagged. A Dubai student was enrolled in the
     Bangalore copies this way and saw every course twice. */
  const { data: me } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  /* A department's sub admin: the one programme they may add or remove. */
  const myDept = me?.role === 'sub_admin' ? categoryScopeOf(me) : undefined
  const { data: orgs = [] } = useOrganizations(isSuper)
  const academyOf = new Map(orgs.map(o => [o.id, o.name]))
  const enrolledCourseIds = new Set((enrollments ?? []).map(e => e.courseId?.id))
  const otherAcademy = (c: { organizationId?: string; sharedAcademies?: boolean }) =>
    !c.sharedAcademies && !!c.organizationId && !!user.organizationId && c.organizationId !== user.organizationId
  const unenrolledCourses = allCourses
    .filter(c => !enrolledCourseIds.has(c.id))
    .sort((a, b) => Number(otherAcademy(a)) - Number(otherAcademy(b)))
    .map(c => {
      const academy = isSuper && c.organizationId ? academyOf.get(c.organizationId) : undefined
      return {
        id: c.id,
        title: c.sharedAcademies ? `${c.title} · Both academies` : academy ? `${c.title} · ${academy}` : c.title,
        ...(otherAcademy(c) ? { note: 'other academy' } : {}),
      }
    })

  const [appOpen, setAppOpen] = useState(false)

  /* Toggle expand/collapse for an enrollment card */
  const toggleExpand = useCallback((eid: string) => {
    setExpandedEnrollments(prev => {
      const next = new Set(prev)
      if (next.has(eid)) next.delete(eid)
      else next.add(eid)
      return next
    })
  }, [])

  /* Toggle a single section for an enrollment */
  const toggleSection = useCallback((enrollmentId: string, sectionId: string) => {
    setLocalBlocked(prev => {
      const current = new Set(prev[enrollmentId] ?? [])
      if (current.has(sectionId)) current.delete(sectionId)
      else current.add(sectionId)
      return { ...prev, [enrollmentId]: current }
    })
  }, [])

  /* Block all sections for an enrollment */
  const blockAll = useCallback((enrollmentId: string, sectionIds: string[]) => {
    setLocalBlocked(prev => ({ ...prev, [enrollmentId]: new Set(sectionIds) }))
  }, [])

  /* Allow all sections for an enrollment */
  const allowAll = useCallback((enrollmentId: string) => {
    setLocalBlocked(prev => ({ ...prev, [enrollmentId]: new Set() }))
  }, [])

  /* Enroll in a new course */
  const handleEnroll = async () => {
    if (!addCourseId) return
    try {
      await enrollStudent.mutateAsync({ userId: user.id, courseId: addCourseId })
      setAddCourseId('')
      toast.success('Student enrolled!')
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message ?? 'Could not enroll student.')
    }
  }

  /* Remove an enrollment */
  const handleRemove = async (enrollmentId: string) => {
    try {
      await removeEnroll.mutateAsync({ enrollmentId, userId: user.id })
      toast.success('Enrollment removed.')
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message ?? 'Could not remove enrollment.')
    }
  }

  /* Submit — profile + any changed module-access */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (categories.size === 0) { setCategoryError('Please select at least one program category'); return }
    setCategoryError(null)

    let newAvatarUrl: string | undefined
    if (avatarFile) {
      try {
        setUploading(true)
        const fd = new FormData()
        fd.append('file', avatarFile)
        const res = await api.post<{ success: true; data: { url: string } }>('/uploads/document', fd)
        newAvatarUrl = res.data.data.url
      } catch (err: any) {
        setUploading(false)
        setError(err?.response?.data?.error?.message ?? 'Photo upload failed.')
        return
      } finally {
        setUploading(false)
      }
    }

    const promises: Promise<unknown>[] = []

    const dto: { name?: string; email?: string; phone?: string; avatarUrl?: string; categories?: ('4x-trading' | 'digital-marketing' | 'ai' | 'jura' | 'cma')[] } = {}
    if (name.trim()  !== user.name)  dto.name  = name.trim()
    if (email.trim() !== user.email) dto.email = email.trim().toLowerCase()
    if (phone.trim() !== initialPhone.trim()) dto.phone = phone.trim()   // '' clears it
    if (newAvatarUrl)                dto.avatarUrl = newAvatarUrl
    /* Compare categories */
    const origCats: Set<string> = initCats()
    const catsChanged = categories.size !== origCats.size || [...categories].some(c => !origCats.has(c))
    if (catsChanged) dto.categories = Array.from(categories) as ('4x-trading' | 'digital-marketing' | 'ai' | 'jura' | 'cma')[]
    if (Object.keys(dto).length > 0) promises.push(update.mutateAsync({ id: user.id, ...dto }))

    enrollments?.forEach(e => {
      const eid      = String((e as any)._id ?? e.id)
      const original = new Set(e.blockedLessons)
      const current  = localBlocked[eid] ?? original
      const changed  = current.size !== original.size || [...current].some(id => !original.has(id))
      if (changed) {
        promises.push(updateAccess.mutateAsync({ id: eid, blockedLessons: Array.from(current) }))
      }
    })

    if (promises.length === 0) { onClose(); return }

    try {
      await Promise.all(promises)
      toast.success('Student updated')
      onSuccess()
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? 'Failed to save changes.')
    }
  }

  const isPending = update.isPending || updateAccess.isPending || uploading

  const base   = 'w-full rounded-xl py-2.5 pl-9 pr-4 text-sm text-k-ink outline-none transition-all placeholder:text-k-mute'
  const iStyle = { background: 'var(--k-card)', border: '1px solid var(--k-line)' } as React.CSSProperties
  const iFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.border    = '1px solid var(--k-blue-line)'
    e.currentTarget.style.boxShadow = '0 0 0 3px var(--k-blue-line)'
  }
  const iBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.border    = '1px solid var(--k-line)'
    e.currentTarget.style.boxShadow = 'none'
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="k-sheet fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true"
        style={{ background: 'rgba(0,0,0,0.65)' }}
        {...backdrop}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          onClick={e => e.stopPropagation()}
          className="flex w-full max-w-md flex-col rounded-2xl shadow-2xl"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', maxHeight: '90vh' }}
        >
          {/* Header */}
          <div className="flex flex-shrink-0 items-center justify-between gap-3 px-6 py-4"
            style={{ borderBottom: '1px solid var(--k-line)' }}>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-k-ink" style={{ }}>
                Edit student
              </h2>
              <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--k-mute)' }}>{user.email}</p>
              {!!user.secondaryEmails?.length && (
                <p className="truncate text-xs" style={{ color: 'var(--k-mute)' }}>
                  Secondary: {user.secondaryEmails.map(e => e.email).join(', ')}
                </p>
              )}
              <CsTag cs={user.tetraCs} className="mt-0.5" />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="flex-shrink-0"
            >
              <X size={15} />
            </Button>
          </div>

          {/* Scrollable body */}
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="space-y-3 px-6 py-4">
              {/* Profile photo */}
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => fileInputRef.current?.click()} aria-label="Change the profile photo"
                  className="flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-full border border-k-line bg-k-raise">
                  <AvatarImg src={avatarPreview} className="h-full w-full object-cover"
                    fallback={<User size={22} style={{ color: 'var(--k-mute)' }} />} />
                </button>
                <button type="button" onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-k-line bg-k-card px-3 py-2 text-[13px] font-semibold hover:bg-k-raise">
                  <Camera size={14} />{avatarPreview ? 'Change photo' : 'Add a photo'}
                </button>
                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
              </div>

              {/* Name */}
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-widest"
                  style={{ color: 'var(--k-mute)' }}>Full name</label>
                <div className="relative">
                  <User size={13} className="absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--k-mute)' }} />
                  <input value={name} onChange={e => setName(e.target.value)}
                    required minLength={2} maxLength={100} placeholder="Full name"
                    className={base} style={iStyle} onFocus={iFocus} onBlur={iBlur} />
                </div>
              </div>

              {/* Email */}
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-widest"
                  style={{ color: 'var(--k-mute)' }}>Email address</label>
                <div className="relative">
                  <Mail size={13} className="absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--k-mute)' }} />
                  <input value={email} onChange={e => setEmail(e.target.value)}
                    type="email" required placeholder="email@example.com"
                    className={base} style={iStyle} onFocus={iFocus} onBlur={iBlur} />
                </div>
              </div>

              {/* Phone — the number WhatsApp messages go to */}
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-widest"
                  style={{ color: 'var(--k-mute)' }}>Phone (WhatsApp)</label>
                <div className="relative">
                  <Phone size={13} className="absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--k-mute)' }} />
                  <input value={phone} onChange={e => setPhone(e.target.value)}
                    type="tel" inputMode="tel" maxLength={30} placeholder="+971 50 123 4567"
                    className={base} style={iStyle} onFocus={iFocus} onBlur={iBlur} />
                </div>
                <p className="mt-1 text-xs" style={{ color: 'var(--k-mute)' }}>
                  With the country code (+971, +91 …). Class reminders and WhatsApp messages go here.
                </p>
              </div>

              {/* Categories — multi-select */}
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-widest"
                  style={{ color: 'var(--k-mute)' }}>Programmes</label>
                <div className="flex flex-wrap gap-2">
                  {([
                    { value: '4x-trading',        label: 'FOREX Trading',     color: 'var(--k-amber)', Icon: TrendingUp },
                    { value: 'jura',              label: 'JURA',              color: 'var(--k-violet)', Icon: TrendingUp },
                    { value: 'cma',               label: 'CMA',              color: 'var(--k-teal)', Icon: TrendingUp },
                    { value: 'digital-marketing', label: 'Digital Marketing', color: 'var(--k-link)', Icon: BarChart2 },
                    { value: 'ai',                label: 'AI',                color: 'var(--k-violet)', Icon: Cpu },
                  ] as const).map(({ value, label, color, Icon }) => {
                    const active = categories.has(value)
                    /* A sub admin adds or removes only their own department; the server refuses the rest. */
                    const locked = !!myDept && value !== myDept
                    return (
                      <button key={value} type="button" disabled={locked}
                        title={locked ? 'Another department — only an admin can change it' : undefined}
                        onClick={() => {
                          setCategoryError(null)
                          setCategories(prev => {
                            const next = new Set(prev)
                            if (next.has(value)) next.delete(value)
                            else next.add(value)
                            return next
                          })
                        }}
                        className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40"
                        style={active
                          ? { background: `color-mix(in srgb, ${color} 9%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 27%, transparent)`, color }
                          : categoryError
                          ? { background: 'var(--k-red-bg)', border: '1px solid var(--k-red-line)', color: 'var(--k-mute)' }
                          : { background: 'var(--k-raise)', border: '1px solid var(--k-line)', color: 'var(--k-mute)' }
                        }>
                        <Icon size={11} />{label}
                      </button>
                    )
                  })}
                </div>
                {categoryError && (
                  <p className="mt-1.5 flex items-center gap-1 text-xs" style={{ color: 'var(--k-red)' }}>
                    <AlertCircle size={11} />{categoryError}
                  </p>
                )}
              </div>
            </div>

            {/* Enrollment Application section */}
            {user.enrollmentApplication && (
              <div className="px-6 pb-2">
                <button
                  type="button"
                  onClick={() => setAppOpen(v => !v)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 transition-colors hover:bg-k-raise"
                  style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
                >
                  <div className="flex items-center gap-2">
                    <ClipboardList size={13} style={{ color: 'var(--k-link)' }} />
                    <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--k-ink2)' }}>
                      Enrollment application
                    </span>
                  </div>
                  {appOpen ? <ChevronUp size={13} style={{ color: 'var(--k-mute)' }} /> : <ChevronDown size={13} style={{ color: 'var(--k-mute)' }} />}
                </button>

                <AnimatePresence>
                  {appOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.18 }}
                      className="overflow-hidden"
                    >
                      {(() => {
                        const app = user.enrollmentApplication!
                        function Row({ label, value }: { label: string; value?: string | null }) {
                          if (!value) return null
                          return (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--k-mute)' }}>{label}</span>
                              <span className="text-xs" style={{ color: 'var(--k-ink2)' }}>{value}</span>
                            </div>
                          )
                        }
                        return (
                          <div className="mt-2 space-y-3 rounded-xl p-3" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                            {/* Personal */}
                            <div>
                              <div className="mb-1.5 flex items-center gap-1.5">
                                <User size={10} style={{ color: 'var(--k-mute)' }} />
                                <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Personal</span>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <Row label="Phone" value={app.phone} />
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
                              </div>
                            </div>
                            {/* Address */}
                            <div>
                              <div className="mb-1.5 flex items-center gap-1.5">
                                <MapPin size={10} style={{ color: 'var(--k-mute)' }} />
                                <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Address</span>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <Row label="Country of attendance" value={app.countryAttendance} />
                                <Row label="Villa / apartment" value={app.villa} />
                                <Row label="City" value={app.city} />
                                <Row label="Country" value={app.addressCountry} />
                              </div>
                            </div>
                            {/* Program */}
                            <div>
                              <div className="mb-1.5 flex items-center gap-1.5">
                                <BookOpen size={10} style={{ color: 'var(--k-mute)' }} />
                                <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Program</span>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <Row label="Learning mode" value={app.learningMode} />
                                <Row label="Experience level" value={app.experienceLevel} />
                                <Row label="Start date" value={app.preferredStartDate} />
                                <Row label="How heard" value={app.hearAboutUs} />
                                {app.referralName && <Row label="Referral" value={app.referralName} />}
                                {app.programs && app.programs.length > 0 && (
                                  <div className="col-span-2 flex flex-col gap-0.5">
                                    <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--k-mute)' }}>Programs</span>
                                    <div className="flex flex-wrap gap-1 mt-0.5">
                                      {app.programs.map(p => (
                                        <span key={p} className="rounded px-1.5 py-0.5 text-xs font-medium"
                                          style={{ background: 'var(--k-tint)', color: 'var(--k-link)' }}>
                                          {programLabel(p)}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                            {/* Payment */}
                            {app.paymentMethod && (
                              <div>
                                <div className="mb-1.5 flex items-center gap-1.5">
                                  <CreditCard size={10} style={{ color: 'var(--k-mute)' }} />
                                  <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Payment</span>
                                </div>
                                <Row label="Payment method" value={app.paymentMethod} />
                              </div>
                            )}
                            {/* Documents */}
                            {(app.passportUrl || app.idDocUrl || app.photoUrl) && (
                              <div>
                                <div className="mb-1.5 flex items-center gap-1.5">
                                  <FileText size={10} style={{ color: 'var(--k-mute)' }} />
                                  <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Documents</span>
                                </div>
                                <div className="grid grid-cols-3 gap-2">
                                  <KycThumb userId={user.id} field="passport" stored={app.passportUrl} label="Passport" />
                                  <KycThumb userId={user.id} field="idDoc" stored={app.idDocUrl} label={app.idType ?? 'ID Document'} />
                                  {app.photoUrl && (
                                    <div>
                                      <span className="text-xs font-semibold uppercase tracking-wide block mb-1" style={{ color: 'var(--k-mute)' }}>Photo</span>
                                      <a href={app.photoUrl} target="_blank" rel="noopener noreferrer">
                                        <img src={app.photoUrl} alt="Photo" className="h-20 w-full rounded-lg object-cover hover:opacity-80 transition-opacity"
                                          style={{ border: '1px solid var(--k-line)' }} />
                                      </a>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })()}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Second verification (backend utils/secondVerification.ts, 2026-12-30): an approved student
                with no photo or ID on file is asked for them on the website and the app. Same rule here. */}
            {(() => {
              const u = user as { enrollmentStatus?: string; registrationDue?: boolean; enrollmentApplication?: { photoUrl?: string; idDocUrl?: string; passportUrl?: string } }
              if (u.enrollmentStatus !== 'approved' || u.registrationDue) return null
              const a = u.enrollmentApplication ?? {}
              const missing = [!a.photoUrl && 'photo', !a.idDocUrl && !a.passportUrl && 'ID'].filter(Boolean) as string[]
              return (
                <div className="flex items-center gap-2 border-t border-k-line px-6 py-3 text-xs">
                  <span className="font-bold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Second verification</span>
                  {missing.length
                    ? <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: 'rgba(217,119,6,0.12)', color: '#B45309' }}>Pending · {missing.join(' and ')} missing</span>
                    : <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: 'rgba(22,163,74,0.12)', color: '#15803D' }}>Done</span>}
                </div>
              )
            })()}

            {/* Course access section */}
            <div className="border-t border-k-line px-6 pb-4 pt-4">
              {/* Section header */}
              <div className="mb-3 flex items-center gap-2">
                <BookOpen size={13} style={{ color: 'var(--k-mute)' }} />
                <p className="text-xs font-semibold uppercase tracking-widest"
                  style={{ color: 'var(--k-mute)' }}>Course access</p>
              </div>

              {/* Add-course row */}
              {unenrolledCourses.length > 0 && (
                <div className="mb-3 flex items-center gap-2">
                  <CourseSelect
                    value={addCourseId}
                    onChange={setAddCourseId}
                    courses={unenrolledCourses}
                  />
                  <Button
                    type="button"
                    variant="default"
                    onClick={handleEnroll}
                    disabled={!addCourseId || enrollStudent.isPending}
                    className="flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-k-ink disabled:opacity-40 transition-all hover:brightness-110 h-auto"
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    {enrollStudent.isPending
                      ? <Spinner size={11} />
                      : <Plus size={11} />}
                    Enroll
                  </Button>
                </div>
              )}

              {/* Enrollment list */}
              {enrollmentsLoading ? (
                <div className="flex items-center gap-2 py-4 text-xs" style={{ color: 'var(--k-mute)' }}>
                  <Spinner size={13} />Loading enrollments…
                </div>
              ) : enrollmentsError ? (
                <p className="flex items-center gap-1.5 py-3 text-xs" style={{ color: 'var(--k-red)' }}>
                  <AlertCircle size={11} />
                  {(enrollmentsErr as any)?.response?.data?.error?.message ?? 'Could not load enrollments.'}
                </p>
              ) : !enrollments || enrollments.length === 0 ? (
                <p className="py-3 text-xs" style={{ color: 'var(--k-mute)' }}>
                  Not enrolled in any courses yet. Use the selector above to add one.
                </p>
              ) : (
                <div className="space-y-2">
                  {enrollments.map(enrollment => {
                    const eid            = String((enrollment as any)._id ?? enrollment.id)
                    const blockedSections = localBlocked[eid] ?? new Set<string>()
                    const hasRestrict    = blockedSections.size > 0
                    const courseId       = String((enrollment.courseId as any)?._id ?? enrollment.courseId?.id ?? '')
                    const isExpanded     = expandedEnrollments.has(eid)

                    return (
                      <motion.div
                        key={eid}
                        initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                        className="overflow-hidden rounded-xl transition-all"
                        style={{
                          border:     '1.5px solid var(--k-line)',
                          background: 'var(--k-card)',
                        }}
                      >
                        {/* Course header row */}
                        <div className="flex items-center gap-3 px-3 py-2.5">
                          {/* Thumbnail */}
                          <div className="h-8 w-12 flex-shrink-0 overflow-hidden rounded-lg"
                            style={{ background: 'var(--k-raise)' }}>
                            {enrollment.courseId?.thumbnailUrl && (
                              <img src={enrollment.courseId.thumbnailUrl} alt=""
                                className="h-full w-full object-cover" />
                            )}
                          </div>

                          {/* Title + badge */}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-k-ink">
                              {enrollment.courseId?.title ?? '—'}
                            </p>
                            <p className="text-xs" style={{ color: hasRestrict ? 'var(--k-red)' : 'var(--k-mute)' }}>
                              {hasRestrict ? `${blockedSections.size} module${blockedSections.size !== 1 ? 's' : ''} blocked` : 'Full access'}
                            </p>
                          </div>

                          {/* Expand toggle */}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => toggleExpand(eid)}
                            className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-k-raise"
                            style={{ color: 'var(--k-mute)' }}
                            title="Toggle module access"
                          >
                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          </Button>

                          {/* Remove enrollment */}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleRemove(eid)}
                            disabled={removeEnroll.isPending}
                            className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-k-red-bg disabled:opacity-40"
                            style={{ color: 'var(--k-mute)' }}
                            title="Remove enrollment"
                          >
                            {removeEnroll.isPending
                              ? <Spinner size={11} />
                              : <Trash2 size={11} />}
                          </Button>
                        </div>

                        {/* Module access panel — collapsible */}
                        <AnimatePresence>
                          {isExpanded && courseId && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              style={{ overflow: 'hidden', borderTop: '1px solid var(--k-line)' }}
                            >
                              <ModuleAccessPanel
                                courseId={courseId}
                                blockedSections={blockedSections}
                                onToggle={sectionId => toggleSection(eid, sectionId)}
                                onBlockAll={sectionIds => blockAll(eid, sectionIds)}
                                onAllowAll={() => allowAll(eid)}
                              />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Academy — super admins only */}
            {isSuper && <MoveAcademySection user={user} orgs={orgs} />}

            {/* Password — admins, super admins, the student's sub-admin */}
            {(me?.role === 'admin' || me?.role === 'super_admin' || me?.role === 'sub_admin') && <SetPasswordSection userId={user.id} />}

            {/* Footer */}
            <div className="sticky bottom-0 flex-shrink-0 px-6 pb-5 pt-3"
              style={{ background: 'var(--k-card)', borderTop: '1px solid var(--k-line)' }}>
              {error && (
                <p className="mb-3 flex items-center gap-1.5 text-xs" style={{ color: 'var(--k-red)' }}>
                  <AlertCircle size={11} />{error}
                </p>
              )}
              <div className="flex items-center justify-end gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <MotionButton
                  type="submit"
                  variant="default"
                  disabled={isPending}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                >
                  {uploading
                    ? <><Spinner size={14} />Uploading…</>
                    : isPending
                    ? <><Spinner size={14} />Saving…</>
                    : 'Save changes'}
                </MotionButton>
              </div>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}

/* Move the student to another academy (PATCH /admin/users/:id/academy) — super
   admins only. Its own button with a confirm step, never part of "Save changes".
   Their account and enrolment rows move; their courses stay where they are. */
function MoveAcademySection({ user, orgs }: { user: AdminUser; orgs: { id: string; name: string }[] }) {
  const move = useMoveStudentAcademy()
  const [current, setCurrent] = useState(user.organizationId ?? '')
  const [to, setTo] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState('')
  const [err, setErr] = useState('')
  const nameOf = (id: string) => orgs.find(o => o.id === id)?.name ?? 'no academy'
  const others = orgs.filter(o => o.id !== current)
  const confirm = async () => {
    setErr(''); setDone('')
    try {
      const r = await move.mutateAsync({ id: user.id, organizationId: to })
      setCurrent(r.to.id); setTo(''); setConfirming(false)
      setDone(`Moved to ${r.to.name}.${r.enrollments ? ` Their ${r.enrollments} course${r.enrollments === 1 ? '' : 's'} stay as they are.` : ''}`)
    } catch (e) {
      setConfirming(false)
      setErr((e as any)?.response?.data?.error?.message || (e as Error).message || 'Could not move the student')
    }
  }
  return (
    <div className="border-t border-k-line px-6 pb-4 pt-4">
      <div className="mb-3 flex items-center gap-2">
        <Building2 size={13} style={{ color: 'var(--k-mute)' }} />
        <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Academy</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-[150px] flex-1 text-sm">Now in <span className="font-semibold">{nameOf(current)}</span></p>
        <select value={to} onChange={e => { setTo(e.target.value); setConfirming(false); setDone(''); setErr('') }}
          className="rounded-full border border-k-line bg-k-card px-3 py-2.5 text-xs outline-none" style={{ colorScheme: 'inherit' }}>
          <option value="">Move to…</option>
          {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <button type="button" disabled={!to || move.isPending} onClick={() => setConfirming(true)}
          className="rounded-full bg-k-blue px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">
          Move
        </button>
      </div>
      {confirming && (
        <div className="mt-2 rounded-xl border border-k-amber-line bg-k-amber-bg p-3 text-xs">
          <p>
            Move <span className="font-semibold">{user.name}</span> from {nameOf(current)} to <span className="font-semibold">{nameOf(to)}</span>?
            Their courses and booked classes stay as they are; admin will show the courses as &ldquo;other academy&rdquo; until you enrol them in the new academy&apos;s.
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirming(false)} className="rounded-full border border-k-line px-3 py-1.5 opacity-80 hover:opacity-100">Cancel</button>
            <button type="button" disabled={move.isPending} onClick={() => void confirm()}
              className="rounded-full bg-k-amber-fill px-3 py-1.5 font-semibold text-white disabled:opacity-40">
              {move.isPending ? 'Moving…' : `Yes, move to ${nameOf(to)}`}
            </button>
          </div>
        </div>
      )}
      <p className="mt-1.5 text-xs opacity-50">Moves their account to the other academy at once. Orders and certificates keep the academy they were made in.</p>
      {done && <p className="mt-1.5 text-xs text-k-green">{done}</p>}
      {err && <p className="mt-1.5 text-xs text-k-red">{err}</p>}
    </div>
  )
}

/* Set the student's password (POST /admin/users/:id/set-password). Its own button — never saved by "Save changes" —
   so a password is only ever set on purpose. The student is signed out everywhere and emailed the new one. */
function SetPasswordSection({ userId }: { userId: string }) {
  const setPw = useSetStudentPassword()
  const [pw, setPwValue] = useState('')
  const [show, setShow] = useState(false)
  const [done, setDone] = useState('')
  const [err, setErr] = useState('')
  const generate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
    const bytes = crypto.getRandomValues(new Uint8Array(10))
    setPwValue(Array.from(bytes, b => chars[b % chars.length]).join('') + '!' + (bytes[0]! % 90 + 10))
    setShow(true); setDone(''); setErr('')
  }
  const save = async () => {
    setErr(''); setDone('')
    try {
      const r = await setPw.mutateAsync({ id: userId, password: pw })
      setDone(`Password set — they're signed out everywhere${r.email ? ` and it was emailed to ${r.email}` : ''}.`)
    } catch (e) {
      setErr((e as any)?.response?.data?.error?.message || (e as Error).message || 'Could not set the password')
    }
  }
  return (
    <div className="border-t border-k-line px-6 pb-4 pt-4">
      <div className="mb-3 flex items-center gap-2">
        <KeyRound size={13} style={{ color: 'var(--k-mute)' }} />
        <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--k-mute)' }}>Password</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <input type={show ? 'text' : 'password'} value={pw} onChange={e => { setPwValue(e.target.value); setDone(''); setErr('') }}
            placeholder="At least 8 characters" aria-label="New password" autoComplete="new-password"
            className="w-full rounded-full border border-k-line bg-k-card py-2.5 pl-4 pr-20 text-sm outline-none" />
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="rounded-full p-1.5 opacity-60 hover:opacity-100">
              {show ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
            <button type="button" disabled={!pw} onClick={() => { void navigator.clipboard?.writeText(pw) }} aria-label="Copy password" className="rounded-full p-1.5 opacity-60 hover:opacity-100 disabled:opacity-20">
              <Copy size={14} />
            </button>
          </div>
        </div>
        <button type="button" onClick={generate} className="flex items-center gap-1 rounded-full border border-k-line px-3 py-2.5 text-xs opacity-80 hover:opacity-100">
          <Wand2 size={13} />Generate
        </button>
        <button type="button" disabled={pw.length < 8 || setPw.isPending} onClick={() => void save()}
          className="rounded-full bg-k-blue px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">
          {setPw.isPending ? 'Setting…' : 'Set password'}
        </button>
      </div>
      <p className="mt-1.5 text-xs opacity-50">Replaces their password at once, signs them out of every device, and emails them the new one.</p>
      {done && <p className="mt-1.5 text-xs text-k-green">{done}</p>}
      {err && <p className="mt-1.5 text-xs text-k-red">{err}</p>}
    </div>
  )
}
