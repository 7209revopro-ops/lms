'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { CheckCircle2, XCircle, Info, X } from 'lucide-react'
import { useUIStore, type ToastKind } from '@/store/ui.store'

const STYLES: Record<ToastKind, { fg: string; bg: string; border: string; Icon: React.ElementType }> = {
  success: { fg: 'var(--k-green)', bg: 'var(--k-green-bg)',  border: 'var(--k-green-line)', Icon: CheckCircle2 },
  error:   { fg: 'var(--k-red)', bg: 'var(--k-red-bg)',  border: 'var(--k-red-line)', Icon: XCircle      },
  info:    { fg: 'var(--k-link)', bg: 'var(--k-tint)', border: 'var(--k-blue-line)', Icon: Info        },
}

export function Toaster() {
  const toasts   = useUIStore(s => s.toasts)
  const popToast = useUIStore(s => s.popToast)

  /* `w-full` on a FIXED element resolves against the viewport, not against the
     space left of right-6, so at 375px this was a 375px box pushed 24px right
     and every toast hung 24px off the LEFT edge with its status icon sliced.
     max-w-sm (384px) never clamped it. Same bug the client app had. */
  return (
    <div className="pointer-events-none fixed bottom-[calc(var(--dock,0px)+24px)] left-4 right-4 z-[100] flex flex-col gap-2 sm:left-auto sm:right-6 sm:w-full sm:max-w-sm">
      <AnimatePresence initial={false}>
        {toasts.map(t => (
          <ToastCard key={t.id} {...t} onDismiss={() => popToast(t.id)} />
        ))}
      </AnimatePresence>
    </div>
  )
}

function ToastCard({
  id, kind, title, body, href, onDismiss,
}: {
  id:       string
  kind:     ToastKind
  title:    string
  body?:    string
  href?:    string
  onDismiss: () => void
}) {
  const s = STYLES[kind]
  const Icon = s.Icon

  useEffect(() => {
    /* Auto-dismiss after 4s. */
    const t = setTimeout(onDismiss, 4000)
    return () => clearTimeout(t)
  }, [id, onDismiss])

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 24, scale: 0.96 }}
      animate={{ opacity: 1, x: 0,  scale: 1   }}
      exit={{    opacity: 0, x: 24, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className="pointer-events-auto flex items-start gap-3 rounded-2xl p-3.5"
      style={{
        background:      'var(--k-card)',
        border:          `1px solid ${s.border}`,
        boxShadow:       'var(--k-shadow)',
        backdropFilter:  'blur(8px)',
      }}>
      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl"
        style={{ background: s.bg, border: `1px solid ${s.border}` }}>
        <Icon size={15} style={{ color: s.fg }} />
      </div>
      {(() => {
        const text = (
          <>
            <p className="text-sm font-semibold text-k-ink">{title}</p>
            {body && (
              <p className="mt-0.5 line-clamp-3 break-words text-xs leading-relaxed" style={{ color: 'var(--k-ink2)' }}>
                {body}
              </p>
            )}
          </>
        )
        return href
          ? <Link href={href} onClick={onDismiss} className="min-w-0 flex-1 hover:opacity-90">{text}</Link>
          : <div className="min-w-0 flex-1">{text}</div>
      })()}
      <button onClick={onDismiss}
        className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-k-raise"
        style={{ color: 'var(--k-mute)' }}>
        <X size={11} />
      </button>
    </motion.div>
  )
}
