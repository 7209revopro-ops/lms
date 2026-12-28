'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Inbox, LifeBuoy, Send } from 'lucide-react'
import {
  supportKeys, useAdminTicket, useAdminReply, useSetTicketStatus,
  useSupportStats, useSupportPerformance,
  type SupportTicket, type SupportStatus,
  PROGRAM_LABELS, CATEGORY_LABELS,
} from '@/lib/api/support'
import { useCurrentUser } from '@/lib/api/user'
import { useQueryState } from '@/lib/useQueryState'
import { useSettled } from '@/hooks/useSettled'
import { useToast } from '@/store/ui.store'
import { CsTag } from '@/components/ui/CsTag'
import { KButton, KEmpty, KIconButton, KPageHeader, KPager, KSearch, KSegment, KSelect, KStatus, KTabs, useServerRows, type KTone } from '@/components/kit'
import { cn } from '@/lib/utils'

/* ─── helpers ──────────────────────────────────────── */
const fmtDate = (iso: string) => {
  const d = new Date(iso)
  const now = new Date()
  const diff = (now.getTime() - d.getTime()) / 1000
  if (diff < 60)    return 'just now'
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
const userOf = (t: SupportTicket) => (typeof t.userId === 'object' ? t.userId : null)

const STATUS: Record<SupportStatus, { label: string; tone: KTone }> = {
  open: { label: 'Open', tone: 'blue' }, pending: { label: 'Pending', tone: 'amber' }, resolved: { label: 'Resolved', tone: 'green' }, closed: { label: 'Closed', tone: 'grey' },
}
const STATUSES = Object.keys(STATUS) as SupportStatus[]
const CARD = 'rounded-[14px] border border-k-line bg-k-card'
const errorOf = (e: unknown) => (e as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message

/* ─── Ticket row ─────────────────────────────────────── */
function TicketRow({ ticket, active, onClick }: { ticket: SupportTicket; active: boolean; onClick: () => void }) {
  const user = userOf(ticket)
  return (
    <button type="button" onClick={onClick} aria-current={active || undefined} className={cn('block w-full rounded-[10px] px-3 py-2.5 text-left', active ? 'bg-k-tint' : 'hover:bg-k-raise')}>
      <span className="flex items-center gap-2">
        <span className={cn('min-w-0 flex-1 truncate', ticket.adminUnread ? 'font-bold' : 'font-semibold')}>{ticket.subject}</span>
        {ticket.adminUnread && <span className="flex-none text-[13px] font-semibold text-k-link">Unread</span>}
      </span>
      <span className="block truncate text-k-ink2">{user?.name ?? 'Unknown'}</span>
      <CsTag cs={user?.tetraCs} />
      <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-k-mute">
        <KStatus tone={STATUS[ticket.status].tone}>{STATUS[ticket.status].label}</KStatus>
        {ticket.program && <span>{PROGRAM_LABELS[ticket.program] ?? ticket.program}</span>}
        <span className="ml-auto">{fmtDate(ticket.lastMessageAt)}</span>
      </span>
    </button>
  )
}

/* ─── Thread panel ───────────────────────────────────── */
function ThreadPanel({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const { data: ticket, isLoading, refetch } = useAdminTicket(ticketId)
  const replyMut  = useAdminReply(ticketId)
  const statusMut = useSetTicketStatus(ticketId)
  const toast = useToast()
  const [draft, setDraft] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  /* The list itself, not scrollIntoView: that would move the page under a phone's heading too. */
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }) }, [ticket?.messages.length])

  const send = async () => {
    if (!draft.trim() || replyMut.isPending) return
    try { await replyMut.mutateAsync(draft.trim()); setDraft('') }
    catch (e) { toast.error('The reply was not sent', errorOf(e)) }
  }

  const back = <KIconButton label="Back to the tickets" onClick={onClose} className="-ml-2 h-11 w-11 lg:hidden"><ArrowLeft size={18} /></KIconButton>
  if (isLoading) return <div role="status" aria-label="Loading" className="grid gap-3 p-5">{[60, 40, 75].map(w => <span key={w} className="h-4 animate-pulse rounded bg-k-raise" style={{ width: `${w}%` }} />)}</div>
  if (!ticket) return <div className="p-3">{back}<KEmpty title="Could not load this ticket" action={<KButton onClick={() => void refetch()}>Try again</KButton>} /></div>

  const user = userOf(ticket)
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-none flex-wrap items-start gap-x-4 gap-y-3 border-b border-k-line px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 flex-1 basis-60 items-start gap-1">
          {back}
          <div className="min-w-0">
            <h2 className="break-words text-[17px] font-bold leading-snug">{ticket.subject}</h2>
            <p className="break-words text-k-ink2">{[user?.name ?? 'Unknown', user?.email].filter(Boolean).join(', ')}</p>
            <p className="text-[13px] text-k-mute">{[ticket.program && (PROGRAM_LABELS[ticket.program] ?? ticket.program), ticket.category && (CATEGORY_LABELS[ticket.category] ?? ticket.category)].filter(Boolean).join(', ')}</p>
            <CsTag cs={user?.tetraCs} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-[13px] font-semibold">Status
          <KSelect value={ticket.status} disabled={statusMut.isPending} className="w-auto max-md:h-11"
            onChange={e => statusMut.mutate(e.target.value as SupportStatus, { onError: err => toast.error('The status was not changed', errorOf(err)) })}>
            {STATUSES.map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
          </KSelect>
        </label>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:px-5">
        {ticket.messages.map((m, i) => {
          const fromAdmin = m.senderRole === 'admin'
          const sender = typeof m.senderId === 'object' ? m.senderId : null
          return (
            <div key={m._id ?? i} className={cn('flex', fromAdmin ? 'justify-end' : 'justify-start')}>
              <div className="min-w-0 max-w-[85%] sm:max-w-[75%]">
                <p className={cn('whitespace-pre-wrap break-words rounded-[14px] px-3.5 py-2.5', fromAdmin ? 'rounded-br-[4px] bg-k-tint' : 'rounded-bl-[4px] bg-k-raise')}>{m.body}</p>
                <p className={cn('mt-1 text-[13px] text-k-mute', fromAdmin && 'text-right')}>{fromAdmin ? (sender?.name ?? 'Support team') : (user?.name ?? 'Student')}, {fmtDate(m.createdAt)}</p>
              </div>
            </div>
          )
        })}
      </div>

      {ticket.status !== 'closed' ? (
        <div className="flex flex-none items-end gap-2.5 border-t border-k-line p-3 sm:px-5">
          <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} aria-label="Reply to this ticket" placeholder="Reply to this ticket"
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
            className="min-w-0 flex-1 resize-none rounded-[10px] border border-k-line bg-k-card px-3 py-2.5 text-sm text-k-ink placeholder:text-k-mute" />
          <KButton tone="main" icon={<Send size={16} />} busy={replyMut.isPending} disabled={!draft.trim()} onClick={() => void send()} className="max-md:min-h-11">Send</KButton>
        </div>
      ) : (
        <p className="flex-none border-t border-k-line p-4 text-center text-k-mute">This ticket is closed. Change the status above to reply.</p>
      )}
    </div>
  )
}

/* ─── Performance tab ────────────────────────────────── */
function PerformancePanel() {
  const { data, isLoading, refetch } = useSupportPerformance()
  if (isLoading) return <div role="status" aria-label="Loading" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map(n => <div key={n} className={cn(CARD, 'h-56 animate-pulse')} />)}</div>
  if (!data) return <div className={CARD}><KEmpty title="Could not load the performance" action={<KButton onClick={() => void refetch()}>Try again</KButton>} /></div>

  return (
    <section className="grid gap-4" aria-labelledby="perf">
      <div><h2 id="perf" className="text-lg font-bold">Team performance</h2><p className="text-k-mute">Tickets answered and resolved, by programme team.</p></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.map(prog => {
          const resolvedPct = prog.total > 0 ? Math.round((prog.resolved / prog.total) * 100) : 0
          return (
            <div key={prog.program} className={cn(CARD, 'p-5')}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold">{prog.label}</h3>
                {prog.unread > 0 && <KStatus tone="amber">{prog.unread} unread</KStatus>}
              </div>
              <div className="mt-3 flex justify-between"><span className="text-k-mute">Resolved</span><b className="tabular-nums">{resolvedPct}%</b></div>
              <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-k-raise"><div className="h-full rounded-full bg-k-blue" style={{ width: `${resolvedPct}%` }} /></div>
              <dl className="mt-4 grid grid-cols-4 gap-2">
                {([['Total', prog.total], ['Open', prog.open], ['Pending', prog.pending], ['Resolved', prog.resolved]] as const).map(([l, v]) => (
                  <div key={l} className="flex min-w-0 flex-col-reverse justify-end"><dt className="truncate text-[13px] text-k-mute">{l}</dt><dd className="text-lg font-bold tabular-nums">{v}</dd></div>
                ))}
              </dl>
              <p className="mt-3 flex justify-between border-t border-k-line pt-3"><span className="text-k-mute">Average first reply</span><b className="tabular-nums">{prog.responded > 0 ? `${prog.avgResponseHours}h` : '—'}</b></p>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/* ─── Main page ──────────────────────────────────────── */
const PROGRAM_TABS = [['all', 'All'], ['ai', 'AI'], ['4x-trading', 'FOREX'], ['jura', 'JURA'], ['cma', 'CMA'], ['digital-marketing', 'Digital Marketing']] as const

export default function AdminSupportPage() {
  const { data: me } = useCurrentUser()
  const role = me?.role ?? ''
  const isSuperAdmin = role === 'admin' || role === 'super_admin'

  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [activeTab,     setActiveTab]     = useQueryState<'inbox' | 'performance'>('tab', 'inbox')
  const [programFilter, setProgramFilter] = useQueryState('program', 'all')
  const [statusFilter,  setStatusFilter]  = useQueryState('status', 'all')
  const [search,        setSearch]        = useQueryState('q', '', { history: 'replace' })
  const [activeTicket,  setActiveTicket]  = useState<string | null>(null)
  const asked = useSettled(search)

  const server = useServerRows<SupportTicket>({ id: 'support', queryKey: supportKeys.lists, url: '/support/admin', params: {
    ...(statusFilter !== 'all' ? { status: statusFilter } : {}), ...(asked.trim() ? { search: asked.trim() } : {}), ...(isSuperAdmin && programFilter !== 'all' ? { program: programFilter } : {}),
  } })
  const tickets = server.rows
  const { data: stats } = useSupportStats(isSuperAdmin ? (programFilter !== 'all' ? programFilter : undefined) : undefined)
  const unread = stats?.unread ?? 0

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <KPageHeader title="Support inbox" note={unread > 0 ? `${unread} unread ${unread === 1 ? 'ticket' : 'tickets'}` : undefined}>
        {isSuperAdmin && <KSegment label="View" value={activeTab} onChange={setActiveTab} options={[['inbox', 'Inbox'], ['performance', 'Performance']]} />}
      </KPageHeader>

      {activeTab === 'performance' ? <PerformancePanel /> : (
        <>
          {/* On a phone an open ticket has the screen to itself. */}
          <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-4', activeTicket && 'max-lg:hidden')}>
            {stats && (
              <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-[14px] border border-k-line bg-k-line sm:grid-cols-6">
                {([['Total', stats.total], ['Open', stats.open], ['Pending', stats.pending], ['Resolved', stats.resolved], ['Closed', stats.closed], ['Unread', stats.unread]] as const).map(([l, v]) => (
                  <div key={l} className="flex flex-col-reverse justify-end bg-k-card px-4 py-2.5"><dt className="text-[13px] text-k-mute">{l}</dt><dd className="text-xl font-bold tabular-nums">{v}</dd></div>
                ))}
              </dl>
            )}
            {isSuperAdmin && <KTabs label="Programme" value={programFilter} onChange={v => { setProgramFilter(v); setActiveTicket(null) }} tabs={PROGRAM_TABS} />}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:h-[max(460px,calc(100dvh-330px))] lg:grid-cols-[340px_minmax(0,1fr)]">
            <section aria-label="Tickets" className={cn(CARD, 'flex min-h-0 flex-col overflow-hidden', activeTicket && 'max-lg:hidden')}>
              <div className="grid flex-none grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-k-line p-3">
                <KSearch label="Search tickets" value={search} onChange={setSearch} />
                <KSelect aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="w-auto">
                  <option value="all">All</option>{STATUSES.map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
                </KSelect>
              </div>
              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
                {server.loading ? <div role="status" aria-label="Loading" className="grid gap-2 p-1">{[1, 2, 3, 4].map(n => <span key={n} className="h-16 animate-pulse rounded-[10px] bg-k-raise" />)}</div>
                  : server.error ? <KEmpty title="Could not load the tickets" action={<KButton onClick={() => server.refetch()}>Try again</KButton>} />
                  : tickets.length === 0 ? <KEmpty icon={<Inbox size={26} />} title="No tickets found" />
                  : tickets.map(t => <TicketRow key={t.id} ticket={t} active={activeTicket === t.id} onClick={() => setActiveTicket(t.id)} />)}
              </div>
              <div className="flex-none border-t border-k-line px-3 py-2 empty:hidden"><KPager id="support" label="tickets" server={server} /></div>
            </section>

            <section aria-label="Conversation" className={cn(CARD, 'min-h-0 min-w-0 overflow-hidden max-lg:h-[calc(100dvh-180px-var(--dock,0px))] max-lg:min-h-[420px]', !activeTicket && 'max-lg:hidden')}>
              {activeTicket ? <ThreadPanel key={activeTicket} ticketId={activeTicket} onClose={() => setActiveTicket(null)} />
                : <div className="grid h-full place-items-center"><KEmpty icon={<LifeBuoy size={28} />} title="Select a ticket" body="Pick a conversation from the list to read and reply." /></div>}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
