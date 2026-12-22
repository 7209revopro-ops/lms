import { useState } from 'react'
import { Image, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/lib/auth'
import { handleSignInError } from '@/lib/authErrors'
import { Button, Field, Notice, Reveal, Screen } from '@/components/ui'
import { Hero } from '@/components/hero'
import { CodeBoxes } from '@/components/codeBoxes'

/* Passwordless sign-in: many students joined through sales and never set a
   password — the email code is their way in. */
export default function CodeSignIn() {
  const { t } = useTranslation()
  const { requestCode, verifyCode } = useAuth()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const send = async () => {
    if (!email.trim()) return setError(t('auth.emailRequired'))
    setError(null); setBusy(true)
    try { await requestCode(email); setSent(true) }
    catch (err) { setError(handleSignInError(err, t)) }
    finally { setBusy(false) }
  }
  const verify = async () => {
    if (!/^\d{6}$/.test(code.trim())) return setError(t('auth.codeRequired'))
    setError(null); setBusy(true)
    try { await verifyCode(email, code) }
    catch (err) { setError(handleSignInError(err, t)) }
    finally { setBusy(false) }
  }

  return (
    <Screen>
      <View style={{ alignItems: 'flex-start', marginTop: 24 }}>
        <Image source={require('../../../assets/icon.png')} style={{ width: 56, height: 56, borderRadius: 14 }} accessibilityIgnoresInvertColors />
      </View>
      <Hero icon={sent ? 'mail-open' : 'mail'} face="#0057B8" lip="#003D80" title={t('auth.codeTitle')} body={t('auth.codeSubtitle')} />
      <Field label={t('auth.email')} value={email} onChangeText={v => { setEmail(v); setSent(false) }}
        autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress"
        editable={!busy} />
      {sent && (
        <Reveal style={{ gap: 16 }}>
          <Notice tone="info">{t('auth.codeSent', { email: email.trim() })}</Notice>
          {/* Digits only, so a pasted "123 456" still works. */}
          <CodeBoxes label={t('auth.code')} value={code} onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
            returnKeyType="go" onSubmitEditing={() => void verify()} />
        </Reveal>
      )}
      {error && <Notice>{error}</Notice>}
      {sent
        ? <Button title={t('auth.verify')} onPress={() => void verify()} loading={busy} />
        : <Button title={t('auth.sendCode')} onPress={() => void send()} loading={busy} />}
      {sent && <Button variant="ghost" title={t('auth.resendCode')} onPress={() => void send()} disabled={busy} />}
      <Button variant="ghost" title={t('auth.usePassword')} onPress={() => router.back()} />
    </Screen>
  )
}
