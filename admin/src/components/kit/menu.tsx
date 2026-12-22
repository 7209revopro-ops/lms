'use client'
import { useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { KIconButton } from './controls'
import { KPopover } from './overlays'

export interface KMenuItem { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }
/** The "…" of a row or a page: its less used actions. Leave out what the person may not do. */
export function KMenu({ label, items }: { /** Says whose: "Actions for Aisha Karim". */ label: string; items: Array<KMenuItem | false | null | undefined> }) {
  const button = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false), shown = items.filter((i): i is KMenuItem => !!i)
  if (!shown.length) return null
  return (
    <>
      <KIconButton ref={button} label={label} aria-haspopup="menu" aria-expanded={open} onClick={e => { e.stopPropagation(); setOpen(o => !o) }}><MoreHorizontal size={17} /></KIconButton>
      <KPopover anchor={button} open={open} onClose={() => setOpen(false)} label={label} className="min-w-[210px]">
        <div className="grid p-1.5" onClick={e => e.stopPropagation()}>
          {shown.map(i => <button key={i.label} type="button" disabled={i.disabled} onClick={() => { setOpen(false); i.onSelect() }} className={cn('flex min-h-10 items-center gap-2.5 rounded-[8px] px-2.5 text-left font-medium hover:bg-k-raise disabled:opacity-50 max-md:min-h-12', i.danger && 'text-k-red')}>{i.icon}{i.label}</button>)}
        </div>
      </KPopover>
    </>
  )
}
