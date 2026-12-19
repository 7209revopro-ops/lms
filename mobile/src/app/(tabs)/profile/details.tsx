import { useState, type ComponentProps } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { passwordStrength, problemOf } from '@shared'
import { cancelEmailChange, changePassword, requestEmailChange, updateProfile } from '@/lib/api/account'
import { useAuth } from '@/lib/auth'
import { errorText } from '@/lib/errors'
import { Button, Card, Field, Glyph, Notice, Screen } from '@/components/ui'
import { useToast } from '@/components/toast'
import { useTheme } from '@/theme'
import { Hero } from '@/components/hero'

/* Your details — the website's Settings → Profile: name, job title and bio;
   the email address (changed through a link sent to the new inbox); and the
   password. Each section saves on its own. */
type Icon = ComponentProps<typeof Glyph>['name']

export default function Details() {
  const { t } = useTranslation()
  const { state, refreshUser } = useAuth()
  const user = state.status === 'signedIn' ? state.user : null
  if (!user) return null
  return (
    <Screen>
      <Hero icon="person" face="#0057B8" lip="#003D80" title={t('account.details')} body={t('account.heroes.details')} />
      <ProfileSection key={user.id} name={user.name} headline={user.headline ?? ''} bio={user.bio ?? ''} onSaved={refreshUser} />
      <EmailSection email={user.email} pending={user.pendingEmail ?? null} onChanged={refreshUser} />
      <PasswordSection />
    </Screen>
  )
}

/** A card's heading: its icon in a solid coloured square, then the title. */
function SectionTitle({ children, icon, tint }: { children: string; icon: Icon; tint: string }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tint,
        borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.18)' }}>
        <Glyph name={icon} size={19} color="#fff" />
      </View>
      <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{children}</Text>
    </View>
  )
}

/* Password strength, 1–4: a bar per point, in a colour that warms to green. */
const STRENGTH = ['#DC2626', '#D97706', '#0E7C8C', '#059669']

/** The server's reason, except "no password" — that one deserves a way out. */
function reason(e: unknown, t: (k: string) => string): string {
  const p = problemOf(e)
  return p.kind === 'refused' && p.code === 'NO_PASSWORD_SET' ? t('account.noPassword') : errorText(e)
}

function ProfileSection({ name: n0, headline: h0, bio: b0, onSaved }: { name: string; headline: string; bio: string; onSaved: () => Promise<void> }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [name, setName] = useState(n0)
  const [headline, setHeadline] = useState(h0)
  const [bio, setBio] = useState(b0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dirty = name.trim() !== n0 || headline.trim() !== h0 || bio.trim() !== b0

  const save = async () => {
    setError(null); setBusy(true)
    try {
      await updateProfile({ name, headline, bio })
      await onSaved()
      toast(t('account.profileSaved'))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card style={{ gap: 14 }}>
      <SectionTitle icon="person" tint="#0057B8">{t('account.editProfile')}</SectionTitle>
      <Field label={t('register.name')} value={name} onChangeText={setName} maxLength={120} autoComplete="name" invalid={name.trim().length < 2} />
      <Field label={t('account.headline')} placeholder={t('account.headlineHint')} value={headline} onChangeText={setHeadline} maxLength={255} />
      <Field label={t('account.bio')} placeholder={t('account.bioHint')} value={bio} onChangeText={setBio} maxLength={2000}
        multiline textAlignVertical="top" style={{ minHeight: 96 }} />
      {error && <Notice>{error}</Notice>}
      <Button title={t('account.save')} loading={busy} disabled={!dirty || name.trim().length < 2} onPress={() => void save()} />
    </Card>
  )
}

function EmailSection({ email, pending, onChanged }: { email: string; pending: string | null; onChanged: () => Promise<void> }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [next, setNext] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const send = async () => {
    setError(null); setBusy(true)
    try {
      await requestEmailChange(next, password)
      await onChanged()
      setOpen(false); setNext(''); setPassword('')
    } catch (e) {
      setError(reason(e, t))
    } finally {
      setBusy(false)
    }
  }
  const cancel = async () => {
    setBusy(true)
    try {
      await cancelEmailChange()
      await onChanged()
      toast(t('account.emailChangeCancelled'), 'info')
    } catch (e) {
      toast(errorText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle icon="mail" tint="#0E7C8C">{t('account.emailTitle')}</SectionTitle>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16,
        backgroundColor: colors.bgMuted, borderBottomWidth: 3, borderBottomColor: colors.border }}>
        <Glyph name="at" size={18} color={colors.textMuted} />
        <Text selectable style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.textPrimary }}>{email}</Text>
        {!pending && <Glyph name="checkmark-circle" size={18} color={colors.successInk} />}
      </View>
      {pending ? (
        <>
          <Notice tone="info">{`${t('account.emailPending')}. ${t('account.emailPendingBody', { email: pending, current: email })}`}</Notice>
          <Button variant="ghost" title={t('account.cancelEmailChange')} loading={busy} onPress={() => void cancel()} />
        </>
      ) : !open ? (
        <Button variant="ghost" title={t('account.changeEmail')} onPress={() => setOpen(true)} />
      ) : (
        <>
          <Field label={t('account.newEmail')} value={next} onChangeText={setNext} autoCapitalize="none" autoComplete="email"
            keyboardType="email-address" textContentType="emailAddress" autoFocus />
          <Field label={t('account.current')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" />
          {error && <Notice>{error}</Notice>}
          <Button title={t('account.sendConfirmation')} loading={busy} disabled={!/^\S+@\S+\.\S+$/.test(next.trim()) || !password} onPress={() => void send()} />
          <Button variant="ghost" title={t('common.back')} onPress={() => { setOpen(false); setError(null) }} />
        </>
      )}
    </Card>
  )
}

function PasswordSection() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setError(null)
    if (next.length < 8) return setError(t('register.errors.passwordLength'))
    if (!/[A-Z]/.test(next)) return setError(t('register.errors.passwordUpper'))
    if (!/[0-9]/.test(next)) return setError(t('register.errors.passwordNumber'))
    setBusy(true)
    try {
      await changePassword(current, next)
      setCurrent(''); setNext('')
      toast(t('account.passwordChanged'))
    } catch (e) {
      setError(reason(e, t))
    } finally {
      setBusy(false)
    }
  }

  const score = passwordStrength(next)
  const strength = (t('register.strength', { returnObjects: true }) as string[])[score]
  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle icon="key" tint="#7C3AED">{t('account.password')}</SectionTitle>
      <Field label={t('account.current')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" textContentType="password" />
      <Field label={t('account.newPassword')} value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" textContentType="newPassword" />
      {!!next && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
            {STRENGTH.map((c, i) => (
              <View key={c} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: i < score ? STRENGTH[score - 1] : colors.bgMuted }} />
            ))}
          </View>
          <Text style={{ minWidth: 52, textAlign: 'right', fontFamily: fonts.bold, fontSize: 12, color: colors.textSecondary }}>{strength}</Text>
        </View>
      )}
      {error && <Notice>{error}</Notice>}
      <Button title={t('account.password')} loading={busy} disabled={!current || !next} onPress={() => void save()} />
    </Card>
  )
}
