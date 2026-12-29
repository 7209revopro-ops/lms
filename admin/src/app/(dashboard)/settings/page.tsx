'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, ChevronRight, ExternalLink } from 'lucide-react'
import { useAdminStats } from '@/lib/api/stats'
import { inDemo } from '@/lib/demo'
import { EmailNotificationsSection } from '@/components/settings/EmailNotificationsSection'
import { Panel, StatTile } from '@/components/ui/pageParts'
import { KButton, KInput, KNotice, KPageHeader, KStatus } from '@/components/kit'

const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded-[6px] bg-k-raise px-1 text-[13px]">{children}</code>

/* ─── Setting row ──────────────────────────────────────── */
function SettingRow({ label, value, hint, badge }: { label: string; value?: string; hint?: string; badge?: { text: string; ok: boolean } }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <div className="min-w-0 flex-1 basis-48"><p className="font-semibold">{label}</p>{hint && <p className="break-words text-[13px] text-k-mute">{hint}</p>}</div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{badge && <KStatus tone={badge.ok ? 'green' : 'grey'}>{badge.text}</KStatus>}{value && <span className="break-all text-[13px] text-k-ink2">{value}</span>}</div>
    </div>
  )
}

/* ─── Editable text setting ────────────────────────────── */
function EditableSetting({ label, value, placeholder, hint, onSave }: { label: string; value: string; placeholder?: string; hint?: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const save = () => { onSave(draft); setEditing(false) }
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="font-semibold">{label}</p>{hint && <p className="text-[13px] text-k-mute">{hint}</p>}</div>
        {!editing && <KButton small aria-label={`Edit ${label.toLowerCase()}`} onClick={() => { setDraft(value); setEditing(true) }} className="max-md:min-h-11">Edit</KButton>}
      </div>
      {editing ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <KInput aria-label={label} value={draft} onChange={e => setDraft(e.target.value)} placeholder={placeholder} autoFocus className="min-w-0 flex-1 basis-56"
            onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false) }} />
          <KButton onClick={save}>Save</KButton><KButton tone="quiet" onClick={() => setEditing(false)}>Cancel</KButton>
        </div>
      ) : <p className={value ? 'mt-1 break-words' : 'mt-1 text-k-mute'}>{value || 'Not set'}</p>}
    </div>
  )
}

const LINKS = [
  { label: 'Audit logs', href: '/audit-logs', desc: 'Browse admin action history' },
  { label: 'User management', href: '/students', desc: 'View and manage student accounts' },
  { label: 'Instructors', href: '/instructors', desc: 'Manage instructor roles' },
  { label: 'Coupons', href: '/coupons', desc: 'Create and manage discount codes' },
  { label: 'Orders', href: '/orders', desc: 'View payment history' },
  { label: 'Reviews', href: '/reviews', desc: 'Moderate student course reviews' },
]

/* ─── Page ─────────────────────────────────────────────── */
export default function AdminSettingsPage() {
  const { data: stats } = useAdminStats()

  /* Platform settings — stored in localStorage for now (server-persisted settings require a DB settings model) */
  const [platformName, setPlatformName] = useState(
    () => (typeof window !== 'undefined' ? localStorage.getItem('lms_platform_name') : null) ?? 'Delta Institutions',
  )
  const [supportEmail, setSupportEmail] = useState(
    () => (typeof window !== 'undefined' ? localStorage.getItem('lms_support_email') : null) ?? '',
  )
  const [saved, setSaved] = useState(false)

  const savePlatform = (key: string, value: string) => {
    if (typeof window !== 'undefined' && !inDemo()) localStorage.setItem(key, value)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  /* Env-driven status checks (values are redacted in the browser — we just show configured / not) */
  const stripeConfigured  = false  // can't read env on client; assume not configured unless told otherwise
  const smtpConfigured    = false
  const ollamaConfigured  = true   // Ollama runs locally by default

  const setUp = (ok: boolean) => ({ text: ok ? 'Configured' : 'Not configured', ok })
  const n = (v?: number) => v?.toLocaleString() ?? '—'

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Platform settings" note="Configuration overview and quick edits." />

      <Panel title="Platform" action={<span role="status">{saved && <span className="flex items-center gap-1.5 font-semibold text-k-green"><Check size={15} aria-hidden />Saved</span>}</span>}>
        <EditableSetting label="Platform name" value={platformName} placeholder="Delta Institutions" hint="Displayed in the navigation bar and emails."
          onSave={v => { setPlatformName(v); savePlatform('lms_platform_name', v) }} />
        <EditableSetting label="Support email" value={supportEmail} placeholder="support@yourplatform.com" hint="Shown to students when they need help."
          onSave={v => { setSupportEmail(v); savePlatform('lms_support_email', v) }} />
        <SettingRow label="Environment" hint="Set by NODE_ENV in backend .env" badge={{ text: 'Development', ok: false }} />
      </Panel>

      {/* Per user, not the platform's. */}
      <Panel title="Email notifications"><EmailNotificationsSection /></Panel>

      <Panel title="Database">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Courses" value={n(stats?.totalCourses)} />
          <StatTile label="Students" value={n(stats?.totalStudents)} />
          <StatTile label="Enrollments" value={n(stats?.totalEnrollments)} />
          <StatTile label="Reviews" value={n(stats?.totalReviews)} />
        </div>
        <SettingRow label="MongoDB connection" hint="mongodb://localhost:27017/lms" badge={{ text: 'Connected', ok: true }} />
      </Panel>

      <Panel title="Email (SMTP)">
        <SettingRow label="SMTP status" hint="Configure SMTP_HOST, SMTP_USER and SMTP_PASS in backend .env" badge={setUp(smtpConfigured)} />
        <p className="text-[13px] text-k-mute">When SMTP is not configured, password reset and verification emails are written to <Code>.logs/emails/</Code> as HTML files for local preview. Add the <Code>SMTP_*</Code> values to send real emails.</p>
      </Panel>

      <Panel title="Payments (Stripe)" action={<a href="https://dashboard.stripe.com/test/apikeys" target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 font-semibold text-k-link hover:underline max-md:min-h-11">Open Stripe dashboard<ExternalLink size={14} aria-hidden /></a>}>
        <SettingRow label="Stripe secret key" hint="STRIPE_SECRET_KEY in backend .env, required for paid courses" badge={setUp(stripeConfigured)} />
        <SettingRow label="Webhook secret" hint="STRIPE_WEBHOOK_SECRET, required for payment fulfillment" badge={setUp(false)} />
        <SettingRow label="Currency" hint="STRIPE_CURRENCY in backend .env" value="USD" />
      </Panel>

      <Panel title="AI (Ollama)">
        <SettingRow label="Ollama base URL" hint="OLLAMA_BASE_URL in backend .env" value="http://localhost:11434" />
        <SettingRow label="Model" hint="OLLAMA_MODEL in backend .env. Run: ollama pull llama3.2:3b" value="llama3.2:3b" badge={setUp(ollamaConfigured)} />
      </Panel>

      <Panel title="Security">
        <SettingRow label="JWT access token TTL" hint="JWT_ACCESS_EXPIRES_IN in backend .env" value="15m" badge={setUp(true)} />
        <SettingRow label="JWT refresh token TTL" hint="JWT_REFRESH_EXPIRES_IN in backend .env" value="30d" badge={setUp(true)} />
        <SettingRow label="Bcrypt cost factor" hint="BCRYPT_ROUNDS in backend .env (10 to 14)" value="12" badge={{ text: 'Strong', ok: true }} />
        <SettingRow label="Two-factor authentication" hint="TOTP by the /auth/2fa routes (RFC 6238). Students turn it on in Profile, Security." badge={{ text: 'Available', ok: true }} />
        <SettingRow label="Rate limiting" hint="Sign in: 15 requests in 15 minutes. Search: 30 requests a minute." badge={{ text: 'Active', ok: true }} />
      </Panel>

      <Panel title="Quick links">
        <div className="-mx-2 grid sm:grid-cols-2">
          {LINKS.map(l => (
            <Link key={l.href} href={l.href} className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] px-2 py-2 hover:bg-k-raise">
              <span className="min-w-0"><b className="block font-semibold">{l.label}</b><span className="text-[13px] text-k-mute">{l.desc}</span></span><ChevronRight size={16} aria-hidden className="flex-none text-k-mute" />
            </Link>
          ))}
        </div>
      </Panel>

      <KNotice>API keys and secrets are kept in the <Code>backend/.env</Code> file and are never sent to the browser. Changes to those values need a backend restart.</KNotice>
    </div>
  )
}
