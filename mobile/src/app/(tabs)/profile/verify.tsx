import { useState } from 'react'
import { ScrollView } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ID_TYPES, type IdType } from '@shared'
import { useAuth } from '@/lib/auth'
import { http } from '@/lib/http'
import { forgetUpload, uploadAccountDoc, type PreparedFile } from '@/lib/register'
import { errorText } from '@/lib/errors'
import { Body, Button, Notice, Screen } from '@/components/ui'
import { FileField, Select } from '@/components/form'
import { useToast } from '@/components/toast'
import { useMissingWords } from '@/components/secondVerification'

/* ─────────────────────────────────────────────────────────────
   Second verification (components/secondVerification.tsx, 2026-12-30): asks only for what the
   account is missing — the photo, the ID, or both — and saves them with
   PATCH /auth/me/enrollment-docs. The pop-up stops once the answer says nothing is owed.
───────────────────────────────────────────────────────────── */
export default function VerifyDocuments() {
  const { t } = useTranslation()
  const toast = useToast()
  const words = useMissingWords()
  const { state, refreshUser } = useAuth()
  const user = state.status === 'signedIn' ? state.user : null
  const [photo, setPhoto] = useState<PreparedFile | null>(null)
  const [idDoc, setIdDoc] = useState<PreparedFile | null>(null)
  const [idType, setIdType] = useState<IdType>('Emirates ID')
  const [busy, setBusy] = useState(false)
  const [banner, setBanner] = useState<string | null>(null)
  if (!user) return null

  const missing = user.secondVerification?.missing ?? []
  const needPhoto = missing.includes('photo')
  const needId = missing.includes('id')
  const idMeta = ID_TYPES.find(x => x.value === idType)!
  const swap = (old: PreparedFile | null, set: (f: PreparedFile | null) => void) => (f: PreparedFile | null) => {
    if (old) forgetUpload(old.uri)
    set(f)
  }

  if (!user.secondVerification?.due) {
    return (
      <Screen>
        <Notice tone="info">{t('secondVerification.done')}</Notice>
        <Button title={t('common.back')} onPress={() => router.back()} />
      </Screen>
    )
  }

  const ready = (!needPhoto || !!photo) && (!needId || !!idDoc)
  const submit = async () => {
    if (!ready || busy) return
    setBusy(true); setBanner(null)
    try {
      const body: Record<string, string> = {}
      if (needPhoto && photo) body.photoUrl = await uploadAccountDoc(photo, 'photo', t('register.photo'))
      if (needId && idDoc) {
        const key = await uploadAccountDoc(idDoc, 'kyc', idMeta.doc)
        body.idDocUrl = key
        body.idType = idType
        if (idType === 'Passport') body.passportUrl = key
      }
      await http.patch('/auth/me/enrollment-docs', body, { timeout: 45_000 })
      await refreshUser()
      toast(t('secondVerification.done'))
      router.back()
    } catch (x) {
      setBanner(x instanceof Error && !(x as { isAxiosError?: boolean }).isAxiosError ? x.message : errorText(x))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen scroll={false}>
      <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Body muted>{t('secondVerification.body', { what: words(missing) })}</Body>
        {banner && <Notice>{banner}</Notice>}
        {needPhoto && (
          <FileField label={t('register.photo')} hint={t('register.photoHint')} kind="avatar" value={photo} onChange={swap(photo, setPhoto)} />
        )}
        {needId && <>
          <Select label={t('secondVerification.idType')} value={idType}
            options={ID_TYPES.map(x => ({ value: x.value, label: x.label }))} onChange={v => setIdType(v as IdType)} />
          <FileField label={idMeta.doc} kind="doc" value={idDoc} onChange={swap(idDoc, setIdDoc)} />
        </>}
        <Button title={t('secondVerification.submit')} onPress={submit} loading={busy} disabled={!ready} />
      </ScrollView>
    </Screen>
  )
}
