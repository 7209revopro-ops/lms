import { CirclePlay, Flame, MapPin, Rocket, ShieldCheck, Sparkles, Star, Trophy, Video } from 'lucide-react'

const PERKS = [
  { Icon: Video, label: 'Live classes' },
  { Icon: CirclePlay, label: 'Recordings' },
  { Icon: Flame, label: 'Streaks' },
]
const FLOATERS = [
  { Icon: Trophy, top: 14, right: 18, size: 22, delay: 0.5 },
  { Icon: Flame, top: 66, right: 66, size: 18, delay: 0.68 },
  { Icon: Star, top: 108, right: 14, size: 16, delay: 0.86 },
  { Icon: Rocket, top: 12, right: 104, size: 15, delay: 1.04 },
]
const STARS = [['46%', 22, 10, 0], ['58%', 150, 8, 0.9], ['30%', 96, 7, 1.7], ['86%', 176, 9, 0.4]] as const

/** The app's welcome card (mobile/src/components/welcomeHero.tsx), moving the
    same way: the badge floats over a pulsing halo, the title lands letter by
    letter, a hand waves, the pills hop in turn. Styles: .wh in globals.css. */
export function WelcomeHero({ title, tag, className = '' }: { title: string; tag: string; className?: string }) {
  let n = 0
  return (
    <section className={`wh ${className}`}>
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="wh-ring" />
        <div className="wh-blob" />
        {STARS.map(([left, top, size, delay]) => (
          <Sparkles key={left} size={size} className="wh-star" style={{ left, top, animationDelay: `${delay}s` }} fill="currentColor" />
        ))}
        {FLOATERS.map(({ Icon, top, right, size, delay }) => (
          <span key={top + right} className="wh-float" style={{ top, right, width: size + 18, height: size + 18, animationDelay: `${delay}s` }}>
            <Icon size={size} fill="currentColor" strokeWidth={1.5} style={{ animationDelay: `${delay}s` }} />
          </span>
        ))}
        <div className="wh-shine" />
      </div>

      <div className="relative flex h-full flex-col gap-4 lg:gap-6 xl:p-4">
        <div className="wh-logo">
          <span className="wh-badge">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon-192.png" alt="" width={56} height={56} className="rounded-[14px]" />
          </span>
        </div>
        <div className="flex flex-col gap-1 lg:mt-auto lg:gap-3">
          <h1 aria-label={title} className="font-[family-name:var(--font-display)] text-[30px] leading-9 text-white lg:text-[46px] lg:leading-[52px] 2xl:text-[58px] 2xl:leading-[64px]">
            {title.split(' ').map((word, w, all) => (
              <span key={w} aria-hidden className="mr-2 inline-block whitespace-nowrap">
                {Array.from(word, (ch, i) => <span key={i} className="wh-letter" style={{ animationDelay: `${0.38 + n++ * 0.038}s` }}>{ch}</span>)}
                {/* With the last word, so the hand never drops to a line of its own. */}
                {w === all.length - 1 && <span className="wh-wave ml-2 text-[26px] lg:text-[40px] 2xl:text-[50px]">👋</span>}
              </span>
            ))}
          </h1>
          <p className="max-w-[420px] text-[15px] font-medium leading-[21px] text-white/90 lg:max-w-[520px] lg:text-lg lg:leading-7 2xl:text-xl 2xl:leading-8">{tag}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {PERKS.map(({ Icon, label }, i) => (
            <span key={label} className="wh-perk" style={{ animationDelay: `${1 + i * 0.13}s, ${3 + i * 0.3}s` }}>
              <Icon size={15} />{label}
            </span>
          ))}
        </div>
        <p className="hidden items-center gap-4 text-[13px] font-medium text-white/80 lg:flex">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck size={15} />KHDA approved</span>
          <span className="inline-flex items-center gap-1.5"><MapPin size={15} />Dubai, UAE</span>
        </p>
      </div>
    </section>
  )
}
