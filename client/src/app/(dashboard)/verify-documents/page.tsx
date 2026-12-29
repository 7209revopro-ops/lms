'use client'

/* Second verification (components/auth/SecondVerification.tsx, 2026-12-30): asks only for what the
   account is missing — the photo, the ID, or both — and saves them with PATCH /auth/me/enrollment-docs.
   The banner and the pop-up stop as soon as the answer says nothing is owed. */

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ShieldCheck, Camera, IdCard, CheckCircle2, Upload, ArrowLeft } from 'lucide-react'
import { api } from '@/lib/axios'
import { describeTransportError } from '@/lib/apiResponse'
import { compressImageIfNeeded } from '@/lib/imageCompression'
import { useCurrentUser, userKeys } from '@/lib/api/user'
import Spinner from '@/components/ui/Spinner'
import { missingWords } from '@/components/auth/SecondVerification'

/* The server's allow-lists (backend/src/middleware/upload.middleware.ts), checked here first. */
const DOC_TYPES   = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const DOC_MAX     = 3 * 1024 * 1024
const PHOTO_MAX   = 600 * 1024
const ID_TYPES    = ['Emirates ID', 'Passport', 'Aadhaar Card', 'Other'] as const
type IdType = typeof ID_TYPES[number]

function typeProblem(f: File, allowed: string[], what: string): string | null {
  if (allowed.includes(f.type)) return null
  if (/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name)) {
    return `${what} is a HEIC photo, which we cannot accept. Please choose a JPEG or PNG (on iPhone: Settings → Camera → Formats → Most Compatible).`
  }
  return `${what} must be a ${allowed.includes('application/pdf') ? 'JPEG, PNG or WebP image, or a PDF' : 'JPEG, PNG or WebP image'}.`
}

function errorText(err: unknown): string {
  const e = err as { response?: { data?: { error?: { message?: string } } } }
  return e?.response?.data?.error?.message ?? describeTransportError(err) ?? 'Something went wrong. Please try again.'
}

async function upload(file: File, kind: 'kyc' | 'document'): Promise<string> {
  const fd = new FormData()
  fd.append('file', file)
  /* Unset the JSON default so axios writes the multipart boundary itself. */
  const res = await api.post(`/uploads/${kind}`, fd, { headers: { 'Content-Type': undefined }, timeout: 45_000 })
  const url = res.data?.data?.url ?? res.data?.url
  if (!url) throw new Error('The upload did not come back. Please try again.')
  return url as string
}

function Picker({ icon, title, hint, accept, file, onPick }: {
  icon: React.ReactNode; title: string; hint: string; accept: string; file: File | null; onPick: (f: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <button
      type="button" onClick={() => input.current?.click()}
      className="flex w-full items-center gap-3 rounded-xl p-4 text-left transition-colors"
      style={{ border: `1.5px dashed ${file ? 'rgba(22,163,74,0.5)' : 'var(--color-border)'}`, background: file ? 'rgba(22,163,74,0.05)' : 'transparent' }}
    >
      <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl" style={{ background: 'rgba(0,87,184,0.08)', color: 'var(--color-primary)' }}>
        {file ? <CheckCircle2 size={18} style={{ color: '#16A34A' }} /> : icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{title}</p>
        <p className="truncate text-xs" style={{ color: 'var(--color-text-muted)' }}>{file ? file.name : hint}</p>
      </div>
      <Upload size={15} style={{ color: 'var(--color-text-muted)' }} />
      <input
        ref={input} type="file" accept={accept} className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = '' }}
      />
    </button>
  )
}

export default function VerifyDocumentsPage() {
  const qc = useQueryClient()
  const { data: user, isLoading } = useCurrentUser()
  const [photo, setPhoto]   = useState<File | null>(null)
  const [idFile, setIdFile] = useState<File | null>(null)
  const [idType, setIdType] = useState<IdType>('Emirates ID')
  const [error, setError]   = useState<string | null>(null)
  const [busy, setBusy]     = useState(false)
  const [done, setDone]     = useState(false)

  if (isLoading || !user) {
    return <div className="flex justify-center py-20"><Spinner size={22} /></div>
  }

  const missing   = user.secondVerification?.missing ?? []
  const needPhoto = missing.includes('photo')
  const needId    = missing.includes('id')

  if (done || !user.secondVerification?.due) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: 'rgba(22,163,74,0.10)', color: '#16A34A' }}>
          <CheckCircle2 size={26} />
        </div>
        <h1 className="text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>Verification complete</h1>
        <p className="mt-1.5 text-sm" style={{ color: 'var(--color-text-secondary)' }}>Thank you — we have your photo and ID. Nothing else is needed.</p>
        <Link href="/" className="mt-5 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-5 text-sm font-semibold text-white" style={{ background: 'var(--color-primary)' }}>
          Back to my dashboard
        </Link>
      </div>
    )
  }

  const pickPhoto = async (f: File) => {
    setError(null)
    const bad = typeProblem(f, PHOTO_TYPES, 'Your photo'); if (bad) return setError(bad)
    setPhoto(await compressImageIfNeeded(f, PHOTO_MAX, 1024))
  }
  const pickId = async (f: File) => {
    setError(null)
    const bad = typeProblem(f, DOC_TYPES, 'Your ID document'); if (bad) return setError(bad)
    const shrunk = await compressImageIfNeeded(f, DOC_MAX)
    if (shrunk.size > DOC_MAX) return setError('Your ID document is larger than 3 MB. Please choose a smaller file.')
    setIdFile(shrunk)
  }

  const ready = (!needPhoto || !!photo) && (!needId || !!idFile)
  const submit = async () => {
    if (!ready || busy) return
    setBusy(true); setError(null)
    try {
      const body: Record<string, string> = {}
      /* The photo doubles as the avatar, so it stays on the public store; the ID goes to the private kyc/ one. */
      if (needPhoto && photo) body['photoUrl'] = await upload(photo, 'document')
      if (needId && idFile) {
        const key = await upload(idFile, 'kyc')
        body['idDocUrl'] = key
        body['idType'] = idType
        if (idType === 'Passport') body['passportUrl'] = key
      }
      await api.patch('/auth/me/enrollment-docs', body)
      await qc.invalidateQueries({ queryKey: userKeys.me })
      setDone(true)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-lg py-4">
      <Link href="/" className="mb-4 inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--color-text-muted)' }}>
        <ArrowLeft size={13} /> Back
      </Link>
      <div className="rounded-2xl bg-[var(--color-bg-surface)] p-6" style={{ border: '1px solid var(--color-border)' }}>
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'rgba(0,87,184,0.10)', color: 'var(--color-primary)' }}>
            <ShieldCheck size={20} />
          </div>
          <div>
            <h1 className="text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>Second verification</h1>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Please upload {missingWords(missing)}. Your classes and lessons stay open meanwhile.</p>
          </div>
        </div>

        <div className="space-y-4">
          {needPhoto && (
            <Picker
              icon={<Camera size={18} />} title="Your photo"
              hint="A clear photo of your face · JPEG, PNG or WebP"
              accept="image/jpeg,image/png,image/webp" file={photo} onPick={pickPhoto}
            />
          )}
          {needId && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                ID type
                <select
                  value={idType} onChange={e => setIdType(e.target.value as IdType)}
                  className="mt-1 block w-full rounded-lg px-3 py-2 text-sm"
                  style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-surface)', color: 'var(--color-text-primary)' }}
                >
                  {ID_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <Picker
                icon={<IdCard size={18} />} title={`Your ${idType === 'Other' ? 'ID document' : idType}`}
                hint="A clear scan or photo · JPEG, PNG, WebP or PDF, up to 3 MB"
                accept="image/jpeg,image/png,image/webp,application/pdf" file={idFile} onPick={pickId}
              />
            </div>
          )}
        </div>

        {error && <p role="alert" className="mt-4 rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(220,38,38,0.08)', color: '#B91C1C' }}>{error}</p>}

        <button
          type="button" onClick={submit} disabled={!ready || busy}
          className="mt-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white transition-opacity disabled:opacity-50"
          style={{ background: 'var(--color-primary)' }}
        >
          {busy ? <><Spinner size={14} /> Uploading…</> : 'Submit for verification'}
        </button>
      </div>
    </motion.div>
  )
}
