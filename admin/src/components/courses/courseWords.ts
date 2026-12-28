import type { KTone } from '@/components/kit'
import type { CourseStatus } from '@/types/index'

/* The words and tones a course is shown with, on the list and on its own page. */
export const COURSE_STATUS: Record<CourseStatus, { label: string; tone: KTone }> = {
  published: { label: 'Published', tone: 'green' },
  draft:     { label: 'Draft',     tone: 'amber' },
  archived:  { label: 'Archived',  tone: 'grey' },
}
export const LEVELS: Record<string, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' }
export const PROGRAMS: Record<string, string> = {
  '4x-trading':        'FOREX Trading',
  'digital-marketing': 'Digital Marketing',
  'ai':                'AI',
  'jura':              'JURA',
  'cma':               'CMA',
}
