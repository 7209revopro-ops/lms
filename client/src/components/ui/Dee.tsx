'use client'
import { useEffect, useId, useState } from 'react'
import dynamic from 'next/dynamic'

/* The real 3D model: its own chunk, fetched in the browser only. */
const Robot3D = dynamic(() => import('./Robot3D'), { ssr: false })

let webgl: boolean | undefined
function hasWebGL() {
  if (webgl === undefined) {
    try { const c = document.createElement('canvas'); webgl = !!(c.getContext('webgl2') || c.getContext('webgl')) } catch { webgl = false }
  }
  return webgl
}

/* Dee, the guide on the home header, the maps, the messages page and the
   profile banner: a friendly robot. It is a real 3D model (Robot3D) where the
   browser has WebGL; the SVG below is the same robot drawn flat, shown while
   the model loads and wherever 3D cannot run.
   Decorative only: the words beside it carry the meaning. */
export function Dee({ size = 96, className = '' }: { size?: number; className?: string }) {
  const u = useId().replace(/:/g, '')
  const g = (n: string) => `url(#${u}${n})`
  const [mode, setMode] = useState<'flat' | 'loading' | '3d'>('flat')
  useEffect(() => { if (hasWebGL()) setMode('loading') }, [])
  return (
    <span aria-hidden className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 200 200" width={size} height={size} className="absolute inset-0 select-none" role="presentation"
        style={{ opacity: mode === '3d' ? 0 : 1, transition: 'opacity .2s' }}>
        <defs>
          <radialGradient id={`${u}shell`} cx="35%" cy="22%" r="95%">
            <stop offset="0" stopColor="#FFFFFF" /><stop offset="0.55" stopColor="#E6ECF5" /><stop offset="1" stopColor="#A9B6CB" />
          </radialGradient>
          <radialGradient id={`${u}blue`} cx="35%" cy="25%" r="90%">
            <stop offset="0" stopColor="#4FA3FF" /><stop offset="0.6" stopColor="#0057B8" /><stop offset="1" stopColor="#003D80" />
          </radialGradient>
          <linearGradient id={`${u}visor`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1B2A4A" /><stop offset="1" stopColor="#0A1326" />
          </linearGradient>
          <radialGradient id={`${u}eye`} cx="50%" cy="40%" r="60%">
            <stop offset="0" stopColor="#E0FBFF" /><stop offset="0.5" stopColor="#5EEAD4" /><stop offset="1" stopColor="#0EA5B7" />
          </radialGradient>
          <radialGradient id={`${u}gold`} cx="35%" cy="30%" r="80%">
            <stop offset="0" stopColor="#FFF3B0" /><stop offset="1" stopColor="#F59E0B" />
          </radialGradient>
        </defs>
        <ellipse cx="100" cy="190" rx="46" ry="6" fill="rgba(0,0,0,0.16)" />
        {/* antenna */}
        <rect x="97" y="14" width="6" height="18" rx="3" fill="#A9B6CB" />
        <circle cx="100" cy="12" r="8" fill={g('gold')} />
        <circle cx="97.5" cy="9.5" r="2.4" fill="#fff" opacity="0.9" />
        {/* arms */}
        <rect x="30" y="122" width="22" height="42" rx="11" fill={g('shell')} />
        <rect x="148" y="122" width="22" height="42" rx="11" fill={g('shell')} />
        <circle cx="41" cy="166" r="10" fill={g('blue')} />
        <circle cx="159" cy="166" r="10" fill={g('blue')} />
        {/* legs */}
        <rect x="72" y="168" width="22" height="20" rx="9" fill={g('blue')} />
        <rect x="106" y="168" width="22" height="20" rx="9" fill={g('blue')} />
        {/* body */}
        <rect x="52" y="112" width="96" height="66" rx="28" fill={g('shell')} />
        <path d="M56 152 C70 176 130 176 144 152 C144 168 132 178 120 178 H80 C68 178 56 168 56 152 Z" fill="rgba(60,80,120,0.16)" />
        <rect x="76" y="130" width="48" height="26" rx="13" fill={g('blue')} />
        <path d="M90 143 L97 150 L111 136" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        {/* neck */}
        <rect x="86" y="104" width="28" height="12" rx="5" fill="#8E9CB3" />
        {/* ears */}
        <rect x="24" y="56" width="16" height="30" rx="8" fill={g('blue')} />
        <rect x="160" y="56" width="16" height="30" rx="8" fill={g('blue')} />
        {/* head */}
        <rect x="34" y="28" width="132" height="84" rx="38" fill={g('shell')} />
        <path d="M40 84 C60 112 140 112 160 84 C158 102 144 112 128 112 H72 C56 112 42 102 40 84 Z" fill="rgba(60,80,120,0.16)" />
        {/* visor, eyes, smile */}
        <rect x="50" y="46" width="100" height="50" rx="25" fill={g('visor')} />
        <path d="M62 54 C78 48 104 48 124 52" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="4" strokeLinecap="round" />
        <ellipse cx="79" cy="68" rx="10" ry="12" fill={g('eye')} />
        <ellipse cx="121" cy="68" rx="10" ry="12" fill={g('eye')} />
        <circle cx="82" cy="63" r="3" fill="#fff" />
        <circle cx="124" cy="63" r="3" fill="#fff" />
        <path d="M90 84 Q100 91 110 84" fill="none" stroke="#5EEAD4" strokeWidth="3.5" strokeLinecap="round" />
        {/* shine on the head */}
        <ellipse cx="70" cy="38" rx="22" ry="6" fill="#fff" opacity="0.75" />
      </svg>
      {mode !== 'flat' && <Robot3D onReady={() => setMode('3d')} onFail={() => setMode('flat')} />}
    </span>
  )
}
