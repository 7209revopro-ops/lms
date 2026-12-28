'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, BadgeCheck, Check, Eye, EyeOff, GitMerge, Undo2, X } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { AvatarImg } from '@/components/ui/AvatarImg'
import MergeModal from '@/components/duplicates/MergeModal'
import { useToast } from '@/store/ui.store'
import { useCurrentUser } from '@/lib/api/user'
import { useOrganizations } from '@/lib/api/organizations'
import {
  useDuplicateGroups, useDismissGroup, useUndismissGroup, useUndoMerge, useMergeSearch,
  type DuplicateGroup, type Confidence, type MergeRecord, type MergeCandidate,
} from '@/lib/api/duplicates'
import { useQueryState, setQueryParams } from '@/lib/useQueryState'
import { useSettled } from '@/hooks/useSettled'
import { DataGrid, KButton, KEmpty, KIconButton, KPageHeader, KSearch, KSegment, KStatus, KTabs, ask, useServerRows, type GridColumn, type KTone } from '@/components/kit'
import { errorText, stamp } from '@/components/viewers/parts'

/* ─────────────────────────────────────────────────────
   Duplicate Accounts — students who share a phone number, most likely one
   person with two accounts (a mistyped email at an import or a checkout,
   then their own sign-up). A super admin reviews a group and merges it, or
   marks it "Not a duplicate" (a family on one phone). Every merge is listed
   under Merge history and can be undone there.
───────────────────────────────────────────────────── */

const CARD = 'rounded-[14px] border border-k-line bg-k-card'
const fmt = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const capital = (t?: string) => (t ? t[0]!.toUpperCase() + t.slice(1) : '—')

const CONF: Record<Confidence, { label: string; tone: KTone; hint: string }> = {
  high:   { label: 'Very likely', tone: 'red',   hint: 'Same phone, and the same ID, birth date or an email one typo away' },
  medium: { label: 'Likely',      tone: 'amber', hint: 'Same phone and a similar name' },
  low:    { label: 'Check',       tone: 'grey',  hint: 'Only the phone matches. It could be family.' },
}

function GroupCard({ group, orgName, dismissed, onReview }: {
  group: DuplicateGroup; orgName: (id?: string) => string; dismissed: boolean
  onReview: (ids: [string, string]) => void
}) {
  const toast = useToast()
  const dismiss = useDismissGroup()
  const undismiss = useUndismissGroup()
  /* A group of three or more: the admin picks which two to merge (two at a time). */
  const [sel, setSel] = useState<string[]>(group.accounts.slice(0, 2).map(a => a.id))
  const many = group.accounts.length > 2
  const c = CONF[group.confidence]
  const toggle = (id: string) => setSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s.slice(-1), id])

  const onDismiss = async () => {
    try {
      if (dismissed) { await undismiss.mutateAsync(group.key); toast.success('Shown again.') }
      else { await dismiss.mutateAsync(group.accounts.map(a => a.id)); toast.success('Marked as not a duplicate.') }
    } catch (err) { toast.error(errorText(err) ?? 'Could not update.') }
  }

  return (
    <article className={`${CARD} overflow-hidden`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-k-line px-4 py-3">
        <h2 className="font-bold tabular-nums">{group.phone}</h2>
        <span title={c.hint}><KStatus tone={c.tone}>{c.label}</KStatus></span>
        <span className="min-w-0 flex-1 text-[13px] text-k-mute">{group.reasons.join(', ')}</span>
        <div className="flex flex-wrap items-center gap-2">
          <KButton small disabled={dismiss.isPending || undismiss.isPending} icon={dismissed ? <Eye size={14} /> : <EyeOff size={14} />} onClick={() => void onDismiss()} className="max-md:min-h-11">{dismissed ? 'Show again' : 'Not a duplicate'}</KButton>
          {!dismissed && <KButton small disabled={sel.length !== 2} icon={<GitMerge size={14} />} onClick={() => sel.length === 2 && onReview([sel[0]!, sel[1]!])} className="text-k-link max-md:min-h-11">Review and merge</KButton>}
        </div>
      </div>
      {many && !dismissed && <p className="px-4 pt-2.5 text-[13px] text-k-mute">{group.accounts.length} accounts. Tick the two to merge first.</p>}
      <ul className="divide-y divide-k-line">
        {group.accounts.map(a => (
          <li key={a.id} className="flex items-start gap-3 px-4 py-3">
            {many && !dismissed && <input type="checkbox" checked={sel.includes(a.id)} onChange={() => toggle(a.id)} aria-label={`Select ${a.email}`} className="mt-2 h-4 w-4 flex-none max-md:h-6 max-md:w-6" />}
            <Avatar a={a} />
            <div className="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="min-w-0">
                <p className="truncate font-semibold">{a.name}</p>
                <p className="flex items-center gap-1 text-[13px] text-k-ink2"><span className="truncate">{a.email}</span>
                  {a.isVerified ? <BadgeCheck size={14} className="flex-none text-k-green" aria-label="Email verified" /> : <AlertTriangle size={14} className="flex-none text-k-amber" aria-label="Email never verified" />}</p>
              </div>
              <dl className="flex flex-wrap gap-x-4 text-[13px] text-k-mute lg:justify-end">
                {([['Phone', a.phone], ['Status', capital(a.enrollmentStatus) + (a.isActive ? '' : ', blocked')], ['Academy', orgName(a.organizationId)], ['Signed in', a.lastLoginAt ? fmt(a.lastLoginAt) : 'Never'], ['Created', fmt(a.createdAt)]] as const)
                  .map(([k, v]) => <div key={k} className="flex gap-1"><dt>{k}</dt><dd className="tabular-nums text-k-ink2">{v}</dd></div>)}
              </dl>
            </div>
          </li>
        ))}
      </ul>
    </article>
  )
}

const Avatar = ({ a }: { a: { name: string; email: string; avatarUrl?: string } }) => (
  <span className="flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-full bg-k-raise text-xs font-bold"><AvatarImg src={a.avatarUrl} name={a.name || a.email} className="h-full w-full object-cover" /></span>
)

/** What CS Portal made of a merge (services/csPortalMerge.service.ts in the backend). */
function csPortalNote(m: MergeRecord): { text: string; color: string; why?: string | null } | null {
  if (m.origin === 'cs_portal') return { text: 'Asked for by CS Portal', color: 'text-k-violet' }
  if (m.csPortalUndo?.state === 'pending') return { text: 'Undo waiting, tried again every minute', color: 'text-k-amber', why: m.csPortalUndo.error }
  const st = m.csPortal?.state, why = m.csPortal?.error
  if (st === 'done') return { text: m.csPortal?.action === 'relink' ? 'Student moved onto the kept account' : 'Students merged too', color: 'text-k-green' }
  if (st === 'pending') return { text: 'Waiting, tried again every minute', color: 'text-k-amber', why }
  if (st === 'failed') return { text: 'Refused', color: 'text-k-red', why }
  if (st === 'nothing') return { text: 'Nothing to merge', color: 'text-k-mute' }
  return null
}

const STATUS: Record<MergeRecord['status'], readonly [KTone, string]> = { done: ['green', 'Merged'], undone: ['grey', 'Undone'], failed: ['red', 'Stopped part-way'], running: ['amber', 'Running'] }
const movedOf = (m: MergeRecord) => m.summary.reduce((n, i) => n + i.moved, 0)
const notesOf = (m: MergeRecord) => [m.error, ...(m.undoNotes ?? [])].filter(Boolean).join(' ')

const HISTORY: GridColumn<MergeRecord>[] = [
  { id: 'when', header: 'When', type: 'date', width: 160, value: m => stamp(m.createdAt), text: m => new Date(m.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) },
  { id: 'kept', header: 'Kept', main: true, width: 230, value: m => m.primaryEmail },
  { id: 'closed', header: 'Closed', width: 230, value: m => m.secondaryEmail },
  { id: 'saved', header: 'Closed email saved', width: 170, value: m => (m.keptSecondaryEmail ? 'As secondary email' : 'No') },
  { id: 'moved', header: 'Records moved', type: 'number', width: 145, value: movedOf, cell: m => <span title={m.summary.map(i => `${i.label}: ${i.moved}`).join('\n')}>{movedOf(m)}</span> },
  { id: 'by', header: 'By', width: 200, value: m => m.mergedByEmail },
  { id: 'status', header: 'Status', width: 155, value: m => STATUS[m.status][1], cell: m => <KStatus tone={STATUS[m.status][0]}>{STATUS[m.status][1]}</KStatus> },
  { id: 'cs', header: 'CS Portal', width: 250, value: m => { const n = csPortalNote(m); return n && [n.text, n.why].filter(Boolean).join(': ') }, cell: m => { const n = csPortalNote(m); return n ? <span className={n.color} title={n.why ?? n.text}>{n.text}</span> : <span className="text-k-mute">—</span> } },
  { id: 'notes', header: 'Problems and notes', width: 240, value: notesOf, cell: m => (notesOf(m) ? <span title={notesOf(m)} className={m.error ? 'text-k-red' : 'text-k-amber'}>{notesOf(m)}</span> : <span className="text-k-mute">—</span>) },
  { id: 'actions', header: 'Actions', noFilter: true, width: 110, value: () => '', cell: m => (m.status === 'done' || m.status === 'failed' ? <UndoButton m={m} /> : null) },
]

function UndoButton({ m }: { m: MergeRecord }) {
  const undo = useUndoMerge(), toast = useToast()
  const go = async () => {
    if (!await ask(`Split them again? ${m.secondaryEmail} becomes its own account again and gets its records back.`, 'Undo the merge')) return
    try {
      const r = await undo.mutateAsync(m.id)
      if (r.notes.length) toast.error(`Undone, but: ${r.notes.join(' ')}`)
      else toast.success(`Undone. ${m.secondaryEmail} is its own account again.`)
    } catch (err) { toast.error(errorText(err) ?? 'Could not undo.') }
  }
  return <KButton small busy={undo.isPending} icon={<Undo2 size={14} />} onClick={e => { e.stopPropagation(); void go() }} className="max-md:min-h-11">Undo</KButton>
}

function MergeHistory() {
  const server = useServerRows<MergeRecord>({ id: 'account-merges', queryKey: ['admin', 'duplicates', 'merges'], url: '/admin/duplicates/merges' })
  return <DataGrid id="account-merges" label="Merge history" server={server} columns={HISTORY} rowId={m => m.id} frozen={0}
    sort={{ id: 'when', dir: 'desc' }} exportName="merge-history" empty={<KEmpty title="No accounts have been merged yet" />} />
}

/* ── Merge any two accounts (2026-11-25) ─────────────
   The groups above pair only accounts that share a phone number. Here a super
   admin finds the two themselves — any student account, in any state — and
   opens the same Review & merge. */
const TONE: Record<string, string> = { approved: 'text-k-green', pending: 'text-k-amber', rejected: 'text-k-red', cancelled: 'text-k-red' }

function CandidateLine({ a, orgName }: { a: MergeCandidate; orgName: (id?: string) => string }) {
  return (
    <span className="flex min-w-0 flex-1 items-start gap-3">
      <Avatar a={a} />
      <span className="min-w-0 flex-1 text-[13px] text-k-mute">
        <span className="block truncate text-sm font-semibold text-k-ink">{a.name || '—'}</span>
        <span className="block break-words">{[a.email, a.phone].filter(Boolean).join(', ')}</span>
        <span className="block"><span className={TONE[a.enrollmentStatus ?? '']}>{capital(a.enrollmentStatus)}</span>{!a.isActive && <span className="text-k-red">, blocked</span>}, {orgName(a.organizationId)}</span>
        <span className="block">Created {fmt(a.createdAt)}, signed in {a.lastLoginAt ? fmt(a.lastLoginAt) : 'never'}</span>
      </span>
    </span>
  )
}

function AccountSlot({ label, picked, other, onPick, orgName }: {
  label: string; picked: MergeCandidate | null; other: MergeCandidate | null
  onPick: (a: MergeCandidate | null) => void; orgName: (id?: string) => string
}) {
  const [q, setQ] = useState('')
  const term = useSettled(q)
  const { data, isFetching } = useMergeSearch(picked ? '' : term)
  const results = (data ?? []).filter(a => a.id !== other?.id)
  return (
    <section aria-label={label} className={`${CARD} min-w-0 p-4`}>
      <h2 className="mb-2 flex items-center gap-2 font-bold">{label}{isFetching && <Spinner size={13} variant="muted" />}</h2>
      {picked ? (
        <div className="flex items-start gap-2 rounded-[10px] bg-k-tint p-3">
          <CandidateLine a={picked} orgName={orgName} />
          <KIconButton label="Pick another account" onClick={() => { onPick(null); setQ('') }} className="-mr-1 -mt-1 max-md:h-11 max-md:w-11"><X size={16} /></KIconButton>
        </div>
      ) : (
        <>
          <KSearch label="Name, email or phone" value={q} onChange={setQ} />
          {term.trim().length >= 2 && (
            <div className="mt-2 max-h-72 overflow-y-auto">
              {!results.length && !isFetching ? <p className="px-1 py-3 text-k-mute">No student account matches “{term.trim()}”.</p>
                : results.map(a => <button key={a.id} type="button" onClick={() => onPick(a)} className="flex w-full rounded-[10px] px-2 py-2 text-left hover:bg-k-raise"><CandidateLine a={a} orgName={orgName} /></button>)}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function PickAnyTwo({ orgName, onReview }: { orgName: (id?: string) => string; onReview: (ids: [string, string]) => void }) {
  const [a, setA] = useState<MergeCandidate | null>(null)
  const [b, setB] = useState<MergeCandidate | null>(null)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <p className="text-k-mute">
        Find the two accounts of one student: any student account, pending, approved or blocked, whatever the phone.
        You choose which one to keep in the next step.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <AccountSlot label="Account 1" picked={a} other={b} onPick={setA} orgName={orgName} />
        <AccountSlot label="Account 2" picked={b} other={a} onPick={setB} orgName={orgName} />
      </div>
      <KButton tone="main" disabled={!a || !b} icon={<GitMerge size={16} />} onClick={() => a && b && onReview([a.id, b.id])} className="justify-self-end max-md:min-h-12 max-md:w-full">{a && b ? 'Review and merge' : 'Pick two accounts'}</KButton>
    </div>
  )
}

export default function DuplicatesPage() {
  const { data: me, isLoading: meLoading } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  const [tab] = useQueryState<'groups' | 'pick' | 'history'>('tab', 'groups')
  const [showDismissed, setShowDismissed] = useState(false)
  const [conf, setConf] = useState<Confidence | ''>('')
  const [reviewing, setReviewing] = useState<[string, string] | null>(null)
  const { data, isLoading, isError, refetch } = useDuplicateGroups(showDismissed)
  const { data: orgs } = useOrganizations(isSuper)
  const orgName = (id?: string) => orgs?.find(o => o.id === id)?.name ?? '—'

  const groups = useMemo(() => (data?.groups ?? []).filter(g => !conf || g.confidence === conf), [data, conf])
  const open = useMemo(() => (data?.groups ?? []).filter(g => !g.dismissed), [data])
  const counts = useMemo(() => {
    const c: Record<Confidence, number> = { high: 0, medium: 0, low: 0 }
    for (const g of open) c[g.confidence]++
    return c
  }, [open])

  if (!meLoading && !isSuper) return <KEmpty title="Duplicate accounts" body="Only a super admin can review and merge duplicate accounts." />

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Duplicate accounts" note="Students who share a phone number, usually one person with two accounts. Merge them into one, or mark them as not a duplicate." />
      <KTabs label="Duplicate accounts" value={tab} onChange={k => setQueryParams({ tab: k === 'groups' ? null : k, page: null })}
        tabs={[['groups', `Possible duplicates${data ? ` (${open.length})` : ''}`], ['pick', 'Merge any two accounts'], ['history', 'Merge history']]} />

      {tab === 'history' ? <MergeHistory /> : tab === 'pick' ? <PickAnyTwo orgName={orgName} onReview={setReviewing} /> : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="scrollbar-none max-w-full overflow-x-auto">
              <KSegment label="How likely" value={conf} onChange={setConf} options={[['', 'All'], ...(['high', 'medium', 'low'] as const).map(k => [k, `${CONF[k].label} (${counts[k]})`] as const)]} />
            </div>
            <KButton aria-pressed={showDismissed} icon={showDismissed ? <Check size={15} /> : undefined} onClick={() => setShowDismissed(v => !v)} className={showDismissed ? 'border-k-link bg-k-tint text-k-link hover:bg-k-tint' : undefined}>Show &quot;not a duplicate&quot; ({data?.dismissed ?? 0})</KButton>
          </div>

          {isLoading ? <div className="flex justify-center py-16"><Spinner size={18} variant="muted" /></div>
            : isError ? <div className={CARD}><KEmpty title="Could not load possible duplicates" action={<KButton onClick={() => void refetch()}>Try again</KButton>} /></div>
            : !groups.length ? <div className={CARD}><KEmpty title={conf ? 'None at this level' : 'Nothing to merge'} body={conf ? undefined : 'No students share a phone number.'} /></div>
            : groups.map(g => <GroupCard key={g.key} group={g} orgName={orgName} dismissed={!!g.dismissed} onReview={setReviewing} />)}
        </>
      )}

      {reviewing && <MergeModal ids={reviewing} onClose={() => setReviewing(null)} />}
    </div>
  )
}
