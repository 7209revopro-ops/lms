'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search, Mail, Calendar, CheckCircle2, XCircle,
  ChevronLeft, ChevronRight, MoreHorizontal, ShieldCheck, ShieldOff, ArrowUp, ArrowDown, Pencil, Eye, PenLine,
  Phone, PhoneOff, RefreshCw, Link2, Copy, Check, X,
} from 'lucide-react'
import { useUsers, useUpdateUser, useImpersonateClient, useRecheckCs, useStudentLoginLink, type AdminUser, type StudentLoginLink } from '@/lib/api/users'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState } from '@/lib/useQueryState'
import { inDemo } from '@/lib/demo'
import { categoryScopeOf, isProgrammeScoped } from '@/lib/programScope'
import Spinner from '@/components/ui/Spinner'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { useToast } from '@/store/ui.store'
import { useBackdropClose } from '@/hooks/useBackdropClose'
import { EditStudentModal } from '@/components/users/EditStudentModal'
import { EditInstructorModal } from '@/components/instructors/EditInstructorModal'
import { StudentHistoryModal } from '@/components/users/StudentHistoryModal'
import { CrossAcademyBadge, crossAccent } from '@/components/ui/CrossAcademyBadge'
import { CsTag } from '@/components/ui/CsTag'
import { OnboardedTag } from '@/components/ui/OnboardedTag'

interface Props {
  role:  'student' | 'instructor'
  label: string
}

type CategoryFilter = '' | '4x-trading' | 'digital-marketing' | 'ai' | 'jura' | 'cma'

const CATEGORY_LABELS: Record<string, string> = {
  '4x-trading':        'FOREX',
  'jura':              'JURA',
  'cma':               'CMA',
  'digital-marketing': 'Digital Marketing',
  'ai':                'AI',
}

const CATEGORY_STYLE: Record<string, { bg: string; color: string }> = {
  '4x-trading':        { bg: 'rgba(16,185,129,0.12)',  color: '#10B981' },
  'jura':              { bg: 'rgba(139,92,246,0.12)', color: '#8B5CF6' },
  'cma':               { bg: 'rgba(20,184,166,0.12)', color: '#14B8A6' },
  'digital-marketing': { bg: 'rgba(0,87,184,0.12)',  color: '#0057b8' },
  'ai':                { bg: 'rgba(139,92,246,0.12)',   color: '#8B5CF6' },
}

function fmtDate(d?: string) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function UserTable({ role, label }: Props) {
  /* A department's sub_admin only ever gets its own department's people
     (plan.md §10): the chips that offered the other three become a label. */
  const { data: viewer } = useCurrentUser()
  const viewerDepartment = isProgrammeScoped(viewer) ? categoryScopeOf(viewer) : undefined
  /* An instructor (the user, 2026-11-10: "every forex student can see by the mentors"): every Forex student of their
     academy, to read — the server picks the programme and sends only the table's columns; no edit, no actions, no
     history (its enrolments and orders are the admins'). */
  const forexReader = role === 'student' && viewer?.role === 'instructor'
  /* Every filter in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [search,      setSearch]      = useQueryState('q', '', { history: 'replace' })
  const [page,        setPage]        = useQueryState('page', 1)
  const [category,    setCategory]    = useQueryState<CategoryFilter>('program', '')
  const [noPhone,     setNoPhone]     = useQueryState('nophone', false)
  const [onboarded,   setOnboarded]   = useQueryState<'' | 'yes' | 'no' | 'none'>('onboarded', '')
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [historyUser, setHistoryUser] = useState<AdminUser | null>(null)

  const { data, isLoading } = useUsers(role, {
    search,
    page,
    per_page: 20,
    category: forexReader ? undefined : category || undefined,
    ...(role === 'student' && noPhone ? { no_phone: 'true' as const } : {}),
    ...(role === 'student' && onboarded ? { onboarded } : {}),
  })

  const handleCategoryFilter = (cat: CategoryFilter) => {
    setCategory(cat)
    setPage(1)
  }

  return (
    <div>
      {/* ── Search + filter row ── */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative max-w-xs flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'rgba(255,255,255,0.3)' }} />
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1) }}
            placeholder={`Search ${label.toLowerCase()}…`}
            className="w-full rounded-xl py-2 pl-9 pr-4 text-sm text-white outline-none transition-all placeholder:text-white/25"
            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}
            onFocus={e => { e.currentTarget.style.border = '1px solid rgba(0,87,184,0.5)'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(0,87,184,0.10)' }}
            onBlur={e => { e.currentTarget.style.border = '1px solid rgba(255,255,255,0.08)'; e.currentTarget.style.boxShadow = 'none' }} />
        </div>

        {/* Category filter chips — a fixed label for a department's sub_admin, and for an instructor (Forex) */}
        {forexReader ? (
          <span className="rounded-xl px-3 py-1.5 text-xs font-semibold"
            style={{ background: CATEGORY_STYLE['4x-trading']!.bg, color: CATEGORY_STYLE['4x-trading']!.color, border: `1px solid ${CATEGORY_STYLE['4x-trading']!.color}50` }}>
            Every FOREX student · view only
          </span>
        ) : isProgrammeScoped(viewer) ? (
          <span className="rounded-xl px-3 py-1.5 text-xs font-semibold"
            style={viewerDepartment && CATEGORY_STYLE[viewerDepartment]
              ? { background: CATEGORY_STYLE[viewerDepartment].bg, color: CATEGORY_STYLE[viewerDepartment].color, border: `1px solid ${CATEGORY_STYLE[viewerDepartment].color}50` }
              : { background: 'rgba(248,113,113,0.12)', color: '#F87171', border: '1px solid rgba(248,113,113,0.35)' }}>
            {viewerDepartment ? `${CATEGORY_LABELS[viewerDepartment]} department` : 'No department'}
          </span>
        ) : (
        <div className="flex items-center gap-1.5">
          {(['', '4x-trading', 'digital-marketing', 'ai', 'jura', 'cma'] as CategoryFilter[]).map(cat => {
            const s = cat ? CATEGORY_STYLE[cat] : null
            return (
              <button
                key={cat || 'all'}
                onClick={() => handleCategoryFilter(cat)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
                style={category === cat
                  ? { background: s ? `${s.bg}` : 'rgba(0,87,184,0.18)', color: s?.color ?? '#0057b8', border: `1px solid ${s?.color ?? '#0057b8'}50` }
                  : { background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.45)', border: '1px solid rgba(255,255,255,0.07)' }}>
                {cat === '' ? 'All' : CATEGORY_LABELS[cat]}
              </button>
            )
          })}
        </div>
        )}

        {/* Students with no phone number, within the programme chosen */}
        {role === 'student' && (
          <button
            onClick={() => { setNoPhone(v => !v); setPage(1) }}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
            style={noPhone
              ? { background: 'rgba(248,113,113,0.12)', color: '#F87171', border: '1px solid rgba(248,113,113,0.35)' }
              : { background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.45)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <PhoneOff size={12} />No phone
          </button>
        )}

        {/* Onboarded in CS Portal (2026-10-13), within the programme chosen */}
        {role === 'student' && (
          <div className="flex items-center gap-1.5">
            {([['', 'Any'], ['yes', 'Onboarded'], ['no', 'Not onboarded'], ['none', 'Not in Tetra']] as const).map(([v, text]) => (
              <button key={v || 'any'}
                onClick={() => { setOnboarded(v); setPage(1) }}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
                style={onboarded === v && v
                  ? { background: v === 'yes' ? 'rgba(74,222,128,0.12)' : v === 'no' ? 'rgba(251,191,36,0.12)' : 'rgba(255,255,255,0.08)', color: v === 'yes' ? '#4ADE80' : v === 'no' ? '#FBBF24' : 'rgba(255,255,255,0.8)', border: `1px solid ${v === 'yes' ? 'rgba(74,222,128,0.35)' : v === 'no' ? 'rgba(251,191,36,0.35)' : 'rgba(255,255,255,0.2)'}` }
                  : onboarded === v
                    ? { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.8)', border: '1px solid rgba(255,255,255,0.15)' }
                    : { background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.45)', border: '1px solid rgba(255,255,255,0.07)' }}>
                {text}
              </button>
            ))}
          </div>
        )}

        <p className="ml-auto text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>
          {data && `${data.meta.total_count.toLocaleString()} ${label.toLowerCase()}`}
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl" style={{ border: '1px solid rgba(255,255,255,0.07)' }}>
        <div className="overflow-x-auto">
        <table className={`w-full border-collapse ${role === 'student' ? 'min-w-[1140px]' : 'min-w-[720px]'}`}>
          <thead>
            <tr style={{ background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              {/* Students: who looks after them in CS Portal, beside their email. */}
              {(role === 'student'
                ? ['Name', 'Email', 'Phone', 'CS · Team', 'Onboarded', 'Category', 'Status', 'Joined', '']
                : ['Name', 'Email', 'Category', 'Status', 'Joined', '']).map(h => (
                <th key={h} className="px-4 py-3 text-left"
                  style={{ color: 'rgba(255,255,255,0.35)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={role === 'student' ? 9 : 6} className="px-4 py-12 text-center">
                <div className="inline-flex items-center gap-2 text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>
                  <Spinner size={14} />Loading…
                </div>
              </td></tr>
            )}
            {!isLoading && data?.docs.length === 0 && (
              <tr><td colSpan={role === 'student' ? 9 : 6} className="px-4 py-16 text-center text-sm" style={{ color: 'rgba(255,255,255,0.35)' }}>
                No {label.toLowerCase()} found
              </td></tr>
            )}
            {!isLoading && data?.docs.map((u, i) => (
              <UserRow key={u.id} user={u} index={i} onEdit={setEditingUser} readOnly={forexReader}
                onViewHistory={role === 'student' && !forexReader ? setHistoryUser : undefined} />
            ))}
          </tbody>
        </table>
        </div>

        {data && data.meta.total_pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3"
            style={{ borderTop: '1px solid rgba(255,255,255,0.07)', background: 'rgba(255,255,255,0.02)' }}>
            <p className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
              Page {page} of {data.meta.total_pages}
            </p>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={!data.meta.has_prev}
                className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.08] disabled:opacity-30"
                style={{ color: 'rgba(255,255,255,0.6)' }}>
                <ChevronLeft size={13} />
              </button>
              <button onClick={() => setPage(p => p + 1)} disabled={!data.meta.has_next}
                className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.08] disabled:opacity-30"
                style={{ color: 'rgba(255,255,255,0.6)' }}>
                <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal rendered outside <table> to avoid invalid DOM nesting */}
      {editingUser && role === 'student' && (
        <EditStudentModal
          user={editingUser}
          onClose={() => setEditingUser(null)}
          onSuccess={() => setEditingUser(null)}
        />
      )}
      {editingUser && role === 'instructor' && (
        <EditInstructorModal
          user={editingUser}
          onClose={() => setEditingUser(null)}
          onSuccess={() => setEditingUser(null)}
        />
      )}
      {historyUser && (
        <StudentHistoryModal
          user={historyUser}
          onClose={() => setHistoryUser(null)}
        />
      )}
    </div>
  )
}

/** Their phone — on the account, else the one on their application. */
const phoneOf = (u: AdminUser): string => (u.phone || u.enrollmentApplication?.phone || '').trim()

function UserRow({ user, index, onEdit, onViewHistory, readOnly = false }: {
  user:          AdminUser
  index:         number
  onEdit:        (u: AdminUser) => void
  onViewHistory?: (u: AdminUser) => void
  /** To read only (an instructor's Students page): no edit, no actions menu. */
  readOnly?:     boolean
}) {
  const update    = useUpdateUser()
  const recheck   = useRecheckCs()
  const toast     = useToast()
  const viewAs    = useImpersonateClient()
  const loginLink = useStudentLoginLink()
  const { data: me } = useCurrentUser()
  const [menuOpen, setMenuOpen] = useState(false)
  const [link, setLink] = useState<StudentLoginLink | null>(null)

  /* A one-time login link: super admins, and admins for their own academy's
     students (the server checks the academy). Not for a deactivated student. */
  const canMakeLoginLink = user.role === 'student' && user.isActive && (me?.role === 'super_admin' || me?.role === 'admin')
  const makeLoginLink = async () => {
    setMenuOpen(false)
    try { setLink(await loginLink.mutateAsync(user.id)) }
    catch (err: any) { toast.error('Could not make a login link', err?.response?.data?.error?.message) }
  }

  /* Students only, and only for the three roles the endpoint now accepts.
     Hiding it here is a courtesy; the endpoint is the actual control — and it
     checks more than this can: the target must be in the caller's own academy,
     and a sub_admin's must be inside its programme. Both are already true of
     every row these roles can see, because the list itself is scoped, so the
     button and the server agree without this component having to re-derive
     the rule. The session it opens is read-only either way. */
  const canViewAsStudent = user.role === 'student'
    && (me?.role === 'super_admin' || me?.role === 'admin' || me?.role === 'sub_admin')

  /* Only an instructor can be lent: sharedInstructorFilter on the backend keys
     the widening on `role: 'instructor'` as part of the clause rather than
     assuming it, so the flag is meaningless on any other role and must not be
     drawn there. */
  const isLent = user.role === 'instructor' && !!user.sharedAcrossOrgs

  /* Asks CS Portal now who looks after them, and keeps the answer. */
  const recheckCs = async () => {
    setMenuOpen(false)
    try {
      const a = await recheck.mutateAsync(user.id)
      if (!a.found) toast.error('Not in the CS Portal yet', `${user.email} is not a student there`)
      else toast.success(`${a.open || !a.cs ? 'No CS yet' : a.cs}${a.team ? ` · ${a.team}` : ''}${a.code ? ` · ${a.code}` : ''}`)
    } catch (err: any) {
      toast.error('Could not ask the CS Portal', err?.response?.data?.error?.message)
    }
  }

  const viewAsStudent = async (mode: 'read' | 'write' = 'read') => {
    setMenuOpen(false)
    if (!confirm(mode === 'write'
      ? `Act as ${user.name} in the student portal — READ & WRITE?

` +
        'You can book, submit and send messages as them; their password, email, payments and ID documents stay locked. ' +
        'Every change you make is recorded as yours. Lasts 30 minutes and opens in a new tab.'
      : `Open the student portal as ${user.name}?

` +
        'The session is READ-ONLY, lasts 30 minutes, and is recorded against your account. ' +
        'It opens in a new tab and does not affect your own sessions.',
    )) return
    try {
      const handoff = await viewAs.mutateAsync({ userId: user.id, mode })
      /* Opened immediately in the click handler's own turn — a popup blocker
         would eat a window opened later from an async continuation. */
      const opened = window.open(handoff.clientUrl, '_blank', 'noopener,noreferrer')
      if (!opened) {
        if (inDemo()) return   // stopped, and said why (DemoNotice)
        toast.error('Allow pop-ups to open the student portal',
          'The link expires in 60 seconds, so try again once pop-ups are allowed.')
        return
      }
      toast.success(`Opening the student portal as ${handoff.user.name}`)
    } catch (err: any) {
      toast.error('Could not start the session', err?.response?.data?.error?.message)
    }
  }

  const setActive = async (active: boolean) => {
    setMenuOpen(false)
    if (!active && !confirm(`Deactivate ${user.name}? They will be signed out everywhere.`)) return
    try {
      await update.mutateAsync({ id: user.id, isActive: active })
      toast.success(active ? 'User activated' : 'User deactivated')
    } catch (err: any) {
      toast.error('Could not update user', err?.response?.data?.error?.message)
    }
  }

  const setRole = async (role: AdminUser['role']) => {
    setMenuOpen(false)
    if (!confirm(`Change ${user.name}'s role to "${role}"?`)) return
    try {
      await update.mutateAsync({ id: user.id, role })
      toast.success(`Role set to ${role}`)
    } catch (err: any) {
      toast.error('Could not update role', err?.response?.data?.error?.message)
    }
  }

  // Support multi-category display
  const displayCats: string[] = (user as any).categories?.length
    ? (user as any).categories
    : user.category ? [user.category] : []
  /* Programmes they study but were not approved into — e.g. an AI student an
     admin added to a Digital Marketing course. Shown outlined, not as a second
     approval: `categories` stays the approval record. */
  const enrolledOnly = (user.enrolledPrograms ?? []).filter(p => !displayCats.includes(p))

  return (
    <>
    <motion.tr
      initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.025 }}
      style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}
      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
      <td className="px-4 py-3.5">
        {onViewHistory ? (
          <button
            onClick={() => onViewHistory(user)}
            title="View student history"
            className="flex items-center gap-3 rounded-lg text-left transition-colors hover:bg-white/[0.05]"
            style={{ margin: '-4px', padding: '4px' }}>
            {/* A lent instructor wears the cross-academy accent on the ring
                itself, so a list of forty can be scanned without reading a
                single badge. */}
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full"
              style={isLent
                ? { background: crossAccent.bg, border: crossAccent.border }
                : { background: 'rgba(0,87,184,0.15)', border: '1px solid rgba(0,87,184,0.25)' }}>
              <AvatarImg src={user.avatarUrl} name={user.name}
                className="h-full w-full object-cover"
                fallbackClassName="text-xs font-bold"
                fallbackStyle={{ color: '#0057b8' }} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-semibold text-white">{user.name}</p>
                {isLent && (
                  <CrossAcademyBadge
                    label="Both academies"
                    title="Lent to the other academy. Both may list this instructor and schedule classes for them; they stay owned by their own academy for reporting."
                  />
                )}
              </div>
              {user.headline && (
                <p className="mt-0.5 truncate text-[11px]" style={{ color: 'rgba(255,255,255,0.35)', maxWidth: 240 }}>
                  {user.headline}
                </p>
              )}
            </div>
          </button>
        ) : (
          <div className="flex items-center gap-3">
            {/* A lent instructor wears the cross-academy accent on the ring
                itself, so a list of forty can be scanned without reading a
                single badge. */}
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full"
              style={isLent
                ? { background: crossAccent.bg, border: crossAccent.border }
                : { background: 'rgba(0,87,184,0.15)', border: '1px solid rgba(0,87,184,0.25)' }}>
              <AvatarImg src={user.avatarUrl} name={user.name}
                className="h-full w-full object-cover"
                fallbackClassName="text-xs font-bold"
                fallbackStyle={{ color: '#0057b8' }} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-semibold text-white">{user.name}</p>
                {isLent && (
                  <CrossAcademyBadge
                    label="Both academies"
                    title="Lent to the other academy. Both may list this instructor and schedule classes for them; they stay owned by their own academy for reporting."
                  />
                )}
              </div>
              {user.headline && (
                <p className="mt-0.5 truncate text-[11px]" style={{ color: 'rgba(255,255,255,0.35)', maxWidth: 240 }}>
                  {user.headline}
                </p>
              )}
            </div>
          </div>
        )}
      </td>
      <td className="px-4 py-3.5">
        <div className="flex items-center gap-1.5" style={{ color: 'rgba(255,255,255,0.55)' }}>
          <Mail size={12} />
          <span className="text-sm truncate max-w-[220px]">{user.email}</span>
        </div>
        {!!user.secondaryEmails?.length && (
          <p className="mt-0.5 truncate pl-[18px] text-[11px] max-w-[240px]" style={{ color: 'rgba(255,255,255,0.35)' }}
            title={`Secondary email${user.secondaryEmails.length > 1 ? 's' : ''}: ${user.secondaryEmails.map(e => e.email).join(', ')}`}>
            also {user.secondaryEmails.map(e => e.email).join(', ')}
          </p>
        )}
      </td>
      {user.role === 'student' && (
        <td className="px-4 py-3.5">
          {phoneOf(user) ? (
            <div className="flex items-center gap-1.5 whitespace-nowrap text-sm" style={{ color: 'rgba(255,255,255,0.55)' }}>
              <Phone size={12} />{phoneOf(user)}
            </div>
          ) : (
            <span className="text-xs" style={{ color: 'rgba(255,255,255,0.25)' }}>—</span>
          )}
        </td>
      )}
      {user.role === 'student' && (
        <td className="px-4 py-3.5 max-w-[220px]">
          <CsTag cs={user.tetraCs} variant="cell" />
          {user.tetraCs?.code && (
            <p className="mt-0.5 font-mono text-[10px]" style={{ color: 'rgba(255,255,255,0.35)' }}>{user.tetraCs.code}</p>
          )}
        </td>
      )}
      {user.role === 'student' && (
        <td className="px-4 py-3.5">
          <OnboardedTag cs={user.tetraCs} variant="cell" />
        </td>
      )}
      <td className="px-4 py-3.5">
        {displayCats.length > 0 || enrolledOnly.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {displayCats.map(cat => {
              const s = CATEGORY_STYLE[cat]
              return s ? (
                <span key={cat} className="inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                  style={{ background: s.bg, color: s.color }}>
                  {CATEGORY_LABELS[cat] ?? cat}
                </span>
              ) : null
            })}
            {enrolledOnly.map(cat => {
              const s = CATEGORY_STYLE[cat]
              return s ? (
                <span key={`enrolled-${cat}`}
                  title={`Enrolled on a ${CATEGORY_LABELS[cat] ?? cat} course — not approved into this programme`}
                  className="inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                  style={{ color: s.color, border: `1px dashed ${s.color}80` }}>
                  {CATEGORY_LABELS[cat] ?? cat}
                  <span className="ml-1 font-normal opacity-70">· enrolled</span>
                </span>
              ) : null
            })}
          </div>
        ) : (
          <span className="text-xs" style={{ color: 'rgba(255,255,255,0.2)' }}>—</span>
        )}
      </td>
      <td className="px-4 py-3.5">
        <span className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold"
          style={user.isActive
            ? { background: 'rgba(74,222,128,0.12)', color: '#4ADE80' }
            : { background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.4)' }}>
          {user.isActive
            ? <><CheckCircle2 size={11} />Active</>
            : <><XCircle size={11} />Inactive</>}
        </span>
      </td>
      <td className="px-4 py-3.5">
        <div className="flex items-center gap-1.5 text-xs" style={{ color: 'rgba(255,255,255,0.35)' }}>
          <Calendar size={11} />{fmtDate(user.createdAt)}
        </div>
      </td>
      <td className="px-4 py-3.5 relative">
        {!readOnly && <div className="flex items-center gap-1">
          <button onClick={() => onEdit(user)}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.05]"
            style={{ color: 'rgba(255,255,255,0.45)' }}
            title="Edit profile">
            <Pencil size={12} />
          </button>
          <button onClick={() => setMenuOpen(v => !v)} disabled={update.isPending}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.05] disabled:opacity-40"
            style={{ color: 'rgba(255,255,255,0.45)' }}>
            {update.isPending ? <Spinner size={12} /> : <MoreHorizontal size={13} />}
          </button>
        </div>}
        <AnimatePresence>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <motion.div initial={{ opacity: 0, y: -6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                className="absolute right-2 top-10 z-40 w-52 rounded-2xl p-1.5 z-50"
                style={{ background: '#13141C', border: '1px solid rgba(255,255,255,0.07)', boxShadow: '0 16px 40px rgba(0,0,0,0.45)' }}>
                {canViewAsStudent && (
                  <>
                    <button onClick={() => void viewAsStudent('read')} disabled={viewAs.isPending}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-white/[0.05] disabled:opacity-40"
                      style={{ color: '#60A5FA' }}>
                      {viewAs.isPending ? <Spinner size={12} /> : <Eye size={12} />}
                      View as student · read only
                    </button>
                    <button onClick={() => void viewAsStudent('write')} disabled={viewAs.isPending}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-white/[0.05] disabled:opacity-40"
                      style={{ color: '#FBBF24' }}>
                      {viewAs.isPending ? <Spinner size={12} /> : <PenLine size={12} />}
                      Act as student · read &amp; write
                    </button>
                  </>
                )}
                {canMakeLoginLink && (
                  <button onClick={() => void makeLoginLink()} disabled={loginLink.isPending}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-white/[0.05] disabled:opacity-40"
                    style={{ color: '#A78BFA' }}>
                    {loginLink.isPending ? <Spinner size={12} /> : <Link2 size={12} />}
                    Login link · one time, 24 h
                  </button>
                )}
                {user.role === 'student' && (
                  <button onClick={() => void recheckCs()} disabled={recheck.isPending}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-white/[0.05] disabled:opacity-40"
                    style={{ color: '#2DD4BF' }}>
                    {recheck.isPending ? <Spinner size={12} /> : <RefreshCw size={12} />}
                    Recheck CS Portal
                  </button>
                )}
                <button onClick={() => setActive(!user.isActive)}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-white/[0.05]"
                  style={{ color: user.isActive ? '#F87171' : '#4ADE80' }}>
                  {user.isActive ? <><ShieldOff size={12} />Deactivate</> : <><ShieldCheck size={12} />Activate</>}
                </button>
                {user.role !== 'instructor' && me?.role !== 'sub_admin' && (
                  <button onClick={() => setRole('instructor')}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-white/[0.05]"
                    style={{ color: 'rgba(255,255,255,0.75)' }}>
                    <ArrowUp size={12} />Make instructor
                  </button>
                )}
                {user.role !== 'student' && me?.role !== 'sub_admin' && (
                  <button onClick={() => setRole('student')}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-white/[0.05]"
                    style={{ color: 'rgba(255,255,255,0.75)' }}>
                    <ArrowDown size={12} />Demote to student
                  </button>
                )}
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </td>
    </motion.tr>
    {link && <LoginLinkModal name={user.name} link={link} onClose={() => setLink(null)} />}
    </>
  )
}

/* The link just made, to copy and send to the student. Shown once — it is
   never stored readable, so closing this means making a new one next time
   (which cancels this one if it is still unused). */
function LoginLinkModal({ name, link, onClose }: { name: string; link: StudentLoginLink; onClose: () => void }) {
  const backdrop = useBackdropClose(onClose)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(link.url); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* the text is selectable */ }
  }
  const until = new Date(link.expiresAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.55)' }} {...backdrop}>
      <motion.div initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-md space-y-4 rounded-2xl p-5" style={{ background: '#13141C', border: '1px solid rgba(255,255,255,0.08)' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white">Login link for {name}</p>
            <p className="mt-0.5 text-xs" style={{ color: 'rgba(255,255,255,0.45)' }}>Signs in once, no password · works until {until}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 hover:bg-white/[0.06]" style={{ color: 'rgba(255,255,255,0.5)' }}><X size={14} /></button>
        </div>
        <div className="flex items-start gap-2 rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
          <code className="flex-1 select-all break-all font-mono text-[12px]" style={{ color: '#C4B5FD' }}>{link.url}</code>
          <button onClick={copy} className="shrink-0 flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors hover:bg-white/10"
            style={{ border: '1px solid rgba(255,255,255,0.12)', color: copied ? '#4ADE80' : 'rgba(255,255,255,0.8)' }}>
            {copied ? <><Check size={11} />Copied</> : <><Copy size={11} />Copy</>}
          </button>
        </div>
        <ul className="space-y-1 text-[11px] leading-snug" style={{ color: 'rgba(255,255,255,0.5)' }}>
          <li>Send it to {name} yourself — WhatsApp or email. It opens their class schedule, signed in.</li>
          <li>Anyone who has it can sign in as them until it is used, so send it only to them.</li>
          <li>A new device still needs approval if they already have two.</li>
          <li style={{ color: '#FBBF24' }}>This is shown once. Making another link cancels this one if it has not been used.</li>
        </ul>
      </motion.div>
    </div>,
    document.body,
  )
}
