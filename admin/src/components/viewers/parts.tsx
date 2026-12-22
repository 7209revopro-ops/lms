'use client'
import type { ReactNode } from 'react'
import { AvatarImg } from '@/components/ui/AvatarImg'
import type { GridColumn } from '@/components/kit'
import type { TetraCs } from '@/lib/api/tetraCs'
import { CsTag } from '@/components/ui/CsTag'
import { isoToDatetimeLocal } from '@/lib/timezone'

/* What the lists of people have in common: Viewers, Express members, Requests, Staff accounts, Roles. */

export const errorText = (err: unknown): string | undefined => (err as { response?: { data?: { error?: { message?: string } } } } | null)?.response?.data?.error?.message
export const dayText = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '')
/** A date column's value: the academy's own time, so it sorts and filters by the day that is shown. */
export const stamp = (iso?: string | null) => isoToDatetimeLocal(iso ?? '')

export function PersonCell({ name, avatarUrl, children }: { name: string; avatarUrl?: string; children?: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-full bg-k-tint text-k-link">
        <AvatarImg src={avatarUrl} name={name} className="h-full w-full object-cover" fallbackClassName="text-xs font-bold" fallbackStyle={{ color: 'var(--k-link)' }} />
      </span>
      <span className="truncate font-semibold" title={name}>{name}</span>
      {children}
    </span>
  )
}

/** Their CS and team in CS Portal, as on the Students table. */
export const csColumn = <T extends { tetraCs?: TetraCs | null }>(): GridColumn<T> => ({
  id: 'cs', header: 'CS and team', width: 200,
  value: r => [r.tetraCs?.open ? 'No CS yet' : r.tetraCs?.name, r.tetraCs?.team, r.tetraCs?.code].filter(Boolean).join(', '),
  cell: r => <CsTag cs={r.tetraCs} variant="cell" />,
})

/** The numbers over a list. */
export function Tiles({ items }: { items: ReadonlyArray<readonly [label: string, value: number | undefined]> }) {
  return (
    <dl className="grid gap-3 max-sm:grid-flow-col max-sm:auto-cols-[minmax(76px,1fr)] max-sm:gap-2 max-sm:overflow-x-auto sm:grid-cols-[repeat(auto-fit,minmax(130px,1fr))]">
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col-reverse justify-end rounded-[14px] border border-k-line bg-k-card px-4 py-3 max-sm:rounded-[12px] max-sm:px-2.5 max-sm:py-2">
          <dt className="text-[13px] text-k-mute max-sm:text-xs max-sm:leading-tight">{label}</dt><dd className="text-xl font-bold tabular-nums max-sm:text-lg max-sm:leading-tight">{value?.toLocaleString('en-US') ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
