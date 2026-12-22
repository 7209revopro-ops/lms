'use client'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { KButton, KIconButton } from './controls'

/* The browser's own <dialog>: it keeps focus inside, closes on Escape and gives focus back. */
export function KDialog({ open, onClose, title, children, footer, side, small }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode
  /** A panel from the right (row details) rather than a box in the middle. */
  side?: boolean; small?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) { d.showModal(); d.querySelector<HTMLElement>('[data-first-focus]')?.focus() }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={e => { if (e.target !== ref.current) return; e.preventDefault(); onClose() }}
      onMouseDown={e => { if (e.target !== ref.current) return; const b = ref.current.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) onClose() }}
      className={cn('shadow-[var(--k-shadow)]', side ? 'my-0 ml-auto mr-0 h-dvh max-h-none w-[min(500px,100vw)] max-w-none'
        : cn('m-auto max-h-[88dvh] rounded-[16px]', small ? 'w-[min(440px,calc(100vw-32px))]' : 'w-[min(620px,calc(100vw-32px))]'))}>
      {open && (
        <div className={cn('flex flex-col', side ? 'h-full' : 'max-h-[88dvh]')}>
          <div className="flex items-start gap-3 px-5 pb-3 pt-[18px]"><h2 id={id} className="min-w-0 flex-1 text-[19px] font-bold leading-snug">{title}</h2><KIconButton label="Close" onClick={onClose} className="-mr-2 -mt-1"><X size={18} /></KIconButton></div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2.5 border-t border-k-line px-5 py-3.5">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}

/** In place of the browser's confirm(). Says what will happen; the safe choice has the focus. */
export function KConfirm({ open, onClose, title, body, yes, no = 'Keep it', onYes }: { open: boolean; onClose: () => void; title: string; body: ReactNode; yes: string; no?: string; onYes: () => Promise<unknown> | void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { if (open) setError('') }, [open])
  const go = async () => {
    setBusy(true); setError('')
    try { await onYes(); onClose() } catch (e) { setError(e instanceof Error ? e.message : 'That did not work. Try again.') } finally { setBusy(false) }
  }
  return (
    <KDialog open={open} onClose={() => { if (!busy) onClose() }} title={title} small
      footer={<><KButton data-first-focus disabled={busy} onClick={onClose}>{no}</KButton><KButton tone="destroy" busy={busy} onClick={() => void go()}>{yes}</KButton></>}>
      <div>{body}</div>{error && <p role="alert" className="mt-3 text-k-red">{error}</p>}
    </KDialog>
  )
}

/* The Popover API: drawn above everything (a dialog too), closed by Escape or a click outside. */
export function KPopover({ anchor, open, onClose, label, children, className }: { anchor: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const place = useCallback(() => {
    const el = ref.current, a = anchor.current?.getBoundingClientRect()
    if (!el || !a) return
    const w = el.offsetWidth, h = el.offsetHeight, gap = 6
    el.style.left = `${Math.max(8, Math.min(a.left, innerWidth - w - 8))}px`
    const below = a.bottom + gap
    el.style.top = `${below + h <= innerHeight - 8 ? below : Math.max(8, Math.min(a.top - gap - h, innerHeight - h - 8))}px`
  }, [anchor])
  useLayoutEffect(() => {
    const el = ref.current
    if (!open || !el) return
    if (!el.matches(':popover-open')) el.showPopover()
    place()
    const ro = new ResizeObserver(place); ro.observe(el)
    window.addEventListener('resize', place)
    return () => { ro.disconnect(); window.removeEventListener('resize', place) }
  }, [open, place])
  if (!open) return null
  return (
    <div ref={ref} popover="auto" role="dialog" aria-label={label} onToggle={e => { if ((e as unknown as { newState: string }).newState === 'closed') onClose() }}
      className={cn('max-h-[min(560px,calc(100dvh-16px))] max-w-[calc(100vw-16px)] overflow-y-auto', className)}>{children}</div>
  )
}
