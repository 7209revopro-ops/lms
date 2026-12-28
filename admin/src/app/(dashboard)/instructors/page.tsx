'use client'

import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { KButton, KPageHeader } from '@/components/kit'
import { UserTable } from '@/components/users/UserTable'
import { AddInstructorModal } from '@/components/instructors/AddInstructorModal'
import { useCurrentUser } from '@/lib/api/user'
import { useSearchParams } from 'next/navigation'
import { setQueryParams } from '@/lib/useQueryState'

export default function InstructorsPage() {
  const searchParams = useSearchParams()
  const [modalOpen, setModalOpen] = useState(() => searchParams.get('add') === '1')
  const { data: me } = useCurrentUser()
  /* Support is not staff-management ('admin' in name), but POST /admin/users
     has always let support create instructor and student accounts — this is
     its one UI path to the former. Without it here, the Users page's "Add
     Instructor" link (creatableStaffRoles('support') is empty, so it never
     offers the New User form) sent support to a page that opened nothing. */
  const canCreate = ['super_admin', 'admin', 'sub_admin', 'support'].includes(me?.role ?? '')

  const handleClose = () => {
    setModalOpen(false)
    /* Drop only ?add=1 — the list's filters stay in the address bar. */
    setQueryParams({ add: null }, 'replace')
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Instructors" note={'Course authors and educators.'}>
        {canCreate && <KButton tone="main" icon={<UserPlus size={16} />} onClick={() => setModalOpen(true)}>Add instructor</KButton>}
      </KPageHeader>

      <UserTable role="instructor" label="Instructors" />

      {canCreate && <AddInstructorModal open={modalOpen} onClose={handleClose} />}
    </div>
  )
}
