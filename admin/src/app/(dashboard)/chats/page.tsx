'use client'

import { Suspense } from 'react'
import { useOversightConversations, useOversightInstructors } from '@/lib/api/chat'
import { useCurrentUser } from '@/lib/api/user'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { Loading } from '@/components/ui/pageParts'
import { KEmpty, KPageHeader, KSelect } from '@/components/kit'
import { useSettled } from '@/hooks/useSettled'
import { useQueryState } from '@/lib/useQueryState'

/* Super admin, read-only: every student ↔ instructor chat, filtered by
   instructor; follows the org switcher (plan.md §11.2 C5). */
function Oversight() {
  /* Filters in the address bar beside ?c (lib/useQueryState.ts). */
  const [instructorId, setInstructorId] = useQueryState('instructor', '')
  const [search, setSearch] = useQueryState('q', '', { history: 'replace' })
  const { data: instructors } = useOversightInstructors()
  const list = useOversightConversations(instructorId, useSettled(search))

  return (
    /* Screen height minus the top bar (60px) and the page padding, so the
       chat fills the window and only its own panes scroll. */
    <div className="flex h-[calc(100dvh-60px-2.5rem-var(--dock,0px))] flex-col gap-4 sm:h-[calc(100dvh-60px-3rem-var(--dock,0px))]">
      <KPageHeader title="Chats" note="Every conversation between a student and an instructor, to read only. Reading one never marks it as read.">
        <KSelect aria-label="Instructor" value={instructorId} onChange={e => setInstructorId(e.target.value)} className="max-sm:w-full sm:w-56">
          <option value="">All instructors</option>
          {(instructors ?? []).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        </KSelect>
      </KPageHeader>
      <div className="min-h-0 flex-1">
        <ChatPanel mode="oversight" list={list} search={search} onSearch={setSearch}
          emptyText={instructorId ? 'This instructor has no conversations.' : 'No conversations yet.'} />
      </div>
    </div>
  )
}

export default function ChatsPage() {
  const { data: me } = useCurrentUser()
  /* The route is reachable by URL; say so instead of a bare load error. */
  if (me && me.role !== 'super_admin') {
    return <KEmpty title="Chats are for super admins" body="Ask one if you need to see a conversation." />
  }
  return (
    <Suspense fallback={<Loading />}>
      <Oversight />
    </Suspense>
  )
}
