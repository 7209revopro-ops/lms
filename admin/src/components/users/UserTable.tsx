'use client'

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { ArrowDown, ArrowUp, Check, Copy, Eye, Link2, PenLine, Pencil, PhoneOff, RefreshCw, ShieldCheck, ShieldOff, X } from 'lucide-react'
import { useUpdateUser, useImpersonateClient, useRecheckCs, useStudentLoginLink, type AdminUser, type StudentLoginLink } from '@/lib/api/users'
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
import { OnboardedTag, onboardedLabel } from '@/components/ui/OnboardedTag'
import { KFilters, DataGrid, KButton, KEmpty, KIconButton, KMenu, KSearch, KSelect, KStatus, ask, useServerRows, type GridColumn } from '@/components/kit'
import { useSettled } from '@/hooks/useSettled'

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
  '4x-trading':        { bg: 'var(--k-green-bg)',  color: 'var(--k-green)' },
  'jura':              { bg: 'var(--k-violet-bg)', color: 'var(--k-violet)' },
  'cma':               { bg: 'var(--k-teal-bg)', color: 'var(--k-teal)' },
  'digital-marketing': { bg: 'var(--k-tint)',  color: 'var(--k-link)' },
  'ai':                { bg: 'var(--k-violet-bg)',   color: 'var(--k-violet)' },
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
  const [category,    setCategory]    = useQueryState<CategoryFilter>('program', '')
  const [noPhone,     setNoPhone]     = useQueryState('nophone', false)
  const [onboarded,   setOnboarded]   = useQueryState<'' | 'yes' | 'no' | 'none'>('onboarded', '')
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [historyUser, setHistoryUser] = useState<AdminUser | null>(null)

  const asked = useSettled(search.trim())
  const server = useServerRows<AdminUser>({ id: `users-${role}`, queryKey: ['admin', 'users', role], url: '/admin/users', params: {
    role, ...(asked ? { search: asked } : {}),
    category: forexReader ? undefined : category || undefined,
    ...(role === 'student' && noPhone ? { no_phone: 'true' as const } : {}),
    ...(role === 'student' && onboarded ? { onboarded } : {}),
  } })
  const department = forexReader ? 'Every FOREX student, to view only' : isProgrammeScoped(viewer) ? (viewerDepartment ? `${CATEGORY_LABELS[viewerDepartment]} department` : 'No department') : null

  const columns = useMemo<GridColumn<AdminUser>[]>(() => [
    {
      id: 'name', header: 'Name', main: true, width: 230, value: u => u.name,
      cell: u => (
        <span className="flex min-w-0 items-center gap-2.5">
          {/* An instructor lent to the other academy wears its colour on the ring. */}
          <span className="flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-full bg-k-tint" style={isLent(u) ? { background: crossAccent.bg, border: crossAccent.border } : undefined}>
            <AvatarImg src={u.avatarUrl} name={u.name} className="h-full w-full object-cover" fallbackClassName="text-xs font-bold" fallbackStyle={{ color: 'var(--k-link)' }} />
          </span>
          <span className="truncate font-semibold" title={u.headline ? `${u.name}, ${u.headline}` : u.name}>{u.name}</span>
          {isLent(u) && <CrossAcademyBadge label="Both academies" title="Lent to the other academy. Both may list this instructor and schedule classes for them; they stay owned by their own academy for reporting." />}
        </span>
      ),
    },
    { id: 'email', header: 'Email', width: 250, value: u => [u.email, ...(u.secondaryEmails ?? []).map(e => e.email)].join(', ') },
    ...(role === 'student' ? [
      { id: 'phone', header: 'Phone', width: 150, value: phoneOf },
      { id: 'cs', header: 'CS and team', width: 210, value: (u: AdminUser) => [u.tetraCs?.open ? '' : u.tetraCs?.name, u.tetraCs?.team, u.tetraCs?.code].filter(Boolean).join(', '), cell: (u: AdminUser) => <CsTag cs={u.tetraCs} variant="cell" /> },
      { id: 'onboarded', header: 'Onboarded', width: 185, value: (u: AdminUser) => onboardedLabel(u.tetraCs) || 'Not in Tetra', cell: (u: AdminUser) => <OnboardedTag cs={u.tetraCs} variant="cell" /> },
    ] satisfies GridColumn<AdminUser>[] : []),
    {
      id: 'category', header: 'Programme', width: 190, value: u => [...ownPrograms(u), ...enrolledOnly(u).map(c => `${c} (enrolled)`)].map(c => c.replace(/^[\w-]+/, k => CATEGORY_LABELS[k] ?? k)).join(', '),
      cell: u => (
        <span className="flex gap-1">
          {ownPrograms(u).map(c => <span key={c} className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: CATEGORY_STYLE[c]?.bg, color: CATEGORY_STYLE[c]?.color }}>{CATEGORY_LABELS[c] ?? c}</span>)}
          {enrolledOnly(u).map(c => <span key={`on-${c}`} title={`Enrolled on a ${CATEGORY_LABELS[c] ?? c} course, not approved into this programme`} className="rounded-full border border-dashed border-current px-2 py-0.5 text-xs font-semibold" style={{ color: CATEGORY_STYLE[c]?.color }}>{CATEGORY_LABELS[c] ?? c}, enrolled</span>)}
        </span>
      ),
    },
    { id: 'status', header: 'Status', width: 120, value: u => (u.isActive ? 'Active' : 'Inactive'), cell: u => <KStatus tone={u.isActive ? 'green' : 'grey'}>{u.isActive ? 'Active' : 'Inactive'}</KStatus> },
    { id: 'joined', header: 'Joined', type: 'date', width: 130, value: u => u.createdAt, text: u => fmtDate(u.createdAt) },
    ...(forexReader ? [] : [{ id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '', cell: (u: AdminUser) => <RowActions user={u} onEdit={setEditingUser} /> } satisfies GridColumn<AdminUser>]),
  ], [role, forexReader])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label={`Search ${label.toLowerCase()}`} value={search} onChange={setSearch} className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-72" />
        <KFilters on={[category, onboarded, noPhone].filter(Boolean).length}>
        {/* A department's sub admin and an instructor get their own programme only: a label, not a choice. */}
        {department ? <KStatus tone={department === 'No department' ? 'red' : 'grey'}>{department}</KStatus> : (
          <KSelect aria-label="Programme" value={category} onChange={e => setCategory(e.target.value as CategoryFilter)} className="w-auto">
            <option value="">All programmes</option>
            {Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </KSelect>
        )}
        {role === 'student' && (
          <KSelect aria-label="Onboarded in the CS Portal" value={onboarded} onChange={e => setOnboarded(e.target.value as typeof onboarded)} className="w-auto">
            <option value="">Onboarded or not</option><option value="yes">Onboarded</option><option value="no">Not onboarded</option><option value="none">Not in Tetra</option>
          </KSelect>
        )}
        {role === 'student' && <KButton aria-pressed={noPhone} icon={<PhoneOff size={15} />} onClick={() => setNoPhone(v => !v)} className={noPhone ? 'border-k-link bg-k-tint text-k-link hover:bg-k-tint' : undefined}>No phone</KButton>}
        </KFilters>
      </div>

      <DataGrid id={`users-${role}`} label={label} server={server} columns={columns} rowId={u => u.id}
        /* A student opens their history; an instructor, the form. A mentor reading the list opens neither. */
        onOpen={forexReader ? undefined : role === 'student' ? setHistoryUser : setEditingUser}
        exportName={label.toLowerCase()} empty={<KEmpty title={`No ${label.toLowerCase()} found`} body="Try another name or fewer filters." />} />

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

/** Their phone: on the account, else the one on their application. */
const phoneOf = (u: AdminUser): string => (u.phone || u.enrollmentApplication?.phone || '').trim()
/* sharedInstructorFilter on the backend widens on `role: 'instructor'` as part of the clause, so the flag means nothing on any other role. */
const isLent = (u: AdminUser) => u.role === 'instructor' && !!u.sharedAcrossOrgs
/** The programmes they were approved into. */
const ownPrograms = (u: AdminUser): string[] => { const all = (u as { categories?: string[] }).categories; return all?.length ? all : u.category ? [u.category] : [] }
/** Programmes they study but were not approved into, e.g. an AI student an admin added to a Digital Marketing
    course. Shown outlined, not as a second approval: `categories` stays the approval record. */
const enrolledOnly = (u: AdminUser): string[] => (u.enrolledPrograms ?? []).filter(p => !ownPrograms(u).includes(p))

function RowActions({ user, onEdit }: { user: AdminUser; onEdit: (u: AdminUser) => void }) {
  const update    = useUpdateUser()
  const recheck   = useRecheckCs()
  const toast     = useToast()
  const viewAs    = useImpersonateClient()
  const loginLink = useStudentLoginLink()
  const { data: me } = useCurrentUser()
  const [link, setLink] = useState<StudentLoginLink | null>(null)

  /* A one-time login link: super admins, and admins for their own academy's
     students (the server checks the academy). Not for a deactivated student. */
  const canMakeLoginLink = user.role === 'student' && user.isActive && (me?.role === 'super_admin' || me?.role === 'admin')
  const makeLoginLink = async () => {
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
  /* Asks CS Portal now who looks after them, and keeps the answer. */
  const recheckCs = async () => {
    try {
      const a = await recheck.mutateAsync(user.id)
      if (!a.found) toast.error('Not in the CS Portal yet', `${user.email} is not a student there`)
      else toast.success(`${a.open || !a.cs ? 'No CS yet' : a.cs}${a.team ? ` · ${a.team}` : ''}${a.code ? ` · ${a.code}` : ''}`)
    } catch (err: any) {
      toast.error('Could not ask the CS Portal', err?.response?.data?.error?.message)
    }
  }

  const viewAsStudent = async (mode: 'read' | 'write' = 'read') => {
    if (!await ask(mode === 'write'
      ? `Act as ${user.name} in the student portal, READ & WRITE?

` +
        'You can book, submit and send messages as them; their password, email, payments and ID documents stay locked. ' +
        'Every change you make is recorded as yours. Lasts 30 minutes and opens in a new tab.'
      : `Open the student portal as ${user.name}?

` +
        'The session is READ-ONLY, lasts 30 minutes, and is recorded against your account. ' +
        'It opens in a new tab and does not affect your own sessions.',
      'Open',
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
    if (!active && !await ask(`Deactivate ${user.name}? They will be signed out everywhere.`, 'Deactivate')) return
    try {
      await update.mutateAsync({ id: user.id, isActive: active })
      toast.success(active ? 'User activated' : 'User deactivated')
    } catch (err: any) {
      toast.error('Could not update user', err?.response?.data?.error?.message)
    }
  }

  const setRole = async (role: AdminUser['role']) => {
    if (!await ask(`Change ${user.name}'s role to "${role}"?`, 'Change role')) return
    try {
      await update.mutateAsync({ id: user.id, role })
      toast.success(`Role set to ${role}`)
    } catch (err: any) {
      toast.error('Could not update role', err?.response?.data?.error?.message)
    }
  }

  const student = user.role === 'student'
  return (
    <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      <KIconButton label={`Edit ${user.name}`} onClick={() => onEdit(user)}><Pencil size={15} /></KIconButton>
      {update.isPending || viewAs.isPending || loginLink.isPending || recheck.isPending ? <span className="flex h-9 w-9 items-center justify-center"><Spinner size={14} /></span> : (
        <KMenu label={`More actions for ${user.name}`} items={[
          canViewAsStudent && { label: 'View as student, read only', icon: <Eye size={16} />, onSelect: () => void viewAsStudent('read') },
          canViewAsStudent && { label: 'Act as student, read and write', icon: <PenLine size={16} />, onSelect: () => void viewAsStudent('write') },
          canMakeLoginLink && { label: 'Login link, one time, 24 h', icon: <Link2 size={16} />, onSelect: () => void makeLoginLink() },
          student && { label: 'Recheck CS Portal', icon: <RefreshCw size={16} />, onSelect: () => void recheckCs() },
          user.role !== 'instructor' && me?.role !== 'sub_admin' && { label: 'Make instructor', icon: <ArrowUp size={16} />, onSelect: () => setRole('instructor') },
          !student && me?.role !== 'sub_admin' && { label: 'Demote to student', icon: <ArrowDown size={16} />, onSelect: () => setRole('student') },
          user.isActive ? { label: 'Deactivate', icon: <ShieldOff size={16} />, danger: true, onSelect: () => setActive(false) } : { label: 'Activate', icon: <ShieldCheck size={16} />, onSelect: () => setActive(true) },
        ]} />
      )}
      {link && <LoginLinkModal name={user.name} link={link} onClose={() => setLink(null)} />}
    </span>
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
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" style={{ background: 'rgba(0,0,0,0.55)' }} {...backdrop}>
      <motion.div initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-md space-y-4 rounded-2xl p-5" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-k-ink">Login link for {name}</p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--k-mute)' }}>Signs in once, no password · works until {until}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 hover:bg-k-raise" style={{ color: 'var(--k-mute)' }}><X size={14} /></button>
        </div>
        <div className="flex items-start gap-2 rounded-xl p-3" style={{ background: 'var(--k-raise)', border: '1px solid var(--k-line)' }}>
          <code className="flex-1 select-all break-all font-mono text-[12px]" style={{ color: 'var(--k-violet)' }}>{link.url}</code>
          <button onClick={copy} className="shrink-0 flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-colors hover:bg-k-raise"
            style={{ border: '1px solid var(--k-line)', color: copied ? 'var(--k-green)' : 'var(--k-ink)' }}>
            {copied ? <><Check size={11} />Copied</> : <><Copy size={11} />Copy</>}
          </button>
        </div>
        <ul className="space-y-1 text-xs leading-snug" style={{ color: 'var(--k-mute)' }}>
          <li>Send it to {name} yourself — WhatsApp or email. It opens their class schedule, signed in.</li>
          <li>Anyone who has it can sign in as them until it is used, so send it only to them.</li>
          <li>A new device still needs approval if they already have two.</li>
          <li style={{ color: 'var(--k-amber)' }}>This is shown once. Making another link cancels this one if it has not been used.</li>
        </ul>
      </motion.div>
    </div>,
    document.body,
  )
}
