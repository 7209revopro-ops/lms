'use client'
/* ─────────────────────────────────────────────────────
   Which sales CRM sold an enrolment.

   Finance enrols the students four CRMs sell — Delta's Sales CRM, the Remote
   CRM, Draw and the Banglore CRM — and says which, so staff here see the same tag finance and
   CS Portal show. A fact about the sale, not about how the student got
   in: that is the enrolment's `source`, and these are all 'purchase'.

   THE COLOURS avoid the ones this panel already gives a meaning: violet is a
   cross-academy row, amber is Google Meet, green live, red destructive.
───────────────────────────────────────────────────── */
import { Store } from 'lucide-react'
import type { SalesCrm } from '@/lib/api/users'

export const SALES_CRM_META: Record<SalesCrm, { label: string; color: string }> = {
  delta:  { label: 'Sales CRM',  color: 'var(--k-link)' },
  remote: { label: 'Remote CRM', color: 'var(--k-amber)' },
  draw:   { label: 'Draw',       color: 'var(--k-violet)' },
  banglore: { label: 'Banglore CRM', color: 'var(--k-teal)' },
}

export function SalesCrmBadge({ crm, size = 'sm' }: { crm?: SalesCrm | null; size?: 'sm' | 'md' }) {
  const m = crm ? SALES_CRM_META[crm] : undefined
  if (!m) return null
  const pad = size === 'md' ? 'px-2 py-1 text-xs gap-1.5' : 'px-1.5 py-0.5 text-xs gap-1'
  return (
    <span
      title={`Sold through the ${m.label}`}
      className={`inline-flex items-center whitespace-nowrap rounded-md font-semibold ${pad}`}
      style={{ background: `color-mix(in srgb, ${m.color} 10%, transparent)`, color: m.color, border: `1px solid color-mix(in srgb, ${m.color} 25%, transparent)` }}>
      <Store size={size === 'md' ? 11 : 9} strokeWidth={2.5} />
      {m.label}
    </span>
  )
}
