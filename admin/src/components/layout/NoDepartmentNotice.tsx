'use client'

import { ShieldAlert } from 'lucide-react'
import { KNotice } from '@/components/kit'
import { useCurrentUser } from '@/lib/api/user'
import { categoryScopeOf } from '@/lib/programScope'

/* A sub-admin with no department reaches nothing: the backend refuses every
   request with NO_DEPARTMENT (plan.md §10, rule R2 — fail closed). Without
   this notice the panel would just be a wall of empty tables and error
   toasts with no hint why. */
export function NoDepartmentNotice({ kit }: { kit?: boolean }) {
  const { data: me } = useCurrentUser()
  if (!me || me.role !== 'sub_admin' || categoryScopeOf(me)) return null
  if (kit) return (
    <KNotice tone="red">
      <p className="font-semibold">Your account is not assigned to a department yet.</p>
      <p>Nothing can be shown until an administrator sets your department (FOREX, Digital Marketing, AI, JURA or CMA).</p>
    </KNotice>
  )
  return (
    <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl px-4 py-3 text-sm"
      style={{ background: 'var(--k-red-bg)', border: '1px solid var(--k-red-line)', color: 'var(--k-red)' }}>
      <ShieldAlert size={18} className="mt-0.5 flex-shrink-0" />
      <div>
        <p className="font-semibold text-k-ink">Your account is not assigned to a department yet.</p>
        <p className="mt-0.5">
          Sub-admins see only their own department&apos;s data, so nothing can be shown until an
          administrator sets your department (FOREX, Digital Marketing, AI, JURA or CMA).
        </p>
      </div>
    </div>
  )
}
