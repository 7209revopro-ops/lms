'use client'

import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Eye, GraduationCap, Pencil, Trash2, UserPlus, UserRound } from 'lucide-react'
import { useDeleteUser, useImpersonateUser, type AdminUser } from '@/lib/api/users'
import Spinner from '@/components/ui/Spinner'
import { useQueryState } from '@/lib/useQueryState'
import { useSettled } from '@/hooks/useSettled'
import { useCurrentUser } from '@/lib/api/user'
import { useImpersonationStore } from '@/store/impersonation.store'
import { useToast } from '@/store/ui.store'
import { EditUserModal } from '@/components/users/EditUserModal'
import { UserViewModal } from '@/components/users/UserViewModal'
import { AddUserModal, creatableStaffRoles } from '@/components/users/AddUserModal'
import { KFilters, DataGrid, KButton, KEmpty, KIconButton, KMenu, KPageHeader, KSearch, KSelect, KStatus, ask, useServerRows, type GridColumn } from '@/components/kit'
import { PersonCell, dayText, errorText, stamp } from '@/components/viewers/parts'

const ROLE_LABEL: Record<string, string> = { super_admin: 'Super admin', admin: 'Admin', sub_admin: 'Sub admin', support: 'Support', instructor: 'Instructor', student: 'Student' }

const CATEGORY_LABELS: Record<string, string> = {
  '4x-trading':        'FOREX Trading',
  'jura':              'JURA',
  'cma':               'CMA',
  'digital-marketing': 'Digital Marketing',
  'ai':                'AI',
}

/* Program-scoped roles (sub_admin, *_admin) store their scope in `program`
   ('ai' | 'digital_marketing' | 'forex' | 'jura' | 'cma') rather than `category` — map it to
   the same slug space the category badge already renders. */
const PROGRAM_TO_CATEGORY: Record<string, string> = {
  forex:              '4x-trading',
  jura:               'jura',
  cma:                'cma',
  digital_marketing:  'digital-marketing',
  ai:                 'ai',
}

const programmeOf = (u: AdminUser) => { const c = u.category ?? (u.program ? PROGRAM_TO_CATEGORY[u.program] : undefined); return c ? CATEGORY_LABELS[c] : undefined }

type RoleFilter   = 'all' | 'super_admin' | 'admin' | 'sub_admin' | 'support' | 'instructor'
type StatusFilter = 'all' | 'active' | 'inactive'

function getRoleOptions(myRole: string): { value: string; label: string }[] {
  switch (myRole) {
    case 'super_admin': return [
      { value: 'all', label: 'All staff' },
      { value: 'super_admin', label: 'Super admin' },
      { value: 'admin', label: 'Admin' },
      { value: 'sub_admin', label: 'Sub admin' },
      { value: 'support', label: 'Support' },
      { value: 'instructor', label: 'Instructor' },
    ]
    case 'admin': return [
      { value: 'all', label: 'All staff' },
      { value: 'sub_admin', label: 'Sub admin' },
      { value: 'support', label: 'Support' },
      { value: 'instructor', label: 'Instructor' },
    ]
    /* A programme-scoped sub_admin sees only instructors; the backend already
       filters the list to their programme, so no per-programme case is needed
       here the way the three role-encoded variants each required one. */
    case 'sub_admin': return [
      { value: 'all', label: 'All' },
      { value: 'instructor', label: 'Instructor' },
    ]
    case 'support': return [
      { value: 'all', label: 'All' },
      { value: 'instructor', label: 'Instructor' },
    ]
    default: return [{ value: 'all', label: 'All staff' }]
  }
}

export function AdminUsersPanel() {
  const { data: me, isLoading: meLoading } = useCurrentUser()
  const router = useRouter()

  /* Every filter in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [search,       setSearch]       = useQueryState('q', '', { history: 'replace' })
  const [roleFilter,   setRoleFilter]   = useQueryState<RoleFilter>('role', 'all')
  const [statusFilter, setStatusFilter] = useQueryState<StatusFilter>('status', 'all')
  const [addOpen,      setAddOpen]      = useState(false)
  const [viewUser,     setViewUser]     = useState<AdminUser | null>(null)
  const [editUser,     setEditUser]     = useState<AdminUser | null>(null)

  useEffect(() => {
    if (!meLoading && me?.role === 'instructor') router.replace('/courses')
  }, [me, meLoading, router])

  const asked = useSettled(search.trim())
  const allowed = !!me && me.role !== 'instructor'
  const server = useServerRows<AdminUser>({ id: 'staff', queryKey: ['admin', 'users', 'staff'], url: '/admin/users', enabled: allowed, params: {
    ...(roleFilter === 'all' ? { exclude_students: true } : { role: roleFilter }),
    ...(asked ? { search: asked } : {}),
    ...(statusFilter === 'all' ? {} : { status: statusFilter }),
  } })

  const myRole = me?.role
  const columns = useMemo<GridColumn<AdminUser>[]>(() => [
    { id: 'name', header: 'Name', main: true, width: 230, value: u => u.name, cell: u => <PersonCell name={u.name} avatarUrl={u.avatarUrl}><Viewing id={u.id} /></PersonCell> },
    { id: 'email', header: 'Email', width: 250, value: u => u.email },
    { id: 'role', header: 'Role', width: 130, value: u => ROLE_LABEL[u.role] ?? u.role },
    { id: 'category', header: 'Programme', width: 160, value: programmeOf },
    { id: 'status', header: 'Status', width: 110, value: u => (u.isActive ? 'Active' : 'Inactive'), cell: u => <KStatus tone={u.isActive ? 'green' : 'grey'}>{u.isActive ? 'Active' : 'Inactive'}</KStatus> },
    { id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '', cell: u => <RowActions user={u} canManage={canManage(myRole, u)} isSuperAdmin={myRole === 'super_admin'} onView={() => setViewUser(u)} onEdit={() => setEditUser(u)} /> },
    { id: 'joined', header: 'Joined', type: 'date', width: 130, value: u => stamp(u.createdAt), text: u => dayText(u.createdAt) },
  ], [myRole])

  if (meLoading) return <div className="flex h-48 items-center justify-center"><Spinner size={20} variant="muted" /></div>
  if (!me || me.role === 'instructor') return null

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Staff accounts" note={`Admins, support and instructors.${me.role === 'super_admin' ? ' View, edit, delete or impersonate anyone.' : ''}`}>
        {creatableStaffRoles(me.role).length > 0
          ? <KButton tone="main" icon={<UserPlus size={16} />} onClick={() => setAddOpen(true)}>New user</KButton>
          /* Instructors are created from the Instructors page. For a sub-admin
             that was the only role this form offered, so the button goes there
             rather than opening a form with nothing in it. */
          : <Link href="/instructors?add=1" className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-k-blue px-3.5 text-sm font-semibold text-white hover:brightness-110"><GraduationCap size={16} />Add instructor</Link>}
      </KPageHeader>

      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search staff" value={search} onChange={setSearch} className="max-sm:min-w-[150px] max-sm:flex-1 sm:w-72" />
        <KFilters on={[roleFilter !== 'all', statusFilter !== 'all'].filter(Boolean).length}>
        <KSelect aria-label="Role" value={roleFilter} onChange={e => setRoleFilter(e.target.value as RoleFilter)} className="w-auto">{getRoleOptions(me.role).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</KSelect>
        <KSelect aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value as StatusFilter)} className="w-auto"><option value="all">Active or not</option><option value="active">Active</option><option value="inactive">Inactive</option></KSelect>
        </KFilters>
      </div>

      <DataGrid id="staff" label="Staff" server={server} columns={columns} rowId={u => u.id} onOpen={setViewUser}
        sort={{ id: 'joined', dir: 'desc' }} exportName="staff" empty={<KEmpty title="No users found" body="Try another name or fewer filters." />} />

      <AddUserModal me={me} open={addOpen} onClose={() => setAddOpen(false)} />
      {viewUser && <UserViewModal user={viewUser} onClose={() => setViewUser(null)} />}
      <AnimatePresence>
        {editUser && canManage(me.role, editUser) && <EditUserModal user={editUser} me={me} onClose={() => setEditUser(null)} onSuccess={() => setEditUser(null)} />}
      </AnimatePresence>
    </div>
  )
}

/** An admin manages everyone except super admins. */
const canManage = (myRole: string | undefined, u: AdminUser) => myRole === 'super_admin' || (myRole === 'admin' && u.role !== 'super_admin')

function Viewing({ id }: { id: string }) { return useImpersonationStore(s => !!s.token && s.impersonatedUser?.id === id) ? <KStatus tone="amber">Viewing</KStatus> : null }

function RowActions({ user, canManage, isSuperAdmin, onView, onEdit }: { user: AdminUser; canManage: boolean; isSuperAdmin: boolean; onView: () => void; onEdit: () => void }) {
  const deleteUser  = useDeleteUser()
  const impersonate = useImpersonateUser()
  const toast       = useToast()
  const startImpersonation = useImpersonationStore(s => s.startImpersonation)

  const handleImpersonate = async () => {
    try {
      const result = await impersonate.mutateAsync(user.id)
      startImpersonation(result.token, result.user)
      toast.success(`Now viewing as ${user.name}`)
    } catch (err) { toast.error('Impersonation failed', errorText(err)) }
  }
  const handleDelete = async () => {
    if (!await ask(`Delete ${user.name}? The account will be permanently removed.`, 'Delete')) return
    try { await deleteUser.mutateAsync(user.id); toast.success(`${user.name} deleted`) }
    catch (err) { toast.error('Delete failed', errorText(err)) }
  }

  return (
    <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      {canManage ? <KIconButton label={`Edit ${user.name}`} onClick={onEdit} className="max-md:h-11 max-md:w-11"><Pencil size={15} /></KIconButton>
        : <KIconButton label={`View ${user.name}`} onClick={onView} className="max-md:h-11 max-md:w-11"><UserRound size={16} /></KIconButton>}
      {deleteUser.isPending || impersonate.isPending ? <span className="flex h-9 w-9 items-center justify-center"><Spinner size={14} /></span> : (canManage || isSuperAdmin) && (
        <KMenu label={`More actions for ${user.name}`} items={[
          { label: 'View profile', icon: <UserRound size={16} />, onSelect: onView },
          isSuperAdmin && { label: 'Impersonate', icon: <Eye size={16} />, onSelect: () => void handleImpersonate() },
          canManage && { label: 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: () => void handleDelete() },
        ]} />
      )}
    </span>
  )
}
