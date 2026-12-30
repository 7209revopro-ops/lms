'use client'

/* Second verification (components/auth/SecondVerification.tsx, 2026-12-30): asks only for what the
   account is missing — the photo, the ID, or both — and saves them with PATCH /auth/me/enrollment-docs.
   The banner and the pop-up stop as soon as the answer says nothing is owed. */

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ShieldCheck, Camera, IdCard, CheckCircle2, Upload, ArrowLeft, Lock } from 'lucide-react'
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

/* One thing to add: a tile on its lip (globals.css .sv-pick) that turns green once a file is chosen. */
function Picker({ step, icon, title, hint, accept, file, onPick }: {
  step: number; icon: React.ReactNode; title: string; hint: string; accept: string; file: File | null; onPick: (f: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <button type="button" onClick={() => input.current?.click()} className="sv-pick" data-done={file ? 'true' : undefined}>
      <span className="sv-pick-tile">{file ? <CheckCircle2 size={22} /> : icon}</span>
      <span className="min-w-0 flex-1">
        <span className="sv-pick-step block">{file ? 'Added' : `Step ${step}`}</span>
        <span className="sv-pick-title block truncate">{title}</span>
        <span className="mt-0.5 block truncate text-[12.5px] font-medium" style={{ color: 'var(--color-text-muted)' }}>{file ? file.name : hint}</span>
      </span>
      <span className="sv-pick-go">{file ? 'Change' : <><Upload size={14} /> Add</>}</span>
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
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-md py-8">
        <div className="sv-sheet text-center">
          <div className="mx-auto mb-4 flex h-[72px] w-[72px] items-center justify-center rounded-[24px]" style={{ background: '#DCFCE7', color: '#15803D', boxShadow: '0 4px 0 #B7E9C8' }}>
            <CheckCircle2 size={34} />
          </div>
          <h1 className="sv-h1">Verification complete</h1>
          <p className="mx-auto mt-2 max-w-xs text-sm font-medium" style={{ color: 'var(--color-text-secondary)' }}>Thank you — we have your photo and ID. Nothing else is needed.</p>
          <Link href="/" className="btn-lip mt-6 w-full" style={{ minHeight: 52, borderRadius: 18, fontSize: 15 }}>
            Back to Home
          </Link>
        </div>
      </motion.div>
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

  const total = (needPhoto ? 1 : 0) + (needId ? 1 : 0)
  const added = (needPhoto && photo ? 1 : 0) + (needId && idFile ? 1 : 0)

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-lg pb-6 pt-1">
      <Link href="/" className="sv-back"><ArrowLeft size={15} /> Back</Link>

      <div className="sv-sheet">
        <div className="flex items-center gap-3.5">
          <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-[18px]" style={{ background: '#FFF4D6', color: '#B45309', boxShadow: '0 4px 0 #F3DFA6' }}>
            <ShieldCheck size={26} />
          </span>
          <div className="min-w-0">
            <h1 className="sv-h1">Second verification</h1>
            <p className="mt-0.5 text-[13.5px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>Upload {missingWords(missing)}. Your classes stay open meanwhile.</p>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-3" aria-label={`${added} of ${total} added`}>
          <div className="sv-bar"><span style={{ width: `${total ? (added / total) * 100 : 0}%` }} /></div>
          <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>{added}/{total}</span>
        </div>

        <div className="mt-5 space-y-3.5">
          {needPhoto && (
            <Picker
              step={1} icon={<Camera size={22} />} title="Your photo"
              hint="A clear photo of your face"
              accept="image/jpeg,image/png,image/webp" file={photo} onPick={pickPhoto}
            />
          )}
          {needId && (
            <>
              <div>
                <p className="mb-2 text-[13px] font-bold" style={{ color: 'var(--color-text-secondary)' }}>Which ID are you uploading?</p>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="ID type">
                  {ID_TYPES.map(t => (
                    <button key={t} type="button" role="radio" aria-checked={idType === t} onClick={() => setIdType(t)} className="sv-chip">
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <Picker
                step={needPhoto ? 2 : 1} icon={<IdCard size={22} />} title={`Your ${idType === 'Other' ? 'ID document' : idType}`}
                hint="Photo or PDF, up to 3 MB"
                accept="image/jpeg,image/png,image/webp,application/pdf" file={idFile} onPick={pickId}
              />
            </>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-2xl px-4 py-3 text-[13px] font-semibold" style={{ background: '#FEF2F2', color: '#B91C1C', border: '2px solid #FECACA' }}>{error}</p>
        )}

        <button
          type="button" onClick={submit} disabled={!ready || busy}
          className="btn-lip mt-5 w-full" style={{ minHeight: 54, borderRadius: 18, fontSize: 15.5 }}
        >
          {busy ? <><Spinner size={14} /> Uploading…</> : 'Submit for verification'}
        </button>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[12px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
          <Lock size={12} /> Your ID is stored privately and seen only by our team.
        </p>
      </div>
    </motion.div>
  )
}
