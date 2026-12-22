import { BookOpen, type LucideIcon } from 'lucide-react'
import { courseAccent } from '@/lib/courseAccent'

/* What a course shows where it has no picture: its own colour with the
   app's faint white rings, instead of a grey box. Fills its parent. */
export function CourseCover({ id, icon: Icon = BookOpen, size = 30 }: { id?: string | null; icon?: LucideIcon; size?: number }) {
  const a = courseAccent(id)
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden"
      style={{ background: a.face, boxShadow: `inset 0 -5px 0 ${a.lip}` }}>
      <span aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full"
        style={{ border: '22px solid rgba(255,255,255,0.08)' }} />
      <span aria-hidden className="pointer-events-none absolute -bottom-12 -left-8 h-28 w-28 rounded-full"
        style={{ background: 'rgba(255,255,255,0.07)' }} />
      <Icon size={size} color="#fff" style={{ opacity: 0.92 }} className="relative" />
    </div>
  )
}
