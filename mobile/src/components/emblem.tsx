import { View } from 'react-native'
import type { Accent } from '@/theme'
import { Glyph } from './ui'

/* A course's look, the same on every screen: its own colour (a bright face
   on a deeper lip) and a drawn emblem for what it is about. No photos, so
   every course looks finished whatever pictures it has. */

/** FNV-1a: the same course always lands on the same colour. */
function hash(seed: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/* The course colours: bright faces on deeper lips, from the brand's family. */
const COURSE_HUES: Accent[] = [
  { face: '#0057B8', lip: '#003D80', bright: '#6EA8FE' },
  { face: '#0E7C8C', lip: '#095863', bright: '#5ED3E0' },
  { face: '#7C3AED', lip: '#5B21B6', bright: '#B79CFF' },
  { face: '#D97706', lip: '#92400E', bright: '#FBBF5A' },
  { face: '#059669', lip: '#065F46', bright: '#5EE0B0' },
  { face: '#DB2777', lip: '#9D174D', bright: '#F79BC8' },
]

type EmblemIcon = 'code-slash' | 'color-palette' | 'trending-up' | 'megaphone' | 'school' | 'calculator' | 'sparkles'
/** A course's colour: the same on its card, its page and its modules. */
export function courseHue(key: string, muted = false): Accent {
  return muted ? { face: '#9CA3AF', lip: '#6B7280', bright: '#D1D5DB' } : COURSE_HUES[hash(key || 'delta') % COURSE_HUES.length]!
}

/** An icon for what the course is about, read from its name and programme. */
export function courseIcon(text: string): EmblemIcon {
  const s = text.toLowerCase()
  if (/react|type ?script|javascript|code|program|develop|python|web|app/.test(s)) return 'code-slash'
  if (/design|ui|ux|figma|brand|art/.test(s)) return 'color-palette'
  if (/forex|trad|stock|crypto|market structure|invest|chart/.test(s)) return 'trending-up'
  if (/marketing|social|ads|media|seo/.test(s)) return 'megaphone'
  if (/account|cma|finance|tax|audit/.test(s)) return 'calculator'
  if (/\bai\b|artificial|machine/.test(s)) return 'sparkles'
  return 'school'
}

/** The drawn picture of a course: soft rings, a white medal with its icon,
    and a few sparkles, in the card's top-right corner. */
export function Emblem({ icon, color }: { icon: EmblemIcon; color: string }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', right: -18, top: -14, width: 150, height: 150, alignItems: 'center', justifyContent: 'center' }}
      importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.1)' }} />
      <View style={{ position: 'absolute', width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(255,255,255,0.14)' }} />
      <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 5, borderBottomColor: 'rgba(0,0,0,0.14)', transform: [{ rotate: '-8deg' }] }}>
        <Glyph name={icon} size={36} color={color} />
      </View>
      <View style={{ position: 'absolute', left: 22, top: 30 }}><Glyph name="sparkles" size={16} color="rgba(255,255,255,0.85)" /></View>
      <View style={{ position: 'absolute', right: 36, bottom: 26, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FCD34D' }} />
      <View style={{ position: 'absolute', left: 40, bottom: 30, width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.7)' }} />
    </View>
  )
}
