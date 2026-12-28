'use client'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { AnimatePresence, motion, useDragControls } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { KButton, KIconButton } from './controls'
import { GLIDE, SPRING, useNarrow } from './motion'

/** Below this width menus, boxes and side panels all come up from the bottom, in reach of a thumb. */
const PHONE = 768

type From = 'middle' | 'right' | 'top' | 'drawer'
const MOVE = {
  middle: { initial: { opacity: 0, scale: 0.95, y: 10 }, animate: { opacity: 1, scale: 1, y: 0 }, exit: { opacity: 0, scale: 0.97, y: 6 } },
  top: { initial: { opacity: 0, scale: 0.98, y: -14 }, animate: { opacity: 1, scale: 1, y: 0 }, exit: { opacity: 0, scale: 0.98, y: -8 } },
  right: { initial: { x: '100%' }, animate: { x: 0 }, exit: { x: '100%' } },
  drawer: { initial: { y: '100%' }, animate: { y: 0 }, exit: { y: '100%' } },
}
const PLACE = { middle: 'relative m-auto max-h-[88dvh] rounded-[16px]', top: 'relative mx-auto mb-auto mt-[min(12dvh,100px)] rounded-[16px]', right: 'absolute inset-y-0 right-0', drawer: 'absolute inset-x-0 bottom-0 mx-auto max-h-[88dvh] w-full max-w-[640px] rounded-t-[20px] pb-[env(safe-area-inset-bottom)]' }

/** What every box, panel and drawer is made of: the browser's own <dialog>, which keeps
    focus inside, closes on Escape and gives focus back, with the panel moving inside it. */
export function KLayer({ open, onClose, from = 'middle', label, labelledBy, className, children }: { open: boolean; onClose: () => void; from?: From; label?: string; labelledBy?: string; /** Its width, when it is not a drawer. */ className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), drag = useDragControls(), pulled = useRef(false), narrow = useNarrow(PHONE)
  /* Search stays at the top: the keyboard comes from the bottom. */
  const at: From = narrow && from !== 'top' ? 'drawer' : from
  useEffect(() => {
    const d = ref.current
    if (open && d && !d.open) { d.showModal(); d.querySelector<HTMLElement>('[data-first-focus]')?.focus() }
  }, [open])
  return (
    <dialog ref={ref} aria-label={label} aria-labelledby={labelledBy} onCancel={e => { if (e.target !== ref.current) return; e.preventDefault(); onClose() }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden open:flex">
      <AnimatePresence onExitComplete={() => ref.current?.close()}>
        {open && <motion.div key="shade" aria-hidden onClick={onClose} className="absolute inset-0 bg-[var(--k-shade)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />}
        {open && (
          <motion.div key="panel" {...MOVE[at]} transition={at === 'middle' || at === 'top' ? SPRING : GLIDE}
            {...(at === 'drawer' ? { drag: 'y' as const, dragControls: drag, dragListener: false, dragConstraints: { top: 0, bottom: 0 }, dragElastic: { top: 0, bottom: 1 }, onDragStart: () => { pulled.current = true }, onDragEnd: (_: unknown, i: { offset: { y: number }; velocity: { y: number } }) => { if (i.offset.y > 100 || i.velocity.y > 500) onClose() } } : {})}
            className={cn('flex flex-col overflow-hidden bg-k-card shadow-[var(--k-shadow)]', PLACE[at], at !== 'drawer' && className)}>
            {at === 'drawer' && (
              /* Pull it down, or press it. A pull that is let go early ends in a click too: that one is not a press. */
              <button type="button" aria-label="Close" onPointerDown={e => { pulled.current = false; drag.start(e) }} onClick={() => { if (!pulled.current) onClose() }} className="flex h-7 w-full flex-none cursor-grab touch-none items-center justify-center active:cursor-grabbing"><span className="h-[5px] w-10 rounded-full bg-k-line" /></button>
            )}
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </dialog>
  )
}

export function KDialog({ open, onClose, title, children, footer, side, small }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode
  /** A panel from the right (row details) rather than a box in the middle. Both are drawers on a phone. */
  side?: boolean; small?: boolean
}) {
  const id = useId()
  return (
    <KLayer open={open} onClose={onClose} labelledBy={id} from={side ? 'right' : 'middle'} className={side ? 'w-[500px]' : small ? 'w-[440px]' : 'w-[620px]'}>
      <div className="flex flex-none items-start gap-3 px-5 pb-3 pt-[18px] max-md:pt-1"><h2 id={id} className="min-w-0 flex-1 text-[19px] font-bold leading-snug">{title}</h2><KIconButton label="Close" onClick={onClose} className="-mr-2 -mt-1"><X size={18} /></KIconButton></div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
      {footer && <div className="flex flex-none flex-wrap justify-end gap-2.5 border-t border-k-line px-5 py-3.5 max-md:[&>button]:min-h-12 max-md:[&>button]:flex-1">{footer}</div>}
    </KLayer>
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

interface PopProps { anchor: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; label: string; children: ReactNode; className?: string; /** The content has its own heading: do not repeat the label over a drawer. */ headed?: boolean }
/** A menu beside its button; on a phone, a drawer. */
export function KPopover(p: PopProps) {
  const narrow = useNarrow(PHONE)
  if (!narrow) return <Beside {...p} />
  return (
    <KLayer open={p.open} onClose={p.onClose} label={p.label} from="drawer">
      {!p.headed && <h2 className="flex-none px-4 pb-1 text-base font-bold">{p.label}</h2>}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">{p.children}</div>
    </KLayer>
  )
}

/* The Popover API draws it above everything, a dialog too. "manual", because the
   browser's own closing takes it away at once and there would be nothing to fade. */
function Beside({ anchor, open, onClose, label, children, className }: PopProps) {
  const ref = useRef<HTMLDivElement>(null), shut = useRef(onClose)
  shut.current = onClose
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
    /* So that Tab goes into the menu, not to whatever follows its button. */
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true })
    const ro = new ResizeObserver(place); ro.observe(el)
    /* A press on its own button is left to that button, which closes it. */
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!el.contains(t) && !anchor.current?.contains(t)) shut.current() }
    window.addEventListener('resize', place); document.addEventListener('pointerdown', away, true)
    return () => {
      ro.disconnect(); window.removeEventListener('resize', place); document.removeEventListener('pointerdown', away, true)
    }
  }, [open, place, anchor])
  useEffect(() => {
    if (!open) return
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut.current() } }
    const el = ref.current
    document.addEventListener('keydown', esc, true)
    /* Focus goes back to the button here, not in the layout effect: React would put it back in the menu at the end of that commit. */
    return () => { document.removeEventListener('keydown', esc, true); if (el?.contains(document.activeElement)) anchor.current?.focus({ preventScroll: true }) }
  }, [open, anchor])
  return (
    <div ref={ref} popover="manual" role="dialog" aria-label={label} tabIndex={-1} className="!outline-none">
      <AnimatePresence onExitComplete={() => { if (ref.current?.matches(':popover-open')) ref.current.hidePopover() }}>
        {open && <motion.div initial={{ opacity: 0, scale: 0.96, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, y: -4, transition: { duration: 0.12 } }} transition={SPRING} style={{ transformOrigin: 'top' }}
          className={cn('max-h-[min(560px,calc(100dvh-16px))] max-w-[calc(100vw-16px)] overflow-y-auto rounded-[12px] border border-k-line bg-k-card shadow-[var(--k-shadow)]', className)}>{children}</motion.div>}
      </AnimatePresence>
    </div>
  )
}
