'use client'
/* The pages' own pop-ups (class k-sheet) and dropdowns (class k-menu) are drawn by
   the pages themselves. This gives all of them, in one place, what KLayer and
   KPopover have built in: drawers with a pull handle on a phone, Escape, and the
   keyboard kept inside. New pop-ups should use KDialog and KPopover instead. */
import { useEffect } from 'react'

const PHONE = '(max-width: 767px)', HANDLE = 40
const CAN_FOCUS = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
const isShade = (e: Element) => e.classList.contains('absolute') && e.classList.contains('inset-0')
const panelOf = (sheet: Element) => [...sheet.children].find((c): c is HTMLElement => c instanceof HTMLElement && !isShade(c))
const sheets = () => [...document.querySelectorAll<HTMLElement>('.k-sheet')]
const topSheet = () => sheets().at(-1)
/** What a press beside the panel does, so a pop-up that must be answered stays. */
function pressBeside(sheet: Element) {
  const at = [...sheet.children].find(isShade) ?? sheet
  for (const type of ['mousedown', 'mouseup', 'click']) at.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
}

export function PagePopups() {
  useEffect(() => {
    const phone = window.matchMedia(PHONE), cameFrom = new WeakMap<Element, Element | null>()
    let lastFocus: Element | null = null

    const added = (el: Element) => {
      for (const m of el.matches('.k-menu') ? [el] : el.querySelectorAll('.k-menu')) {
        /* The browser's top layer: no scrolling box or moving row can cut the drawer off. */
        if (phone.matches && m instanceof HTMLElement && !m.matches(':popover-open')) { m.popover = 'manual'; m.showPopover() }
      }
      for (const s of el.matches('.k-sheet') ? [el] : el.querySelectorAll('.k-sheet')) {
        cameFrom.set(s, s.contains(document.activeElement) ? lastFocus : document.activeElement)
        const p = panelOf(s)
        if (p && !s.contains(document.activeElement)) { p.tabIndex = -1; p.style.outline = 'none'; p.focus({ preventScroll: true }) }
      }
    }
    const removed = (el: Element) => {
      for (const s of el.matches('.k-sheet') ? [el] : el.querySelectorAll('.k-sheet')) {
        const back = cameFrom.get(s)
        if (back instanceof HTMLElement && back.isConnected && (!document.activeElement || document.activeElement === document.body)) back.focus({ preventScroll: true })
      }
    }
    const seen = new MutationObserver(list => { for (const r of list) { r.addedNodes.forEach(n => { if (n instanceof Element) added(n) }); r.removedNodes.forEach(n => { if (n instanceof Element) removed(n) }) } })
    seen.observe(document.body, { childList: true, subtree: true })
    const left = (e: FocusEvent) => { if (e.target instanceof Element && !e.target.closest('.k-sheet')) lastFocus = e.target }
    document.addEventListener('focusout', left)

    const key = (e: KeyboardEvent) => {
      const s = topSheet()
      /* A <dialog> on top looks after itself. */
      if (!s || e.defaultPrevented || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        if (document.querySelector('.k-menu')) return
        /* After the page's own handler, if it has one: what is gone cannot be closed twice. */
        setTimeout(() => { if (s.isConnected && topSheet() === s) pressBeside(s) }, 0)
      } else if (e.key === 'Tab') {
        const all = [...s.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter(x => x.getClientRects().length), first = all[0], last = all.at(-1), now = document.activeElement
        if (!first || !last) return
        if (!s.contains(now) || (e.shiftKey ? now === first || now === panelOf(s) : now === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
      }
    }
    document.addEventListener('keydown', key)

    /* Pull down by the handle. */
    let pull: { sheet: Element; panel: HTMLElement; y: number; t: number } | null = null
    const start = (e: TouchEvent) => {
      const t = e.touches[0], sheet = (e.target as Element).closest?.('.k-sheet'), panel = sheet && panelOf(sheet)
      if (!phone.matches || !t || !panel || t.clientY - panel.getBoundingClientRect().top > HANDLE || (e.target as Element).closest('button,a,input')) return
      pull = { sheet: sheet!, panel, y: t.clientY, t: e.timeStamp }; panel.style.transition = 'none'
    }
    const move = (e: TouchEvent) => { if (!pull) return; e.preventDefault(); pull.panel.style.translate = `0 ${Math.max(0, e.touches[0]!.clientY - pull.y)}px` }
    const end = (e: TouchEvent) => {
      if (!pull) return
      const { sheet, panel, y, t } = pull, by = (e.changedTouches[0]?.clientY ?? y) - y; pull = null
      panel.style.transition = 'translate .25s ease-out'
      if (by > 100 || (by > 30 && by / (e.timeStamp - t) > 0.5)) { panel.style.translate = '0 100%'; pressBeside(sheet); setTimeout(() => { if (sheet.isConnected) panel.style.translate = '' }, 400) } else panel.style.translate = ''
    }
    document.addEventListener('touchstart', start, { passive: true }); document.addEventListener('touchmove', move, { passive: false }); document.addEventListener('touchend', end); document.addEventListener('touchcancel', end)
    return () => {
      seen.disconnect(); document.removeEventListener('focusout', left); document.removeEventListener('keydown', key)
      document.removeEventListener('touchstart', start); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', end); document.removeEventListener('touchcancel', end)
    }
  }, [])
  return null
}
