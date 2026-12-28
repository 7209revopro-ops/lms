'use client'
import { useMemo } from 'react'
import { ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { useDeleteExpressMember, useToggleExpressMember, type ExpressMember, type ExpressMemberStatus } from '@/lib/api/expressMembers'
import { useCurrentUser } from '@/lib/api/user'
import { useSettled } from '@/hooks/useSettled'
import { useToast } from '@/store/ui.store'
import { DataGrid, KEmpty, KIconButton, KStatus, ask, useServerRows, type GridColumn } from '@/components/kit'
import { PersonCell, csColumn, dayText, errorText, stamp } from './parts'

/** Express accounts, on their own page and under Requests. */
export function ExpressTable({ status, search }: { status: ExpressMemberStatus; search: string }) {
  const asked = useSettled(search.trim())
  const server = useServerRows<ExpressMember>({ id: 'express-members', queryKey: ['admin', 'express-members'], url: '/admin/express-members', params: { status, ...(asked ? { search: asked } : {}) } })
  const columns = useMemo<GridColumn<ExpressMember>[]>(() => [
    { id: 'name', header: 'Member', main: true, width: 220, value: m => m.name, cell: m => <PersonCell name={m.name} avatarUrl={m.avatarUrl} /> },
    { id: 'email', header: 'Email', width: 250, value: m => m.email },
    { id: 'country', header: 'Country', width: 150, value: m => m.country },
    { id: 'joined', header: 'Signed up', type: 'date', width: 135, value: m => stamp(m.createdAt), text: m => dayText(m.createdAt) },
    { id: 'status', header: 'Status', width: 115, value: m => (m.isActive ? 'Active' : 'Blocked'), cell: m => <KStatus tone={m.isActive ? 'green' : 'red'}>{m.isActive ? 'Active' : 'Blocked'}</KStatus> },
    { id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '', cell: m => <Actions member={m} /> },
    csColumn<ExpressMember>(),
  ], [])
  return (
    <DataGrid id="express-members" label="Express members" server={server} columns={columns} rowId={m => m.id}
      sort={{ id: 'joined', dir: 'desc' }} exportName="express-members" empty={<KEmpty title={asked || status !== 'all' ? 'No members match' : 'No express members yet'} body={asked || status !== 'all' ? 'Try another name or fewer filters.' : undefined} />} />
  )
}

function Actions({ member: m }: { member: ExpressMember }) {
  const { data: me } = useCurrentUser()
  const toggle = useToggleExpressMember(), remove = useDeleteExpressMember(), toast = useToast()
  const flip = async () => {
    try { await toggle.mutateAsync(m.id); toast.success(m.isActive ? `${m.name} blocked` : `${m.name} unblocked`) }
    catch (err) { toast.error('Action failed', errorText(err)) }
  }
  const del = async () => {
    if (!await ask(`Delete ${m.name}? The account and all its data will be permanently removed.`, 'Delete')) return
    try { await remove.mutateAsync(m.id); toast.success('Member deleted', `${m.name}'s account has been removed.`) }
    catch (err) { toast.error('Delete failed', errorText(err)) }
  }
  return (
    <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      <KIconButton label={`${m.isActive ? 'Block' : 'Unblock'} ${m.name}`} disabled={toggle.isPending} onClick={() => void flip()} className="max-md:h-11 max-md:w-11">{m.isActive ? <ShieldOff size={16} /> : <ShieldCheck size={16} className="text-k-green" />}</KIconButton>
      {/* The server lets only an admin or a super admin delete one. */}
      {(me?.role === 'super_admin' || me?.role === 'admin') && <KIconButton label={`Delete ${m.name}`} disabled={remove.isPending} onClick={() => void del()} className="text-k-red max-md:h-11 max-md:w-11"><Trash2 size={16} /></KIconButton>}
    </span>
  )
}
