'use client'

/* The Schedule tab's header from the mobile app: the title on teal, and your
   journey on a glass card that opens the map. */
import Link from 'next/link'
import { ChevronRight, Trophy } from 'lucide-react'
import { useJourney } from '@/lib/api/journey'

export function ScheduleHero() {
  const { data } = useJourney()
  const levels = (data?.programmes ?? []).flatMap(p => p.levels)
  const held = levels.filter(l => l.state === 'completed' || l.state === 'current').length
  return (
    <header className="page-hero hero-teal-solid space-y-4" style={{ marginBottom: 20 }}>
      <div className="relative">
        <h1>Class schedule</h1>
        <p className="mt-1 text-[15px]">Pick a course, then book the class that suits you.</p>
      </div>
      {levels.length > 0 && (
        <Link href="/journey" aria-label="Your journey. Your levels, what is open and what comes next"
          className="relative block space-y-3 overflow-hidden rounded-[22px] p-3.5 transition-colors hover:bg-white/25"
          style={{ border: '1.5px solid rgba(255,255,255,0.26)', background: 'rgba(255,255,255,0.15)' }}>
          <span className="flex items-center gap-3">
            <span className="journey-float flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: '#FCD34D', borderBottom: '4px solid #D97706' }}>
              <Trophy size={24} color="#7C2D12" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[19px] text-white" style={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>Your journey</span>
              <span className="block text-[13px] font-medium" style={{ color: 'rgba(255,255,255,0.85)' }}>Your levels, what is open and what comes next</span>
            </span>
            <ChevronRight size={20} color="#fff" />
          </span>
          <span className="flex items-center gap-2.5">
            <span className="h-3 flex-1 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.22)' }}>
              <span className="block h-full rounded-full" style={{ width: `${Math.round((held / levels.length) * 100)}%`, background: '#B8F3C9' }} />
            </span>
            <span className="text-[13px] font-bold tabular-nums text-white">{held} of {levels.length} levels</span>
          </span>
        </Link>
      )}
    </header>
  )
}
