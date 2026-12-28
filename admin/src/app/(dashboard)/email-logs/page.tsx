'use client'

import { useMemo, useState } from 'react'
import { Inbox, Paperclip, RefreshCw, X } from 'lucide-react'
import { useEmailLogSummary, useEmailLogHtml, useSendEmailNow, type EmailLog, type EmailLogStatus } from '@/lib/api/emailLogs'
import { DateRange, EnterSearch, Facts, LOG_STATUS, LogSummary, logTime } from '@/components/logs/LogSummary'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { useCurrentUser } from '@/lib/api/user'
import { useToast } from '@/store/ui.store'
import { KFilters, DataGrid, KButton, KDialog, KEmpty, KNotice, KPageHeader, KSelect, KStatus, useServerRows, type GridColumn } from '@/components/kit'

const priorityOf = (l: EmailLog) => ((l.priority ?? 0) >= 20 ? 'Urgent' : (l.priority ?? 0) > 0 ? 'Priority' : '')
/* sentAt when it went out, createdAt (queued) otherwise. */
const timeOf = (l: EmailLog) => l.sentAt ?? l.createdAt

export default function EmailLogsPage() {
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [status, setStatus] = useQueryState<EmailLogStatus | ''>('status', '')
  const [q, setQ]           = useQueryState('q', '')
  const [from]              = useQueryState('from', '')
  const [until]             = useQueryState('to', '')
  const { data: me } = useCurrentUser()
  const toast = useToast()

  /* The search box matches the recipient OR the subject. */
  const server = useServerRows<EmailLog>({ id: 'email-logs', queryKey: ['admin', 'email-logs'], url: '/email-logs', params: { status: status || undefined, q: q || undefined, from: from || undefined, until: until || undefined } })
  const summary = useEmailLogSummary()
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<EmailLog | null>(null)   // stays while the box leaves the screen

  const clearAll  = () => setQueryParams({ status: null, q: null, from: null, to: null })
  const hasFilter = !!status || !!q || !!from || !!until

  /* Send this one email now, past the queue: a waiting, failed or stopped one.
     Super admin only: a sub admin reads their students' mail log, nothing more. */
  const canSend = me?.role === 'super_admin'
  const send = useSendEmailNow()
  const [sending, setSending] = useState<string[]>([])
  const sendNow = async (l: EmailLog) => {
    setSending(ids => [...ids, l.id])
    try { await send.mutateAsync(l.id); toast.success('Email sent', l.to) }
    catch (e) { toast.error('Not sent', (e as any)?.response?.data?.error?.message) }
    finally { setSending(ids => ids.filter(id => id !== l.id)) }
  }

  const columns = useMemo<GridColumn<EmailLog>[]>(() => [
    { id: 'to', header: 'To', main: true, width: 230, value: l => l.to },
    { id: 'time', header: 'Sent', type: 'date', width: 185, value: l => isoToDatetimeLocal(timeOf(l)), text: l => logTime(timeOf(l)) },
    { id: 'subject', header: 'Subject', width: 320, value: l => l.subject },
    { id: 'status', header: 'Status', width: 115, value: l => LOG_STATUS[l.status].label, cell: l => <KStatus tone={LOG_STATUS[l.status].tone}>{LOG_STATUS[l.status].label}</KStatus> },
    ...(canSend ? [{
      id: 'actions', header: 'Actions', noFilter: true, width: 120, value: () => '',
      cell: (l: EmailLog) => l.status !== 'sent' && <span onClick={e => e.stopPropagation()}><KButton small className="max-md:min-h-11" busy={sending.includes(l.id)} onClick={() => void sendNow(l)}>Send now</KButton></span>,
    } satisfies GridColumn<EmailLog>] : []),
    { id: 'error', header: 'Error', width: 230, value: l => l.lastError, cell: l => l.lastError ? <span title={l.lastError} className="text-k-red">{l.lastError}</span> : <span className="text-k-mute">—</span> },
    { id: 'attempts', header: 'Attempts', type: 'number', width: 115, value: l => l.attempts },
    { id: 'priority', header: 'Priority', width: 115, value: priorityOf, cell: l => priorityOf(l) ? <span title="Sent before any other email"><KStatus tone={priorityOf(l) === 'Urgent' ? 'amber' : 'blue'}>{priorityOf(l)}</KStatus></span> : <span className="text-k-mute">—</span> },
    { id: 'files', header: 'Files', width: 100, value: l => l.attachments?.map(a => a.filename).join(', '), cell: l => l.attachments?.length ? <span title={l.attachments.map(a => a.filename).join(', ')} className="inline-flex items-center gap-1.5"><Paperclip size={14} aria-hidden className="text-k-mute" />{l.attachments.length}</span> : <span className="text-k-mute">—</span> },
    { id: 'via', header: 'Sent via', width: 150, value: l => l.sentVia },
  ], [canSend, sending]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Email logs" note="Every email the platform has queued: sent, pending or failed.">
        <KButton icon={<RefreshCw size={15} />} busy={server.fetching} onClick={() => { server.refetch(); void summary.refetch() }}>Refresh</KButton>
      </KPageHeader>

      <LogSummary data={summary.data} onPick={setStatus} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <EnterSearch label="Recipient or subject, then Enter" value={q} onApply={setQ} />
          <KFilters on={[status, from || until].filter(Boolean).length}>
          <KSelect aria-label="Status" value={status} onChange={e => setStatus(e.target.value as EmailLogStatus | '')} className="sm:w-auto">
            <option value="">All statuses</option><option value="sent">Sent</option><option value="pending">Pending</option><option value="failed">Failed</option>
          </KSelect>
          <DateRange from={from} until={until} onChange={(f, u) => setQueryParams({ from: f || null, to: u || null })} />
          </KFilters>
          {hasFilter && <KButton tone="quiet" icon={<X size={15} />} onClick={clearAll}>Clear filters</KButton>}
        </div>

        <DataGrid id="email-logs" label="Email logs" server={server} columns={columns} rowId={l => l.id} onOpen={l => { setShown(l); setOpen(true) }}
          exportName="email-logs"
          empty={<KEmpty icon={<Inbox size={26} />} title={hasFilter ? 'No emails match these filters' : 'No emails yet'} action={hasFilter && <KButton onClick={clearAll}>Clear filters</KButton>} />} />
      </div>

      <KDialog open={open} onClose={() => setOpen(false)} title={shown?.subject ?? ''}>{shown && <EmailView log={shown} />}</KDialog>
    </div>
  )
}

function EmailView({ log }: { log: EmailLog }) {
  const html = useEmailLogHtml(log.id)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Facts rows={[
        ['To', log.to],
        ['Status', <KStatus key="s" tone={LOG_STATUS[log.status].tone}>{LOG_STATUS[log.status].label}</KStatus>],
        [log.sentAt ? 'Sent' : 'Queued', logTime(timeOf(log))],
        !!log.attachments?.length && ['Files', log.attachments.map(a => a.filename).join(', ')],
        !!log.lastError && ['Error', <span key="e" className="text-k-red">{log.lastError}</span>],
      ]} />
      {html.isLoading ? <div role="status" aria-label="Loading the email" className="h-[420px] animate-pulse rounded-[10px] bg-k-raise" />
        : html.isError ? <KNotice tone="red" action={<KButton small onClick={() => void html.refetch()}>Try again</KButton>}>Could not load this email.</KNotice>
        /* sandbox="" (no tokens): renders the email's layout/CSS but
           runs no scripts, forms or same-origin access: a rendered
           preview of our own transactional HTML, inert either way. White, as in an inbox. */
        : <iframe sandbox="" srcDoc={html.data ?? ''} title={`Email preview: ${log.subject}`} className="h-[420px] w-full rounded-[10px] border border-k-line bg-white" />}
    </div>
  )
}
