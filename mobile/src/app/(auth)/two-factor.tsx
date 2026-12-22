import { useEffect, useState } from 'react'
import { Animated, Easing, Image, Text, TextInput, View, type TextInputProps } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/lib/auth'
import { handleSignInError } from '@/lib/authErrors'
import { useReduceMotion } from '@/lib/motion'
import { Button, Notice, Screen } from '@/components/ui'
import { Hero } from '@/components/hero'
import { useTheme } from '@/theme'

export default function TwoFactor() {
  const { t } = useTranslation()
  const { challenge } = useLocalSearchParams<{ challenge: string }>()
  const { completeTwoFactor } = useAuth()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!/^\d{6}$/.test(code.trim())) return setError(t('auth.codeRequired'))
    setError(null); setBusy(true)
    try { await completeTwoFactor(String(challenge ?? ''), code) }
    catch (err) { setError(handleSignInError(err, t)) }
    finally { setBusy(false) }
  }

  return (
    <Screen>
      <View style={{ alignItems: 'flex-start', marginTop: 24 }}>
        <Image source={require('../../../assets/icon.png')} style={{ width: 56, height: 56, borderRadius: 14 }} accessibilityIgnoresInvertColors />
      </View>
      <Hero icon="shield-checkmark" face="#7C3AED" lip="#5B21B6" title={t('auth.twoFactorTitle')} body={t('auth.twoFactorSubtitle')} />
      <CodeBoxes label={t('auth.code')} value={code} onChangeText={setCode} keyboardType="number-pad"
        autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} autoFocus invalid={!!error}
        returnKeyType="go" onSubmitEditing={() => void submit()} />
      {error && <Notice>{error}</Notice>}
      <Button title={t('auth.verify')} onPress={() => void submit()} loading={busy} />
      <Button variant="ghost" title={t('common.back')} onPress={() => router.back()} />
    </Screen>
  )
}

const LENGTH = 6

/** The code as six chunky boxes. The real input lies invisible over them, so
    typing, paste and the keyboard's one-time-code autofill all go to it; the
    boxes only draw what it holds. */
function CodeBoxes({ label, invalid, value = '', onFocus, onBlur, ...props }: TextInputProps & { label: string; invalid?: boolean }) {
  const { colors, fonts } = useTheme()
  const [focused, setFocused] = useState(false)
  const chars = value.slice(0, LENGTH)
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.textSecondary, marginLeft: 2 }}>{label}</Text>
      <View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: 8 }}>
          {Array.from({ length: LENGTH }, (_, i) => (
            <Digit key={i} char={chars[i] ?? ''} active={focused && i === chars.length} focused={focused} invalid={!!invalid} />
          ))}
        </View>
        <TextInput
          {...props}
          value={value}
          accessibilityLabel={label}
          caretHidden
          selectionColor="transparent"
          onFocus={e => { setFocused(true); onFocus?.(e) }}
          onBlur={e => { setFocused(false); onBlur?.(e) }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.015, color: 'transparent', fontSize: 16 }}
        />
      </View>
    </View>
  )
}

function Digit({ char, active, focused, invalid }: { char: string; active: boolean; focused: boolean; invalid: boolean }) {
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(1))
  const [blink] = useState(() => new Animated.Value(1))
  /* A digit lands with a small bounce. */
  useEffect(() => {
    if (!char || reduce) { pop.setValue(1); return }
    pop.setValue(0.7)
    const a = Animated.spring(pop, { toValue: 1, speed: 24, bounciness: 14, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [char, pop, reduce])
  /* The box waiting for the next digit shows a blinking caret. */
  useEffect(() => {
    if (!active || reduce) { blink.setValue(1); return }
    const a = Animated.loop(Animated.sequence([
      Animated.timing(blink, { toValue: 0, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(blink, { toValue: 1, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]))
    a.start()
    return () => a.stop()
  }, [active, blink, reduce])
  const edge = invalid ? colors.danger : active || (focused && !!char) ? colors.primary : char ? colors.borderStrong : colors.border
  return (
    <View style={{
      flex: 1, height: 62, borderRadius: 16, borderWidth: 2, borderBottomWidth: 4, borderColor: edge,
      backgroundColor: char ? colors.primaryLight : colors.bgSurface, alignItems: 'center', justifyContent: 'center',
    }}>
      {char
        ? <Animated.Text style={{ fontFamily: fonts.display, fontSize: 28, color: colors.heading, transform: [{ scale: pop }] }}>{char}</Animated.Text>
        : active && <Animated.View style={{ width: 2, height: 26, borderRadius: 1, backgroundColor: colors.primary, opacity: blink }} />}
    </View>
  )
}
