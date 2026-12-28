'use client'

import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  BookOpen, Users, GraduationCap, DollarSign,
  TrendingUp, Star, ArrowUpRight,
} from 'lucide-react'
import { StatCard } from '@/components/ui/StatCard'
import { EnrollmentsChart } from '@/components/analytics/EnrollmentsChart'
import { RevenueChart } from '@/components/analytics/RevenueChart'
import { isProgrammeScoped, PROGRAM_LABEL } from '@/lib/programScope'
import { TopCoursesWidget } from '@/components/analytics/TopCoursesWidget'
import { CompletionWidget } from '@/components/analytics/CompletionWidget'
import { useCourses } from '@/lib/api/courses'
import { useAdminStats } from '@/lib/api/stats'
import { useCurrentUser } from '@/lib/api/user'
import { MyKpisCard } from '@/components/mentor-kpis/MentorKpiViews'
import Link from 'next/link'
import Spinner from '@/components/ui/Spinner'
import { useOrgCurrency, formatCoursePrice } from '@/lib/currency'
import { getActiveTimeZone } from '@/lib/timezone'
import { WalletCard } from '@/components/wallet/WalletCard'

/* The hour this greeting reads must come from the ACADEMY's clock, not the
   machine's. Two reasons, and the second is the one that bites:

     * the rest of this dashboard is shown in the active academy's zone
       (TimezoneScope in app/providers.tsx), so a greeting on the viewer's
       own clock could contradict every timestamp beside it; and
     * `new Date().getHours()` during render is evaluated once on the server,
       which runs in Asia/Dubai, and again in the browser. Land either side
       of a bucket boundary and the two disagree, React reports a hydration
       mismatch and throws the server HTML away.

   Reading it through the academy zone makes the value deterministic, and
   `useGreeting` below keeps it out of the first client render entirely. */
function timeGreeting(): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', hour12: false, timeZone: getActiveTimeZone(),
  }).format(new Date()))
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

/** Empty on the server and on the first client render, so there is nothing
    for hydration to disagree about; filled immediately afterwards. */
function useGreeting(): string {
  const [greeting, setGreeting] = useState('')
  useEffect(() => { setGreeting(timeGreeting()) }, [])
  return greeting
}

/** The Dashboard before December 2026, for whoever keeps the old menu. */
export function OldDashboard() {
  const cur = useOrgCurrency()
  const { data: coursesData, isError: coursesError, refetch: refetchCourses } =
    useCourses({ per_page: 5, status: 'published', sort: 'createdAt:desc' })
  const { data: stats, isLoading: statsLoading } = useAdminStats()
  const { data: currentUser } = useCurrentUser()
  const firstName = currentUser?.name?.split(' ')[0] ?? 'Admin'
  const greeting = useGreeting()

  /* Split a money value into a display number + suffix so StatCard's
     prefix/suffix props work (it expects `value: number`). */
  function splitCompact(n: number): { value: number; suffix: string } {
    if (n >= 1_000_000) return { value: Math.round((n / 1_000_000) * 10) / 10, suffix: 'M' }
    if (n >= 1_000)     return { value: Math.round((n / 1_000) * 10) / 10,     suffix: 'k' }
    return { value: Math.round(n), suffix: '' }
  }
  const rev = splitCompact(stats?.revenueEstimate ?? 0)
  /* A department's sub_admin sees its department's figures and no revenue —
     revenue is admin-only (plan.md §10, R6); the API sends null for them. */
  const departmentScoped = isProgrammeScoped(currentUser)
  const departmentName = currentUser?.program ? (PROGRAM_LABEL[currentUser.program] ?? currentUser.program) : null

  const allCards = [
    { label: 'Total Courses',    value: stats?.totalCourses     ?? 0, change: 0, changeLabel: `${stats?.publishedCourses ?? 0} published · ${stats?.draftCourses ?? 0} drafts`, icon: BookOpen,      color: 'var(--k-link)', prefix: '',  suffix: '',         delay: 0     },
    { label: 'Total Students',   value: stats?.totalStudents    ?? 0, change: 0, changeLabel: `${stats?.totalEnrollments ?? 0} active enrollments`,                            icon: Users,         color: 'var(--k-link)', prefix: '',  suffix: '',         delay: 0.05  },
    { label: 'Instructors',      value: stats?.totalInstructors ?? 0, change: 0, changeLabel: 'Course authors',                                                                 icon: GraduationCap, color: 'var(--k-violet)', prefix: '',  suffix: '',         delay: 0.1   },
    { label: 'Revenue (est.)',   value: rev.value,                     change: 0, changeLabel: 'Sum of paid course earnings',                                                   icon: DollarSign,    color: 'var(--k-green)', prefix: cur.symbol, suffix: rev.suffix, delay: 0.15  },
  ]
  const statCards = departmentScoped ? allCards.filter(c => c.label !== 'Revenue (est.)') : allCards

  return (
    <div className="space-y-8">
      {/* ── Welcome ─────────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 24 }}>
        <h1 className="text-2xl font-bold text-k-ink" style={{ }}>
          {greeting ? `${greeting}, ` : ''}{firstName} 👋
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--k-mute)' }}>
          {departmentScoped && departmentName
            ? <>Here&apos;s what&apos;s happening in the {departmentName} department today.</>
            : <>Here&apos;s what&apos;s happening with Delta Institutions today.</>}
        </p>
      </motion.div>

      {/* ── My wallet, first in the row (2026-11-04) ── */}
      <WalletCard />

      {/* ── An instructor's KPI points, from Root (2026-11-09) — shows only once there are some ── */}
      {currentUser?.role === 'instructor' && <MyKpisCard />}

      {/* ── Stat cards ──────────────────────────────── */}
      <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${departmentScoped ? 'xl:grid-cols-3' : 'xl:grid-cols-4'}`}>
        {statsLoading
          ? Array.from({ length: departmentScoped ? 3 : 4 }).map((_, i) => (
              <div key={i} className="h-[110px] rounded-2xl animate-pulse"
                style={{ background: 'var(--k-raise)', border: '1px solid var(--k-line)' }} />
            ))
          : statCards.map(s => <StatCard key={s.label} {...s} />)
        }
      </div>

      {/* ── Analytics row ──────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2"><EnrollmentsChart /></div>
        <CompletionWidget />
      </div>

      {/* ── Revenue chart — admins only ─────────────── */}
      {!departmentScoped && <RevenueChart />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-3"><TopCoursesWidget /></div>
      </div>

      {/* ── Bottom grid ─────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Recent courses ─ 3/5 */}
        <motion.div
          initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, type: 'spring', stiffness: 240, damping: 24 }}
          className="col-span-5 lg:col-span-3 rounded-2xl overflow-hidden"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
          <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--k-line)' }}>
            <h2 className="text-sm font-semibold text-k-ink">Recent Courses</h2>
            <Link href="/courses" className="flex items-center gap-1 text-xs font-semibold transition-opacity hover:opacity-70" style={{ color: 'var(--k-link)' }}>
              View all <ArrowUpRight size={12} />
            </Link>
          </div>
          <div className="">
            {/* `!coursesData` is true both while loading AND after the query
                has given up, so a failed fetch left this panel spinning for
                ever on a query React Query had already stopped retrying. */}
            {!coursesData && coursesError && (
              <div className="flex flex-col items-center gap-2 px-5 py-8 text-sm">
                <p className="font-semibold text-k-ink">Could not load recent courses</p>
                <button type="button" onClick={() => void refetchCourses()}
                  className="mt-1 inline-flex min-h-[44px] items-center rounded-xl px-4 text-xs font-semibold sm:min-h-0 sm:py-2"
                  style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)', color: 'var(--k-link)' }}>
                  Try again
                </button>
              </div>
            )}
            {!coursesData && !coursesError && (
              <div className="flex items-center justify-center gap-2 px-5 py-10 text-sm" style={{ color: 'var(--k-mute)' }}>
                <Spinner size={14} />Loading…
              </div>
            )}
            {coursesData?.docs.length === 0 && (
              <p className="px-5 py-8 text-center text-sm" style={{ color: 'var(--k-mute)' }}>
                No published courses yet.
              </p>
            )}
            {coursesData?.docs.map((c, i) => (
              <motion.div key={c.id}
                initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.25 + i * 0.04 }}
                className="flex border-b border-k-line items-center gap-3 px-5 py-3.5 transition-colors hover:bg-k-raise">
                <div className="relative h-10 w-16 flex-shrink-0 overflow-hidden rounded-xl"
                  style={{ background: 'var(--k-raise)' }}>
                  {c.thumbnailUrl && <img src={c.thumbnailUrl} alt="" className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-k-ink">{c.title}</p>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--k-mute)' }}>
                      <Users size={10} />{c.enrolledCount.toLocaleString()}
                    </span>
                    {c.ratingAvg > 0 && (
                      <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--k-amber)' }}>
                        <Star size={10} fill="var(--k-amber)" />{c.ratingAvg.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-semibold text-k-ink">
                    {formatCoursePrice(c, cur)}
                  </p>
                  <span className="text-xs font-semibold"
                    style={{ color: c.status === 'published' ? 'var(--k-green)' : 'var(--k-amber)' }}>
                    {c.status}
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Platform snapshot ─ 2/5 */}
        <motion.div
          initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, type: 'spring', stiffness: 240, damping: 24 }}
          className="col-span-5 lg:col-span-2 rounded-2xl overflow-hidden"
          style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
          <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--k-line)' }}>
            <h2 className="text-sm font-semibold text-k-ink">Platform Snapshot</h2>
          </div>
          <div className="px-5 py-3 space-y-0">
            {[
              { label: 'Total enrollments', value: stats?.totalEnrollments,  color: 'var(--k-green)' },
              { label: 'Reviews submitted', value: stats?.totalReviews,      color: 'var(--k-amber)' },
              { label: 'Published courses', value: stats?.publishedCourses,  color: 'var(--k-link)' },
              { label: 'Draft courses',     value: stats?.draftCourses,      color: 'var(--k-link)' },
              { label: 'Instructors',       value: stats?.totalInstructors,  color: 'var(--k-violet)' },
            ].map((row, i) => (
              <motion.div key={row.label}
                initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.3 + i * 0.05 }}
                className="flex items-center justify-between py-3"
                style={{ borderBottom: i < 4 ? '1px solid var(--k-line)' : 'none' }}>
                <div className="flex items-center gap-2.5">
                  <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: row.color }} />
                  <p className="text-xs" style={{ color: 'var(--k-ink2)' }}>{row.label}</p>
                </div>
                <p className="text-sm font-bold text-k-ink tabular-nums">
                  {statsLoading || row.value === undefined ? '—' : row.value.toLocaleString()}
                </p>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* ── Quick actions ────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35, type: 'spring', stiffness: 240, damping: 24 }}
        className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { label: 'Add Course',      href: '/courses/new',  icon: BookOpen,   color: 'var(--k-link)' },
          { label: 'View Students',   href: '/students',     icon: Users,      color: 'var(--k-link)' },
          { label: 'Categories',      href: '/categories',   icon: TrendingUp, color: 'var(--k-green)' },
          { label: 'Reviews Queue',   href: '/reviews',      icon: Star,       color: 'var(--k-amber)' },
        ].map((a, i) => {
          const Icon = a.icon
          return (
            <Link key={a.href} href={a.href}>
              <motion.div
                /* The delay belongs INSIDE animate. As a sibling `transition`
                   prop it becomes the default for whileHover and whileTap too,
                   so the fourth tile waited 520ms before showing any press
                   feedback - by which time the Link had already navigated and
                   the tap read as dead. */
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0, transition: { delay: 0.4 + i * 0.04 } }}
                whileHover={{ y: -3, boxShadow: `var(--k-shadow)` }}
                whileTap={{ scale: 0.97 }}
                className="flex cursor-pointer items-center gap-3 rounded-2xl p-4 transition-colors"
                style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl"
                  style={{ background: `color-mix(in srgb, ${a.color} 9%, transparent)`, border: `1px solid color-mix(in srgb, ${a.color} 16%, transparent)` }}>
                  <Icon size={16} style={{ color: a.color }} strokeWidth={1.8} />
                </div>
                <span className="text-sm font-semibold text-k-ink">{a.label}</span>
              </motion.div>
            </Link>
          )
        })}
      </motion.div>
    </div>
  )
}
