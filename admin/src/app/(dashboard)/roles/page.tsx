'use client'

import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { ShieldCheck, Plus, Trash2, Edit2, Check, X, Lock, Save, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  useRoles, useCreateRole, useUpdateRole, useUpdatePermissions,
  useDeleteRole, useAssignRole,
  PERMISSION_RESOURCES, type Role, type ResourcePermission, type PermissionResource,
} from '@/lib/api/roles'
import type { AdminUser } from '@/lib/api/users'
import { allPages, pageReader } from '@/lib/api/allPages'
import { useSettled } from '@/hooks/useSettled'
import { useCurrentUser } from '@/lib/api/user'
import { useToast } from '@/store/ui.store'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import Spinner from '@/components/ui/Spinner'
import { useRouter } from 'next/navigation'
import { DataGrid, KButton, KDialog, KEmpty, KField, KInput, KPageHeader, KPopover, KSearch, KSegment, KSelect, KStatus, KTabs, ask, useServerRows, type GridColumn } from '@/components/kit'
import { PersonCell, errorText } from '@/components/viewers/parts'

/* ── Types ─────────────────────────────────────────────────────── */
type TabKey = 'roles' | 'users'

/* ── Permission matrix helpers ─────────────────────────────────── */

const ACTION_COLS: { key: keyof Omit<ResourcePermission, 'resource'>; label: string; tip: string }[] = [
  { key: 'read',        label: 'Read',        tip: 'View a single record' },
  { key: 'list',        label: 'List',        tip: 'See full details list' },
  { key: 'list_basic',  label: 'List (basic)', tip: 'Name + ID only' },
  { key: 'create',      label: 'Create',      tip: 'Create new records' },
  { key: 'update',      label: 'Update',      tip: 'Edit existing records' },
  { key: 'delete',      label: 'Delete',      tip: 'Remove records' },
  { key: 'impersonate', label: 'Impersonate', tip: 'Log in as this user (users resource only)' },
]

const RESOURCE_LABELS: Record<PermissionResource, string> = {
  'users':        'Users',
  'courses':      'Courses',
  'live-classes': 'Live Classes',
  'bookings':     'Bookings',
  'orders':       'Orders',
  'categories':   'Categories',
  'coupons':      'Coupons',
  'reviews':      'Reviews',
  'reports':      'Reports',
  'roles':        'Roles',
  'support':      'Support',
  'announcements':'Announcements',
  'enrollment-requests':   'Enrolment Requests',
  'devices':               'Devices',
  'programs':              'Programs',
  'mentor-calendar':       'Mentor Calendar',
  'class-verification':    'Class Verification',
  'instructor-attendance': 'Instructor Attendance',
  'instructor-reviews':    'Instructor Reviews',
  'recordings':            'Recordings',
  'assignments':           'Assignments',
  'exams':                 'Exams',
  'send-message':          'Send Message',
  'audit-logs':            'Audit Logs',
  'settings':              'Settings (menu only)',
}

function permissionsFromRole(role: Role): ResourcePermission[] {
  const map = new Map(role.permissions.map(p => [p.resource, p] as [string, ResourcePermission]))
  return PERMISSION_RESOURCES.map(r => {
    const p = map.get(r)
    return {
      resource: r, create: p?.create ?? false, read: p?.read ?? false,
      update: p?.update ?? false, delete: p?.delete ?? false,
      list: p?.list ?? false, list_basic: p?.list_basic ?? false,
      impersonate: r === 'users' ? (p?.impersonate ?? false) : false,
    }
  })
}

/* ── Permission Matrix component ───────────────────────────────── */

interface MatrixProps {
  permissions: ResourcePermission[]
  onChange:    (perms: ResourcePermission[]) => void
  readOnly:    boolean
}

function PermissionMatrix({ permissions, onChange, readOnly }: MatrixProps) {
  const toggle = (resource: PermissionResource, action: keyof Omit<ResourcePermission, 'resource'>) => {
    if (readOnly) return
    if (action === 'impersonate' && resource !== 'users') return
    onChange(permissions.map(p => p.resource === resource ? { ...p, [action]: !p[action] } : p))
  }

  const toggleRow = (resource: PermissionResource, all: boolean) => {
    if (readOnly) return
    onChange(permissions.map(p => {
      if (p.resource !== resource) return p
      const next: ResourcePermission = { ...p }
      for (const col of ACTION_COLS) {
        if (col.key === 'impersonate' && resource !== 'users') continue
        next[col.key] = all
      }
      return next
    }))
  }

  const toggleCol = (action: keyof Omit<ResourcePermission, 'resource'>, all: boolean) => {
    if (readOnly) return
    onChange(permissions.map(p => {
      if (action === 'impersonate' && p.resource !== 'users') return p
      return { ...p, [action]: all }
    }))
  }

  const rowFull = (resource: PermissionResource) =>
    ACTION_COLS.filter(c => !(c.key === 'impersonate' && resource !== 'users'))
      .every(c => permissions.find(p => p.resource === resource)?.[c.key])

  const colFull = (action: keyof Omit<ResourcePermission, 'resource'>) =>
    PERMISSION_RESOURCES.filter(r => !(action === 'impersonate' && r !== 'users'))
      .every(r => permissions.find(p => p.resource === r)?.[action])

  const box = (on: boolean) => cn('mx-auto grid h-7 w-7 place-items-center rounded-[7px] border transition-colors max-md:h-10 max-md:w-10', on ? 'border-k-link bg-k-tint text-k-link' : 'border-k-line bg-k-card text-transparent', !readOnly && !on && 'hover:border-k-strong')
  return (
    <div className="overflow-x-auto rounded-[10px] border border-k-line">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-k-line text-[13px] text-k-mute">
            <th scope="col" className="sticky left-0 z-10 min-w-[150px] bg-k-card px-3 py-2 text-left font-semibold">Page or data</th>
            {ACTION_COLS.map(col => (
              <th key={col.key} scope="col" title={col.tip} className="min-w-[80px] px-1.5 py-2 text-center font-semibold">
                {col.label}
                {!readOnly && <button type="button" aria-pressed={!!colFull(col.key)} aria-label={`${col.label} for all`} title={`${col.label} for all`} onClick={() => toggleCol(col.key, !colFull(col.key))} className={cn(box(!!colFull(col.key)), 'mt-1')}><Check size={14} /></button>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-k-line">
          {PERMISSION_RESOURCES.map(resource => {
            const row = permissions.find(p => p.resource === resource)
            if (!row) return null
            return (
              <tr key={resource} className="group">
                <th scope="row" className="sticky left-0 z-10 bg-k-card px-3 py-1.5 text-left font-medium group-hover:bg-k-raise">
                  <span className="flex items-center gap-2.5">
                    {!readOnly && <button type="button" aria-pressed={!!rowFull(resource)} aria-label={`Everything for ${RESOURCE_LABELS[resource]}`} title="Everything in this row" onClick={() => toggleRow(resource, !rowFull(resource))} className={cn(box(!!rowFull(resource)), 'mx-0 flex-none')}><Check size={14} /></button>}
                    {RESOURCE_LABELS[resource]}
                  </span>
                </th>
                {ACTION_COLS.map(col => (
                  <td key={col.key} className="px-1.5 py-1.5 text-center group-hover:bg-k-raise">
                    {col.key === 'impersonate' && resource !== 'users' ? <span className="text-k-mute" title="Only for users">—</span>
                      : <button type="button" role="checkbox" aria-checked={!!row[col.key]} aria-label={`${col.label}: ${RESOURCE_LABELS[resource]}`} disabled={readOnly} onClick={() => toggle(resource, col.key)} className={box(!!row[col.key])}><Check size={14} /></button>}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ── The role a person was given, and the menu to change it ───────── */

function RoleSelect({ user, roles }: { user: AdminUser; roles: Role[] }) {
  const assignMutation = useAssignRole(), toast = useToast()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const currentId = customRoleId(user), current = roles.find(r => r.id === currentId)
  const assign = async (roleId: string | null) => {
    setOpen(false)
    try { await assignMutation.mutateAsync({ userId: user.id, roleId }) }
    catch (err) { toast.error('Could not change the role', errorText(err)) }
  }
  const item = (id: string | null, name: string, icon: ReactNode) => (
    <button key={id ?? 'none'} type="button" aria-pressed={currentId === id} onClick={() => void assign(id)}
      className={cn('flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left font-medium hover:bg-k-raise max-md:min-h-12', currentId === id && 'text-k-link')}>
      {icon}<span className="min-w-0 flex-1 truncate">{name}</span>{currentId === id && <Check size={15} className="flex-none" />}
    </button>
  )
  return (
    <span onClick={e => e.stopPropagation()}>
      <KButton ref={button} small busy={assignMutation.isPending} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} className={cn('max-w-full justify-between max-md:min-h-11', !current && 'text-k-mute')}>
        <span className="truncate">{current?.name ?? 'No custom role'}</span><ChevronDown size={14} className="flex-none" />
      </KButton>
      <KPopover anchor={button} open={open} onClose={() => setOpen(false)} label={`Custom role for ${user.name}`} className="w-60 p-1.5">
        {item(null, 'No custom role', <X size={15} className="flex-none text-k-mute" />)}
        <div className="my-1 border-t border-k-line" />
        {roles.map(r => item(r.id, r.name, <RoleIcon role={r} />))}
      </KPopover>
    </span>
  )
}

const RoleIcon = ({ role }: { role: Role }) => role.isSystem ? <Lock size={15} className="flex-none text-k-mute" /> : <ShieldCheck size={15} className="flex-none text-k-mute" />
const customRoleId = (u: AdminUser): string | null => !u.customRoleId ? null : typeof u.customRoleId === 'string' ? u.customRoleId : u.customRoleId.id

/* ── Users tab ──────────────────────────────────────────────────── */

function UsersTab({ roles }: { roles: Role[] }) {
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [search, setSearch]       = useQueryState('q', '', { history: 'replace' })
  const [roleFilter, setRoleFilter] = useQueryState<'all' | 'instructor' | 'admin'>('role', 'all')
  const asked = useSettled(search.trim()), found = asked ? { search: asked } : {}
  /* No route lists instructors and admins together and nobody else, so "All" reads both whole; one role comes a page at a time. */
  const server = useServerRows<AdminUser>({ id: 'role-users', queryKey: ['admin', 'users', 'role-users'], params: { role: roleFilter, ...found },
    read: roleFilter === 'all'
      ? async () => { const both = await Promise.all((['admin', 'instructor'] as const).map(role => allPages<AdminUser>('/admin/users', { role, ...found }))); return { rows: both.flatMap(b => b.rows), total: both.reduce((n, b) => n + b.total, 0) } }
      : pageReader<AdminUser>('/admin/users', { role: roleFilter, ...found }) })

  const columns = useMemo<GridColumn<AdminUser>[]>(() => [
    { id: 'name', header: 'Name', main: true, width: 230, value: u => u.name, cell: u => <PersonCell name={u.name} avatarUrl={u.avatarUrl} /> },
    { id: 'email', header: 'Email', width: 260, value: u => u.email },
    { id: 'base', header: 'Base role', width: 140, value: u => (u.role === 'admin' ? 'Admin' : u.role === 'instructor' ? 'Instructor' : u.role) },
    { id: 'custom', header: 'Custom role', width: 220, value: u => roles.find(r => r.id === customRoleId(u))?.name ?? 'No custom role', cell: u => <RoleSelect user={u} roles={roles} /> },
  ], [roles])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <KSearch label="Search name or email" value={search} onChange={setSearch} className="w-full sm:w-72" />
        <KSegment label="Base role" value={roleFilter} onChange={setRoleFilter} options={[['all', 'All'], ['instructor', 'Instructors'], ['admin', 'Admins']]} />
      </div>
      <DataGrid id="role-users" label="User assignments" server={server} columns={columns} rowId={u => u.id}
        exportName="role-assignments" empty={<KEmpty title="No users found" />} />
    </div>
  )
}

/* ── Name and description: a new role's, or one being changed ─────── */

function RoleForm({ role, onClose, onCreated }: { role: Role | null; onClose: () => void; onCreated: (id: string) => void }) {
  const createMutation = useCreateRole(), updateMutation = useUpdateRole()
  const [name, setName] = useState(role?.name ?? ''), [desc, setDesc] = useState(role?.description ?? ''), [error, setError] = useState('')
  const busy = createMutation.isPending || updateMutation.isPending
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const dto = { name: name.trim(), description: desc.trim() || undefined }
    try {
      if (role) await updateMutation.mutateAsync({ id: role.id, ...dto })
      else onCreated((await createMutation.mutateAsync(dto)).id)
      onClose()
    } catch (err) { setError(errorText(err) ?? (role ? 'Could not save the role.' : 'Could not create role.')) }
  }
  return (
    <KDialog open onClose={onClose} title={role ? 'Edit role' : 'New role'} small
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" type="submit" form="role-form" busy={busy}>{role ? 'Save' : 'Create role'}</KButton></>}>
      <form id="role-form" onSubmit={submit} className="grid gap-4">
        <KField label="Name" error={error || undefined}><KInput data-first-focus value={name} onChange={e => setName(e.target.value)} required /></KField>
        <KField label="Description" hint="Optional"><KInput value={desc} onChange={e => setDesc(e.target.value)} /></KField>
      </form>
    </KDialog>
  )
}

/* ── Main page ──────────────────────────────────────────────────── */

export default function RolesPage() {
  const router = useRouter(), toast = useToast()
  const { data: currentUser, isLoading: userLoading } = useCurrentUser()

  useEffect(() => {
    if (!userLoading && currentUser && currentUser.role !== 'super_admin') {
      router.replace('/')
    }
  }, [userLoading, currentUser, router])

  const { data: roles = [], isLoading } = useRoles()
  const permsMutation   = useUpdatePermissions()
  const deleteMutation  = useDeleteRole()

  /* Tab state */
  const [tab] = useQueryState<TabKey>('tab', 'roles')

  /* Selected role */
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedRole = roles.find(r => r.id === selectedId) ?? null

  /* Auto-select first role when list loads */
  useEffect(() => {
    if (!selectedId && roles.length > 0) setSelectedId(roles[0].id)
  }, [roles, selectedId])

  /* Matrix draft */
  const [draft, setDraft]           = useState<ResourcePermission[]>([])
  const [draftDirty, setDraftDirty] = useState(false)

  useEffect(() => {
    if (selectedRole) { setDraft(permissionsFromRole(selectedRole)); setDraftDirty(false) }
  }, [selectedRole?.id])

  /* The name form: a new role's, or this one's */
  const [form, setForm] = useState<{ role: Role | null } | null>(null)

  /* Permissions save */
  const [saveOk,  setSaveOk]         = useState(false)
  const [saveErr, setSaveErr]        = useState<string | null>(null)
  const [deletingId, setDeletingId]  = useState<string | null>(null)

  /* ── Handlers ── */

  const handleSavePermissions = async () => {
    if (!selectedRole) return
    setSaveErr(null)
    try {
      await permsMutation.mutateAsync({ id: selectedRole.id, permissions: draft })
      setDraftDirty(false)
      setSaveOk(true)
      setTimeout(() => setSaveOk(false), 2500)
    } catch (err) {
      setSaveErr(errorText(err) ?? 'Failed to save permissions.')
    }
  }

  const handleDelete = async (role: Role) => {
    if (role.isSystem) return
    if (!await ask(`Delete role "${role.name}"? Users with this role will have it removed.`, 'Delete')) return
    setDeletingId(role.id)
    try {
      await deleteMutation.mutateAsync(role.id)
      if (selectedId === role.id) setSelectedId(roles.find(r => r.id !== role.id)?.id ?? null)
    } catch (err) { toast.error('Could not delete the role', errorText(err)) } finally { setDeletingId(null) }
  }

  /* ── Render ── */

  /* Editable for every role except the unrestricted Super Admin. */
  const readOnly = selectedRole?.name === 'Super Admin'

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Roles" note="What each role can do, page by page, and who has which role.">
        {tab === 'roles' && <KButton icon={<Plus size={16} />} onClick={() => setForm({ role: null })}>New role</KButton>}
      </KPageHeader>
      <KTabs label="Roles" value={tab} onChange={k => setQueryParams({ tab: k === 'roles' ? null : k, q: null, role: null, page: null })} tabs={[['roles', 'Roles and permissions'], ['users', 'User assignments']]} />

      {tab === 'users' ? <UsersTab roles={roles} /> : isLoading ? <div className="flex justify-center py-20"><Spinner size={24} /></div> : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[250px_minmax(0,1fr)]">
          {/* A long list beside the table; a picker over it where there is no room for both. */}
          <KSelect aria-label="Role" value={selectedId ?? ''} onChange={e => setSelectedId(e.target.value)} className="xl:hidden">{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</KSelect>
          <ul aria-label="Roles" className="hidden grid-cols-[minmax(0,1fr)] gap-1 rounded-[14px] border border-k-line bg-k-card p-1.5 xl:grid">
            {roles.map(role => (
              <li key={role.id}>
                <button type="button" aria-pressed={role.id === selectedId} onClick={() => setSelectedId(role.id)} className={cn('flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-left', role.id === selectedId ? 'bg-k-tint text-k-link' : 'hover:bg-k-raise')}>
                  <RoleIcon role={role} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{role.name}</span>{role.description && <span className="block truncate text-[13px] text-k-mute">{role.description}</span>}</span>
                </button>
              </li>
            ))}
          </ul>

          <section className="min-w-0 rounded-[14px] border border-k-line bg-k-card p-4 sm:p-5">
            {!selectedRole ? <KEmpty icon={<ShieldCheck size={28} />} title="Select a role to edit its permissions" /> : (
              <>
                <div className="mb-4 flex flex-wrap items-start gap-2">
                  <div className="min-w-[180px] flex-1">
                    <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">{selectedRole.name}{selectedRole.isSystem && <KStatus tone="grey">Built in</KStatus>}</h2>
                    <p className="text-k-mute">{readOnly ? 'Always has full access.' : selectedRole.description}</p>
                  </div>
                  {!selectedRole.isSystem && <>
                    <KButton small icon={<Edit2 size={14} />} onClick={() => setForm({ role: selectedRole })} className="max-md:min-h-11">Edit name</KButton>
                    <KButton small tone="danger" busy={deletingId === selectedRole.id} icon={<Trash2 size={14} />} onClick={() => void handleDelete(selectedRole)} className="max-md:min-h-11">Delete</KButton>
                  </>}
                </div>
                <PermissionMatrix permissions={draft} onChange={p => { setDraft(p); setDraftDirty(true); setSaveOk(false); setSaveErr(null) }} readOnly={readOnly} />
                {!readOnly && (
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <KButton tone="main" busy={permsMutation.isPending} disabled={!draftDirty} icon={saveOk ? <Check size={16} /> : <Save size={16} />} onClick={() => void handleSavePermissions()}>{saveOk ? 'Saved' : 'Save permissions'}</KButton>
                    {draftDirty && <KButton tone="quiet" onClick={() => { setDraft(permissionsFromRole(selectedRole)); setDraftDirty(false) }}>Discard changes</KButton>}
                    {saveErr && <p role="alert" className="text-[13px] text-k-red">{saveErr}</p>}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
      {form && <RoleForm role={form.role} onClose={() => setForm(null)} onCreated={setSelectedId} />}
    </div>
  )
}
