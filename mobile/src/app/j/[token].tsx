import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Animated, Easing, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { problemOf, type ApiSuccess, type SessionTokens } from '@shared'
import { http } from '@/lib/http'
import { useAuth } from '@/lib/auth'
import { joinMeet } from '@/lib/join'
import { errorText } from '@/lib/errors'
import { Button, Glyph, Screen } from '@/components/ui'
import { useReduceMotion } from '@/lib/motion'
import { useTheme } from '@/theme'

/* ─────────────────────────────────────────────────────────────
   /j/<code> — the Join button in a booked student's class reminders (email,
   WhatsApp, push), opened in the app (plan.md §13.4 B4). The website's
   /j page, step for step:
     1. POST /auth/join-link/redeem — signs the app in if it is not (no
        password), and answers which class the code is for;
     2. a Meet class: POST /live-classes/:id/join (records attendance) and
        straight into Meet; an in-app class: its class screen;
     3. too early: a countdown, then it opens by itself.
   Every step ends in a screen with a way forward — never an endless spinner.
───────────────────────────────────────────────────────────── */

type View_ =
  | { kind: 'working'; label: string }
  | { kind: 'wait'; until: number; classId: string }
  | { kind: 'error'; title: string; message: string; classId?: string }
  | { kind: 'signIn' }

interface Redeemed { liveClassId: string; inApp?: boolean; signedIn: boolean; tokens?: SessionTokens }

const TRANSIENT = new Set([408, 429, 500, 502, 503, 504])
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export default function JoinLink() {
  const { token } = useLocalSearchParams<{ token: string }>()
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const { state, signInWithTokens } = useAuth()
  const [view, setView] = useState<View_>({ kind: 'working', label: t('link.signingIn') })
  const [now, setNow] = useState(() => Date.now())
  const ran = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /* The class the code is for — opened once the app is signed in, so the
     class screen (signed-in only) exists by the time we go there. */
  const [target, setTarget] = useState<{ classId: string; inApp: boolean } | null>(null)
  const opened = useRef(false)

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  useEffect(() => {
    if (view.kind !== 'wait') return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [view.kind])

  useEffect(() => {
    if (!target || state.status !== 'signedIn' || opened.current) return
    opened.current = true
    const join = async (classId: string): Promise<void> => {
      setView({ kind: 'working', label: t('link.opening') })
      const r = await joinMeet(classId)
      if (r.ok) { router.replace({ pathname: '/class/[id]', params: { id: classId } }); return }
      if (r.retryAfter) {
        setView({ kind: 'wait', until: Date.now() + r.retryAfter * 1000, classId })
        timer.current = setTimeout(() => { void join(classId) }, r.retryAfter * 1000 + 500)
        return
      }
      setView({ kind: 'error', title: t('link.failedTitle'), message: r.message, classId })
    }
    if (target.inApp) router.replace({ pathname: '/class/[id]', params: { id: target.classId } })
    else void join(target.classId)
  }, [target, state.status, t])

  useEffect(() => {
    if (ran.current || state.status === 'booting') return
    ran.current = true

    void (async () => {
      /* The redeem is safe to repeat: retried on a dropped connection or a
         gateway hiccup, never on a refusal with a reason. */
      let res: Redeemed | null = null
      for (let attempt = 0; ; attempt++) {
        try {
          res = (await http.post<ApiSuccess<Redeemed>>('/auth/join-link/redeem', { token })).data.data
          break
        } catch (err) {
          const p = problemOf(err)
          const transient = p.kind !== 'refused' || TRANSIENT.has(p.status)
          if (transient && attempt < 2) { await sleep(attempt ? 3500 : 1500); continue }
          if (p.kind === 'refused' && p.code === 'JOIN_LINK_OTHER_ACCOUNT') {
            setView({ kind: 'error', title: t('link.failedTitle'), message: t('link.otherAccount') })
          } else {
            setView({ kind: 'error', title: t('link.failedTitle'), message: errorText(err) })
          }
          return
        }
      }

      if (res.tokens) {
        try { await signInWithTokens(res.tokens) } catch (err) {
          setView({ kind: 'error', title: t('link.failedTitle'), message: errorText(err) })
          return
        }
      } else if (state.status !== 'signedIn') {
        /* The code was good but could not sign this phone in (used up, or
           the phone is a device waiting for approval). */
        setView({ kind: 'signIn' })
        return
      }

      setView({ kind: 'working', label: t('link.opening') })
      setTarget({ classId: res.liveClassId, inApp: !!res.inApp })
    })()
  }, [state.status, token, t, signInWithTokens])

  if (view.kind === 'working') {
    const opening = view.label === t('link.opening')
    return (
      <Screen scroll={false}>
        <LinkState tone="working" icon={opening ? 'videocam' : 'key'} title={view.label} body={t('link.workingBody')} />
      </Screen>
    )
  }
  if (view.kind === 'wait') {
    const secs = Math.max(0, Math.ceil((view.until - now) / 1000))
    const wait = secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`
    return (
      <Screen scroll={false}>
        <LinkState tone="wait" icon="alarm" title={t('link.waitTitle')} body={t('link.waitBody', { wait })}>
          {/* The countdown on a white card standing on its lip. */}
          <View style={{ alignSelf: 'center', paddingBottom: 5, marginVertical: 4 }}>
            <View style={{ position: 'absolute', left: 0, right: 0, top: 5, bottom: 0, borderRadius: 22, backgroundColor: colors.border }} />
            <View style={{ minWidth: 180, alignItems: 'center', paddingHorizontal: 26, paddingVertical: 12, borderRadius: 22,
              backgroundColor: colors.bgSurface, borderWidth: 2, borderColor: colors.border }}>
              <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.display, fontSize: 42, lineHeight: 50, color: colors.warningInk }}>{wait}</Text>
            </View>
          </View>
          <Button variant="ghost" title={t('link.openClass')} onPress={() => router.replace({ pathname: '/class/[id]', params: { id: view.classId } })} />
        </LinkState>
      </Screen>
    )
  }
  if (view.kind === 'signIn') {
    return (
      <Screen scroll={false}>
        <LinkState tone="signIn" icon="log-in" title={t('link.signInTitle')} body={t('link.signInBody')}>
          <Button title={t('link.signIn')} onPress={() => router.replace('/sign-in')} />
        </LinkState>
      </Screen>
    )
  }
  return (
    <Screen scroll={false}>
      <LinkState tone="failed" icon="alert" title={view.title} body={view.message}>
        {view.classId && state.status === 'signedIn' && (
          <Button title={t('link.openClass')} onPress={() => router.replace({ pathname: '/class/[id]', params: { id: view.classId! } })} />
        )}
        <Button variant="ghost" title={t('link.goHome')} onPress={() => router.replace('/')} />
      </LinkState>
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
