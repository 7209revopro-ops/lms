'use client'

import { Suspense } from 'react'
import { useStaffConversations } from '@/lib/api/chat'
import { useCurrentUser } from '@/lib/api/user'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { Loading } from '@/components/ui/pageParts'
import { KEmpty, KPageHeader } from '@/components/kit'
import { useSettled } from '@/hooks/useSettled'
import { useQueryState } from '@/lib/useQueryState'
import { teaches } from '@/lib/teaching'

/* An instructor's inbox — only students who wrote to them (plan.md §11.2 C1). */
function Inbox() {
  const { data: me } = useCurrentUser()
  const isInstructor = teaches(me)
  /* The search box in the address bar beside ?c (lib/useQueryState.ts). */
  const [search, setSearch] = useQueryState('q', '', { history: 'replace' })
  const list = useStaffConversations(isInstructor, useSettled(search))

  return (
    /* Screen height minus the top bar (60px) and the page padding, so the
       chat fills the window and only its own panes scroll. */
    <div className="flex h-[calc(100dvh-60px-2.5rem-var(--dock,0px))] flex-col gap-4 sm:h-[calc(100dvh-60px-3rem-var(--dock,0px))]">
      <KPageHeader title="Messages" note="Students of your programme who wrote to you. They are told when you reply." />
      {me && !isInstructor ? (
        <KEmpty title="Messages are for instructors" body="Super admins can read every chat under Chats." />
      ) : (
        <div className="min-h-0 flex-1">
          <ChatPanel mode="staff" list={list} search={search} onSearch={setSearch}
            emptyText="No messages yet. When a student writes to you, the conversation appears here." />
        </div>
      )}
    </div>
  )
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Inbox />
    </Suspense>
  )
}
