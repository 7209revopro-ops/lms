'use client'

import { motion } from 'framer-motion'
import Link from 'next/link'
import { Crown, Star, Users, BookOpen, ArrowUpRight } from 'lucide-react'
import { useTopCourses } from '@/lib/api/stats'
import Spinner from '@/components/ui/Spinner'

export function TopCoursesWidget() {
  const { data, isLoading } = useTopCourses(5)
  const max = Math.max(1, ...(data?.map(c => c.enrolledCount) ?? []))

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl p-5"
      style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1.5">
            <Crown size={13} style={{ color: 'var(--k-amber)' }} />
            <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--k-amber)' }}>
              Top performers
            </span>
          </div>
          <h3 className="mt-0.5 text-sm font-bold text-k-ink">Most enrolled courses</h3>
        </div>
        <Link href="/courses" className="flex items-center gap-1 text-xs font-semibold transition-opacity hover:opacity-70"
          style={{ color: 'var(--k-mute)' }}>
          All <ArrowUpRight size={11} />
        </Link>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-8 text-sm" style={{ color: 'var(--k-mute)' }}>
          <Spinner size={14} />Loading…
        </div>
      ) : !data || data.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-xs" style={{ color: 'var(--k-mute)' }}>
          <BookOpen size={20} style={{ color: 'var(--k-mute)' }} />
          No courses yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {data.map((c, i) => {
            const pct = (c.enrolledCount / max) * 100
            return (
              <Link key={c.id} href={`/courses/${c.id}/edit`}
                className="group block rounded-xl p-2.5 transition-colors hover:bg-k-raise"
                style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                <div className="flex items-center gap-3">
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                    style={{
                      background: i === 0 ? 'var(--k-amber-bg)' : 'var(--k-raise)',
                      color:      i === 0 ? 'var(--k-amber)' : 'var(--k-mute)',
                    }}>
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-k-ink">{c.title}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--k-raise)' }}>
                        <motion.div className="h-full rounded-full"
                          initial={{ width: 0 }} animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.7, ease: 'easeOut', delay: i * 0.05 }}
                          style={{ background: 'var(--k-blue)' }} />
                      </div>
                      <div className="flex items-center gap-2.5 text-xs flex-shrink-0" style={{ color: 'var(--k-mute)' }}>
                        <span className="inline-flex items-center gap-0.5">
                          <Users size={9} />{c.enrolledCount.toLocaleString()}
                        </span>
                        {c.ratingAvg > 0 && (
                          <span className="inline-flex items-center gap-0.5" style={{ color: 'var(--k-amber)' }}>
                            <Star size={9} fill="var(--k-amber)" />{c.ratingAvg.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </motion.div>
  )
}
