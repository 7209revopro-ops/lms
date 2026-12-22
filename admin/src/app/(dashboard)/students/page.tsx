'use client'

import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { KButton, KPageHeader } from '@/components/kit'
import { UserTable } from '@/components/users/UserTable'
import { AddStudentModal } from '@/components/users/AddStudentModal'
import { useCurrentUser } from '@/lib/api/user'
import { useSearchParams } from 'next/navigation'
import { setQueryParams } from '@/lib/useQueryState'

export default function StudentsPage() {
  const searchParams = useSearchParams()
  const [modalOpen, setModalOpen] = useState(() => searchParams.get('add') === '1')
  const { data: me } = useCurrentUser()
  /* Not an instructor: the server never let them create an account (POST /admin/users) — and their Students page is
     every Forex student of their academy, to read (2026-11-10). */
  /* A department's sub admin adds its own students too (2026-11-24) — the server puts them in that department. */
  const canAddStudent = ['super_admin', 'admin', 'sub_admin'].includes(me?.role ?? '')
  const forexReader = me?.role === 'instructor'

  const handleClose = () => {
    setModalOpen(false)
    /* Drop only ?add=1 — the list's filters stay in the address bar. */
    setQueryParams({ add: null }, 'replace')
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Students" note={forexReader ? 'Every Forex student of your academy, to view only.' : 'Everyone enrolled on the platform.'}>
        {canAddStudent && <KButton tone="main" icon={<UserPlus size={16} />} onClick={() => setModalOpen(true)}>Add student</KButton>}
      </KPageHeader>

      <UserTable role="student" label="Students" />

      {canAddStudent && <AddStudentModal open={modalOpen} onClose={handleClose} />}
    </div>
  )
}
