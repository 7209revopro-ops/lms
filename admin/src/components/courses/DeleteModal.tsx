'use client'

import { useUIStore, useToast } from '@/store/ui.store'
import { useDeleteCourse } from '@/lib/api/courses'
import { KConfirm } from '@/components/kit'

export function DeleteModal() {
  const { deleteModalOpen, deleteTargetId, deleteTargetName, closeDeleteModal } = useUIStore()
  const remove = useDeleteCourse()
  const toast  = useToast()
  return (
    <KConfirm open={deleteModalOpen} onClose={closeDeleteModal} title="Delete course?" yes="Delete course" no="Keep it"
      body={<><b>{deleteTargetName}</b> will be permanently removed. All enrolled students will lose access. This cannot be undone.</>}
      onYes={async () => {
        if (!deleteTargetId) return
        try { await remove.mutateAsync(deleteTargetId) } catch (err: any) { throw new Error(err?.response?.data?.error?.message ?? 'The course could not be deleted.') }
        toast.success('Course deleted', deleteTargetName ? `"${deleteTargetName}" was removed.` : undefined)
      }} />
  )
}
