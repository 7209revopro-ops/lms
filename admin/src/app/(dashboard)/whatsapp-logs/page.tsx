'use client'

/* ─────────────────────────────────────────────────────────────
   WhatsApp Logs — every template message the platform has sent: who it went
   to, the message as they read it, and whether it went (sent = WhatsApp
   accepted it; delivered / read are not reported to us). super_admin; a sub_admin sees their students' messages (links masked).
───────────────────────────────────────────────────────────── */
import { useState } from 'react'
import { Check, Copy, Inbox, RefreshCw, X } from 'lucide-react'
import {
  useWhatsAppLogSummary, useWhatsAppTemplates, type WhatsAppLog, type WhatsAppLogStatus,
} from '@/lib/api/whatsappLogs'
import { DateRange, EnterSearch, Facts, LOG_STATUS, LogSummary, logTime } from '@/components/logs/LogSummary'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { KFilters, DataGrid, KButton, KDialog, KEmpty, KPageHeader, KSelect, KStatus, useServerRows, type GridColumn, type KTone } from '@/components/kit'

const phoneOf = (l: WhatsAppLog) => `+${l.to}`
const timeOf = (l: WhatsAppLog) => l.sentAt ?? l.createdAt
const nameOf = (l: WhatsAppLog) => l.person?.name ?? 'Unknown number'
const lineOf = (l: WhatsAppLog) => (l.text ?? l.values.map(v => v.value).join(', ')).replace(/\*/g, '').replace(/\s+/g, ' ')

const LOGIN_STATE: Record<NonNullable<WhatsAppLog['login']>['state'], { label: string; tone: KTone }> = {
  valid: { label: 'Works', tone: 'green' }, used_up: { label: 'Sign-ins used up', tone: 'amber' }, expired: { label: 'Expired', tone: 'grey' },
}

/* A one-tap button's real link — plain text with Copy, never a clickable link:
   opening it signs that browser in as the student (and a join link records
   them joined). Where it stands comes from the code itself. */
function LoginLink({ log }: { log: WhatsAppLog }) {
  const [copied, setCopied] = useState(false)
  const l = log.login!, st = LOGIN_STATE[l.state]
  const copy = async () => {
    try { await navigator.clipboard.writeText(log.button!); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* select the text instead */ }
  }
  return (
    <div className="grid justify-items-start gap-2">
      <code className="select-all break-all font-mono text-[13px]">{log.button}</code>
      <KButton small className="max-md:min-h-11" icon={copied ? <Check size={14} className="text-k-green" /> : <Copy size={14} />} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</KButton>
      <KStatus tone={st.tone}>{st.label}</KStatus>
      <p className="text-[13px] text-k-mute">
        {l.kind === 'join' ? 'Join link' : 'Sign-in link'}{l.expiresAt && `, ${l.state === 'expired' ? 'expired' : 'until'} ${logTime(l.expiresAt)}`}, {l.signIns} of {l.maxSignIns} sign-ins used.
      </p>
      {l.state !== 'expired' && <p className="text-[13px] text-k-amber">Opening this signs that browser in as {log.person?.name ?? 'this student'}{l.kind === 'join' ? ' and marks them joined' : ''}.</p>}
    </div>
  )
}

/* The message as they read it, its values, and its button. */
function MessageView({ log }: { log: WhatsAppLog }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="rounded-[14px] rounded-tl-[4px] bg-k-green-bg px-4 py-3 leading-relaxed">
        {log.text
          ? <p className="whitespace-pre-wrap break-words">{log.text.replace(/\*([^*]+)\*/g, '$1')}</p>
          : <p className="text-k-ink2">The wording of this template is kept by WhatsApp. Its values are below.</p>}
        {log.button && <p className="mt-2 border-t border-k-line pt-2 text-center font-semibold text-k-link">Button</p>}
      </div>
      <Facts rows={[
        ['To', `${nameOf(log)}, ${phoneOf(log)}`],
        ['Status', <KStatus key="s" tone={LOG_STATUS[log.status].tone}>{LOG_STATUS[log.status].label}</KStatus>],
        [log.sentAt ? 'Sent' : 'Queued', logTime(timeOf(log))],
        !!log.lastError && ['Error', <span key="e" className="text-k-red">{log.lastError}</span>],
        ...log.values.map((v): [string, string] => [v.name, v.value]),
        !!log.button && ['Button', log.login ? <LoginLink key="b" log={log} /> : <span key="b" className="break-all">{log.button}</span>],
        ['Template', <span key="t" className="font-mono text-[13px]">{log.templateName}</span>],
        !!log.waMessageId && ['WhatsApp id', <span key="w" className="break-all font-mono text-[13px]">{log.waMessageId}</span>],
      ]} />
    </div>
  )
}

const COLUMNS: GridColumn<WhatsAppLog>[] = [
  { id: 'to', header: 'To', main: true, width: 200, value: nameOf },
  { id: 'phone', header: 'Phone', width: 155, value: phoneOf },
  { id: 'time', header: 'Sent', type: 'date', width: 185, value: l => isoToDatetimeLocal(timeOf(l)), text: l => logTime(timeOf(l)) },
  { id: 'status', header: 'Status', width: 115, value: l => LOG_STATUS[l.status].label, cell: l => <KStatus tone={LOG_STATUS[l.status].tone}>{LOG_STATUS[l.status].label}</KStatus> },
  { id: 'message', header: 'Message', width: 200, value: l => l.label },
  { id: 'text', header: 'Text', width: 340, value: lineOf, cell: l => <span className="max-sm:line-clamp-3">{lineOf(l)}</span> },
  { id: 'attempts', header: 'Attempts', type: 'number', width: 115, value: l => l.attempts },
  { id: 'error', header: 'Error', width: 230, value: l => l.lastError, cell: l => l.lastError ? <span title={l.lastError} className="text-k-red">{l.lastError}</span> : <span className="text-k-mute">—</span> },
]

export default function WhatsAppLogsPage() {
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [status, setStatus]     = useQueryState<WhatsAppLogStatus | ''>('status', '')
  const [template, setTemplate] = useQueryState('template', '')
  const [q, setQ]               = useQueryState('q', '')
  const [from]                  = useQueryState('from', '')
  const [until]                 = useQueryState('to', '')

  const server = useServerRows<WhatsAppLog>({ id: 'whatsapp-logs', queryKey: ['admin', 'whatsapp-logs'], url: '/whatsapp-logs', params: { status: status || undefined, template: template || undefined, q: q || undefined, from: from || undefined, until: until || undefined } })
  const summary = useWhatsAppLogSummary()
  const { data: templates = [] } = useWhatsAppTemplates()
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<WhatsAppLog | null>(null)   // stays while the panel leaves the screen

  const clearAll = () => setQueryParams({ status: null, template: null, q: null, from: null, to: null })
  const hasFilter = !!(status || template || q || from || until)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="WhatsApp logs" note="Every WhatsApp message the platform has sent. “Sent” means WhatsApp accepted it; sent messages are kept 30 days.">
        <KButton icon={<RefreshCw size={15} />} busy={server.fetching} onClick={() => { server.refetch(); void summary.refetch() }}>Refresh</KButton>
      </KPageHeader>

      <LogSummary data={summary.data} onPick={setStatus} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <EnterSearch label="Phone, name or email, then Enter" value={q} onApply={setQ} />
          <KFilters on={[status, template, from || until].filter(Boolean).length} onClear={clearAll}>
          <KSelect aria-label="Status" value={status} onChange={e => setStatus(e.target.value as WhatsAppLogStatus | '')} className="sm:w-auto">
            <option value="">All statuses</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="pending">Pending</option>
          </KSelect>
          <KSelect aria-label="Message" value={template} onChange={e => setTemplate(e.target.value)} className="sm:w-auto sm:max-w-[260px]">
            <option value="">All messages</option>
            {templates.map(t => <option key={t.name} value={t.name}>{t.label}</option>)}
          </KSelect>
          <DateRange from={from} until={until} onChange={(f, u) => setQueryParams({ from: f || null, to: u || null })} />
          </KFilters>
          {hasFilter && <KButton tone="quiet" icon={<X size={15} />} onClick={clearAll}>Clear filters</KButton>}
        </div>

        <DataGrid id="whatsapp-logs" label="WhatsApp logs" server={server} columns={COLUMNS} rowId={l => l.id} onOpen={l => { setShown(l); setOpen(true) }}
          exportName="whatsapp-logs"
          empty={<KEmpty icon={<Inbox size={26} />} title={hasFilter ? 'No messages match these filters' : 'No WhatsApp messages yet'} action={hasFilter && <KButton onClick={clearAll}>Clear filters</KButton>} />} />
      </div>

      <KDialog side open={open} onClose={() => setOpen(false)} title={shown?.label ?? ''}>{shown && <MessageView key={shown.id} log={shown} />}</KDialog>
    </div>
  )
}
