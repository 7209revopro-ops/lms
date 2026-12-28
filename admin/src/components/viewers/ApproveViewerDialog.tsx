'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { CheckCircle2, Check, ChevronDown, X } from 'lucide-react'
import type { AdminUser } from '@/lib/api/users'
import Spinner from '@/components/ui/Spinner'
import { useBackdropClose } from '@/hooks/useBackdropClose'

type ProgramCategory = '4x-trading' | 'digital-marketing' | 'ai' | 'jura' | 'cma'

const ALL_CATEGORIES: ProgramCategory[] = ['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma']

const CATEGORY_META: Record<ProgramCategory, { label: string; color: string; bg: string }> = {
  '4x-trading':        { label: 'FOREX Trading',     color: 'var(--k-green)', bg: 'var(--k-green-bg)'  },
  'jura':              { label: 'JURA',              color: 'var(--k-violet)', bg: 'var(--k-violet-bg)'  },
  'cma':               { label: 'CMA',              color: 'var(--k-teal)', bg: 'var(--k-teal-bg)'  },
  'digital-marketing': { label: 'Digital Marketing', color: 'var(--k-link)', bg: 'var(--k-tint)' },
  'ai':                { label: 'AI',                 color: 'var(--k-violet)', bg: 'var(--k-violet-bg)'  },
}

interface Props {
  user:          AdminUser
  scopeCategory: ProgramCategory | null
  loading:       boolean
  onClose:       () => void
  onConfirm:     (cats: ProgramCategory[]) => void
}

export function ApproveViewerDialog({ user, scopeCategory, loading, onClose, onConfirm }: Props) {
  const backdrop = useBackdropClose(onClose)
  const [cats, setCats]   = useState<ProgramCategory[]>(scopeCategory ? [scopeCategory] : [])
  const [open, setOpen]   = useState(false)

  const toggle = (cat: ProgramCategory) => {
    setCats(prev => prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat])
  }

  return (
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
        {...backdrop} />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className="relative w-full max-w-md rounded-2xl"
        style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)', zIndex: 1 }}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--k-green)' }}>Approve Viewer → Student</p>
            <h2 className="mt-0.5 text-base font-bold text-k-ink">{user.name}</h2>
            <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{user.email}</p>
          </div>
          <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-k-raise" style={{ color: 'var(--k-mute)' }}>
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--k-mute)' }}>
              Assign program category {scopeCategory ? '(locked to your role)' : '(select one or more)'}
            </label>

            {scopeCategory ? (
              <div className="flex items-center gap-2 rounded-xl px-3 py-2.5"
                style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                <span className="rounded-lg px-2 py-0.5 text-xs font-semibold"
                  style={{ background: CATEGORY_META[scopeCategory].bg, color: CATEGORY_META[scopeCategory].color }}>
                  {CATEGORY_META[scopeCategory].label}
                </span>
                <span className="text-xs" style={{ color: 'var(--k-mute)' }}>locked to your program</span>
              </div>
            ) : (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpen(v => !v)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-all"
                  style={{
                    background: 'var(--k-raise)',
                    border: `1px solid ${open ? 'var(--k-green-line)' : 'var(--k-line)'}`,
                    color: 'var(--k-ink)',
                  }}
                >
                  <span className="flex flex-wrap gap-1">
                    {cats.length === 0
                      ? <span style={{ color: 'var(--k-mute)' }}>Select program(s)…</span>
                      : cats.map(c => (
                        <span key={c} className="rounded-lg px-2 py-0.5 text-xs font-semibold"
                          style={{ background: CATEGORY_META[c].bg, color: CATEGORY_META[c].color }}>
                          {CATEGORY_META[c].label}
                        </span>
                      ))}
                  </span>
                  <ChevronDown size={13} style={{ color: 'var(--k-mute)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />
                </button>
                {open && (
                  <>
                    <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
                    <div className="k-menu absolute left-0 bottom-full z-[71] mb-1 w-full overflow-hidden rounded-xl py-1"
                      style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', boxShadow: 'var(--k-shadow)' }}>
                      {ALL_CATEGORIES.map(cat => {
                        const m = CATEGORY_META[cat]
                        const selected = cats.includes(cat)
                        return (
                          <button key={cat} type="button" onClick={() => toggle(cat)}
                            className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm transition-colors hover:bg-k-raise">
                            <div className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded"
                              style={{ background: selected ? m.bg : 'var(--k-raise)', border: `1px solid ${selected ? m.color : 'var(--k-line)'}` }}>
                              {selected && <Check size={10} style={{ color: m.color }} />}
                            </div>
                            <span style={{ color: selected ? m.color : 'var(--k-ink2)' }}>{m.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-medium transition-colors hover:bg-k-raise"
              style={{ color: 'var(--k-mute)' }}>
              Cancel
            </button>
            <button
              onClick={() => cats.length > 0 && onConfirm(cats)}
              disabled={loading || cats.length === 0}
              className="flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
              style={{ background: 'var(--k-green-fill)', boxShadow: 'none' }}>
              {loading && <Spinner size={13} />}
              <CheckCircle2 size={13} />
              Approve as Student
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
