'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowUpRight, WalletCards } from 'lucide-react'
import { useWallet, walletThisMonth } from '@/lib/api/wallet'

/*
 * The wallet on the dashboard, first in its row (2026-11-04): this month so far from the HRMS — earned, deducted,
 * paid — and a way into My Wallet. Nothing when there is no wallet to show (no HRMS record, not linked, signed in as
 * someone else): the dashboard is not where to say why.
 */

const money = (n: number, c: string) => `${c} ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function WalletCard() {
  const { data: w } = useWallet(walletThisMonth())
  if (!w) return null
  const c = w.currency
  const [label, figure] =
    w.status === 'paid' ? ['Paid in full', w.totals.paid]
    : w.status === 'payslip' || w.status === 'part_paid' ? ['Still to be paid', w.totals.balance]
    : ['Earned so far this month', w.totals.net]
  const lost = w.days.filter(d => d.counted).flatMap(d => d.deductions).reduce((s, x) => s + x.days, 0)
  return (
    <Link href="/wallet" className="block">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        whileHover={{ y: -3, boxShadow: '0 16px 48px var(--k-line), 0 0 0 1px var(--k-line)' }}
        className="rounded-2xl p-5"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
              <WalletCards size={18} style={{ color: 'var(--k-link)' }} strokeWidth={1.8} />
            </div>
            <div>
              <p className="text-xs" style={{ color: 'var(--k-mute)' }}>My wallet · {String(label).toLowerCase()}</p>
              <p className="text-2xl font-bold tracking-tight tabular-nums text-k-ink">{w.status === 'paused' ? '—' : money(Number(figure), c)}</p>
            </div>
          </div>
          <ArrowUpRight size={16} style={{ color: 'var(--k-mute)' }} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div><p style={{ color: 'var(--k-mute)' }}>Credited</p><p className="font-semibold tabular-nums" style={{ color: 'var(--k-green)' }}>+{money(w.totals.credited, c)}</p></div>
          <div><p style={{ color: 'var(--k-mute)' }}>Deducted</p><p className="font-semibold tabular-nums" style={{ color: 'var(--k-red)' }}>−{money(w.totals.deducted, c)}</p></div>
          <div><p style={{ color: 'var(--k-mute)' }}>Paid</p><p className="font-semibold tabular-nums text-k-ink">{money(w.totals.paid, c)}</p></div>
        </div>
        {lost > 0 && <p className="mt-2 text-xs" style={{ color: 'var(--k-red)' }}>{lost} day{lost === 1 ? '' : 's'} of pay lost this month — see why</p>}
      </motion.div>
    </Link>
  )
}
