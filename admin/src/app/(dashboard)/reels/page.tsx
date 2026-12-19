'use client'

import { motion } from 'framer-motion'
import { Check, Clapperboard, Flag, Heart, MessageCircle, Trash2, X } from 'lucide-react'
import { PageHeader } from '@/components/ui/PageHeader'
import { AvatarImg } from '@/components/ui/AvatarImg'
import Spinner from '@/components/ui/Spinner'
import { useAdminReels, useReviewReel, type AdminReel, type ReelStatus } from '@/lib/api/reels'
import { useQueryState } from '@/lib/useQueryState'
import { useToast } from '@/store/ui.store'

/* Reels students post from the app. A new reel waits here until it is
   approved; only then does the academy see it. Rejecting or removing one
   tells its author, with the reason given. */

const TABS: { key: ReelStatus; label: string }[] = [
  { key: 'pending',  label: 'Waiting' },
  { key: 'approved', label: 'Live' },
  { key: 'rejected', label: 'Not approved' },
]

function fmtDate(d: string) {
  return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export default function ReelsPage() {
  const [tab, setTab] = useQueryState<ReelStatus>('status', 'pending')
  const { data, isLoading } = useAdminReels(tab)
  const review = useReviewReel()
  const toast  = useToast()

  const act = async (r: AdminReel, action: 'approve' | 'reject' | 'remove') => {
    let reason: string | undefined
    if (action !== 'approve') {
      const asked = prompt(action === 'reject' ? 'Why is it not approved? (shown to the student)' : 'Why is it removed? (shown to the student)')
      if (asked === null) return
      reason = asked.trim() || undefined
    }
    try {
      await review.mutateAsync({ id: r.id, action, reason })
      toast.success(action === 'approve' ? 'Reel is live' : action === 'reject' ? 'Reel not approved' : 'Reel removed')
    } catch (err: any) {
      toast.error('Could not update the reel', err?.response?.data?.error?.message)
    }
  }

  return (
    <div>
      <PageHeader title="Reels" subtitle="Short videos students post from the app — approve them before the academy sees them"
        badge={{ label: 'Moderation', color: '#E1306C' }} />

      <div className="mb-5 flex flex-wrap gap-2">
        {TABS.map(t => {
          const on = t.key === tab
          const n = data?.counts?.[t.key] ?? 0
          return (
            <button key={t.key} onClick={() => setTab(t.key)}
              className="flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors"
              style={{ background: on ? 'rgba(225,48,108,0.15)' : 'rgba(255,255,255,0.04)', color: on ? '#F472B6' : 'rgba(255,255,255,0.6)',
                border: `1px solid ${on ? 'rgba(225,48,108,0.35)' : 'rgba(255,255,255,0.07)'}` }}>
              {t.label}
              <span className="rounded-md px-1.5 text-xs" style={{ background: 'rgba(255,255,255,0.08)' }}>{n}</span>
            </button>
          )
        })}
      </div>

      {isLoading && (
        <div className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>
          <Spinner size={14} />Loading…
        </div>
      )}

      {!isLoading && data?.items.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-sm" style={{ color: 'rgba(255,255,255,0.35)' }}>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl" style={{ background: 'rgba(255,255,255,0.05)' }}>
            <Clapperboard size={20} style={{ color: 'rgba(255,255,255,0.2)' }} />
          </div>
          <p>{tab === 'pending' ? 'Nothing waiting for approval.' : 'No reels here yet.'}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {data?.items.map((r, i) => (
          <motion.div key={r.id}
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025 }}
            className="flex flex-col overflow-hidden rounded-2xl"
            style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}>
            {/* 9:16, as students see it. */}
            <div className="relative w-full bg-black" style={{ aspectRatio: '9 / 16' }}>
              <video src={r.videoUrl} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full object-contain" />
              {r.reportCount > 0 && (
                <span className="absolute left-2 top-2 flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold"
                  style={{ background: 'rgba(239,68,68,0.85)', color: '#fff' }}>
                  <Flag size={11} />{r.reportCount} report{r.reportCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <div className="flex flex-1 flex-col gap-3 p-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-full"
                  style={{ background: 'rgba(0,87,184,0.15)', border: '1px solid rgba(0,87,184,0.25)' }}>
                  <AvatarImg src={r.author.avatarUrl} className="h-full w-full object-cover"
                    fallback={<span className="text-xs font-bold" style={{ color: '#0057b8' }}>{r.author.name[0] ?? '?'}</span>} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{r.author.name}</p>
                  <p className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>{fmtDate(r.createdAt)}</p>
                </div>
              </div>
              {r.caption && <p className="text-sm leading-relaxed" style={{ color: 'rgba(255,255,255,0.75)' }}>{r.caption}</p>}
              {r.rejectReason && (
                <p className="rounded-lg px-2.5 py-1.5 text-xs" style={{ background: 'rgba(239,68,68,0.08)', color: '#FCA5A5' }}>{r.rejectReason}</p>
              )}
              {r.status === 'approved' && (
                <div className="flex gap-4 text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>
                  <span className="flex items-center gap-1"><Heart size={12} />{r.likeCount}</span>
                  <span className="flex items-center gap-1"><MessageCircle size={12} />{r.commentCount}</span>
                </div>
              )}
              <div className="mt-auto flex gap-2">
                {r.status !== 'approved' && (
                  <button onClick={() => act(r, 'approve')} disabled={review.isPending}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold disabled:opacity-50"
                    style={{ background: 'rgba(16,185,129,0.15)', color: '#34D399', border: '1px solid rgba(16,185,129,0.3)' }}>
                    <Check size={14} />Approve
                  </button>
                )}
                {r.status === 'pending' && (
                  <button onClick={() => act(r, 'reject')} disabled={review.isPending}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold disabled:opacity-50"
                    style={{ background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.7)', border: '1px solid rgba(255,255,255,0.1)' }}>
                    <X size={14} />Reject
                  </button>
                )}
                {r.status === 'approved' && (
                  <button onClick={() => act(r, 'remove')} disabled={review.isPending}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold disabled:opacity-50"
                    style={{ background: 'rgba(239,68,68,0.1)', color: '#F87171', border: '1px solid rgba(239,68,68,0.25)' }}>
                    <Trash2 size={14} />Remove
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  )
}
