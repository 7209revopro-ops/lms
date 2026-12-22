'use client'
/* A row of filters. On a wide screen they stand in the row they are put in. On a phone they would push the
   list off the screen, so one button stands there instead and opens them in a drawer. */
import { useState, type ReactNode } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { useIsMobile } from '@/hooks/useIsMobile'
import { KButton } from './controls'
import { KDialog } from './overlays'

export function KFilters({ on = 0, onClear, children }: { /** How many are set: shown on the phone's button. */ on?: number; onClear?: () => void; children: ReactNode }) {
  const phone = useIsMobile(640), [open, setOpen] = useState(false)
  /* Hidden by CSS until the width is known, so a phone never draws the long row first. */
  if (!phone) return <div className="contents max-sm:hidden">{children}</div>
  return <>
    <KButton icon={<SlidersHorizontal size={16} />} aria-haspopup="dialog" onClick={() => setOpen(true)} className={on ? 'border-k-link bg-k-tint text-k-link hover:bg-k-tint' : undefined}>
      Filters{on > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-k-blue px-1 text-xs font-bold text-white">{on}</span>}
    </KButton>
    <KDialog open={open} onClose={() => setOpen(false)} title="Filters"
      footer={<>{onClear && on > 0 && <KButton onClick={onClear}>Clear all</KButton>}<KButton tone="main" onClick={() => setOpen(false)}>Show the list</KButton></>}>
      <div className="k-filter-sheet flex flex-col gap-3">{children}</div>
    </KDialog>
  </>
}
