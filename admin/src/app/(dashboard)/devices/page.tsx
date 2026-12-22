'use client'

import { useState } from 'react'
import { Check, X, RotateCcw } from 'lucide-react'
import {
  useApproveDevice, useRevokeDevice, useDeviceLimit, useSetDeviceLimit,
  type DeviceView,
} from '@/lib/api/devices'
import { useCurrentUser } from '@/lib/api/user'
import { useToast } from '@/store/ui.store'
import { CsTag } from '@/components/ui/CsTag'
import { DataGrid, KButton, KEmpty, KPageHeader, KStatus, KPager, KSwitch, useServerRows, type GridColumn, type KTone } from '@/components/kit'
import { csColumn, dayText, errorText, stamp } from '@/components/viewers/parts'

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const s = Math.floor((Date.now() - then) / 1000)
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24); return d < 30 ? `${d}d ago` : new Date(iso).toLocaleDateString()
}

const STATUS: Record<DeviceView['status'], readonly [KTone, string]> = { approved: ['green', 'Approved'], pending: ['amber', 'Pending'], revoked: ['grey', 'Revoked'] }

/* The master switch.

   Shown to every admin, operable only by a super admin: the limit is one
   global setting across every academy, so a Dubai admin turning it off would
   be turning it off for Bangalore too. An org admin sees the state and who
   set it, with the control itself disabled and the reason on the tooltip —
   which is more use than hiding it, because the first question an admin asks
   about an empty approval queue is whether the feature is even on.

   The server enforces the same rule; this is the explanation, not the guard. */
function LimitSwitch() {
  const { data: user } = useCurrentUser()
  const { data: state, isLoading } = useDeviceLimit()
  const setLimit = useSetDeviceLimit()
  const toast = useToast()

  const isSuper = user?.role === 'super_admin'
  const enabled = state?.enabled ?? true

  async function flip() {
    if (!isSuper || setLimit.isPending) return
    try {
      const next = await setLimit.mutateAsync(!enabled)
      toast.success(next.enabled
        ? 'Device limit is back on'
        : 'Device limit is off: students can sign in on any device')
    } catch (err: unknown) {
      toast.error(errorText(err) ?? 'Could not change the setting.')
    }
  }

  if (isLoading) return null

  return (
    <section aria-label="Two-device limit" className="flex items-start justify-between gap-4 rounded-[14px] border border-k-line bg-k-card p-4">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold">Two-device limit <KStatus tone={enabled ? 'green' : 'amber'}>{enabled ? 'On' : 'Off'}</KStatus></p>
        <p className="mt-1 text-[13px] text-k-mute">
          {enabled
            ? 'Students are held to two approved devices. New devices appear below for approval.'
            : 'Students can sign in on any device. Nothing is blocked and no new device requests are recorded.'}
          {state?.updatedByName && ` Last changed by ${state.updatedByName}${state.updatedAt ? `, ${timeAgo(state.updatedAt)}` : ''}.`}
          {!isSuper && ' Only a super admin can change this. It applies to every academy.'}
        </p>
      </div>
      <span title={isSuper ? (enabled ? 'Turn the limit off' : 'Turn the limit back on') : 'Only a super admin can change this'} className="flex min-h-11 flex-none items-center">
        <KSwitch label="Two-device limit" checked={enabled} disabled={!isSuper || setLimit.isPending} onChange={() => void flip()} />
      </span>
    </section>
  )
}

export default function DevicesPage() {
  const server = useServerRows<DeviceView>({ id: 'devices', queryKey: ['admin', 'devices'], url: '/admin/devices' })
  /* The ones waiting have a list of their own, whatever page the table is on. */
  const waiting = useServerRows<DeviceView>({ id: 'devices-waiting', queryKey: ['admin', 'devices', 'waiting'], url: '/admin/devices', params: { status: 'pending' }, pageKey: 'wpage' }), pending = waiting.rows
  const approve = useApproveDevice()
  const revoke = useRevokeDevice()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)

  async function act(id: string, action: 'approve' | 'revoke') {
    setBusy(id)
    try {
      if (action === 'approve') await approve.mutateAsync(id)
      else await revoke.mutateAsync(id)
      toast.success(action === 'approve' ? 'Device approved' : 'Device revoked')
    } catch (err: unknown) {
      toast.error(errorText(err) ?? 'Could not update the device.')
    } finally {
      setBusy(null)
    }
  }

  const buttons = (d: DeviceView) => {
    const atLimit = d.ownerApproved >= 2
    if (d.status === 'approved') return <KButton small disabled={busy === d.id} icon={<X size={14} />} onClick={() => void act(d.id, 'revoke')} className="max-md:min-h-11">Revoke</KButton>
    return <>
      <KButton small disabled={busy === d.id || atLimit} title={atLimit ? "Revoke one of this student's devices first" : undefined} icon={d.status === 'pending' ? <Check size={14} className="text-k-green" /> : <RotateCcw size={14} />}
        onClick={() => void act(d.id, 'approve')} className="max-md:min-h-11">{d.status === 'pending' ? 'Approve' : 'Approve again'}</KButton>
      {d.status === 'pending' && <KButton small tone="danger" disabled={busy === d.id} icon={<X size={14} />} onClick={() => void act(d.id, 'revoke')} className="max-md:min-h-11">Deny</KButton>}
    </>
  }

  const columns: GridColumn<DeviceView>[] = [
    { id: 'name', header: 'Student', main: true, width: 200, value: d => d.name ?? d.email },
    { id: 'device', header: 'Device', width: 190, value: d => d.label ?? 'Unknown device' },
    { id: 'status', header: 'Status', width: 185, value: d => STATUS[d.status][1] + (d.isMain ? ', main' : ''), cell: d => <span className="flex items-center gap-1.5"><KStatus tone={STATUS[d.status][0]}>{STATUS[d.status][1]}</KStatus>{d.isMain && <KStatus tone="blue">Main</KStatus>}</span> },
    { id: 'seen', header: 'Last seen', type: 'date', width: 130, value: d => stamp(d.lastSeenAt), text: d => dayText(d.lastSeenAt), cell: d => (d.lastSeenAt ? <span title={new Date(d.lastSeenAt).toLocaleString()}>{timeAgo(d.lastSeenAt)}</span> : <span className="text-k-mute">—</span>) },
    { id: 'actions', header: 'Actions', noFilter: true, width: 210, value: () => '', cell: d => <span className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>{buttons(d)}</span> },
    { id: 'email', header: 'Email', width: 240, value: d => d.email },
    { id: 'phone', header: 'Phone', width: 150, value: d => d.phone },
    { id: 'ip', header: 'IP address', width: 140, value: d => d.ip },
    { id: 'asked', header: 'Added', type: 'date', width: 130, value: d => stamp(d.createdAt), text: d => dayText(d.createdAt) },
    csColumn<DeviceView>(),
  ]

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Devices" note="Students may use two devices. The first is approved by itself, a second needs your approval here. Revoking a device frees a place and ends its session within minutes." />
      <LimitSwitch />

      {!waiting.loading && !waiting.error && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
          <h2 className="text-base font-bold">Waiting for approval{waiting.total ? ` (${waiting.total})` : ''}</h2>
          {pending.length === 0 ? <p className="rounded-[14px] border border-k-line bg-k-card p-4 text-k-mute">No devices waiting for approval.</p> : (
            <ul className="divide-y divide-k-line rounded-[14px] border border-k-line bg-k-card">
              {pending.map(d => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{d.name ?? d.email}</p>
                    <p className="break-words text-[13px] text-k-mute">{[d.email, d.phone, d.label ?? 'Unknown device', d.ip].filter(Boolean).join(', ')}. Asked {timeAgo(d.createdAt)}.</p>
                    {d.ownerApproved >= 2 && <p className="text-[13px] font-semibold text-k-amber">Already has two approved devices. Revoke one of them first.</p>}
                    <CsTag cs={d.tetraCs} />
                  </div>
                  <div className="flex flex-none items-center gap-2">{buttons(d)}</div>
                </li>
              ))}
            </ul>
          )}
          <KPager id="devices-waiting" label="devices waiting" server={waiting} />
        </section>
      )}

      <section className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
        <h2 className="text-base font-bold">All devices</h2>
        <DataGrid id="devices" label="Devices" server={server} columns={columns} rowId={d => d.id}
          exportName="devices" empty={<KEmpty title="No devices yet" />} />
      </section>
    </div>
  )
}
