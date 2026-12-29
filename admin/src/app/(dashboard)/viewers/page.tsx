'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { BookOpen, CreditCard, ExternalLink, FileText, ImageIcon, MapPin, ShieldCheck, ShieldOff, Trash2, User, X } from 'lucide-react'
import { useDeleteUser, type AdminUser } from '@/lib/api/users'
import { useToggleBlock } from '@/lib/api/enrollmentRequests'
import { useCurrentUser } from '@/lib/api/user'
import { useToast } from '@/store/ui.store'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useDocumentUrl } from '@/lib/api/documents'
import { programLabel } from '@/lib/programs'
import { useBackdropClose } from '@/hooks/useBackdropClose'
import { useSettled } from '@/hooks/useSettled'
import { AvatarImg } from '@/components/ui/AvatarImg'
import { CsTag } from '@/components/ui/CsTag'
import { DataGrid, KEmpty, KIconButton, KPageHeader, KSearch, KSegment, KStatus, ask, useServerRows, type GridColumn } from '@/components/kit'
import { PersonCell, csColumn, dayText, errorText, stamp } from '@/components/viewers/parts'

/* ── Inline document card ──────────────────────────── */
function DocCard({ label, url }: { label: string; url?: string }) {
  const [imgError, setImgError] = useState(false)

  if (!url) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl p-4 text-center"
        style={{ background: 'var(--k-card)', border: '1px dashed var(--k-line)', minHeight: 120 }}>
        <ImageIcon size={22} style={{ color: 'var(--k-mute)' }} />
        <div>
          <p className="text-xs font-medium" style={{ color: 'var(--k-mute)' }}>{label}</p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--k-mute)' }}>Not submitted</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{label}</p>
      <div className="relative overflow-hidden rounded-xl" style={{ border: '1px solid var(--k-line)' }}>
        {!imgError ? (
          <img
            src={url}
            alt={label}
            className="w-full object-cover"
            style={{ maxHeight: 160 }}
            onError={() => setImgError(true)}
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-8"
            style={{ background: 'var(--k-card)' }}>
            <FileText size={22} style={{ color: 'var(--k-mute)' }} />
            <p className="text-xs" style={{ color: 'var(--k-mute)' }}>PDF document</p>
          </div>
        )}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold backdrop-blur-sm transition-opacity hover:opacity-90"
          style={{ background: 'rgba(0,0,0,0.6)', color: 'rgba(255,255,255,0.8)', border: '1px solid var(--k-line)' }}>
          <ExternalLink size={9} />Open
        </a>
      </div>
    </div>
  )
}

/* Identity scans are stored as bare keys and exchanged for a short-lived
   signed link (H-11); DocCard renders whatever comes back. */
function SignedDocCard({ label, userId, field, stored }: {
  label: string; userId: string; field: 'passport' | 'idDoc'; stored?: string
}) {
  const doc = useDocumentUrl(userId, field, stored)
  /* A submitted document whose link failed is not the same as none: say so
     rather than rendering an empty slot that reads as "never sent one". */
  if (doc.state === 'error') {
    return (
      <div>
        <p className="mb-1 text-xs" style={{ color: 'var(--k-mute)' }}>{label}</p>
        <span className="flex h-20 w-full items-center justify-center rounded-lg px-2 text-center text-xs"
          style={{ border: '1px solid var(--k-red-line)', color: 'var(--k-red)' }}>
          Submitted, but the link would not load
        </span>
      </div>
    )
  }
  return <DocCard label={label} url={doc.url} />
}

/* ── Detail modal (read-only) ──────────────────────── */
function ViewerDetailModal({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const backdrop = useBackdropClose(onClose)
  const app = user.enrollmentApplication
  const isRejected = user.enrollmentStatus === 'rejected' || user.enrollmentStatus === 'cancelled'

  function Row({ label, value }: { label: string; value?: string | null }) {
    if (!value) return null
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{label}</span>
        <span className="text-sm" style={{ color: 'var(--k-ink)' }}>{value}</span>
      </div>
    )
  }

  function Section({ icon: Icon, title, children }: {
    icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>
    title: string
    children: React.ReactNode
  }) {
    return (
      <div className="rounded-xl p-4" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
        <div className="mb-3 flex items-center gap-2">
          <Icon size={13} style={{ color: 'var(--k-mute)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>{title}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">{children}</div>
      </div>
    )
  }

  return (
    <div className="k-sheet k-pop fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="absolute inset-0"
        style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)' }}
        {...backdrop} />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        className="relative flex w-full max-w-2xl flex-col rounded-2xl overflow-hidden"
        style={{
          background: 'var(--k-card)',
          border: '1px solid var(--k-line)',
          boxShadow: 'var(--k-shadow)',
          zIndex: 1,
          maxHeight: '90vh',
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 flex-shrink-0"
          style={{ borderBottom: '1px solid var(--k-line)' }}>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-full"
              style={{ background: 'var(--k-tint)', border: '1px solid var(--k-blue-line)' }}>
              <AvatarImg src={user.avatarUrl}
                className="h-full w-full object-cover"
                fallback={<span className="text-sm font-bold" style={{ color: 'var(--k-link)' }}>{user.name[0]?.toUpperCase() ?? '?'}</span>} />
            </div>
            <div>
              <h2 className="text-base font-bold text-k-ink">{user.name}</h2>
              <p className="text-xs" style={{ color: 'var(--k-mute)' }}>{user.email}</p>
              <CsTag cs={user.tetraCs} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <KStatus tone={isRejected ? 'red' : 'amber'}>{isRejected ? 'Rejected' : 'Pending approval'}</KStatus>
            <KIconButton label="Close" onClick={onClose}><X size={18} /></KIconButton>
          </div>
        </div>

        {/* Rejection info banner */}
        {isRejected && (user.rejectionReason || user.rejectedByEmail) && (
          <div className="mx-6 mt-4 rounded-xl px-4 py-3 flex-shrink-0"
            style={{ background: 'var(--k-red-bg)', border: '1px solid var(--k-red-line)' }}>
            <p className="text-xs font-semibold mb-1" style={{ color: 'var(--k-red)' }}>Rejection Details</p>
            {user.rejectionReason && (
              <p className="text-sm" style={{ color: 'var(--k-ink2)' }}>{user.rejectionReason}</p>
            )}
            {user.rejectedByEmail && (
              <p className="text-xs mt-1" style={{ color: 'var(--k-mute)' }}>
                Rejected by {user.rejectedByName ?? user.rejectedByEmail}
                {user.rejectedAt && `, ${dayText(user.rejectedAt)}`}
              </p>
            )}
          </div>
        )}

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {!app ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center" style={{ color: 'var(--k-mute)' }}>
              <FileText size={28} className="opacity-40" />
              <p className="text-sm">No enrollment form data submitted</p>
              <p className="text-xs" style={{ color: 'var(--k-mute)' }}>
                This account may have been created before the enrollment form was introduced.
              </p>
            </div>
          ) : (
            <>
              <Section icon={User} title="Personal Information">
                <Row label="Phone / WhatsApp"  value={app.phone} />
                <Row label="Emergency contact" value={app.emergencyContact} />
                <Row label="Gender"            value={app.gender} />
                <Row label="Date of birth"     value={app.dateOfBirth} />
                <Row label="Nationality"       value={app.nationality} />
                <Row label="Home country"      value={app.homeCountry} />
                <Row label="Occupation"        value={app.occupation} />
                {(app.idType || app.idNumber) ? (
                  <>
                    <Row label="ID type"   value={app.idType} />
                    <Row label="ID number" value={app.idNumber} />
                  </>
                ) : (
                  <Row label="Emirates ID" value={app.emiratesId} />
                )}
              </Section>

              <Section icon={MapPin} title="Address">
                <Row label="Country of attendance" value={app.countryAttendance} />
                <Row label="Villa / apartment"     value={app.villa} />
                <Row label="City"                  value={app.city} />
                <Row label="Country"               value={app.addressCountry} />
              </Section>

              <Section icon={BookOpen} title="Program Preferences">
                <Row label="Learning mode"        value={app.learningMode} />
                <Row label="Experience level"     value={app.experienceLevel} />
                <Row label="Preferred start date" value={app.preferredStartDate} />
                <Row label="How did you hear"     value={app.hearAboutUs} />
                {app.referralName && <Row label="Referral name" value={app.referralName} />}
                {app.programs && app.programs.length > 0 && (
                  <div className="col-span-2 flex flex-col gap-0.5">
                    <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>
                      Selected Programs
                    </span>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {app.programs.map(p => (
                        <span key={p} className="rounded-lg px-2.5 py-1 text-xs font-medium"
                          style={{ background: 'var(--k-tint)', color: 'var(--k-link)', border: '1px solid var(--k-blue-line)' }}>
                          {programLabel(p)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </Section>

              <Section icon={CreditCard} title="Payment">
                <Row label="Payment method" value={app.paymentMethod} />
              </Section>

              {/* Documents */}
              <div className="rounded-xl p-4" style={{ background: 'var(--k-card)', border: '1px solid var(--k-line)' }}>
                <div className="mb-3 flex items-center gap-2">
                  <FileText size={13} style={{ color: 'var(--k-mute)' }} />
                  <span className="text-xs font-semibold" style={{ color: 'var(--k-mute)' }}>
                    Submitted Documents
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <SignedDocCard label="Passport Copy" userId={String(user.id)} field="passport" stored={app.passportUrl} />
                  <SignedDocCard label={app.idType === 'Emirates ID' ? 'Emirates ID Card' : app.idType === 'Aadhaar Card' || app.idType === 'Residence ID' ? app.idType : app.idType === 'Other' ? 'ID Document' : 'Passport Copy'} userId={String(user.id)} field="idDoc" stored={app.idDocUrl} />
                  <DocCard label="Profile Photo" url={app.photoUrl} />
                </div>
              </div>
            </>
          )}
        </div>
      </motion.div>
    </div>
  )
}

type ViewerTab = 'pending' | 'rejected'

export default function ViewersPage() {
  /* Every filter in the address bar (lib/useQueryState.ts): a reload keeps the view, the link can be shared. */
  const [tab] = useQueryState<ViewerTab>('tab', 'pending')
  const [search, setSearch] = useQueryState('q', '', { history: 'replace' })
  const [detail, setDetail] = useState<AdminUser | null>(null)
  const asked = useSettled(search.trim())
  const server = useServerRows<AdminUser>({ id: 'viewers', queryKey: ['admin', 'users', 'student'], url: '/admin/users', params: { role: 'student', ...(asked ? { search: asked } : {}), enrollmentStatus: tab } })

  const columns = useMemo<GridColumn<AdminUser>[]>(() => [
    { id: 'name', header: 'Viewer', main: true, width: 220, value: u => u.name, cell: u => <PersonCell name={u.name} avatarUrl={u.avatarUrl} /> },
    { id: 'email', header: 'Email', width: 250, value: u => u.email },
    ...(tab === 'rejected' ? [
      { id: 'by', header: 'Rejected by', width: 170, value: u => u.rejectedByName ?? u.rejectedByEmail },
      { id: 'reason', header: 'Reason', width: 240, value: u => u.rejectionReason, cell: u => (u.rejectionReason ? <span title={u.rejectionReason}>{u.rejectionReason}</span> : <span className="text-k-mute">—</span>) },
      { id: 'rejected', header: 'Rejected on', type: 'date', width: 135, value: u => stamp(u.rejectedAt), text: u => dayText(u.rejectedAt) },
    ] satisfies GridColumn<AdminUser>[] : []),
    { id: 'status', header: 'Status', width: 165, value: () => (tab === 'rejected' ? 'Rejected' : 'Pending approval'), cell: () => <KStatus tone={tab === 'rejected' ? 'red' : 'amber'}>{tab === 'rejected' ? 'Rejected' : 'Pending approval'}</KStatus> },
    { id: 'access', header: 'Sign-in', width: 115, value: u => (u.isActive ? 'Allowed' : 'Blocked'), cell: u => <KStatus tone={u.isActive ? 'grey' : 'red'}>{u.isActive ? 'Allowed' : 'Blocked'}</KStatus> },
    { id: 'joined', header: 'Signed up', type: 'date', width: 135, value: u => stamp(u.createdAt), text: u => dayText(u.createdAt) },
    { id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '', cell: u => <Actions user={u} /> },
    csColumn<AdminUser>(),
  ], [tab])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Viewers" note="People who signed up but are not yet approved as students. They can look around, but cannot open course content or book live classes.">
        <Link href="/enrollment-requests" className="inline-flex min-h-10 items-center rounded-[10px] border border-k-line bg-k-card px-3.5 text-sm font-semibold hover:bg-k-raise">Approve or reject in Requests</Link>
      </KPageHeader>
      <div className="flex flex-wrap items-center gap-2.5">
        {/* One history entry for the switch, the search reset with it. */}
        <KSegment label="Status" value={tab} onChange={t => setQueryParams({ tab: t === 'pending' ? null : t, q: null })} options={[['pending', 'Pending'], ['rejected', 'Rejected']]} />
        <KSearch label="Search name or email" value={search} onChange={setSearch} className="w-full sm:w-72" />
      </div>
      <DataGrid id="viewers" label="Viewers" server={server} columns={columns} rowId={u => u.id} onOpen={setDetail}
        sort={{ id: 'joined', dir: 'desc' }} exportName={`viewers-${tab}`} empty={asked ? <KEmpty title="No viewers match" body="Try another name or email." />
          : <KEmpty title={tab === 'pending' ? 'No pending viewers' : 'No rejected viewers'} body={tab === 'pending' ? 'New sign-ups will appear here.' : 'Rejected people will appear here.'} />} />
      <AnimatePresence>{detail && <ViewerDetailModal user={detail} onClose={() => setDetail(null)} />}</AnimatePresence>
    </div>
  )
}

function Actions({ user }: { user: AdminUser }) {
  const { data: me } = useCurrentUser()
  const toggleBlock = useToggleBlock(), deleteUser = useDeleteUser(), toast = useToast()
  const flip = async () => {
    try {
      await toggleBlock.mutateAsync({ userId: user.id, isActive: !user.isActive })
      toast.success(user.isActive ? `${user.name} blocked` : `${user.name} unblocked`, user.isActive ? 'User can no longer log in.' : 'User can log in again.')
    } catch (err) { toast.error('Action failed', errorText(err)) }
  }
  const del = async () => {
    if (!await ask(`Delete ${user.name}? The account will be permanently removed.`, 'Delete')) return
    try { await deleteUser.mutateAsync(user.id); toast.success('Viewer deleted', 'The account has been permanently removed.') }
    catch (err) { toast.error('Delete failed', errorText(err)) }
  }
  return (
    <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      <KIconButton label={`${user.isActive ? 'Block' : 'Unblock'} ${user.name}`} disabled={toggleBlock.isPending} onClick={() => void flip()} className="max-md:h-11 max-md:w-11">{user.isActive ? <ShieldOff size={16} /> : <ShieldCheck size={16} className="text-k-green" />}</KIconButton>
      {(me?.role === 'super_admin' || me?.role === 'admin') && <KIconButton label={`Delete ${user.name}`} disabled={deleteUser.isPending} onClick={() => void del()} className="text-k-red max-md:h-11 max-md:w-11"><Trash2 size={16} /></KIconButton>}
    </span>
  )
}
