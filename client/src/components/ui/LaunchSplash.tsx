'use client'
import { useEffect, type CSSProperties } from 'react'

const DOTS = ['#1ED6E0', '#7EF0B5', '#FFD43B', '#FFFFFF', '#1ED6E0', '#7EF0B5', '#FFD43B', '#6EA8FE']

/** The mobile app's opening, over the first page of a visit. All CSS (.launch in
    globals.css), so it plays before React starts and always clears by itself.
    Pages after the first are marked by the boot script in app/layout.tsx; this
    marks the page it played on, so moving about inside it never replays it. */
export function LaunchSplash() {
  useEffect(() => {
    const id = setTimeout(() => document.documentElement.setAttribute('data-launched', ''), 1600)
    return () => clearTimeout(id)
  }, [])
  return (
    <div aria-hidden className="launch">
      <div className="launch-fill" />
      <div className="launch-ring" />
      {DOTS.map((c, i) => (
        <div key={i} className="launch-dot" style={{ background: c, '--a': `${i * 45}deg`, '--far': `-${96 + (i % 2) * 26}px` } as CSSProperties} />
      ))}
      <div className="launch-logo">
        {/* eslint-disable @next/next/no-img-element -- needed at once, at one small size */}
        <img src="/splash-icon.png" alt="" fetchPriority="high" />
        <img src="/splash-icon-dark.png" alt="" fetchPriority="high" />
      </div>
    </div>
  )
}
