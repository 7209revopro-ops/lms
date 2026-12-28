'use client'

import { useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import type { AuditLog } from '@/lib/api/auditlogs'
import { EnterSearch, Facts, logTime } from '@/components/logs/LogSummary'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { KFilters, DataGrid, KButton, KDialog, KEmpty, KPageHeader, KSelect, KStatus, useServerRows, type GridColumn, type KTone } from '@/components/kit'

/* By the verb after the dot: something made or opened, changed, taken back, or gone. */
const TONE: Record<string, KTone> = {
  create: 'green', publish: 'green', update: 'blue', repeat: 'blue', unpublish: 'amber', archive: 'amber', roleChange: 'amber', delete: 'red', deactivate: 'red',
}
const toneOf = (action: string) => TONE[action.split('.').pop() ?? ''] ?? 'grey'
const roleOf = (r: string) => { const w = r.replace(/_/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1) }

const ENTITIES = ['course', 'category', 'user', 'review', 'order', 'coupon', 'lesson']
const ACTIONS = [
  'course.create', 'course.update', 'course.delete', 'course.publish', 'course.unpublish',
  'category.create', 'category.update', 'category.delete',
  'user.roleChange', 'user.deactivate', 'review.delete',
  'bulk.publish', 'bulk.archive',
  'liveclass.create', 'liveclass.update', 'liveclass.delete', 'liveclass.repeat',
]

const NEWEST = { id: 'time', dir: 'desc' } as const   // the order the server gives
const COLUMNS: GridColumn<AuditLog>[] = [
  { id: 'actor', header: 'Who', main: true, width: 240, value: l => l.actorEmail },
  { id: 'time', header: 'Time', type: 'date', width: 185, value: l => isoToDatetimeLocal(l.createdAt), text: l => logTime(l.createdAt) },
  { id: 'action', header: 'Action', width: 190, value: l => l.action, cell: l => <KStatus tone={toneOf(l.action)}>{l.action}</KStatus> },
  { id: 'entity', header: 'Changed', width: 140, value: l => l.entity },
  { id: 'record', header: 'Record', width: 110, value: l => (l.entityId ? `#${l.entityId.slice(-6)}` : ''), cell: l => l.entityId ? <span title={l.entityId} className="font-mono text-[13px]">#{l.entityId.slice(-6)}</span> : <span className="text-k-mute">—</span> },
  { id: 'role', header: 'Role', width: 130, value: l => roleOf(l.actorRole) },
  { id: 'ip', header: 'IP address', width: 150, value: l => l.ip },
]

export default function AuditLogsPage() {
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [action, setAction]   = useQueryState('action', '')
  const [entity, setEntity]   = useQueryState('entity', '')
  const [actorId, setActorId] = useQueryState('actor', '')

  const server = useServerRows<AuditLog>({ id: 'audit-logs', queryKey: ['audit-logs'], url: '/audit-logs', params: { action: action || undefined, entity: entity || undefined, actorId: actorId || undefined } })
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<AuditLog | null>(null)   // stays while the panel leaves the screen

  const clearAll  = () => setQueryParams({ action: null, entity: null, actor: null })
  const hasFilter = !!action || !!entity || !!actorId

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Audit logs" note="Every admin action. This record cannot be changed.">
        <KButton icon={<RefreshCw size={15} />} busy={server.fetching} onClick={server.refetch}>Refresh</KButton>
      </KPageHeader>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <EnterSearch label="Person's account id, then Enter" value={actorId} onApply={setActorId} />
          <KFilters on={[action, entity].filter(Boolean).length}>
          <KSelect aria-label="Action" value={action} onChange={e => setAction(e.target.value)} className="sm:w-auto">
            <option value="">All actions</option>{ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
          </KSelect>
          <KSelect aria-label="What was changed" value={entity} onChange={e => setEntity(e.target.value)} className="sm:w-auto">
            <option value="">Everything changed</option>{ENTITIES.map(e => <option key={e} value={e}>{e}</option>)}
          </KSelect>
          </KFilters>
          {hasFilter && <KButton tone="quiet" icon={<X size={15} />} onClick={clearAll}>Clear filters</KButton>}
        </div>

        <DataGrid id="audit-logs" label="Audit logs" server={server} sort={NEWEST} columns={COLUMNS} rowId={l => l.id} onOpen={l => { setShown(l); setOpen(true) }}
          exportName="audit-logs"
          empty={<KEmpty title="No audit log entries found" action={hasFilter && <KButton onClick={clearAll}>Clear filters</KButton>} />} />
      </div>

      <KDialog side open={open} onClose={() => setOpen(false)} title={shown?.action ?? ''}>
        {shown && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <Facts rows={[
              ['Who', shown.actorEmail], ['Role', roleOf(shown.actorRole)], ['Account id', <span key="a" className="font-mono text-[13px]">{shown.actorId}</span>],
              ['Time', logTime(shown.createdAt)], ['Changed', shown.entity], !!shown.entityId && ['Record', <span key="r" className="font-mono text-[13px]">{shown.entityId}</span>], ['IP address', shown.ip],
            ]} />
            {shown.meta && Object.keys(shown.meta).length > 0
              ? <div><h3 className="mb-1.5 font-bold">Details</h3><pre className="overflow-x-auto rounded-[10px] bg-k-raise p-3 font-mono text-[13px] leading-relaxed">{JSON.stringify(shown.meta, null, 2)}</pre></div>
              : <p className="text-k-mute">Nothing more was recorded.</p>}
          </div>
        )}
      </KDialog>
    </div>
  )
}
