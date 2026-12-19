import { useState, type ComponentProps } from 'react'
import { Alert, Linking, Share, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { problemOf } from '@shared'
import { deactivateAccount, disableTwoFactor, enableTwoFactor, startTwoFactorSetup } from '@/lib/api/account'
import { useAuth } from '@/lib/auth'
import { errorText } from '@/lib/errors'
import { copyText } from '@/lib/files'
import { Badge, Body, Button, Card, Field, Glyph, Group, ListRow, Notice, Screen } from '@/components/ui'
import { useToast } from '@/components/toast'
import { useTheme } from '@/theme'
import { Hero } from '@/components/hero'

/* Security — the website's Settings → Privacy & security: two-step
   verification (an authenticator app, TOTP), the signed-in devices, and
   switching the account off. Deleting it stays on the Profile screen, where
   the stores require it to be easy to find. */
type Icon = ComponentProps<typeof Glyph>['name']

export default function Security() {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const { state } = useAuth()
  if (state.status !== 'signedIn') return null
  const on = !!state.user.twoFactorEnabled
  return (
    <Screen>
      <Hero icon={on ? 'shield-checkmark' : 'shield-half'} face="#7C3AED" lip="#5B21B6" title={t('account.security')}
        body={on ? t('account.heroes.securityOn') : t('account.heroes.securityOff')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 12, height: 30, borderRadius: 15,
          backgroundColor: on ? '#D1FAE5' : 'rgba(255,255,255,0.18)' }}>
          <Glyph name={on ? 'lock-closed' : 'lock-open'} size={14} color={on ? '#047857' : '#fff'} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: on ? '#047857' : '#fff' }}>
            {`${t('account.twoFactor')} · ${on ? t('account.twoFactorOn') : t('account.twoFactorOff')}`}
          </Text>
        </View>
      </Hero>
      <TwoFactor enabled={on} />
      <Group>
        <ListRow icon="phone-portrait" tint="#0E7C8C" label={t('account.devices')} onPress={() => router.push('/profile/devices')} />
      </Group>
      <Deactivate />
    </Screen>
  )
}

/** A card's heading: its icon in a solid coloured square, then the title. */
function SectionTitle({ children, icon, tint, danger }: { children: string; icon: Icon; tint: string; danger?: boolean }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tint,
        borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.18)' }}>
        <Glyph name={icon} size={19} color="#fff" />
      </View>
      <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: danger ? colors.danger : colors.heading }}>{children}</Text>
    </View>
  )
}

function noPassword(e: unknown, t: (k: string) => string) {
  const p = problemOf(e)
  return p.kind === 'refused' && p.code === 'NO_PASSWORD_SET' ? t('account.noPassword') : errorText(e)
}

type Step = { kind: 'idle' } | { kind: 'password'; action: 'on' | 'off' } | { kind: 'app'; secret: string; otpauthUrl: string }

function TwoFactor({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  const { refreshUser } = useAuth()
  const toast = useToast()
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reset = () => { setStep({ kind: 'idle' }); setPassword(''); setCode(''); setError(null) }

  const confirmPassword = async () => {
    if (step.kind !== 'password') return
    setError(null); setBusy(true)
    try {
      if (step.action === 'on') {
        const s = await startTwoFactorSetup(password)
        setPassword('')
        setStep({ kind: 'app', ...s })
      } else {
        await disableTwoFactor(password)
        await refreshUser()
        reset()
        toast(t('account.twoFactorDisabled'), 'info')
      }
    } catch (e) {
      setError(noPassword(e, t))
    } finally {
      setBusy(false)
    }
  }

  const verify = async () => {
    setError(null); setBusy(true)
    try {
      await enableTwoFactor(code)
      await refreshUser()
      reset()
      toast(t('account.twoFactorEnabled'))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const openApp = async (url: string) => {
    try { await Linking.openURL(url) } catch { setError(t('account.noAuthenticator')) }
  }

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1 }}><SectionTitle icon="keypad" tint="#7C3AED">{t('account.twoFactor')}</SectionTitle></View>
        <Badge label={enabled ? t('account.twoFactorOn') : t('account.twoFactorOff')} tone={enabled ? 'success' : 'muted'} icon={enabled ? 'shield-checkmark' : 'shield-outline'} />
      </View>
      <Body muted>{t('account.twoFactorIntro')}</Body>

      {step.kind === 'idle' && (
        <Button variant={enabled ? 'ghost' : 'primary'} title={enabled ? t('account.twoFactorTurnOff') : t('account.twoFactorTurnOn')}
          onPress={() => {
            if (!enabled) return setStep({ kind: 'password', action: 'on' })
            Alert.alert(t('account.twoFactorOffConfirm'), undefined, [
              { text: t('common.back'), style: 'cancel' },
              { text: t('account.twoFactorTurnOff'), style: 'destructive', onPress: () => setStep({ kind: 'password', action: 'off' }) },
            ])
          }} />
      )}

      {step.kind === 'password' && (
        <>
          <Field label={t('account.twoFactorPassword')} value={password} onChangeText={setPassword} secureTextEntry autoFocus
            autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void confirmPassword()} />
          {error && <Notice>{error}</Notice>}
          <Button title={step.action === 'on' ? t('common.continue') : t('account.twoFactorTurnOff')} variant={step.action === 'off' ? 'danger' : 'primary'}
            loading={busy} disabled={!password} onPress={() => void confirmPassword()} />
          <Button variant="ghost" title={t('common.back')} onPress={reset} />
        </>
      )}

      {step.kind === 'app' && (
        <>
          <StepLabel n={1} text={t('account.twoFactorStepApp')} />
          <Button title={t('account.openAuthenticator')} onPress={() => void openApp(step.otpauthUrl)} />
          <View style={{ gap: 6, padding: 14, borderRadius: radius.md, backgroundColor: colors.bgMuted, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.borderStrong }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{t('account.setupKey')}</Text>
            <Text selectable style={{ fontFamily: fonts.semibold, fontSize: 16, letterSpacing: 1.5, color: colors.textPrimary }}>
              {step.secret.replace(/(.{4})(?=.)/g, '$1 ')}
            </Text>
          </View>
          <Button variant="ghost" title={t('account.copyKey')} onPress={() => void copyText(step.secret).then(ok => {
            if (ok) toast(t('account.keyCopied'), 'info')
            else void Share.share({ message: step.secret })
          })} />
          <StepLabel n={2} text={t('account.twoFactorStepCode')} />
          <Field label={t('account.code')} value={code} onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" />
          {error && <Notice>{error}</Notice>}
          <Button title={t('account.verifyAndTurnOn')} loading={busy} disabled={code.length !== 6} onPress={() => void verify()} />
          <Button variant="ghost" title={t('common.back')} onPress={reset} />
        </>
      )}
    </Card>
  )
}

function StepLabel({ n, text }: { n: number; text: string }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7C3AED',
        borderBottomWidth: 3, borderBottomColor: '#5B21B6' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#fff' }}>{n}</Text>
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{text}</Text>
    </View>
  )
}

function Deactivate() {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = () => Alert.alert(t('account.deactivate'), t('account.deactivateIntro'), [
    { text: t('common.back'), style: 'cancel' },
    {
      text: t('account.deactivateButton'), style: 'destructive', onPress: async () => {
        setError(null); setBusy(true)
        try {
          await deactivateAccount(password)
          await signOut()
          Alert.alert(t('account.deactivated'))
        } catch (e) {
          setError(noPassword(e, t))
        } finally {
          setBusy(false)
        }
      },
    },
  ])

  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle icon="power" tint="#DC2626" danger>{t('account.deactivate')}</SectionTitle>
      <Body muted>{t('account.deactivateIntro')}</Body>
      {!open ? (
        <Button variant="dangerGhost" title={t('account.deactivate')} onPress={() => setOpen(true)} />
      ) : (
        <>
          <Field label={t('account.twoFactorPassword')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" />
          {error && <Notice>{error}</Notice>}
          <Button variant="danger" title={t('account.deactivateButton')} loading={busy} disabled={!password} onPress={run} />
        </>
      )}
    </Card>
  )
}
