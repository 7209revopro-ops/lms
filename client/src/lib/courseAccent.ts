/* A course's own colour, the same one the mobile app gives it
   (mobile/src/theme): FNV-1a of the course id, modulo the six accents.
   `face` is the fill, `lip` the darker edge it stands on. */
export const COURSE_ACCENTS = [
  { face: '#0057B8', lip: '#003D80' },
  { face: '#0E7C8C', lip: '#095863' },
  { face: '#7C3AED', lip: '#5B21B6' },
  { face: '#D97706', lip: '#92400E' },
  { face: '#059669', lip: '#065F46' },
  { face: '#DB2777', lip: '#9D174D' },
] as const

export function courseAccent(id: string | undefined | null) {
  let h = 0x811c9dc5
  const s = id || 'delta'
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return COURSE_ACCENTS[h % COURSE_ACCENTS.length]!
}
