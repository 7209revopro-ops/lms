'use client'

import { useMemo, useState } from 'react'
import { Pencil, Plus, Power, Trash2 } from 'lucide-react'
import {
  useCreateAnnouncement, useUpdateAnnouncement, useDeleteAnnouncement,
  type AdminAnnouncement,
} from '@/lib/api/announcements'
import { useOrganizations } from '@/lib/api/organizations'
import { useCurrentUser } from '@/lib/api/user'
import { datetimeLocalToISO, isoToDatetimeLocal } from '@/lib/timezone'
import { MediaUploadField } from '@/components/ui/MediaUploadField'
import { useToast } from '@/store/ui.store'
import { DataGrid, KButton, KDialog, KEmpty, KField, KIconButton, KInput, KMenu, KNotice, KPageHeader, KSelect, KStatus, ask, useServerRows, type GridColumn, type KTone } from '@/components/kit'

/* Synthetic entry — never a real academy id, only ever produced/consumed
   client-side. The route treats an explicit `organizationId: null` as "every
   academy", which is what selecting this option sends. */
const ALL_ACADEMIES = '__all__'

/* Scheduled / Live / Expired is derived from the dates and isActive alone:
   no separate status field to drift out of sync with them. */
function statusOf(a: Pick<AdminAnnouncement, 'startDate' | 'endDate' | 'isActive'>): { label: string; tone: KTone } {
  if (!a.isActive) return { label: 'Inactive', tone: 'grey' }
  const now = Date.now()
  if (now < new Date(a.startDate).getTime()) return { label: 'Scheduled', tone: 'blue' }
  if (now > new Date(a.endDate).getTime())   return { label: 'Expired', tone: 'grey' }
  return { label: 'Live', tone: 'green' }
}

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/* ─── Create / edit form ─────────────────────────────── */
function AnnouncementForm({ open, initial, onClose }: { open: boolean; initial?: AdminAnnouncement; onClose: () => void }) {
  const { data: me } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  const { data: orgs } = useOrganizations(isSuper)

  const [title,       setTitle]       = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [mediaUrl,     setMediaUrl]     = useState(initial?.mediaUrl ?? '')
  const [startLocal,  setStartLocal]  = useState(initial ? isoToDatetimeLocal(initial.startDate) : '')
  const [endLocal,    setEndLocal]    = useState(initial ? isoToDatetimeLocal(initial.endDate) : '')
  /* Only meaningful for a super_admin: an admin's academy is fixed server-
     side regardless of what this holds, so the field is simply not shown to
     them. */
  const [orgChoice,   setOrgChoice]   = useState(
    initial ? (initial.organizationId ?? ALL_ACADEMIES) : (orgs?.[0]?.id ?? ALL_ACADEMIES),
  )
  const now = JSON.stringify([title, description, mediaUrl, startLocal, endLocal, orgChoice])
  const [start] = useState(now)
  const [errors,  setErrors]  = useState<Record<string, string>>({})
  const [saving,  setSaving]  = useState(false)
  const [apiErr,  setApiErr]  = useState<string | null>(null)

  const create = useCreateAnnouncement()
  const update = useUpdateAnnouncement()

  const validate = () => {
    const e: Record<string, string> = {}
    if (title.trim().length < 3) e.title = 'Title must be at least 3 characters'
    if (!description.trim()) e.description = 'Description is required'
    if (!startLocal) e.startDate = 'Start date is required'
    if (!endLocal) e.endDate = 'End date is required'
    if (startLocal && endLocal && datetimeLocalToISO(endLocal) <= datetimeLocalToISO(startLocal)) {
      e.endDate = 'End date must be after start date'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSave = async () => {
    if (!validate()) return
    setSaving(true); setApiErr(null)
    try {
      const dto = {
        title:       title.trim(),
        description: description.trim(),
        mediaUrl:    mediaUrl || undefined,
        startDate:   datetimeLocalToISO(startLocal),
        endDate:     datetimeLocalToISO(endLocal),
        /* An admin never sends this key at all — the server would refuse it
           outright if it did, so omitting it here is the honest UI: there is
           genuinely nothing for them to choose. A super admin sends a real
           academy id, or explicit null for "every academy". */
        ...(isSuper ? { organizationId: orgChoice === ALL_ACADEMIES ? null : orgChoice } : {}),
      }
      if (initial) await update.mutateAsync({ id: initial.id, ...dto })
      else         await create.mutateAsync(dto)
      onClose()
    } catch (err: any) {
      setApiErr(err?.response?.data?.error?.message ?? 'Could not save the announcement.')
    } finally {
      setSaving(false)
    }
  }

  /* A press outside the box must not lose what was typed. */
  const leave = async () => { if (now === start || await ask('Leave without saving? What you typed will be lost.', 'Leave', 'Keep editing')) onClose() }

  return (
    <KDialog open={open} onClose={() => void leave()} title={initial ? 'Edit announcement' : 'New announcement'}
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" busy={saving} onClick={() => void handleSave()}>{saving ? 'Saving' : 'Save'}</KButton></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <KField label="Title" error={errors.title}><KInput value={title} onChange={e => setTitle(e.target.value)} placeholder="For example, Ramadan class schedule change" /></KField>
        <KField label="Description" error={errors.description}>
          <textarea value={description} onChange={e => setDescription(e.target.value)} rows={4} placeholder="What should students know?"
            className="w-full rounded-[10px] border border-k-line bg-k-card px-3 py-2.5 text-sm text-k-ink placeholder:text-k-mute aria-[invalid=true]:border-k-red" />
        </KField>
        <MediaUploadField value={mediaUrl} onChange={setMediaUrl} type="image" label="Banner image (optional)" hint="Shown at the top of the popup students see" />
        <div className="grid gap-4 sm:grid-cols-2">
          <KField label="Starts" error={errors.startDate}><KInput type="datetime-local" value={startLocal} onChange={e => setStartLocal(e.target.value)} /></KField>
          <KField label="Ends" error={errors.endDate}><KInput type="datetime-local" value={endLocal} onChange={e => setEndLocal(e.target.value)} /></KField>
        </div>
        {/* Academy: super admins only. An org admin has nothing to choose:
            their own academy is the only possible answer, enforced server-side
            regardless of what any screen sends. */}
        {isSuper && (
          <KField label="Academy">
            <KSelect value={orgChoice} onChange={e => setOrgChoice(e.target.value)}>
              <option value={ALL_ACADEMIES}>All academies</option>
              {(orgs ?? []).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </KSelect>
          </KField>
        )}
        {apiErr && <KNotice tone="red">{apiErr}</KNotice>}
      </div>
    </KDialog>
  )
}

/* ─── Page ───────────────────────────────────────────── */
export default function AdminAnnouncementsPage() {
  /* `n` makes each opening a fresh form; the old one keeps its words while it leaves the screen. */
  const [form, setForm] = useState<{ n: number; open: boolean; item?: AdminAnnouncement }>({ n: 0, open: false })
  const openForm = (item?: AdminAnnouncement) => setForm(f => ({ n: f.n + 1, open: true, item }))
  const [deleting, setDeleting] = useState<string | null>(null)

  const server = useServerRows<AdminAnnouncement>({ id: 'announcements', queryKey: ['admin', 'announcements'], url: '/admin/announcements' })
  const { data: orgs } = useOrganizations(true)
  const updateMut = useUpdateAnnouncement()
  const deleteMut = useDeleteAnnouncement()
  const toast = useToast()

  const academyLabel = (organizationId?: string) =>
    organizationId ? (orgs?.find(o => o.id === organizationId)?.name ?? '') : 'All academies'

  const handleToggleActive = async (a: AdminAnnouncement) => {
    try {
      await updateMut.mutateAsync({ id: a.id, isActive: !a.isActive })
    } catch {
      toast.error(a.isActive ? 'Could not deactivate the announcement' : 'Could not activate the announcement')
    }
  }

  const handleDelete = async (a: AdminAnnouncement) => {
    if (!await ask(`Delete "${a.title}"? This cannot be undone.`, 'Delete')) return
    setDeleting(a.id)
    try {
      await deleteMut.mutateAsync(a.id)
    } catch (err: any) {
      toast.error('Delete failed', err?.response?.data?.error?.message)
    } finally {
      setDeleting(null)
    }
  }

  const columns = useMemo<GridColumn<AdminAnnouncement>[]>(() => [
    { id: 'title', header: 'Title', main: true, width: 235, value: a => a.title },
    { id: 'academy', header: 'Academy', width: 145, value: a => academyLabel(a.organizationId) },
    { id: 'starts', header: 'Starts', type: 'date', width: 182, value: a => isoToDatetimeLocal(a.startDate), text: a => when(a.startDate) },
    { id: 'ends', header: 'Ends', type: 'date', width: 182, value: a => isoToDatetimeLocal(a.endDate), text: a => when(a.endDate) },
    { id: 'status', header: 'Status', width: 120, value: a => statusOf(a).label, cell: a => <KStatus tone={statusOf(a).tone}>{statusOf(a).label}</KStatus> },
    {
      id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '',
      cell: a => (
        <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
          <KIconButton label={`Edit ${a.title}`} onClick={() => openForm(a)}><Pencil size={15} /></KIconButton>
          <KMenu label={`More actions for ${a.title}`} items={[
            { label: a.isActive ? 'Deactivate' : 'Activate', icon: <Power size={16} />, onSelect: () => void handleToggleActive(a) },
            { label: 'Delete', icon: <Trash2 size={16} />, danger: true, disabled: deleting === a.id, onSelect: () => void handleDelete(a) },
          ]} />
        </span>
      ),
    },
  ], [deleting, orgs]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Announcements" note="Scheduled messages students see as a popup the moment they log in.">
        <KButton tone="main" icon={<Plus size={16} />} onClick={() => openForm()}>New announcement</KButton>
      </KPageHeader>
      <DataGrid id="announcements" label="Announcements" server={server} columns={columns} rowId={a => a.id} onOpen={openForm}
        exportName="announcements" empty={<KEmpty title="No announcements yet" body="Create one to get started." />} />
      <AnnouncementForm key={form.n} open={form.open} initial={form.item} onClose={() => setForm(f => ({ ...f, open: false }))} />
    </div>
  )
}
