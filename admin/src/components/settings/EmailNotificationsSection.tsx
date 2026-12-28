'use client'

import { useState } from 'react'
import {
  useCurrentUser, useUpdateEmailPrefs, effectiveEmailPref,
  type StaffEmailCategory,
} from '@/lib/api/user'
import { KNotice, KSwitch } from '@/components/kit'

/* Which categories a role can actually receive.

   The two admin alerts go to super_admin/admin/sub_admin/support only, so a
   pure instructor never sees them. The "classes you teach" group is shown to
   everyone, because ANY staff member can be set as a class's instructor of
   record — hiding those rows would leave someone unable to silence mail they
   are in fact receiving. */
const ADMIN_ALERT_ROLES = new Set(['super_admin', 'admin', 'sub_admin', 'support'])

/* `roles` narrows a row to the roles that can actually receive it. The evening
   schedule goes to the `instructor` role only (by decision — an admin who is
   the instructor of record on a class does not get it), so offering the switch
   to anyone else would be a control that does nothing. */
const GROUPS: { heading: string; rows: { key: StaffEmailCategory; label: string; hint: string; roles?: string[] }[] }[] = [
  {
    heading: 'Administration',
    rows: [
      { key: 'enrollmentRequest', label: 'New student sign-ups', hint: 'A student registers and is waiting for approval.' },
      { key: 'deviceApproval',    label: 'Device approval requests', hint: 'A student is blocked signing in on a new device.' },
    ],
  },
  {
    heading: 'Classes you teach',
    rows: [
      { key: 'classScheduled',      label: 'Class scheduled',      hint: 'You are assigned as the instructor for a new session.' },
      { key: 'classReminder',       label: 'Class starting soon',  hint: 'A reminder 15 minutes before your session begins.' },
      { key: 'dailySchedule',       label: "Tomorrow's schedule",  hint: 'Every evening at 9 PM, your classes and meetings for the next day.', roles: ['instructor'] },
      { key: 'assignmentSubmitted', label: 'Assignment submitted', hint: 'A student submits or revises an assignment for review.' },
    ],
  },
]

const Row = ({ label, hint, on, disabled, onChange }: { label: string; hint: string; on: boolean; disabled: boolean; onChange: (next: boolean) => void }) => (
  <div className="flex items-start justify-between gap-4 py-2.5">
    <div className="min-w-0"><p className="font-semibold">{label}</p><p className="text-[13px] text-k-mute">{hint}</p></div>
    <KSwitch label={label} checked={on} disabled={disabled} onChange={onChange} />
  </div>
)

export function EmailNotificationsSection() {
  const { data: me, isLoading } = useCurrentUser()
  const update = useUpdateEmailPrefs()
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (isLoading || !me) {
    return <p className="text-k-mute">Loading your preferences</p>
  }

  const masterOn = me.emailPrefs?.masterEnabled !== false
  const visible = GROUPS.filter(g => g.heading !== 'Administration' || ADMIN_ALERT_ROLES.has(me.role))

  const save = async (key: string, patch: Parameters<typeof update.mutateAsync>[0]) => {
    setPending(key); setError(null)
    try { await update.mutateAsync(patch) }
    catch { setError('Could not save that change. Please try again.') }
    finally { setPending(null) }
  }

  return (
    <div>
      {/* Master switch */}
      <Row label="Email notifications" on={masterOn} disabled={pending === 'master'} onChange={next => save('master', { masterEnabled: next })}
        hint={masterOn ? 'Turn this off to stop all notification emails to your address.' : 'All notification emails to your address are currently paused.'} />
      {visible.map(group => (
        <div key={group.heading} className="mt-2 border-t border-k-line pt-3">
          <h3 className="font-bold">{group.heading}</h3>
          {group.rows.filter(row => !row.roles || row.roles.includes(me.role)).map(row => (
            <Row key={row.key} label={row.label} hint={row.hint} on={effectiveEmailPref(me, row.key)} disabled={!masterOn || pending === row.key} onChange={next => save(row.key, { categories: { [row.key]: next } })} />
          ))}
        </div>
      ))}
      {error && <KNotice tone="red">{error}</KNotice>}
    </div>
  )
}
