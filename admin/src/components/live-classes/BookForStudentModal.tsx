'use client'
import { zoneOf, foreignZoneTag } from '@/lib/timezone'

import React, { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/axios'
import { X, Search, UserPlus, AlertCircle, Building2 } from 'lucide-react'
import { useUsers } from '@/lib/api/users'
import Spinner from '@/components/ui/Spinner'
import { useAdminBookForStudent } from '@/lib/api/adminBookings'
import type { LiveClass } from '@/lib/api/liveClasses'
import type { AdminUser } from '@/lib/api/users'
import { useBackdropClose } from '@/hooks/useBackdropClose'
import { CsTag } from '@/components/ui/CsTag'

interface Props {
  live: LiveClass
  onClose: () => void
  onSuccess?: () => void
}

export function BookForStudentModal({ live, onClose, onSuccess }: Props) {
  const backdrop = useBackdropClose(onClose)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [selectedStudent, setSelectedStudent] = useState<AdminUser | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const { mutate: bookForStudent, isPending } = useAdminBookForStudent()

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  /* Debounce search */
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const { data, isLoading: searching } = useUsers('student', {
    search: debouncedSearch || undefined,
    per_page: 20,
    status: 'active',
    enrollmentStatus: 'approved',
  })

  const students = data?.docs ?? []
  const total    = data?.meta?.total_count ?? students.length

  /* A search that finds nobody says WHY. The list holds only students who can
     be booked — approved and active — so a student waiting for approval, or
     blocked, simply vanished, and that read as "the search is broken". Asked
     only when the search came up empty. */
  const emptySearch = !!debouncedSearch && !searching && !!data && students.length === 0
  const { data: unbookable } = useQuery({
    queryKey: ['admin', 'users', 'unbookable', debouncedSearch],
    enabled:  emptySearch,
    staleTime: 30_000,
    queryFn: async () => {
      const find = (params: Record<string, string | number>) =>
        api.get<{ data: AdminUser[] }>('/admin/users', { params: { role: 'student', search: debouncedSearch, per_page: 5, ...params } })
          .then(r => r.data.data ?? [])
      const [pending, blocked] = await Promise.all([
        find({ enrollmentStatus: 'pending' }),
        find({ enrollmentStatus: 'approved', status: 'inactive' }),
      ])
      return [
        ...pending.map(user => ({ user, why: 'waiting for approval', fix: 'approve them first' })),
        ...blocked.map(user => ({ user, why: 'blocked', fix: 'unblock them first' })),
      ]
    },
  })

  function handleBook() {
    if (!selectedStudent) return
    setError(null)
    bookForStudent(
      { liveClassId: live.id, studentId: selectedStudent.id },
      {
        onSuccess: () => {
          onSuccess?.()
          onClose()
        },
        onError: (err: any) => {
          const msg = err?.response?.data?.error?.message ?? 'Booking failed'
          setError(msg)
        },
      },
    )
  }

  /* The session this student is being booked into. Showing it in the wrong
     academy's clock is a mistake that reaches the student, so it is read in
     the class's own zone and tagged when that differs from the panel's. */
  const scheduledDate = new Date(live.scheduledStart).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
    timeZone: zoneOf(live.organizationSlug),
  }) + (foreignZoneTag(live.organizationSlug) ? ' ' + foreignZoneTag(live.organizationSlug) : '')

  return (
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" {...backdrop}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.18 }}
        className="relative w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden"
        style={{ background: 'var(--k-card)', borderColor: 'var(--k-line)' }}
        onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4" style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: 'var(--k-green-bg)' }}>
              <Building2 size={14} style={{ color: 'var(--k-green)' }} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-k-ink">Book a seat for a student</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--k-mute)' }}>
                {live.title} · {scheduledDate}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-lg transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-mute)' }}>
            <X size={14} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Capacity info */}
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--k-mute)' }}>
            <span>Capacity</span>
            <span>
              <span className="text-k-ink font-semibold">{live.bookedCount}</span>
              {' / '}
              <span>{live.sessionCapacity}</span>
              {live.bookedCount >= live.sessionCapacity && (
                <span className="ml-1.5 text-k-red font-semibold">FULL</span>
              )}
            </span>
          </div>

          {/* Search */}
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--k-ink2)' }}>
              Search Student
            </label>
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--k-mute)' }} />
              <input
                ref={inputRef}
                value={search}
                onChange={e => { setSearch(e.target.value); setSelectedStudent(null); setError(null) }}
                placeholder="Name or email…"
                className="w-full rounded-lg border py-2 pl-8 pr-3 text-sm text-k-ink placeholder:text-k-mute outline-none transition-colors focus:border-k-amber-line"
                style={{ background: 'var(--k-card)', borderColor: 'var(--k-line)' }}
              />
              {searching && (
                <Spinner size={12} variant="muted" className="absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </div>

          {/* Student list */}
          {students.length > 0 && !selectedStudent && (
            <div className="max-h-48 overflow-y-auto rounded-xl border" style={{ borderColor: 'var(--k-line)', background: 'var(--k-card)' }}>
              {students.map(s => (
                <button
                  key={s.id}
                  onClick={() => { setSelectedStudent(s); setError(null) }}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-k-raise"
                  style={{ borderBottom: '1px solid var(--k-line)' }}>
                  <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold"
                    style={{ background: 'var(--k-tint)', color: 'var(--k-link)' }}>
                    {s.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-k-ink truncate">{s.name}</p>
                    <p className="text-xs truncate" style={{ color: 'var(--k-mute)' }}>{s.email}</p>
                    <CsTag cs={s.tetraCs} />
                  </div>
                </button>
              ))}
              {total > students.length && (
                <p className="px-3 py-2 text-xs" style={{ color: 'var(--k-mute)' }}>
                  Showing {students.length} of {total} — type more of the name to narrow it down.
                </p>
              )}
            </div>
          )}

          {/* Nothing bookable matched — say so, and why */}
          {emptySearch && !selectedStudent && (
            <div className="rounded-xl px-3 py-2.5 text-xs"
              style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)', color: 'var(--k-ink2)' }}>
              <p>No approved student matches “{debouncedSearch}”.</p>
              {(unbookable ?? []).map(({ user, why, fix }) => (
                <p key={user.id} className="mt-1">
                  <span className="font-semibold text-k-ink">{user.name}</span> ({user.email}) is {why} — {fix}.
                </p>
              ))}
            </div>
          )}

          {/* Selected student */}
          {selectedStudent && (
            <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: 'var(--k-green-bg)', border: '1px solid var(--k-green-line)' }}>
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold"
                style={{ background: 'var(--k-green-bg)', color: 'var(--k-green)' }}>
                {selectedStudent.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-k-ink">{selectedStudent.name}</p>
                <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{selectedStudent.email}</p>
                <CsTag cs={selectedStudent.tetraCs} />
              </div>
              <button
                onClick={() => { setSelectedStudent(null); setSearch(''); setError(null) }}
                className="flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded-md transition-colors hover:bg-k-raise"
                style={{ color: 'var(--k-mute)' }}>
                <X size={12} />
              </button>
            </div>
          )}

          {/* Error */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs"
                style={{ background: 'var(--k-red-bg)', border: '1px solid var(--k-red-line)', color: 'var(--k-red)' }}>
                <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                {error}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 pb-5">
          <button
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-xs font-medium transition-colors hover:bg-k-raise"
            style={{ color: 'var(--k-mute)' }}>
            Cancel
          </button>
          <button
            onClick={handleBook}
            disabled={!selectedStudent || isPending || live.bookedCount >= live.sessionCapacity}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-k-ink transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ background: selectedStudent ? 'var(--k-green-fill)' : 'var(--k-green-bg)', color: 'var(--k-ink)' }}>
            {isPending ? <Spinner size={12} /> : <UserPlus size={12} />}
            {isPending ? 'Booking…' : 'Book Seat'}
          </button>
        </div>
      </motion.div>
    </div>
  )
}
