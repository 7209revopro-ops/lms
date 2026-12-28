'use client'

import { useMemo, useState } from 'react'
import { Pencil, Plus, Power, Trash2 } from 'lucide-react'
import type { AdminCoupon } from '@/lib/api/stats'
import { api } from '@/lib/axios'
import { useQueryClient } from '@tanstack/react-query'
import { isoToDatetimeLocal } from '@/lib/timezone'
import { useToast } from '@/store/ui.store'
import { DataGrid, KButton, KDialog, KEmpty, KField, KIconButton, KInput, KMenu, KNotice, KPageHeader, KSelect, KStatus, ask, useServerRows, type GridColumn } from '@/components/kit'

/* ─── Create / Edit form ──────────────────────────── */
interface CouponFormState {
  code:          string
  discountType:  'percent' | 'fixed'
  discountValue: string
  maxUses:       string
  expiresAt:     string
}

const EMPTY_FORM: CouponFormState = {
  code:          '',
  discountType:  'percent',
  discountValue: '',
  maxUses:       '0',
  expiresAt:     '',
}

function CouponForm({ open, initial, onClose }: { open: boolean; initial?: AdminCoupon; onClose: () => void }) {
  const qc = useQueryClient()
  const [start] = useState<CouponFormState>(() => initial
    ? {
        code:          initial.code,
        discountType:  initial.discountType,
        discountValue: String(initial.discountValue),
        maxUses:       String(initial.maxUses),
        expiresAt:     initial.expiresAt ? initial.expiresAt.slice(0, 10) : '',
      }
    : EMPTY_FORM)
  const [form, setForm] = useState(start)
  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState<string | null>(null)
  const set = (part: Partial<CouponFormState>) => setForm(f => ({ ...f, ...part }))

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      const payload = {
        code:          form.code.toUpperCase().trim(),
        discountType:  form.discountType,
        discountValue: Number(form.discountValue),
        maxUses:       Number(form.maxUses),
        expiresAt:     form.expiresAt ? new Date(form.expiresAt).toISOString() : undefined,
      }
      if (initial) await api.patch(`/admin/coupons/${initial.id}`, payload)
      else         await api.post('/admin/coupons', payload)
      void qc.invalidateQueries({ queryKey: ['admin', 'coupons'] })
      onClose()
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }
  /* A press outside the box must not lose what was typed. */
  const leave = async () => { if (JSON.stringify(form) === JSON.stringify(start) || await ask('Leave without saving? What you typed will be lost.', 'Leave', 'Keep editing')) onClose() }

  return (
    <KDialog open={open} onClose={() => void leave()} title={initial ? 'Edit coupon' : 'New coupon'} small
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={saving} onClick={() => void handleSave()}>{saving ? 'Saving' : 'Save'}</KButton></>}>
      <div className="grid gap-4">
        <KField label="Code" hint={initial ? 'The code cannot be changed.' : undefined}>
          <KInput value={form.code} onChange={e => set({ code: e.target.value.toUpperCase() })} placeholder="SUMMER20" disabled={!!initial} />
        </KField>
        <div className="grid grid-cols-2 gap-3">
          <KField label="Type">
            <KSelect value={form.discountType} onChange={e => set({ discountType: e.target.value as 'percent' | 'fixed' })}>
              <option value="percent">Percent (%)</option>
              <option value="fixed">Fixed amount</option>
            </KSelect>
          </KField>
          {/* A fixed amount is in the ACADEMY's currency, not USD (N-01). Say so
              on the label, because the number is otherwise ambiguous and the
              old "$" was wrong for every gateway actually in use. */}
          <KField label={form.discountType === 'fixed' && initial?.currency ? `Value (${initial.currency})` : 'Value'}>
            <KInput type="number" min={0} value={form.discountValue} onChange={e => set({ discountValue: e.target.value })} placeholder={form.discountType === 'percent' ? '20' : '100'} />
          </KField>
          <KField label="Most uses" hint="0 means no limit">
            <KInput type="number" min={0} value={form.maxUses} onChange={e => set({ maxUses: e.target.value })} />
          </KField>
          <KField label="Expires" hint="Optional">
            <KInput type="date" value={form.expiresAt} onChange={e => set({ expiresAt: e.target.value })} />
          </KField>
        </div>
        {error && <KNotice tone="red">{error}</KNotice>}
      </div>
    </KDialog>
  )
}

/* Fixed amounts are in the owning academy's currency, not USD (N-01). */
const discountOf = (c: AdminCoupon) => (c.discountType === 'percent' ? `${c.discountValue}%` : c.currency ? `${c.currency} ${c.discountValue}` : `${c.discountValue}, no currency`)

/* ─── Page ────────────────────────────────────────── */
export default function AdminCouponsPage() {
  /* `n` makes each opening a fresh form; the old one keeps its words while it leaves the screen. */
  const [form, setForm] = useState<{ n: number; open: boolean; coupon?: AdminCoupon }>({ n: 0, open: false })
  const openForm = (coupon?: AdminCoupon) => setForm(f => ({ n: f.n + 1, open: true, coupon }))
  const [deleting, setDeleting] = useState<string | null>(null)
  const qc = useQueryClient()

  const server = useServerRows<AdminCoupon>({ id: 'coupons', queryKey: ['admin', 'coupons'], url: '/admin/coupons' })
  const toast = useToast()

  /* `catch {}` ate the failure. An admin killing a coupon that is being
     abused pressed Deactivate, saw nothing change, and had no way to
     know the code was still live - the one case where silence is expensive. */
  const handleToggle = async (coupon: AdminCoupon) => {
    try {
      await api.patch(`/admin/coupons/${coupon.id}`, { isActive: !coupon.isActive })
      void qc.invalidateQueries({ queryKey: ['admin', 'coupons'] })
    } catch {
      toast.error(
        coupon.isActive ? 'Could not deactivate the coupon' : 'Could not activate the coupon',
        `${coupon.code} is unchanged and still ${coupon.isActive ? 'live' : 'inactive'}.`,
      )
    }
  }

  const handleDelete = async (coupon: AdminCoupon) => {
    if (!await ask(`Delete coupon "${coupon.code}"? This cannot be undone.`, 'Delete')) return
    setDeleting(coupon.id)
    try {
      await api.delete(`/admin/coupons/${coupon.id}`)
      void qc.invalidateQueries({ queryKey: ['admin', 'coupons'] })
    } catch (err: any) {
      toast.error('Delete failed', err?.response?.data?.error?.message)
    } finally {
      setDeleting(null)
    }
  }

  const columns = useMemo<GridColumn<AdminCoupon>[]>(() => [
    { id: 'code', header: 'Code', main: true, width: 200, value: c => c.code, cell: c => <span className="font-mono">{c.code}</span> },
    {
      id: 'discount', header: 'Discount', width: 190, value: discountOf,
      /* A coupon with no currency on record is refused at checkout, so
         flag it here rather than rendering a misleading figure. */
      cell: c => c.discountType === 'percent' || c.currency ? discountOf(c) : <span className="flex items-center gap-2">{c.discountValue}<KStatus tone="amber">No currency</KStatus></span>,
    },
    { id: 'used', header: 'Used', type: 'number', width: 100, value: c => c.usedCount },
    { id: 'max', header: 'Most uses', type: 'number', width: 120, value: c => (c.maxUses > 0 ? c.maxUses : null), text: c => (c.maxUses > 0 ? String(c.maxUses) : 'No limit') },
    { id: 'expires', header: 'Expires', type: 'date', width: 140, value: c => (c.expiresAt ? isoToDatetimeLocal(c.expiresAt) : ''), text: c => (c.expiresAt ? new Date(c.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never') },
    { id: 'status', header: 'Status', width: 120, value: c => (c.isActive ? 'Active' : 'Inactive'), cell: c => <KStatus tone={c.isActive ? 'green' : 'grey'}>{c.isActive ? 'Active' : 'Inactive'}</KStatus> },
    {
      id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '',
      cell: c => (
        <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
          <KIconButton label={`Edit ${c.code}`} onClick={() => openForm(c)}><Pencil size={15} /></KIconButton>
          <KMenu label={`More actions for ${c.code}`} items={[
            { label: c.isActive ? 'Deactivate' : 'Activate', icon: <Power size={16} />, onSelect: () => void handleToggle(c) },
            { label: 'Delete', icon: <Trash2 size={16} />, danger: true, disabled: deleting === c.id, onSelect: () => void handleDelete(c) },
          ]} />
        </span>
      ),
    },
  ], [deleting]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Coupons" note="Create and manage promotional discount codes.">
        <KButton tone="main" icon={<Plus size={16} />} onClick={() => openForm()}>New coupon</KButton>
      </KPageHeader>
      <DataGrid id="coupons" label="Coupons" server={server} columns={columns} rowId={c => c.id} onOpen={openForm}
        exportName="coupons" empty={<KEmpty title="No coupons yet" body="Create one to get started." />} />
      <CouponForm key={form.n} open={form.open} initial={form.coupon} onClose={() => setForm(f => ({ ...f, open: false }))} />
    </div>
  )
}
