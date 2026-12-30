'use client'

/* ─────────────────────────────────────────────────────────────
   Second verification  (2026-12-30)

   An approved student enrolled through a sales CRM usually has no photo or ID
   on the LMS (backend utils/secondVerification.ts). They are asked for them by:
     • a banner on Home, under the hero, and
     • a pop-up once per visit — sessionStorage, so it shows again each time
       the site or the installed app is opened afresh, never on every click.
   Nothing is held back (the user's choice: banner only, no block). Both stop
   on their own once /verify-documents has the missing files.
───────────────────────────────────────────────────────────── */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { ShieldAlert, ShieldCheck, ArrowRight, X } from 'lucide-react'
import { useCurrentUser } from '@/lib/api/user'

export const VERIFY_PATH = '/verify-documents'
const SEEN_KEY = 'delta.secondVerification.popupSeen'

/** "your photo and ID" / "your photo" / "your ID" — what this student still owes. */
export function missingWords(missing: Array<'photo' | 'id'>): string {
  const photo = missing.includes('photo'), id = missing.includes('id')
  return photo && id ? 'your photo and ID' : photo ? 'your photo' : 'your ID document'
}

function useDue() {
  const { data: user } = useCurrentUser()
  const pathname = usePathname()
  const sv = user?.role === 'student' ? user.secondVerification : undefined
  /* Never on the upload page itself, and never while staff look through the student's eyes. */
  const show = !!sv?.due && !pathname?.startsWith(VERIFY_PATH) && !user?.impersonation
  return { show, missing: sv?.missing ?? [] }
}

/** Shown on Home only, under the hero (my-learning/page.tsx places it) — the user's choice, 2026-12-30.
    Other pages keep to the once-per-visit drawer below. */
export function SecondVerificationBanner() {
  const { show, missing } = useDue()
  if (!show) return null
  /* A card like the ones under it on Home (globals.css .sv-card): the whole of it is the link. */
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
      <Link href={VERIFY_PATH} role="status" className="sv-card">
        <span className="sv-tile"><ShieldAlert size={22} /></span>
        <span className="min-w-0 flex-1">
          <span className="sv-title block">Second verification pending</span>
          <span className="sv-sub mt-0.5 block truncate text-[13px] font-semibold">
            Upload {missingWords(missing)}
          </span>
        </span>
        <span className="btn-lip flex-shrink-0" style={{ minHeight: 40, padding: '0 16px', borderRadius: 14, fontSize: 13.5 }}>
          Upload <ArrowRight size={14} />
        </span>
      </Link>
    </motion.div>
  )
}

export function SecondVerificationPopup() {
  const { show, missing } = useDue()
  const [open, setOpen] = useState(false)
  /* Below `sm` the pop-up is a bottom drawer. */
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const on = () => setPhone(mq.matches)
    on(); mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  useEffect(() => {
    if (!show) { setOpen(false); return }
    let seen = false
    try { seen = sessionStorage.getItem(SEEN_KEY) === '1' } catch { /* private mode: show it */ }
    if (seen) return
    /* A moment after the page settles, so it does not land on top of the first paint. */
    const t = setTimeout(() => setOpen(true), 1200)
    return () => clearTimeout(t)
  }, [show])

  const close = () => {
    try { sessionStorage.setItem(SEEN_KEY, '1') } catch { /* nothing to keep */ }
    setOpen(false)
  }

  return (
    <AnimatePresence>
      {open && show && (
        <motion.div
          key="sv-backdrop"
          className="fixed inset-0 z-[78]"
          style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={close}
        />
      )}
      {open && show && (
        <motion.div
          key="sv-dialog"
          className="fixed inset-x-0 bottom-0 z-[79] flex justify-center sm:inset-0 sm:items-center sm:p-4"
          initial={{ opacity: 0, y: phone ? '100%' : 0, scale: phone ? 1 : 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: phone ? '100%' : 0, scale: phone ? 1 : 0.96 }}
          transition={{ type: 'spring', stiffness: 380, damping: 34 }}
          drag={phone ? 'y' : false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_, info) => { if (info.offset.y > 90) close() }}
          onClick={phone ? undefined : close}
        >
          {/* A bottom drawer on a phone (drag it down to close), a card in the middle on a wide screen. */}
          <div
            role="dialog" aria-modal="true" aria-labelledby="sv-title"
            className="relative w-full rounded-t-[28px] bg-[var(--color-bg-surface)] px-6 pb-[calc(20px+env(safe-area-inset-bottom))] pt-3 text-center sm:max-w-sm sm:rounded-2xl sm:pb-6 sm:pt-6"
            style={{ border: '1px solid var(--color-border)', boxShadow: '0 -10px 40px rgba(0,0,0,0.30)' }}
            onClick={e => e.stopPropagation()}
          >
            <span aria-hidden className="mx-auto mb-4 block h-1.5 w-10 rounded-full sm:hidden" style={{ background: 'var(--color-border)' }} />
            <button onClick={close} aria-label="Close" className="absolute right-3 top-3 hidden rounded-lg p-1.5 sm:block" style={{ color: 'var(--color-text-muted)' }}>
              <X size={16} />
            </button>
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-[20px]" style={{ background: '#FFF4D6', color: '#B45309', boxShadow: '0 4px 0 #F3DFA6' }}>
              <ShieldCheck size={30} />
            </div>
            <h2 id="sv-title" className="text-xl font-bold">Second verification pending</h2>
            <p className="mt-1.5 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              Please upload {missingWords(missing)} to complete your student profile. It takes a minute, and your classes stay open meanwhile.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <Link
                href={VERIFY_PATH} onClick={close}
                className="btn-lip w-full" style={{ minHeight: 52, borderRadius: 18, fontSize: 15 }}
              >
                Upload now <ArrowRight size={14} />
              </Link>
              <button onClick={close} className="min-h-[44px] rounded-2xl text-sm font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                Later
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
