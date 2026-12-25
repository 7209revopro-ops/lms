'use client'

/* The game map from the mobile app (mobile/src/components/map.tsx and
   schedule/journey.tsx): each programme is a land, with a road that winds from
   level to level up to a trophy. Dee stands beside the level to play next.
   The road is one SVG path; the hills and scenery are plain shapes. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowLeft, Check, Play, Star, Lock, Trophy, X, CalendarDays, Send, CheckCircle2, Info, UserRound, CircleCheck, CirclePlay, CreditCard, LockOpen, TrendingUp, Code2, Palette, Megaphone, Calculator, Sparkles, GraduationCap, type LucideIcon } from 'lucide-react'
import { useJourney, type JourneyLevel, type LevelState } from '@/lib/api/journey'
import { useCreateTicket } from '@/lib/api/support'
import { courseAccent } from '@/lib/courseAccent'
import { Dee } from '@/components/ui/Dee'
import Spinner from '@/components/ui/Spinner'

type Tone = 'done' | 'live' | 'open' | 'next' | 'quiet' | 'locked'
export type Stop = { id: string; title: string; badge: string | null; tone: Tone; icon: LucideIcon; progress?: number; note?: string; flag?: string; label: string }
type Theme = { kind: 'meadow' | 'desert' | 'ice' | 'night'; sky: [string, string]; hill: string; hill2: string; road: string; edge: string; dash: string; tree: string; leaf: string; trunk: string; rock: string }

export const THEMES: Theme[] = [
  { kind: 'meadow', sky: ['#8FDD9F', '#55C476'], hill: '#6FCF88', hill2: '#A9E8B5', road: '#FBEBC2', edge: '#C9A55C', dash: '#E6CC90', tree: '#228B4A', leaf: '#4DBF72', trunk: '#8A5A33', rock: '#8FA3A0' },
  { kind: 'desert', sky: ['#FBDFA2', '#F0BC62'], hill: '#F3C877', hill2: '#FFEBC0', road: '#FFF7E3', edge: '#C98F3C', dash: '#EFD49C', tree: '#2F8F58', leaf: '#5DBB81', trunk: '#2F8F58', rock: '#C4803F' },
  { kind: 'ice', sky: ['#BFE9FF', '#74C4EE'], hill: '#9AD6F5', hill2: '#E4F6FF', road: '#FFFFFF', edge: '#7FB2D6', dash: '#CBE4F4', tree: '#2F7FB6', leaf: '#F1FAFF', trunk: '#6B5B4B', rock: '#9DBDD3' },
  { kind: 'night', sky: ['#3A2F80', '#1E174F'], hill: '#2D2468', hill2: '#4A3F97', road: '#8D82D6', edge: '#463C90', dash: '#B9B0F0', tree: '#150F3C', leaf: '#2A2166', trunk: '#0F0B2B', rock: '#5A4FA5' },
]
const TONE: Record<LevelState, Tone> = { completed: 'done', current: 'live', next: 'next', locked: 'locked' }
const ICON: Record<LevelState, LucideIcon> = { completed: Check, current: Play, next: Star, locked: Lock }
const STATE_LABEL: Record<LevelState, string> = { completed: 'Completed', current: 'In progress', next: 'Up next', locked: 'Locked' }
const held = (l: JourneyLevel) => l.state === 'completed' || l.state === 'current'

export function courseIcon(text: string): LucideIcon {
  const s = text.toLowerCase()
  if (/react|type ?script|javascript|code|program|develop|python|web|app/.test(s)) return Code2
  if (/design|ui|ux|figma|brand|art/.test(s)) return Palette
  if (/forex|trad|stock|crypto|market structure|invest|chart/.test(s)) return TrendingUp
  if (/marketing|social|ads|media|seo/.test(s)) return Megaphone
  if (/account|cma|finance|tax|audit/.test(s)) return Calculator
  if (/\bai\b|artificial|machine/.test(s)) return Sparkles
  return GraduationCap
}

/* The road winds: how far each stop sits from the middle, as a share of the room there is. */
const WIND = [0, 0.7, 1, 0.7, 0, -0.7, -1, -0.7]
const NODE = 78, STEP = 190

const box = (s: React.CSSProperties): React.CSSProperties => ({ position: 'absolute', ...s })

/** A piece of scenery in the land's own colours, with its shadow on the
    ground: 0 a tree (or cactus), 1 a pine, 2 rocks, 3 water (or a crystal). */
function Scenery({ th, kind, scale = 1 }: { th: Theme; kind: number; scale?: number }) {
  const shadow = (w: number) => <span style={box({ bottom: -5, left: '50%', marginLeft: -w / 2, width: w, height: 14, borderRadius: 7, background: 'rgba(0,0,0,0.14)' })} />
  if (th.kind === 'desert' && kind === 3) kind = 2
  let body: React.ReactNode
  if (kind === 3) body = th.kind === 'night' ? (
    <span style={{ display: 'block', position: 'relative', width: 70, height: 70 }}>
      {shadow(50)}
      <span style={box({ bottom: 6, left: 14, width: 22, height: 22, borderRadius: 4, background: '#5EE6F0', transform: 'rotate(45deg) scaleY(1.5)' })} />
      <span style={box({ bottom: 12, left: 30, width: 28, height: 28, borderRadius: 5, background: '#9AF3F9', transform: 'rotate(45deg) scaleY(1.6)' })} />
    </span>
  ) : (
    <span style={{ display: 'block', position: 'relative', width: 96, height: 56 }}>
      <span style={box({ left: 0, top: 3, width: 96, height: 50, borderRadius: 26, background: th.kind === 'ice' ? '#DDF3FF' : '#3FA9E0', border: `4px solid ${th.kind === 'ice' ? '#fff' : '#8AD3F7'}` })} />
      <span style={box({ left: 18, top: 16, width: 30, height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.6)' })} />
      <span style={box({ left: 44, top: 30, width: 20, height: 5, borderRadius: 3, background: 'rgba(255,255,255,0.45)' })} />
    </span>
  )
  else if (kind === 2) body = (
    <span style={{ display: 'block', position: 'relative', width: 74, height: 56 }}>
      {shadow(66)}
      <span style={box({ left: 4, bottom: 0, width: 48, height: 38, borderRadius: 18, background: th.rock })} />
      <span style={box({ left: 36, bottom: 0, width: 34, height: 25, borderRadius: 12, background: th.rock, opacity: 0.85 })} />
      <span style={box({ left: 12, bottom: 23, width: 18, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.35)' })} />
    </span>
  )
  else if (th.kind === 'desert') body = (
    <span style={{ display: 'block', position: 'relative', width: 64, height: 90 }}>
      {shadow(44)}
      <span style={box({ left: 6, bottom: 30, width: 16, height: 30, borderRadius: 8, background: th.tree })} />
      <span style={box({ right: 6, bottom: 40, width: 16, height: 28, borderRadius: 8, background: th.tree })} />
      <span style={box({ left: 6, bottom: 30, width: 30, height: 12, borderRadius: 6, background: th.tree })} />
      <span style={box({ right: 6, bottom: 40, width: 30, height: 12, borderRadius: 6, background: th.tree })} />
      <span style={box({ left: 20, bottom: 0, width: 24, height: 84, borderRadius: 12, background: th.leaf })} />
      <span style={box({ left: 27, top: 2, width: 10, height: 10, borderRadius: 5, background: '#FF8FB1' })} />
    </span>
  )
  else if (th.kind === 'ice' || th.kind === 'night' || kind === 1) body = (
    <span style={{ display: 'block', position: 'relative', width: 70, height: 100 }}>
      {shadow(48)}
      <span style={box({ left: 29, bottom: 0, width: 12, height: 20, borderRadius: 3, background: th.trunk })} />
      {[[62, 44, 14], [50, 38, 38], [36, 32, 60]].map(([base, tall, up]) => (
        <span key={up} style={box({ bottom: up, left: 35 - base! / 2, width: 0, height: 0, borderLeft: `${base! / 2}px solid transparent`, borderRight: `${base! / 2}px solid transparent`, borderBottom: `${tall}px solid ${th.tree}` })} />
      ))}
      {th.kind === 'ice' && [[30, 12, 58], [22, 10, 82]].map(([wd, ht, up]) => (
        <span key={up} style={box({ bottom: up, left: 35 - wd! / 2, width: wd, height: ht, borderRadius: 6, background: th.leaf })} />
      ))}
    </span>
  )
  else body = (
    <span style={{ display: 'block', position: 'relative', width: 80, height: 100 }}>
      {shadow(56)}
      <span style={box({ left: 33, bottom: 0, width: 13, height: 30, borderRadius: 4, background: th.trunk })} />
      <span style={box({ bottom: 22, left: 6, width: 68, height: 62, borderRadius: 32, background: th.tree })} />
      <span style={box({ bottom: 50, left: 4, width: 40, height: 40, borderRadius: 20, background: th.tree })} />
      <span style={box({ bottom: 52, left: 16, width: 30, height: 22, borderRadius: 12, background: th.leaf })} />
      <span style={box({ bottom: 34, right: 12, width: 16, height: 12, borderRadius: 7, background: th.leaf, opacity: 0.7 })} />
      <span style={box({ bottom: 0, left: 4, width: 9, height: 9, borderRadius: 5, background: '#FF8FB1' })} />
      <span style={box({ bottom: 4, right: 2, width: 9, height: 9, borderRadius: 5, background: '#FFE066' })} />
    </span>
  )
  return <span style={{ display: 'block', transform: `scale(${scale})` }}>{body}</span>
}

function Puff({ width }: { width: number }) {
  const h = width * 0.36
  return (
    <span style={{ display: 'block', position: 'relative', width, height: h * 1.5, opacity: 0.75 }}>
      <span style={box({ left: 0, right: 0, bottom: 0, height: h, borderRadius: h / 2, background: '#fff' })} />
      <span style={box({ left: width * 0.18, bottom: h * 0.3, width: h * 1.1, height: h * 1.1, borderRadius: h, background: '#fff' })} />
      <span style={box({ left: width * 0.5, bottom: h * 0.35, width: h * 0.8, height: h * 0.8, borderRadius: h, background: '#fff' })} />
    </span>
  )
}

/** One stop on the road: a big round button standing on its lip, the level's
    number on its corner and its name on a tag underneath. */
function StopButton({ stop: l, hue, x, y, side, guide, selected, onPress }: {
  stop: Stop; hue: { face: string; lip: string }; x: number; y: number; side: 'left' | 'right'; guide: boolean; selected: boolean; onPress: () => void
}) {
  const reduce = useReducedMotion()
  const [face, lip] = l.tone === 'done' ? ['#10B981', '#047857'] : l.tone === 'live' || l.tone === 'open' ? [hue.face, hue.lip] : l.tone === 'next' ? ['#F59E0B', '#B45309']
    : l.tone === 'quiet' ? ['#EEF1F6', '#B7C0CE'] : ['#D5DAE3', '#9AA3B2']
  const dim = l.tone === 'locked' || l.tone === 'quiet', W = 190, H = NODE + 14
  return (
    <div style={box({ left: x - W / 2, top: y - H / 2, width: W, display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: selected ? 3 : 2 })}>
      {guide && <span style={box({ top: -26, [side === 'left' ? 'right' : 'left']: W / 2 + NODE / 2 + 4 })}><Dee size={98} /></span>}
      {l.flag && (
        <motion.span style={box({ top: -40, zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'center' })}
          animate={reduce ? undefined : { y: [0, -5, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}>
          <span className="whitespace-nowrap rounded-xl bg-white px-3 py-1.5 text-[12.5px] font-bold uppercase" style={{ letterSpacing: 0.6, color: lip, borderBottom: '3px solid rgba(0,0,0,0.14)' }}>{l.flag}</span>
          <span style={{ width: 12, height: 12, marginTop: -8, borderRadius: 2, background: '#fff', transform: 'rotate(45deg)' }} />
        </motion.span>
      )}
      <div style={{ position: 'relative', width: NODE + 22, height: H, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {l.tone === 'live' && !reduce && (
          <motion.span aria-hidden style={box({ width: NODE + 6, height: NODE, borderRadius: NODE / 2, background: '#fff' })}
            animate={{ opacity: [0.6, 0], scale: [1, 1.5] }} transition={{ duration: 1.7, repeat: Infinity, ease: 'easeOut' }} />
        )}
        <span aria-hidden style={box({ bottom: -6, width: NODE + 10, height: 24, borderRadius: 12, background: 'rgba(0,0,0,0.17)' })} />
        {l.tone === 'done' && (
          <span aria-hidden style={box({ top: -24, display: 'flex', alignItems: 'flex-end', gap: 1 })}>
            {[18, 24, 18].map((s, k) => <Star key={k} size={s} color="#F5B800" fill="#F5B800" style={{ marginBottom: k === 1 ? 5 : 0 }} />)}
          </span>
        )}
        {/* the plate the button stands on; gold round the chosen one */}
        <span aria-hidden style={box({ width: NODE + 18, height: NODE + 10, borderRadius: (NODE + 18) / 2, background: selected ? '#F5B800' : '#fff', opacity: selected ? 1 : 0.9 })} />
        <button type="button" onClick={onPress} aria-label={l.label} aria-pressed={selected}
          className="chunky relative flex items-center justify-center outline-none focus-visible:ring-4 focus-visible:ring-white"
          style={{ width: NODE, height: NODE - 12, borderRadius: NODE / 2, background: face, '--lip': lip, boxShadow: `0 7px 0 ${lip}`, marginBottom: 7 } as React.CSSProperties}>
          <span aria-hidden style={box({ top: 7, left: 14, width: 30, height: 13, borderRadius: 8, background: 'rgba(255,255,255,0.28)', transform: 'rotate(-18deg)' })} />
          <l.icon size={32} color={dim ? '#7B8494' : '#fff'} strokeWidth={2.6} fill={l.icon === Play || l.icon === Star ? (dim ? '#7B8494' : '#fff') : 'none'} />
        </button>
        {l.badge !== null && <span aria-hidden className="tabular-nums" style={box({ right: 2, top: 0, minWidth: 26, height: 26, padding: '0 6px', borderRadius: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', border: `2px solid ${lip}`, fontWeight: 700, fontSize: 12.5, color: lip })}>{l.badge}</span>}
      </div>
      <div className="mt-0.5 flex flex-col items-center gap-1 rounded-xl bg-white px-2.5 py-1.5" style={{ maxWidth: W - 8, borderBottom: '3px solid rgba(0,0,0,0.14)' }}>
        <span className="line-clamp-2 text-center text-[12.5px] font-bold leading-4" style={{ color: dim ? '#6B7280' : '#1F2937' }}>{l.title}</span>
        {l.note && <span className="text-center text-[11px] font-semibold leading-3" style={{ color: '#6B7280' }}>{l.note}</span>}
        {l.progress !== undefined && (
          <span className="block h-[7px] w-[84px] overflow-hidden rounded-full" style={{ background: '#E5E7EB' }}>
            <span className="block h-full rounded-full" style={{ width: `${Math.max(4, Math.min(100, l.progress))}%`, background: 'linear-gradient(90deg,#3EC4D6,#8ED0A8)' }} />
          </span>
        )}
      </div>
    </div>
  )
}

/** One programme's land. */
export function Land({ w, lead = 0, stops, hue, label, count, th, from, here, chosen, onPick }: {
  w: number; lead?: number; stops: Stop[]; hue: { face: string; lip: string }; label: string; count: string; th: Theme; from?: string; here?: string; chosen?: string; onPick: (id: string) => void
}) {
  const cx = w / 2, top = lead + 196
  const reach = Math.max(40, Math.min(w > 700 ? 190 : 96, cx - NODE / 2 - 56))
  const at = (i: number) => ({ x: cx + (WIND[i % WIND.length] ?? 0) * reach, y: top + i * STEP })
  const n = stops.length, end = at(n), height = end.y + 150
  const done = stops.filter(l => l.tone === 'done').length, night = th.kind === 'night'
  /* The road as one path, eight points to a stretch, bent like an S. */
  const seg = (i: number) => {
    const a = at(i), b = at(i + 1)
    return Array.from({ length: 9 }, (_, k) => { const t = k / 8; return `${(a.x + (b.x - a.x) * (1 - Math.cos(Math.PI * t)) / 2).toFixed(1)},${(a.y + (b.y - a.y) * t).toFixed(1)}` })
  }
  const all = Array.from({ length: n }, (_, i) => seg(i))
  const d = (segs: string[][]) => segs.map(s => `M${s.join(' L')}`).join(' ')
  const Icon = courseIcon(label)
  return (
    <div style={{ position: 'relative', height, overflow: 'hidden', background: `linear-gradient(180deg, ${th.sky[0]}, ${th.sky[1]})` }}>
      {from && <span aria-hidden style={box({ left: 0, right: 0, top: 0, height: 90, background: `linear-gradient(180deg, ${from}, ${th.sky[0]})` })} />}
      {Array.from({ length: n + 2 }, (_, i) => (
        <span key={`h${i}`} aria-hidden>
          <span style={box({ left: i % 2 ? -w * 0.35 : w * 0.3, top: top + (i - 1) * STEP + 30, width: w * 1.05, height: 230, borderRadius: 115, background: th.hill, opacity: 0.5 })} />
          <span style={box({ left: i % 2 ? w * 0.42 : -w * 0.3, top: top + (i - 1) * STEP + 112, width: w * 0.85, height: 130, borderRadius: 65, background: th.hill2, opacity: night ? 0.16 : 0.26 })} />
        </span>
      ))}
      {Array.from({ length: n * 3 }, (_, i) => (
        <span key={`t${i}`} aria-hidden style={box({ left: ((i * 131 + 37) % Math.max(1, w - 40)) + 16, top: top - 60 + ((i * 89) % 40) + i * (STEP / 3), width: i % 3 ? 7 : 12, height: i % 3 ? 7 : 6, borderRadius: 4,
          background: night ? '#FFF3B0' : i % 3 === 1 ? '#fff' : th.tree, opacity: night ? 0.8 : 0.35 })} />
      ))}
      <svg aria-hidden width={w} height={height} style={box({ left: 0, top: 0 })} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={d(all)} stroke="rgba(0,0,0,0.13)" strokeWidth={50} transform="translate(0 7)" />
        <path d={d(all)} stroke={th.edge} strokeWidth={50} />
        <path d={d(all)} stroke={th.road} strokeWidth={40} />
        <path d={d(all)} stroke={th.dash} strokeWidth={5} strokeDasharray="10 38" />
        {done > 0 && <path d={d(all.filter((_, i) => stops[i]!.tone === 'done'))} stroke="#F5B800" strokeWidth={5} strokeDasharray="10 38" />}
      </svg>
      {stops.map((l, i) => {
        const p = at(i), free = p.x >= cx ? 'left' : 'right', near = free === 'left' ? 'right' : 'left', middle = Math.abs(p.x - cx) < 20
        const wide = w > 700 ? w * 0.12 : 0
        return (
          <span key={`c${l.id}`} aria-hidden>
            {l.id !== here && <span style={box({ top: p.y - 78, [free]: 10 + wide + (i % 3) * 8 })}><Scenery th={th} kind={i % 4} scale={1.2} /></span>}
            <span style={box({ top: p.y + 44, [free]: 62 + wide * 1.6 + (i % 2) * 22 })}><Scenery th={th} kind={(i + 2) % 4} scale={0.62} /></span>
            {middle && <span style={box({ top: p.y - 40, [near]: 6 + wide })}><Scenery th={th} kind={(i + 1) % 4} scale={0.9} /></span>}
            <span style={box({ top: p.y + STEP / 2 - 30, [near]: -8 + wide * 0.6 })}><Scenery th={th} kind={(i + 3) % 4} scale={0.75} /></span>
          </span>
        )
      })}
      {!night && Array.from({ length: Math.ceil(n / 2) }, (_, i) => (
        <span key={`k${i}`} aria-hidden className="journey-float" style={box({ left: i % 2 ? w * 0.62 : w * 0.06, top: top + i * STEP * 2 + 70, animationDelay: `${i * 0.4}s` })}><Puff width={84 - (i % 2) * 20} /></span>
      ))}
      {/* the signpost at the land's gate */}
      <div style={box({ left: 0, right: 0, top: lead + 34, display: 'flex', justifyContent: 'center' })}>
        <span aria-hidden style={box({ top: 40, display: 'flex', gap: 120 })}>
          <span style={{ width: 10, height: 40, borderRadius: 4, background: '#8A5A33' }} /><span style={{ width: 10, height: 40, borderRadius: 4, background: '#8A5A33' }} />
        </span>
        <div className="relative flex items-center gap-2.5 rounded-[20px] bg-white py-2 pl-2 pr-3.5" style={{ maxWidth: w - 48, borderBottom: '6px solid rgba(0,0,0,0.18)', boxShadow: '0 5px 10px rgba(0,0,0,0.16)' }}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px]" style={{ background: hue.face, borderBottom: `3px solid ${hue.lip}` }}><Icon size={20} color="#fff" /></span>
          <h2 className="truncate text-[19px]" style={{ color: '#14213D', fontFamily: 'var(--font-display)' }}>{label}</h2>
          <span className="rounded-[11px] px-2.5 py-0.5 text-xs font-bold tabular-nums" style={{ background: '#EEF2F7', color: '#475569' }}>{count}</span>
        </div>
      </div>
      {/* the trophy the road leads to, on its stand */}
      <span aria-hidden style={box({ left: end.x - 52, top: end.y + 22, width: 104, height: 30, borderRadius: 15, background: 'rgba(0,0,0,0.16)' })} />
      <span aria-hidden className="journey-float" style={box({ left: end.x - 42, top: end.y - 46, width: 84, height: 84, borderRadius: 42, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: done === n ? '#F5B800' : '#C9CED8', border: '5px solid #fff', borderBottom: `10px solid ${done === n ? '#B88500' : '#9AA3B2'}` })}>
        <Trophy size={36} color="#fff" />
      </span>
      {stops.map((l, i) => { const p = at(i); return <StopButton key={l.id} stop={l} hue={hue} x={p.x} y={p.y} side={p.x >= cx ? 'left' : 'right'} guide={l.id === here} selected={l.id === chosen} onPress={() => onPick(l.id)} /> })}
    </div>
  )
}

export const GLASS = { border: '1.5px solid rgba(255,255,255,0.4)', background: 'rgba(0,24,66,0.5)', backdropFilter: 'blur(8px)' } as const

function Close({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--color-bg-inset)' }}>
      <X size={18} style={{ color: 'var(--color-text-muted)' }} />
    </button>
  )
}

/** What a level you hold opens into: how far along you are, and the way in. */
function LevelCard({ l, hue, onClose }: { l: JourneyLevel; hue: { face: string; lip: string }; onClose: () => void }) {
  const Icon = courseIcon(l.title)
  return (
    <div className="card-lip space-y-3 p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-[15px]" style={{ background: hue.face, borderBottom: `3px solid ${hue.lip}` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {l.thumbnailUrl ? <img src={l.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <Icon size={24} color="#fff" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase" style={{ letterSpacing: 0.8, color: 'var(--color-text-muted)' }}>Level {l.level}</span>
            <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={l.state === 'completed' ? { background: 'rgba(14,204,142,0.12)', color: '#047857' } : { background: 'var(--color-primary-light)', color: 'var(--color-primary-on-surface)' }}>{STATE_LABEL[l.state]}</span>
          </div>
          <h3 className="line-clamp-2 text-lg leading-[23px]">{l.title}</h3>
        </div>
        <Close onClose={onClose} />
      </div>
      <div className="h-3 overflow-hidden rounded-full" style={{ background: 'var(--color-bg-inset)' }}>
        <div className="h-full rounded-full" style={{ width: `${Math.max(3, l.progressPercent)}%`, background: 'linear-gradient(90deg,#3EC4D6,#8ED0A8)' }} />
      </div>
      <p className="text-[13px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>
        {Math.round(l.progressPercent)}% · {l.modulesOpen}/{l.modulesTotal} modules open · {l.classesAttended} {l.classesAttended === 1 ? 'class' : 'classes'} attended
      </p>
      <Link href={`/class-bookings?view=courses&course=${l.courseId}`} className="btn-lip w-full"><CalendarDays size={18} />Open its classes</Link>
    </div>
  )
}

/** A level you do not hold: why it is closed, and a way to ask for it. */
function UnlockCard({ l, advisor, onClose }: { l: JourneyLevel; advisor?: string; onClose: () => void }) {
  const ask = useCreateTicket()
  const [sent, setSent] = useState(false)
  const payment = l.lockReason === 'payment', Icon = payment ? CreditCard : LockOpen
  return (
    <div className="card-lip space-y-3 p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px]" style={{ background: '#D97706', borderBottom: '3px solid #92400E' }}><Icon size={20} color="#fff" /></span>
        <h3 className="min-w-0 flex-1 text-lg leading-[23px]">{l.title}</h3>
        <Close onClose={onClose} />
      </div>
      {l.description && <p className="line-clamp-3 text-sm leading-5" style={{ color: 'var(--color-text-secondary)' }}>{l.description}</p>}
      <div className="flex gap-2.5 rounded-2xl p-3" style={{ background: 'rgba(217,119,6,0.12)' }}>
        <Info size={18} color="#D97706" className="shrink-0" />
        <p className="text-[13px] font-medium leading-[19px]" style={{ color: 'var(--color-text-secondary)' }}>
          {l.state === 'next' ? 'This is your next level. Ask your advisor to open it when you are ready.'
            : payment ? 'This level opens once its fee is settled. Your advisor can help with that.'
            : 'This level is not open on your account yet. Your advisor can open it for you.'}
        </p>
      </div>
      {advisor && <p className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--color-text-primary)' }}><UserRound size={18} style={{ color: 'var(--color-primary)' }} />Your advisor: {advisor}</p>}
      {sent ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold" style={{ background: 'rgba(14,204,142,0.10)', color: '#047857' }}><CheckCircle2 size={16} />Request sent. Your advisor will get back to you.</p>
      ) : (
        <button type="button" disabled={ask.isPending} className="btn-lip w-full disabled:opacity-60"
          onClick={async () => {
            try {
              await ask.mutateAsync({ subject: `Unlock request: ${l.title}`, category: 'course', message: `I'd like to join ${l.title} (level ${l.level} of my journey). Please help me unlock it.` })
              setSent(true)
            } catch { /* the button stays, to try again */ }
          }}>
          <Send size={16} />{ask.isPending ? 'Sending…' : 'Ask my advisor to unlock it'}
        </button>
      )}
      {l.slug && <Link href={`/courses/${l.slug}`} className="block text-center text-sm font-bold" style={{ color: 'var(--color-primary-on-surface)' }}>See the course</Link>}
    </div>
  )
}

export function JourneyMap() {
  const j = useJourney()
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [open, setOpen] = useState<{ level: JourneyLevel; key: string } | null>(null)
  const measure = () => { if (ref.current) setW(Math.round(ref.current.clientWidth)) }
  useLayoutEffect(measure, [])
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(measure); ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])

  const programmes = (j.data?.programmes ?? []).filter(p => p.levels.length)
  const all = programmes.flatMap(p => p.levels)
  const count = (s: LevelState) => all.filter(l => l.state === s).length
  /* Where Dee stands: the level under way, else the one that comes next. */
  const here = (all.find(l => l.state === 'current') ?? all.find(l => l.state === 'next') ?? all.find(l => l.state !== 'completed'))?.courseId
  const chip = (Icon: LucideIcon, tint: string, value: number, label: string) => (
    <span className="inline-flex items-center gap-1 text-[13.5px] font-bold tabular-nums text-white" aria-label={`${label}: ${value}`}><Icon size={15} color={tint} />{value}</span>
  )

  return (
    <div ref={ref} className="journey-map relative" style={{ background: THEMES[0]!.sky[0] }}>
      {/* the bar that floats over the map */}
      <div className="pointer-events-none sticky z-10 flex h-0 items-start gap-2 px-3" style={{ top: 'calc(var(--app-header-h, 0px) + 10px)' }}>
        <Link href="/my-learning" aria-label="Back" className="pointer-events-auto mt-2.5 flex h-11 w-11 items-center justify-center rounded-full" style={GLASS}><ArrowLeft size={22} color="#fff" /></Link>
        <span className="pointer-events-auto mt-2.5 flex h-11 items-center rounded-full px-4" style={GLASS}>
          <h1 className="truncate text-lg" style={{ color: '#fff', fontFamily: 'var(--font-display)' }}>Your journey</h1>
        </span>
        <span className="flex-1" />
        {all.length > 0 && (
          <span className="pointer-events-auto mt-2.5 flex h-11 items-center gap-3 rounded-full px-3.5" style={GLASS}>
            {chip(CircleCheck, '#5EE0B0', count('completed'), 'Completed')}
            {chip(CirclePlay, '#FCD34D', count('current'), 'In progress')}
            {chip(Lock, '#D5DEEF', count('locked'), 'Locked')}
          </span>
        )}
      </div>

      {j.isLoading || !w ? <div className="flex h-[60vh] items-center justify-center"><Spinner size={22} /></div>
        : j.error && !j.data ? <p className="px-6 pb-16 pt-28 text-center text-sm font-semibold" style={{ color: '#0F3D22' }}>The map could not be loaded. <button type="button" className="underline" onClick={() => void j.refetch()}>Try again</button></p>
        : !programmes.length ? (
          <div className="flex flex-col items-center gap-2 px-6 pb-20 pt-28 text-center">
            <Dee size={120} />
            <h2 className="text-xl" style={{ color: '#0F3D22' }}>No journey yet</h2>
            <p className="text-sm font-medium" style={{ color: 'rgba(15,61,34,0.8)' }}>Once you are on a programme, its levels appear here.</p>
          </div>
        ) : programmes.map((p, pi) => (
          <Land key={p.program} w={w} lead={pi === 0 && w < 700 ? 62 : 0} hue={courseAccent(p.program)} label={p.label} count={`${p.levels.filter(l => l.state === 'completed').length}/${p.levels.length}`}
            th={THEMES[pi % THEMES.length]!} from={pi ? THEMES[(pi - 1) % THEMES.length]!.sky[1] : undefined}
            here={here} chosen={open?.level.courseId}
            stops={p.levels.map((l): Stop => ({
              id: l.courseId, title: l.title, badge: String(l.level), tone: TONE[l.state], icon: ICON[l.state],
              progress: held(l) && l.state !== 'completed' ? l.progressPercent : undefined,
              flag: l.state === 'current' ? 'Continue' : l.courseId === here && l.state !== 'completed' ? 'Up next' : undefined,
              label: `Level ${l.level}: ${l.title}. ${STATE_LABEL[l.state]}`,
            }))}
            onPick={id => { const l = p.levels.find(v => v.courseId === id); if (l) setOpen(open?.level.courseId === id ? null : { level: l, key: p.program }) }} />
        ))}

      {/* the stop you picked, on a card that rises over the map */}
      <AnimatePresence>
        {open && (
          <div className="journey-card pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3">
          <motion.div key={open.level.courseId} className="pointer-events-auto w-full max-w-[460px]"
            initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24 }} transition={{ type: 'spring', stiffness: 380, damping: 28 }}>
            {held(open.level)
              ? <LevelCard l={open.level} hue={courseAccent(open.key)} onClose={() => setOpen(null)} />
              : <UnlockCard l={open.level} advisor={j.data?.advisor?.name} onClose={() => setOpen(null)} />}
          </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}
