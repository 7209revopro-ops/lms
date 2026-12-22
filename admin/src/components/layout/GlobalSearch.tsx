'use client'
/* Search from anywhere (Ctrl/Cmd K): the person's own pages at once, and from
   two letters the students, instructors and courses the server lets them see. */
import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, GraduationCap, Loader2, Search, Users, type LucideIcon } from 'lucide-react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { KLayer } from '@/components/kit'
import { api } from '@/lib/axios'
import { setQueryParams } from '@/lib/useQueryState'
import { findPages } from './navGroups'
import { useMenu } from './AppMenu'

interface Hit { key: string; label: string; note?: string; href: string; q?: string; icon: LucideIcon }
const PER = 5

function useFound(kind: 'student' | 'instructor' | 'course', q: string, on: boolean) {
  return useQuery({
    queryKey: ['admin', 'global-search', kind, q],
    enabled: on && q.length >= 2,
    staleTime: 30_000, retry: false,
    queryFn: async ({ signal }) => {
      const res = await api.get<{ data: { id: string; name?: string; email?: string; title?: string; status?: string }[] }>(
        kind === 'course' ? '/admin/courses' : '/admin/users', { signal, params: { search: q, page: 1, per_page: PER, ...(kind === 'course' ? {} : { role: kind }) } })
      return res.data.data.slice(0, PER)
    },
  })
}

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const list = useId(), router = useRouter()
  const { pages, allowed } = useMenu()
  const [q, setQ] = useState(''), [asked, setAsked] = useState(''), [at, setAt] = useState(0)
  useEffect(() => { if (open) { setQ(''); setAsked(''); setAt(0) } }, [open])
  useEffect(() => { const t = setTimeout(() => setAsked(q.trim()), 250); return () => clearTimeout(t) }, [q])

  const students = useFound('student', asked, open && allowed.has('/students'))
  const mentors = useFound('instructor', asked, open && allowed.has('/instructors'))
  const courses = useFound('course', asked, open && allowed.has('/courses'))
  const typed = q.trim()
  /* While the answer for the last letters is on its way, the one before is not shown as if it were it. */
  const fresh = asked === typed && typed.length >= 2
  const people = (d: typeof students.data, href: string, icon: LucideIcon): Hit[] => (fresh ? d ?? [] : []).map(u => ({ key: `${href}${u.id}`, label: u.name || u.email || '', note: u.email, href, q: u.email || u.name, icon }))
  const sections: { name: string; hits: Hit[] }[] = [
    { name: typed ? 'Pages' : 'Go to', hits: (typed ? findPages(pages, typed).slice(0, 6) : pages.slice(0, 7)).map(p => ({ key: p.href, label: p.label, note: p.where, href: p.href, icon: p.icon })) },
    { name: 'Students', hits: people(students.data, '/students', Users) },
    { name: 'Instructors', hits: people(mentors.data, '/instructors', GraduationCap) },
    { name: 'Courses', hits: (fresh ? courses.data ?? [] : []).map(c => ({ key: c.id, label: c.title ?? '', note: c.status, href: `/courses/${c.id}`, icon: BookOpen })) },
  ].filter(s => s.hits.length)
  const hits = sections.flatMap(s => s.hits), here = Math.min(at, hits.length - 1)
  const busy = typed.length >= 2 && (!fresh || students.isFetching || mentors.isFetching || courses.isFetching)
  const failed = fresh && !busy && [students, mentors, courses].some(x => x.isError)

  const go = (h: Hit) => {
    onClose()
    const to = h.q ? `${h.href}?q=${encodeURIComponent(h.q)}` : h.href
    /* Already on that list: its filters read the address through lib/useQueryState, which a router push does not tell. */
    if (h.q && window.location.pathname === h.href) setQueryParams({ q: h.q, page: null })
    else router.push(to)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    const to = e.key === 'ArrowDown' ? here + 1 : e.key === 'ArrowUp' ? here - 1 : null
    if (to !== null && hits.length) { e.preventDefault(); const n = (to + hits.length) % hits.length; setAt(n); document.getElementById(`${list}-${n}`)?.scrollIntoView({ block: 'nearest' }) }
    if (e.key === 'Enter' && hits[here]) { e.preventDefault(); go(hits[here]) }
  }
  let n = -1
  return (
    <KLayer open={open} onClose={onClose} label="Search" from="top" className="w-[min(620px,calc(100vw-24px))]">
        <div className="flex items-center gap-3 border-b border-k-line px-4">
          {busy ? <Loader2 size={18} aria-hidden className="flex-none animate-spin text-k-mute" /> : <Search size={18} aria-hidden className="flex-none text-k-mute" />}
          <input data-first-focus autoFocus value={q} onChange={e => { setQ(e.target.value); setAt(0) }} onKeyDown={onKey} role="combobox" aria-expanded={hits.length > 0} aria-controls={list} aria-activedescendant={hits.length ? `${list}-${here}` : undefined} aria-label="Search pages, students, instructors and courses"
            placeholder="Search pages, students, instructors, courses" autoComplete="off" spellCheck={false} className="h-14 min-w-0 flex-1 bg-transparent text-base !outline-none placeholder:text-k-mute" />
          <button type="button" onClick={onClose} className="min-h-8 rounded-[8px] border border-k-line px-2 text-[13px] text-k-mute hover:bg-k-raise">Esc</button>
        </div>
        <div id={list} role="listbox" aria-label="Results" className="max-h-[min(56dvh,460px)] overflow-y-auto overscroll-contain p-2">
          {sections.map(s => (
            <motion.div key={s.name} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }} role="group" aria-label={s.name}>
              <p aria-hidden className="px-2.5 pb-1 pt-2.5 text-[13px] font-semibold text-k-mute">{s.name}</p>
              {s.hits.map(h => { n++; const i = n, Icon = h.icon; return (
                <div key={h.key} id={`${list}-${i}`} role="option" aria-selected={i === here} onMouseMove={() => { if (at !== i) setAt(i) }} onClick={() => go(h)} className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] px-2.5', i === here && 'bg-k-tint')}>
                  <Icon size={17} aria-hidden className="flex-none text-k-mute" /><span className="min-w-0 flex-1 truncate font-medium">{h.label}</span><span className="max-w-[45%] truncate text-[13px] text-k-mute">{h.note}</span>
                </div>) })}
            </motion.div>
          ))}
        </div>
        <p role="status" className="px-5 pb-4 text-k-mute empty:hidden">{failed ? 'Some results could not be loaded.' : !hits.length && !busy && typed ? (typed.length < 2 ? 'Type one more letter.' : 'Nothing found. Check the spelling or try an email address.') : ''}</p>
    </KLayer>
  )
}
