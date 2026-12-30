'use client'

/* ─────────────────────────────────────────────────────────────
   After a class  (the user, 2026-12-30)

   When a live class ends, its assignment and study materials open for the
   student (lib/api/afterClass.ts). They are told by:
     • a "Class complete" sheet, once for each class, the next time they are on
       the site in the week after it (localStorage, so not again on a reload), and
     • a card on Home while an assignment is still to send.
   Nothing is awarded here that the app does not already keep: no made-up points.
───────────────────────────────────────────────────────────── */

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowRight, ChevronRight, ClipboardList, FolderOpen, PartyPopper, X } from 'lucide-react'
import { useCurrentUser } from '@/lib/api/user'
import { useAfterClass, dueWords, todo, type AfterClassRow } from '@/lib/api/afterClass'

const SEEN_KEY = 'delta.afterClass.seen'
const WEEK = 7 * 86_400_000

const seenIds = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[] } catch { return [] } }
const markSeen = (id: string) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seenIds(), id])].slice(-60))) } catch { /* not kept */ } }

export const assignmentHref = (r: AfterClassRow) => `/assignments?class=${r.id}`
export const materialsHref = (r: AfterClassRow) => `/study-materials#class-${r.id}`

function useStudent() {
  const { data: user } = useCurrentUser()
  return user?.role === 'student' && !user?.impersonation
}

/** On Home while an assignment is still to send: the most urgent one. */
export function AssignmentDueCard() {
  const student = useStudent()
  const { data } = useAfterClass(!!student)
  const first = todo(data)[0]
  if (!first) return null
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
      <Link href={assignmentHref(first)} className="card-lip flex items-center gap-3.5 p-3.5">
        <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[15px]" style={{ background: first.late ? '#FEE2E2' : '#E6F0FF', color: first.late ? '#DC2626' : 'var(--color-primary)' }}><ClipboardList size={22} /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-bold" style={{ color: 'var(--color-heading)' }}>{first.tasks[0]?.title ?? 'Assignment'}</span>
          <span className="mt-0.5 block truncate text-[13px] font-semibold" style={{ color: first.late ? '#DC2626' : 'var(--color-text-secondary)' }}>{dueWords(first.dueAt)} · {first.title}</span>
        </span>
        <ChevronRight size={20} className="shrink-0 text-[var(--color-text-muted)]" />
      </Link>
    </motion.div>
  )
}

export function ClassCompleteSheet() {
  const student = useStudent()
  const pathname = usePathname()
  const { data } = useAfterClass(!!student)
  const [row, setRow] = useState<AfterClassRow | null>(null)
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const on = () => setPhone(mq.matches)
    on(); mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  /* The newest class that just opened something and has not been shown. */
  const next = useMemo(() => {
    if (!data) return null
    const seen = new Set(seenIds()), now = Date.now()
    return data.find(r => r.state === 'unlocked' && !!r.endedAt && now - new Date(r.endedAt).getTime() < WEEK
      && (r.materialCount > 0 || (r.taskCount > 0 && !r.submission)) && !seen.has(r.id)) ?? null
  }, [data])
  /* Not over the class itself or the pages it leads to. */
  const quiet = !!pathname && /^\/(live-classes\/|assignments|study-materials|verify-documents)/.test(pathname)
  useEffect(() => {
    if (!next || quiet || row) return
    /* One sheet at a time: it waits while another pop-up (an announcement, second verification) is up. */
    let t: ReturnType<typeof setTimeout>
    const tryOpen = () => {
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) { t = setTimeout(tryOpen, 1500); return }
      setRow(next)
    }
    t = setTimeout(tryOpen, 1800)
    return () => clearTimeout(t)
  }, [next, quiet, row])

  const close = () => { if (row) markSeen(row.id); setRow(null) }
  const task = row?.tasks[0]
  const hasTask = !!row && row.taskCount > 0 && !row.submission

  return (
    <AnimatePresence>
      {row && (
        <motion.div key="ac-backdrop" className="fixed inset-0 z-[76]" style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
      )}
      {row && (
        <motion.div key="ac-dialog" className="fixed inset-x-0 bottom-0 z-[77] flex justify-center sm:inset-0 sm:items-center sm:p-4"
          initial={{ opacity: 0, y: phone ? '100%' : 0, scale: phone ? 1 : 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: phone ? '100%' : 0, scale: phone ? 1 : 0.96 }}
          transition={{ type: 'spring', stiffness: 380, damping: 34 }}
          drag={phone ? 'y' : false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_, info) => { if (info.offset.y > 90) close() }} onClick={phone ? undefined : close}>
          <div role="dialog" aria-modal="true" aria-labelledby="ac-title"
            className="relative w-full rounded-t-[28px] bg-[var(--color-bg-surface)] px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-3 sm:max-w-sm sm:rounded-[28px] sm:pb-6 sm:pt-6"
            style={{ border: '1px solid var(--color-border)', boxShadow: '0 -10px 40px rgba(0,0,0,0.30)' }} onClick={e => e.stopPropagation()}>
            <span aria-hidden className="mx-auto mb-4 block h-1.5 w-10 rounded-full sm:hidden" style={{ background: 'var(--color-border)' }} />
            <button onClick={close} aria-label="Close" className="absolute right-3 top-3 hidden rounded-lg p-1.5 sm:block" style={{ color: 'var(--color-text-muted)' }}><X size={16} /></button>

            <div className="rounded-[22px] px-4 py-5 text-center" style={{ background: '#E6F7EC' }}>
              <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-[18px] bg-white" style={{ color: '#1E9E4A', boxShadow: '0 4px 0 #BFE8CD' }}><PartyPopper size={28} /></div>
              <h2 id="ac-title" className="text-xl font-bold" style={{ color: '#14532D' }}>Class complete</h2>
              <p className="mt-0.5 text-sm font-semibold" style={{ color: '#166534' }}>{row.title}</p>
              {row.module && <p className="text-[13px] font-medium" style={{ color: '#166534' }}>{row.module.title}</p>}
            </div>

            <p className="mb-2 mt-4 text-xs font-bold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">Just opened for you</p>
            <div className="flex flex-col gap-2">
              {hasTask && (
                <Link href={assignmentHref(row)} onClick={close} className="card-lip flex items-center gap-3 p-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px]" style={{ background: '#E6F0FF', color: 'var(--color-primary)' }}><ClipboardList size={20} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold" style={{ color: 'var(--color-heading)' }}>{task?.title ?? 'Assignment'}</span>
                    <span className="block text-[13px] font-medium text-[var(--color-text-secondary)]">{dueWords(row.dueAt)}</span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-[var(--color-text-muted)]" />
                </Link>
              )}
              {row.materialCount > 0 && (
                <Link href={materialsHref(row)} onClick={close} className="card-lip flex items-center gap-3 p-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px]" style={{ background: '#E6F7EC', color: '#1E9E4A' }}><FolderOpen size={20} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold" style={{ color: 'var(--color-heading)' }}>{row.materialCount} study material{row.materialCount === 1 ? '' : 's'}</span>
                    <span className="block truncate text-[13px] font-medium text-[var(--color-text-secondary)]">{row.materials.map(m => m.title).join(', ')}</span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-[var(--color-text-muted)]" />
                </Link>
              )}
            </div>

            <div className="mt-5 flex flex-col gap-2">
              <Link href={hasTask ? assignmentHref(row) : materialsHref(row)} onClick={close} className="btn-lip w-full" style={{ minHeight: 52, borderRadius: 18, fontSize: 15 }}>
                {hasTask ? 'Start the assignment' : 'See the study materials'} <ArrowRight size={14} />
              </Link>
              <button onClick={close} className="min-h-[44px] rounded-2xl text-sm font-medium" style={{ color: 'var(--color-text-secondary)' }}>Later</button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
