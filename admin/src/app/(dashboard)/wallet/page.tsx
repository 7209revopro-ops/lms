'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { KEmpty, KIconButton, KPageHeader } from '@/components/kit'
import Spinner from '@/components/ui/Spinner'
import { WalletView } from '@/components/wallet/WalletView'
import { useWallet, walletThisMonth } from '@/lib/api/wallet'
import { useQueryState } from '@/lib/useQueryState'

/* My wallet (2026-11-04): the same wallet as in the HRMS: salary a day at a time, what came off and why, your
   commission, and what finance has paid you. Your own only; a month at a time, back as far as you've been employed. */

const shift = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1 + by, 1)).toISOString().slice(0, 7)
}
const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export default function WalletPage() {
  const [month, setMonth] = useQueryState('month', walletThisMonth())
  const { data: w, isLoading, isFetching, error } = useWallet(month)
  const first = w?.firstMonth ?? shift(walletThisMonth(), -12)
  const message = (error as { response?: { data?: { error?: { message?: string } } } } | null)?.response?.data?.error?.message

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="My wallet" note="Your pay a day at a time: what came off and why, your commission, and what finance has paid you.">
        {isFetching && !isLoading && <Spinner size={14} />}
        <div className="flex items-center rounded-[10px] border border-k-line bg-k-card">
          <KIconButton label="Previous month" className={TOUCH} disabled={month <= first} onClick={() => setMonth(m => shift(m, -1))}><ChevronLeft size={17} /></KIconButton>
          <span className="min-w-[8.5rem] text-center font-semibold">{monthLabel(month)}</span>
          <KIconButton label="Next month" className={TOUCH} disabled={month >= walletThisMonth()} onClick={() => setMonth(m => shift(m, 1))}><ChevronRight size={17} /></KIconButton>
        </div>
      </KPageHeader>
      {isLoading ? <div className="flex justify-center py-16"><Spinner size={22} /></div>
        : error || !w ? <div className="rounded-[14px] border border-k-line bg-k-card"><KEmpty title="Your wallet could not be loaded" body={message ?? 'Try again in a moment.'} /></div>
        : <WalletView w={w} />}
    </div>
  )
}
const TOUCH = 'max-md:h-11 max-md:w-11'
