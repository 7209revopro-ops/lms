import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Animated, Easing, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { appPathFor, problemOf, type ApiSuccess, type SessionTokens } from '@shared'
import { http } from '@/lib/http'
import { useAuth } from '@/lib/auth'
import { errorText } from '@/lib/errors'
import { Button, Glyph, Screen } from '@/components/ui'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'

/* /s/<code> — a one-tap sign-in link (welcome and reminder messages), opened
   in the app: POST /auth/signin-link/redeem signs the app in and says where
   the link was going; that website path is mapped to the app's screen. */

interface Redeemed { next: string; signedIn: boolean; tokens?: SessionTokens }

export default function SignInLink() {
  const { token } = useLocalSearchParams<{ token: string }>()
  const { t } = useTranslation()
  const { state, signInWithTokens } = useAuth()
  const [problem, setProblem] = useState<string | null>(null)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [next, setNext] = useState<string | null>(null)
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current || state.status === 'booting') return
    ran.current = true
    void (async () => {
      try {
        const res = (await http.post<ApiSuccess<Redeemed>>('/auth/signin-link/redeem', { token })).data.data
        if (res.tokens) await signInWithTokens(res.tokens)
        else if (state.status !== 'signedIn') { setNeedsSignIn(true); return }
        setNext(appPathFor(res.next) ?? '/')
      } catch (err) {
        const p = problemOf(err)
        setProblem(p.kind === 'refused' && p.code === 'SIGNIN_LINK_OTHER_ACCOUNT' ? t('link.otherAccount') : errorText(err))
      }
    })()
  }, [state.status, token, t, signInWithTokens])

  /* Go once the app is signed in, so the destination screen exists. */
  useEffect(() => {
    if (next && state.status === 'signedIn') router.replace(next as never)
  }, [next, state.status])

  if (problem) {
    return (
      <Screen scroll={false}>
        <LinkState tone="failed" icon="alert" title={t('link.failedTitle')} body={problem}>
          <Button variant="ghost" title={t('link.goHome')} onPress={() => router.replace('/')} />
        </LinkState>
      </Screen>
    )
  }
  if (needsSignIn) {
    return (
      <Screen scroll={false}>
        <LinkState tone="signIn" icon="log-in" title={t('link.signInTitle')} body={t('link.signInBody')}>
          <Button title={t('link.signIn')} onPress={() => router.replace('/sign-in')} />
        </LinkState>
      </Screen>
    )
  }
  /* Signed in and on the way: the medal ticks before the next screen opens. */
  if (next) {
    return (
      <Screen scroll={false}>
        <LinkState tone="done" icon="checkmark" title={t('link.done')} body={t('link.taking')} />
      </Screen>
    )
  }
  return (
    <Screen scroll={false}>
      <LinkState tone="working" icon="key" title={t('link.signingIn')} body={t('link.workingBody')} />
    </Screen>
  )
}

/* ─── The state on screen: a medal, a heading, a line, the ways forward ─── */

type Tone = 'working' | 'done' | 'wait' | 'signIn' | 'failed'
const TONES: Record<Tone, { face: string; lip: string }> = {
  working: { face: '#0057B8', lip: '#003D80' },
  done:    { face: '#059669', lip: '#065F46' },
  wait:    { face: '#D97706', lip: '#92400E' },
  signIn:  { face: '#0E7C8C', lip: '#095863' },
  failed:  { face: '#DC2626', lip: '#991B1B' },
}

/** Centred and friendly: the medal pulses while the app works, springs in
    with its tick when done, and gives a little shake when something failed.
    Reduce Motion: it is simply drawn. */
function LinkState({ tone, icon, title, body, children }: {
  tone: Tone; icon: ComponentProps<typeof Glyph>['name']; title: string; body?: string; children?: ReactNode
}) {
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const { face, lip } = TONES[tone]
  const [pop] = useState(() => new Animated.Value(0))
  const [pulse] = useState(() => new Animated.Value(0))
  const [shake] = useState(() => new Animated.Value(0))
  const [enter] = useState(() => new Animated.Value(0))

  /* Each new state springs the medal in and lifts the words up. */
  useEffect(() => {
    if (reduce) { pop.setValue(1); enter.setValue(1); shake.setValue(0); return }
    pop.setValue(0.6)
    enter.setValue(0)
    const a = Animated.parallel([
      Animated.spring(pop, { toValue: 1, speed: 10, bounciness: 14, useNativeDriver: true }),
      Animated.timing(enter, { toValue: 1, duration: 360, delay: 80, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      tone === 'failed'
        ? Animated.sequence([-1, 1, -1, 1, 0].map(to => Animated.timing(shake, { toValue: to, duration: 70, useNativeDriver: true })))
        : Animated.timing(shake, { toValue: 0, duration: 0, useNativeDriver: true }),
    ])
    a.start()
    return () => a.stop()
  }, [tone, icon, pop, enter, shake, reduce])

  /* While working: a slow breath, and the ring swells out from the medal. */
  useEffect(() => {
    if (reduce || tone !== 'working') { pulse.setValue(0); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [tone, pulse, reduce])

  const working = tone === 'working'
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <View accessible={working} accessibilityRole={working ? 'progressbar' : undefined} accessibilityLabel={working ? title : undefined}
        importantForAccessibility={working ? 'yes' : 'no-hide-descendants'}
        style={{ width: 150, height: 150, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
        <Animated.View style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, backgroundColor: `${face}1F`,
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.06] }) }] }} />
        <View style={{ position: 'absolute', width: 114, height: 114, borderRadius: 57, backgroundColor: `${face}2E` }} />
        <Animated.View style={{ width: 82, height: 82, borderRadius: 41, backgroundColor: face, alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 6, borderBottomColor: lip,
          transform: [
            { translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-8, 8] }) },
            { scale: Animated.multiply(pop, pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] })) },
            { rotate: '-8deg' },
          ] }}>
          <Glyph name={icon} size={38} color="#fff" />
        </Animated.View>
        <View style={{ position: 'absolute', right: 18, top: 20, width: 11, height: 11, borderRadius: 6, backgroundColor: '#FCD34D' }} />
        <View style={{ position: 'absolute', left: 20, bottom: 28, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accentFrom }} />
        <View style={{ position: 'absolute', left: 26, top: 30 }}><Glyph name="sparkles" size={14} color={`${face}99`} /></View>
      </View>
      <Animated.View style={{ alignSelf: 'stretch', gap: 12, opacity: enter,
        transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
        <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 29, color: colors.heading, textAlign: 'center' }}>{title}</Text>
        {!!body && <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: colors.textSecondary, textAlign: 'center', paddingHorizontal: 8 }}>{body}</Text>}
        {children && <View style={{ gap: 10, marginTop: 10 }}>{children}</View>}
      </Animated.View>
    </View>
  )
}
