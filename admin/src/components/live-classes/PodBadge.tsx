'use client'

import { DoorOpen } from 'lucide-react'
import type { ClassPod } from '@/lib/api/liveClasses'

/** An online class's HRMS meeting pod (2026-10-18): which pod, "No pod free", or "Pod pending" while the HRMS is unreachable. */
export function PodBadge({ pod }: { pod?: ClassPod | null }) {
  if (!pod) return null
  const tone = pod.state === 'booked'
    ? { bg: 'var(--k-green-bg)', color: 'var(--k-green)', text: pod.roomName ?? 'Pod' }
    : pod.state === 'no_room'
      ? { bg: 'var(--k-red-bg)', color: 'var(--k-red)', text: 'No pod free' }
      : { bg: 'var(--k-amber-bg)', color: 'var(--k-amber)', text: 'Pod pending' }
  const title = pod.state === 'booked'
    ? `${pod.roomName} is booked in the HRMS for this class`
    : pod.note || (pod.state === 'no_room' ? 'Every pod is booked at this time' : 'The HRMS could not be reached — tried again shortly')
  return (
    <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold" style={{ background: tone.bg, color: tone.color }} title={title}>
      <DoorOpen size={8} />{tone.text}
    </span>
  )
}
