import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { problemOf } from '@shared'
import { useAuth } from '@/lib/auth'
import { handleSignInError } from '@/lib/authErrors'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { Button, Field, Glyph, Notice, Reveal, Screen, Segmented, type FieldRef } from '@/components/ui'
import { Chunky } from '@/components/game'
import { CodeBoxes } from '@/components/codeBoxes'
import { WelcomeHero } from '@/components/welcomeHero'
import { useTheme } from '@/theme'

type Mode = 'code' | 'password'

/* Sign in — by a code emailed each time, first (the website since 2026-10-22:
   new students have no password at all), or by a password for those who set
   one. A password attempt on an account without one moves to the code. */
export default function SignIn() {
  const { t } = useTranslation()
  const { colors, fonts, space } = useTheme()
  const reduce = useReduceMotion()
  const { signInWithPassword, requestCode, verifyCode } = useAuth()
  const [mode, setMode] = useState<Mode>('code')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const passwordRef = useRef<FieldRef>(null)
  const sent = !!sentTo && sentTo === email.trim().toLowerCase()

  const run = async (fn: () => Promise<void>) => {
    setError(null); setBusy(true)
    try { await fn() } catch (err) { setError(handleSignInError(err, t)) } finally { setBusy(false) }
  }

  const sendCode = () => {
    if (!email.trim()) return setError(t('auth.emailRequired'))
    void run(async () => {
      await requestCode(email)
      setSentTo(email.trim().toLowerCase())
      setCode('')
      setInfo(null)
    })
  }

  const verify = (value = code) => {
    if (!/^\d{6}$/.test(value.trim())) return setError(t('auth.codeRequired'))
    void run(async () => {
      try {
        await verifyCode(email, value)
      } catch (err) {
        /* A refused new device spends the code: back to "Email me a code",
           so coming back after approval is one tap, not a stale code. */
        const p = problemOf(err)
        if (p.kind === 'refused' && p.code === 'DEVICE_PENDING') { setSentTo(null); setCode('') }
        throw err
      }
    })
  }

  /* The sixth digit signs in on its own — typed, pasted or autofilled. */
  const onCode = (v: string) => {
    const digits = v.replace(/\D/g, '').slice(0, 6)
    setCode(digits); setError(null)
    if (digits.length === 6 && code.length !== 6 && !busy) verify(digits)
  }

  const withPassword = async () => {
    if (!email.trim()) return setError(t('auth.emailRequired'))
    if (!password) return setError(t('auth.passwordRequired'))
    setError(null); setBusy(true)
    try {
      const r = await signInWithPassword(email, password)
      if (r?.twoFactor) router.push({ pathname: '/(auth)/two-factor', params: { challenge: r.twoFactor } })
    } catch (err) {
      const p = problemOf(err)
      if (p.kind === 'refused' && p.code === 'NO_PASSWORD_SET') {
        /* No password on this account: the code is the way in. */
        setMode('code'); setPassword(''); setInfo(t('auth.noPasswordUseCode'))
      } else {
        setError(handleSignInError(err, t))
      }
    } finally {
      setBusy(false)
    }
  }

  /* A refusal shakes the form, like a wrong answer in a game. */
  const [shake] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!error) return
    haptic.warning()
    if (reduce) return
    const to = (x: number) => Animated.timing(shake, { toValue: x, duration: 55, easing: Easing.linear, useNativeDriver: true })
    const a = Animated.sequence([to(9), to(-9), to(6), to(-6), to(3), to(0)])
    a.start()
    return () => a.stop()
  }, [error, shake, reduce])

  const emailOk = /^\S+@\S+\.\S+$/.test(email.trim())

  const switchMode = (m: Mode) => { setMode(m); setError(null); setInfo(null) }

  return (
    <Screen>
      <WelcomeHero title={t('auth.welcome')} tag={t('auth.heroTag')} perks={[
        { icon: 'videocam', label: t('auth.perkLive') },
        { icon: 'play-circle', label: t('auth.perkReels') },
        { icon: 'flame', label: t('auth.perkStreak') },
      ]} />

      <Reveal index={3}>
        <Segmented<Mode> value={mode} onChange={switchMode} options={[
          { value: 'code', label: t('auth.tabCode') },
          { value: 'password', label: t('auth.tabPassword') },
        ]} />
      </Reveal>

      <Reveal index={5}>
        <Animated.View style={{ gap: space.lg, transform: [{ translateX: shake }] }}>
          <Field label={t('auth.email')} value={email} onChangeText={v => { setEmail(v); setError(null) }}
            autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress"
            editable={!busy} returnKeyType={mode === 'code' ? 'send' : 'next'} invalid={!!error && !email.trim()}
            onSubmitEditing={() => (mode === 'code' ? (sent ? undefined : sendCode()) : passwordRef.current?.focus())} />

          {/* Keyed by the tab, so each way in slides across from its own side. */}
          <SlideIn key={mode} from={mode === 'code' ? -1 : 1} style={{ gap: space.lg }}>
            {mode === 'code' ? (
              <>
                {sent && (
                  <Reveal key={sentTo} style={{ gap: 16 }}>
                    <Notice tone="info">{t('auth.codeSent', { email: email.trim() })}</Notice>
                    <CodeBoxes label={t('auth.code')} value={code} onChangeText={onCode} autoFocus
                      keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
                      returnKeyType="go" onSubmitEditing={() => verify()} invalid={!!error} editable={!busy} />
                  </Reveal>
                )}
                {info && <Notice tone="info">{info}</Notice>}
                {error && <Notice>{error}</Notice>}
                {sent
                  ? <>
                      <Button title={t('auth.verify')} icon="log-in" onPress={() => verify()} loading={busy} disabled={code.length !== 6} />
                      <Button variant="ghost" title={t('register.resendCode')} onPress={sendCode} disabled={busy} />
                    </>
                  : <Beat on={emailOk && !busy}><Button title={t('auth.sendCode')} icon="mail" onPress={sendCode} loading={busy} /></Beat>}
              </>
            ) : (
              <>
                <Field ref={passwordRef} label={t('auth.password')} value={password} onChangeText={v => { setPassword(v); setError(null) }}
                  secureTextEntry autoComplete="current-password" textContentType="password"
                  returnKeyType="go" onSubmitEditing={() => void withPassword()} />
                <Pressable onPress={() => router.push({ pathname: '/(auth)/forgot', params: { email: email.trim() } })}
                  accessibilityRole="link" hitSlop={8} style={{ alignSelf: 'flex-end', marginTop: -6, marginBottom: 2 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.primary }}>{t('forgot.link')}</Text>
                </Pressable>
                {error && <Notice>{error}</Notice>}
                <Beat on={emailOk && !!password && !busy}><Button title={t('auth.signIn')} icon="log-in" onPress={() => void withPassword()} loading={busy} /></Beat>
              </>
            )}
          </SlideIn>
        </Animated.View>
      </Reveal>

      <View style={{ flex: 1, minHeight: 8 }} />
      <Reveal index={7}><NewHere /></Reveal>
    </Screen>
  )
}

/** What is under a tab arriving: slides in from that tab's side and fades up. */
function SlideIn({ children, from, style }: { children: ReactNode; from: -1 | 1; style?: object }) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) { v.setValue(1); return }
    const a = Animated.spring(v, { toValue: 1, speed: 16, bounciness: 7, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [v, reduce])
  return (
    <Animated.View style={[style, { opacity: v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
      transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [28 * from, 0] }) }] }]}>
      {children}
    </Animated.View>
  )
}

/** The main button breathing once the form is ready for it: "press me". */
function Beat({ children, on }: { children: ReactNode; on: boolean }) {
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!on || reduce) { v.setValue(0); return }
    const a = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 620, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 620, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [on, v, reduce])
  return <Animated.View style={{ transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }) }] }}>{children}</Animated.View>
}

/** The way in for someone without an account yet. */
function NewHere() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  /* Every few seconds the badge wiggles and the arrow nudges forward. */
  const [nudge] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduce) return
    const a = Animated.loop(Animated.sequence([
      Animated.delay(2600),
      Animated.timing(nudge, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(nudge, { toValue: 0, speed: 12, bounciness: 18, useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [nudge, reduce])
  return (
    <Chunky face={colors.bgSurface} lip={colors.border} radius={22} onPress={() => router.push('/(auth)/register')}
      accessibilityLabel={t('register.cta')} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 2, borderColor: colors.border }}>
      <Animated.View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#E6F7EC', alignItems: 'center', justifyContent: 'center',
        transform: [{ rotate: nudge.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-14deg'] }) }, { scale: nudge.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }}>
        <Glyph name="person-add" size={22} color="#1E9E4A" />
      </Animated.View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: colors.heading }}>{t('auth.newHere')}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>{t('auth.newHereBody')}</Text>
      </View>
      <Animated.View style={{ transform: [{ translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [0, 7] }) }] }}>
        <Glyph name="chevron-forward" size={20} color={colors.textMuted} />
      </Animated.View>
    </Chunky>
  )
}
