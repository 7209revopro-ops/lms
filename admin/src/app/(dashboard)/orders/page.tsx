'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, ExternalLink, RotateCcw } from 'lucide-react'
import { useGatewayBreakdown, type AdminOrder } from '@/lib/api/stats'
import { api } from '@/lib/axios'
import { useQueryClient } from '@tanstack/react-query'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { CsTag, csName, csTeam } from '@/components/ui/CsTag'
import { DataGrid, KButton, KEmpty, KPageHeader, KSearch, KSegment, KStatus, ask, useServerRows, type GridColumn, type KTone } from '@/components/kit'
import { cn } from '@/lib/utils'
import { useToast } from '@/store/ui.store'

type StatusTab = 'all' | AdminOrder['status']
const STATUS_TABS: ReadonlyArray<readonly [StatusTab, string]> = [['all', 'All'], ['pending', 'Pending'], ['paid', 'Paid'], ['refunded', 'Refunded'], ['cancelled', 'Cancelled']]
const STATUS: Record<string, { label: string; tone: KTone }> = {
  paid: { label: 'Paid', tone: 'green' }, pending: { label: 'Pending', tone: 'amber' }, refunded: { label: 'Refunded', tone: 'grey' }, cancelled: { label: 'Cancelled', tone: 'red' },
}
const GATEWAY: Record<string, string> = { stripe: 'Stripe', razorpay: 'Razorpay', abzer: 'Abzer', tamara: 'Tamara', tabby: 'Tabby' }
const gatewayName = (g?: string) => (g ? GATEWAY[g] ?? g : '')

const asUser = (o: AdminOrder) => (typeof o.userId === 'object' && o.userId !== null ? o.userId : null)
const asCourse = (o: AdminOrder) => (typeof o.courseId === 'object' && o.courseId !== null ? o.courseId : null)
const money = (cents: number, currency = 'usd') => new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100)
/* The academy's own clock (lib/timezone installs it on toLocale*). */
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const refundedAt = (o: AdminOrder) => (o.status === 'refunded' ? o.refundedAt : undefined)

/* Tabby and Tamara refund through their APIs from here (order.service refund →
   _refundTabby / _refundTamara). BillXPro has no refund API: Abzer refunds are
   made in its console, and its WH_REFUND webhook marks the order refunded here. */
const MANUAL_REFUND_GATEWAYS = new Set(['abzer'])
const MANUAL_REFUND_HINT: Record<string, string> = {
  abzer: 'Refund in the BillXPro console. This order is marked refunded here automatically when BillXPro reports it.',
}

/* The gateway's own id for an order: what an admin types into the Tamara /
   Tabby / BillXPro portal to find the same payment. */
function gatewayRef(o: AdminOrder): { label: string; value: string } | null {
  switch (o.gateway) {
    case 'tamara':   return o.tamaraOrderId ? { label: 'Tamara order', value: o.tamaraOrderId } : null
    case 'tabby':    return o.tabbyPaymentId ? { label: 'Tabby payment', value: o.tabbyPaymentId } : null
    case 'abzer':    return o.abzerPaymentId ? { label: 'BillXPro receipt', value: o.abzerPaymentId }
                          : o.abzerOrderId   ? { label: 'BillXPro request', value: o.abzerOrderId } : null
    case 'razorpay': return o.razorpayPaymentId ? { label: 'Razorpay payment', value: o.razorpayPaymentId } : null
    case 'stripe':   return o.stripePaymentIntentId ? { label: 'Stripe payment', value: o.stripePaymentIntentId } : null
    default:         return null
  }
}

/** An id to paste into a gateway's portal: press to copy the whole of it. */
function CopyId({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200) }).catch(() => {})
  return (
    <button type="button" onClick={copy} title={`${label}: ${value}. Press to copy.`} aria-label={`Copy ${label} ${value}`} className="-mx-1 flex min-h-8 max-w-full items-center gap-1.5 rounded-[6px] px-1 text-left text-k-ink2 hover:bg-k-raise hover:text-k-ink max-md:min-h-11">
      <span className="truncate font-mono text-[13px]">{value}</span>
      {copied ? <Check size={13} aria-hidden className="flex-none text-k-green" /> : <Copy size={13} aria-hidden className="flex-none text-k-mute" />}
    </button>
  )
}

export default function AdminOrdersPage() {
  /* Filters in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [status, setStatus]   = useQueryState<StatusTab>('status', 'all')
  const [gateway, setGateway] = useQueryState<string>('gateway', 'all')
  const [q]                   = useQueryState<string>('q', '')
  const [refunding, setRefunding] = useState<string[]>([])
  const qc = useQueryClient()

  /* Typed here, written to the address bar a moment later: one fetch per pause, not per key. */
  const [term, setTerm] = useState(q)
  useEffect(() => { setTerm(q) }, [q])
  useEffect(() => {
    if (term.trim() === q.trim()) return
    const t = setTimeout(() => setQueryParams({ q: term.trim() || null }), 400)
    return () => clearTimeout(t)
  }, [term, q])

  const server = useServerRows<AdminOrder>({ id: 'orders', queryKey: ['admin', 'orders'], url: '/admin/orders', params: { status, gateway, ...(q.trim() && { q: q.trim() }) } })
  const toast = useToast()
  const breakdown = useGatewayBreakdown()

  const handleRefund = async (orderId: string) => {
    if (!await ask('Issue a full refund for this order? This cannot be undone.', 'Refund in full')) return
    setRefunding(ids => [...ids, orderId])
    try {
      await api.post(`/admin/orders/${orderId}/refund`)
      void qc.invalidateQueries({ queryKey: ['admin', 'analytics', 'revenue'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'stats'] })
      /* Waited for: until the row says refunded, its button must not offer the refund again. */
      await qc.invalidateQueries({ queryKey: ['admin', 'orders'] })
    } catch (err: any) {
      toast.error('Refund failed', err?.response?.data?.error?.message)
    } finally {
      setRefunding(ids => ids.filter(id => id !== orderId))
    }
  }

  const columns = useMemo<GridColumn<AdminOrder>[]>(() => [
    { id: 'student', header: 'Student', main: true, width: 190, value: o => asUser(o)?.name },
    { id: 'date', header: 'Date', type: 'date', width: 185, value: o => isoToDatetimeLocal(o.createdAt), text: o => when(o.createdAt) },
    { id: 'course', header: 'Course', width: 220, value: o => asCourse(o)?.title },
    { id: 'amount', header: 'Amount', type: 'number', width: 130, value: o => o.amount / 100, text: o => money(o.amount, o.currency), cell: o => <b>{money(o.amount, o.currency)}</b> },
    { id: 'status', header: 'Status', width: 120, value: o => STATUS[o.status]?.label ?? o.status, cell: o => <KStatus tone={STATUS[o.status]?.tone ?? 'grey'}>{STATUS[o.status]?.label ?? o.status}</KStatus> },
    {
      id: 'actions', header: 'Actions', noFilter: true, width: 175, value: () => '',
      cell: o => (
        <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
          {o.status === 'paid' && (MANUAL_REFUND_GATEWAYS.has(o.gateway) ? (
            <KButton small tone="quiet" className="max-md:min-h-11" title={manualHint(o)} onClick={() => toast.info('Refunded by hand', manualHint(o))}>Manual refund</KButton>
          ) : (
            <KButton small tone="danger" className="max-md:min-h-11" icon={<RotateCcw size={14} />} busy={refunding.includes(o.id)} onClick={() => void handleRefund(o.id)}>Refund</KButton>
          ))}
          {o.stripeInvoiceUrl && <a href={o.stripeInvoiceUrl} target="_blank" rel="noopener noreferrer" title="View invoice" aria-label="View invoice" className="grid h-9 w-9 flex-none place-items-center rounded-[10px] text-k-ink2 hover:bg-k-raise max-md:h-11 max-md:w-11"><ExternalLink size={15} /></a>}
        </span>
      ),
    },
    { id: 'gateway', header: 'Gateway', width: 120, value: o => gatewayName(o.gateway) },
    { id: 'reference', header: 'Reference', width: 210, value: o => gatewayRef(o)?.value, cell: o => { const r = gatewayRef(o); return r ? <CopyId {...r} /> : <span className="text-k-mute">—</span> } },
    { id: 'discount', header: 'Discount', type: 'number', width: 125, value: o => (o.discountAmount > 0 ? o.discountAmount / 100 : null), text: o => (o.discountAmount > 0 ? `-${money(o.discountAmount, o.currency)}` : '') },
    { id: 'email', header: 'Email', width: 230, value: o => asUser(o)?.email },
    { id: 'cs', header: 'CS and team', width: 190, value: o => [csName(asUser(o)?.tetraCs), csTeam(asUser(o)?.tetraCs)].filter(Boolean).join(', '), cell: o => <CsTag cs={asUser(o)?.tetraCs} variant="cell" /> },
    { id: 'refunded', header: 'Refunded on', type: 'date', width: 185, value: o => { const d = refundedAt(o); return d && isoToDatetimeLocal(d) }, text: o => { const d = refundedAt(o); return d ? when(d) : '' } },
    { id: 'id', header: 'Order id', width: 220, value: o => o.id, cell: o => <CopyId label="Order id" value={o.id} /> },
  ], [refunding]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Orders" note="All payment records across the platform." />

      {/* Every gateway that has recorded an order, whatever the filters below
          leave in the table. A gateway missing from HERE has recorded nothing,
          which is the actual question, and the one a filtered list cannot
          answer. Clicking one filters the table below. */}
      {breakdown.data && breakdown.data.length > 0 && (
        <div className="scrollbar-none grid grid-cols-2 gap-2.5 max-sm:flex max-sm:overflow-x-auto max-sm:[&>*]:min-w-[150px] max-sm:[&>*]:flex-none sm:grid-cols-3 lg:grid-cols-5">
          {breakdown.data.map(row => {
            const on = gateway === row.gateway
            return (
              <button key={row.gateway} type="button" aria-pressed={on} onClick={() => setGateway(on ? 'all' : row.gateway)}
                className={cn('min-w-0 rounded-[14px] border p-3.5 text-left transition-colors', on ? 'border-k-link bg-k-tint' : 'border-k-line bg-k-card hover:border-k-strong')}>
                <span className="block text-k-ink2">{gatewayName(row.gateway)}</span>
                <span className="block text-2xl font-bold leading-tight tabular-nums">{row.total}</span>
                <span className="block text-[13px] text-k-mute">{row.paid} paid, {row.pending} pending</span>
                <span className="block text-[13px] tabular-nums text-k-mute">{money(row.paidAmount, row.currency)} settled</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Student, order id, or a gateway's reference */}
          <KSearch label="Student, order id or gateway reference" value={term} onChange={setTerm} className="w-full sm:w-[360px]" />
          <div className="scrollbar-none max-w-full overflow-x-auto"><KSegment label="Status" value={status} onChange={setStatus} options={STATUS_TABS} /></div>
          {gateway !== 'all' && <span className="flex items-center gap-1 text-k-mute">{gatewayName(gateway)} orders only<KButton small tone="quiet" className="text-k-link max-md:min-h-11" onClick={() => setGateway('all')}>Show all gateways</KButton></span>}
        </div>

        {/* An empty ledger and a ledger that would not load must never look
            the same to the person whose job is reconciling payments. */}
        <DataGrid id="orders" label="Orders" server={server} sort={NEWEST} columns={columns} rowId={o => o.id}
          exportName="orders" empty={<KEmpty title="No orders found" body={status !== 'all' || gateway !== 'all' || q ? 'Try other words or fewer filters.' : undefined} />} />
      </div>
    </div>
  )
}

const NEWEST = { id: 'date', dir: 'desc' } as const   // the order the server gives
const manualHint = (o: AdminOrder) => MANUAL_REFUND_HINT[o.gateway] ?? `Refund ${gatewayName(o.gateway)} orders in the gateway's own dashboard.`
