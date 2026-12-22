import { useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react'
import { Animated, Easing, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import {
  EMPTY_FORM, EXPERIENCE, GENDERS, HEAR_ABOUT, ID_TYPES, PAYMENT_METHODS, PROGRAM_GROUPS, REFERRAL,
  completeRegistrationBody, formatIdNumber, isoDate, problemOf, refusedFields, validateStep,
  type Errors, type IdType, type RegisterForm,
} from '@shared'
import { useAuth } from '@/lib/auth'
import { http } from '@/lib/http'
import { forgetUpload, phoneOk, uploadAccountDoc, type PreparedFile } from '@/lib/register'
import { errorText } from '@/lib/errors'
import { Body, Button, Chip, Field, Glyph, Notice, Screen } from '@/components/ui'
import { Hero } from '@/components/hero'
import { useReduceMotion } from '@/lib/motion'
import { COUNTRY_OPTIONS, Checkbox, DateField, FieldError, FileField, PhoneField, Select } from '@/components/form'
import { useToast } from '@/components/toast'
import { useTheme } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

/* ─────────────────────────────────────────────────────────────
   Complete your registration — the website's Settings → Request, for an
   express account (or one sent back for changes): the full application's
   personal, address-and-documents and programme steps, then the payment
   method and terms. Uploads go to the signed-in endpoints (identity scans
   to private storage), then PATCH /auth/me/complete-registration. The
   account returns to "pending" for an admin to review.
───────────────────────────────────────────────────────────── */

const STEP_KEYS = ['personal', 'address', 'program', 'payment'] as const
/* Each step wears its own colour and icon, as on the registration. */
const STEP_LOOK = [
  { icon: 'person', face: '#0057B8', lip: '#003D80' },
  { icon: 'home', face: '#0E7C8C', lip: '#095863' },
  { icon: 'school', face: '#7C3AED', lip: '#5B21B6' },
  { icon: 'card', face: '#D97706', lip: '#92400E' },
] as const
type Icon = ComponentProps<typeof Glyph>['name']
type Files = { photo: PreparedFile | null; passport: PreparedFile | null; idDoc: PreparedFile | null }
const opts = (xs: readonly string[]) => xs.map(x => ({ value: x, label: x }))
/* Name and email belong to the account already; the shared step check asks for them. */
const strip = (e: Errors): Errors => { const { name: _n, email: _e, ...rest } = e; return rest }

export default function CompleteRegistration() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const toast = useToast()
  const { state, refreshUser } = useAuth()
  const user = state.status === 'signedIn' ? state.user : null
  const [step, setStep] = useState(0)
  const [f, setF] = useState<RegisterForm>(() => ({ ...EMPTY_FORM, name: user?.name ?? '', email: user?.email ?? '' }))
  const [files, setFiles] = useState<Files>({ photo: null, passport: null, idDoc: null })
  const [errors, setErrors] = useState<Errors>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  if (!user) return null

  const set = <K extends keyof RegisterForm>(k: K, v: RegisterForm[K]) => {
    setF(prev => ({ ...prev, [k]: v }))
    if (errors[k]) setErrors(e => ({ ...e, [k]: undefined }))
  }
  const setFile = (k: keyof Files, flag: 'hasPhoto' | 'hasPassport' | 'hasIdDoc') => (file: PreparedFile | null) => {
    const old = files[k]
    if (old) forgetUpload(old.uri)
    setFiles(prev => ({ ...prev, [k]: file }))
    set(flag, !!file)
  }
  const err = (k: keyof RegisterForm) => (errors[k] ? t(`register.errors.${errors[k]}`) : undefined)
  const top = () => scroll.current?.scrollTo({ y: 0, animated: true })

  const check = (s: number): Errors => {
    if (s < 3) return strip(validateStep(s, f, phoneOk))
    const e: Errors = {}
    if (!f.paymentMethod) e.paymentMethod = 'paymentRequired'
    if (!f.terms) e.terms = 'termsRequired'
    return e
  }

  const next = () => {
    const e = check(step)
    setErrors(e)
    if (Object.keys(e).length) { top(); return }
    setStep(s => s + 1)
    top()
  }

  const submit = async () => {
    setBanner(null)
    for (let s = 0; s < STEP_KEYS.length; s++) {
      const e = check(s)
      if (Object.keys(e).length) { setErrors(e); setStep(s); top(); return }
    }
    try {
      const passportLabel = t('register.passport')
      setBusy(t('register.uploading', { label: passportLabel }))
      const passportUrl = await uploadAccountDoc(files.passport!, 'kyc', passportLabel)
      let idDocUrl = passportUrl
      if (f.idType !== 'Passport') {
        const idLabel = ID_TYPES.find(x => x.value === f.idType)!.doc
        setBusy(t('register.uploading', { label: idLabel }))
        idDocUrl = await uploadAccountDoc(files.idDoc!, 'kyc', idLabel)
      }
      setBusy(t('register.uploading', { label: t('register.photo') }))
      const photoUrl = await uploadAccountDoc(files.photo!, 'photo', t('register.photo'))
      setBusy(t('register.submitting'))
      await http.patch('/auth/me/complete-registration', completeRegistrationBody(f, { passportUrl, idDocUrl, photoUrl }), { timeout: 45_000 })
      await refreshUser()
      toast(t('complete.sent'))
      router.back()
    } catch (x) {
      const p = problemOf(x)
      if (p.kind === 'refused' && p.code === 'VALIDATION_ERROR') {
        const bad = refusedFields((x as { response?: { data?: { error?: { details?: unknown } } } }).response?.data?.error?.details)
        if (bad[0]) setStep(Math.min(bad[0].step, 2))
        setBanner(bad.length ? t('register.checkFields', { fields: bad.map(b => b.label).join(', ') }) : p.message)
      } else {
        setBanner(x instanceof Error && !(x as { isAxiosError?: boolean }).isAxiosError ? x.message : errorText(x))
      }
      top()
    } finally {
      setBusy(null)
    }
  }

  const idMeta = ID_TYPES.find(x => x.value === f.idType)
  const reason = user.rejectionReason || user.enrollmentCancellationReason

  return (
    <Screen scroll={false}>
      <RevealScrollView ref={scroll} contentContainerStyle={{ gap: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Hero icon="document-text" face="#7C3AED" lip="#5B21B6" title={t('account.completeRegistration')} body={t('account.completeRegistrationBody')} />
        <Stepper step={step} />
        {(user.enrollmentStatus === 'rejected' || user.enrollmentStatus === 'cancelled') && (
          <Notice>{reason ? `${t('account.registrationRejected')}: ${reason}` : t('account.registrationRejected')}</Notice>
        )}
        {banner && <Notice>{banner}</Notice>}

        {step === 0 && <Section icon="camera" face="#0057B8" lip="#003D80" title={t('register.sections.photo')}>
          <FileField label={t('register.photo')} hint={t('register.photoHint')} kind="avatar" value={files.photo} onChange={setFile('photo', 'hasPhoto')} error={err('hasPhoto')} />
        </Section>}
        {step === 0 && <Section icon="call" face="#0E7C8C" lip="#095863" title={t('register.sections.contact')}>
          <PhoneField label={t('register.phone')} value={f.phone} onChange={v => set('phone', v)} error={err('phone')} placeholder="50 000 0000" />
          <PhoneField label={t('register.emergency')} value={f.emergencyContact} onChange={v => set('emergencyContact', v)} error={err('emergencyContact')} />
        </Section>}
        {step === 0 && <Section icon="id-card" face="#7C3AED" lip="#5B21B6" title={t('register.sections.about')}>
          <Select label={t('register.gender')} value={f.gender} options={opts(GENDERS)} onChange={v => set('gender', v)} error={err('gender')} />
          <DateField label={t('register.dob')} value={f.dateOfBirth} onChange={v => set('dateOfBirth', v)} error={err('dateOfBirth')}
            max={new Date(new Date().getFullYear() - 10, new Date().getMonth(), new Date().getDate())} />
          <View style={{ gap: 6 }}>
            <Field label={t('register.nationality')} invalid={!!err('nationality')} placeholder={t('register.nationalityHint')} value={f.nationality} maxLength={80}
              onChangeText={v => set('nationality', v.replace(/[^a-zA-Z\s-]/g, ''))} />
            <FieldError text={err('nationality')} />
          </View>
          <Select label={t('register.homeCountry')} value={f.homeCountry} options={COUNTRY_OPTIONS} onChange={v => set('homeCountry', v)} error={err('homeCountry')} />
          <View style={{ gap: 6 }}>
            <Field label={t('register.occupation')} invalid={!!err('occupation')} value={f.occupation} onChangeText={v => set('occupation', v)} maxLength={120} />
            <FieldError text={err('occupation')} />
          </View>
        </Section>}
        {step === 0 && <Section icon="shield-checkmark" face="#059669" lip="#065F46" title={t('register.sections.identity')}>
          <Select label={t('register.idType')} value={f.idType} options={ID_TYPES.map(x => ({ value: x.value, label: x.label }))}
            onChange={v => { set('idType', v as IdType); set('idNumber', '') }} error={err('idType')} />
          {idMeta && (
            <View style={{ gap: 6 }}>
              <Field label={t('register.idNumber', { type: idMeta.label })} invalid={!!err('idNumber')} value={f.idNumber}
                keyboardType={f.idType === 'Emirates ID' || f.idType === 'Aadhaar Card' ? 'number-pad' : 'default'}
                autoCapitalize={f.idType === 'Passport' ? 'characters' : 'none'}
                onChangeText={v => set('idNumber', formatIdNumber(f.idType, v))} />
              <FieldError text={err('idNumber')} />
            </View>
          )}
        </Section>}

        {step === 1 && <Section icon="home" face="#0E7C8C" lip="#095863" title={t('register.sections.address')}>
          <Select label={t('register.attendance')} value={f.countryAttendance} options={COUNTRY_OPTIONS} onChange={v => set('countryAttendance', v)} error={err('countryAttendance')} />
          <View style={{ gap: 6 }}>
            <Field label={t('register.villa')} invalid={!!err('villa')} value={f.villa} onChangeText={v => set('villa', v)} maxLength={120} autoComplete="street-address" />
            <FieldError text={err('villa')} />
          </View>
          <View style={{ gap: 6 }}>
            <Field label={t('register.city')} invalid={!!err('city')} value={f.city} onChangeText={v => set('city', v)} maxLength={80} />
            <FieldError text={err('city')} />
          </View>
          <Select label={t('register.addressCountry')} value={f.addressCountry} options={COUNTRY_OPTIONS} onChange={v => set('addressCountry', v)} error={err('addressCountry')} />
        </Section>}
        {step === 1 && <Section icon="document-attach" face="#D97706" lip="#92400E" title={t('register.sections.documents')}>
          <FileField label={t('register.passport')} kind="doc" value={files.passport} onChange={setFile('passport', 'hasPassport')} error={err('hasPassport')} />
          {f.idType === 'Passport'
            ? <Notice tone="info">{t('register.passportIsId')}</Notice>
            : <FileField label={idMeta?.doc ?? 'ID Document Copy'} kind="doc" value={files.idDoc} onChange={setFile('idDoc', 'hasIdDoc')} error={err('hasIdDoc')} />}
        </Section>}

        {step === 2 && <Section icon="school" face="#7C3AED" lip="#5B21B6" title={t('register.sections.learning')}>
          <Select label={t('register.experience')} value={f.experienceLevel} options={opts(EXPERIENCE)} onChange={v => set('experienceLevel', v)} error={err('experienceLevel')} />
          <DateField label={t('register.startDate')} value={f.preferredStartDate} onChange={v => set('preferredStartDate', v)} error={err('preferredStartDate')}
            min={new Date(`${isoDate(new Date())}T00:00:00`)} />
          <Select label={t('register.hear')} value={f.hearAboutUs} options={opts(HEAR_ABOUT)} onChange={v => set('hearAboutUs', v)} error={err('hearAboutUs')} />
          {f.hearAboutUs === REFERRAL && (
            <Field label={t('register.referral')} value={f.referralName} onChangeText={v => set('referralName', v)} maxLength={120} />
          )}
        </Section>}
        {step === 2 && <Section icon="sparkles" face="#0057B8" lip="#003D80" title={t('register.programs')}
          note={f.programs.length ? t('register.chosen', { count: f.programs.length }) : undefined}>
          <View style={{ gap: 12 }}>
            {PROGRAM_GROUPS.map(g => (
              <View key={g.title} style={{ gap: 6 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.5, color: colors.textMuted }}>{g.title.toUpperCase()}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {g.items.map(p => (
                    <Chip key={p.id} label={p.label} active={f.programs.includes(p.id)}
                      onPress={() => set('programs', f.programs.includes(p.id) ? f.programs.filter(x => x !== p.id) : [...f.programs, p.id])} />
                  ))}
                </View>
              </View>
            ))}
            <FieldError text={err('programs')} />
          </View>
        </Section>}

        {step === 3 && <Section icon="card" face="#D97706" lip="#92400E" title={t('register.sections.account')}>
          <Select label={t('register.payment')} value={f.paymentMethod} options={opts(PAYMENT_METHODS)} onChange={v => set('paymentMethod', v)} error={err('paymentMethod')} />
          <Checkbox checked={f.terms} onChange={v => set('terms', v)} error={err('terms')} label={`${t('register.terms')}${t('register.termsFull')}`}>
            <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{t('register.terms')}{t('register.termsFull')}</Text>
          </Checkbox>
        </Section>}

        <View style={{ flexDirection: 'row', gap: 12 }}>
          {step > 0 && <View style={{ flex: 1 }}><Button variant="secondary" title={t('register.back')} disabled={!!busy} onPress={() => { setErrors({}); setStep(s => s - 1); top() }} /></View>}
          <View style={{ flex: 2 }}>
            {step < STEP_KEYS.length - 1
              ? <Button title={t('register.next')} onPress={next} />
              : <Button title={busy ?? t('register.submit')} loading={!!busy} onPress={() => void submit()} />}
          </View>
        </View>
        {!!busy && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 18, backgroundColor: colors.primaryLight }}>
            <Glyph name="cloud-upload" size={20} color={colors.primary} />
            <View style={{ flex: 1 }}><Body muted>{busy}</Body></View>
          </View>
        )}
      </RevealScrollView>
    </Screen>
  )
}

/** "Step 2 of 4 · Address & documents": four medals joined by a track that
    fills as you go — done ones green with a tick, the current one in its
    step's colour. */
function Stepper({ step }: { step: number }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const look = STEP_LOOK[step]!
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: 22, backgroundColor: colors.bgSurface, borderWidth: 2, borderBottomWidth: 5, borderColor: colors.border }}
      accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: STEP_KEYS.length, now: step + 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {STEP_KEYS.map((k, i) => (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', flex: i === 0 ? 0 : 1 }}>
            {i > 0 && <Track filled={i <= step} />}
            <Medal n={i + 1} state={i < step ? 'done' : i === step ? 'current' : 'todo'} look={STEP_LOOK[i]!} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: look.face }} />
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 14, color: colors.heading }}>
          {t('complete.stepOf', { n: step + 1, total: STEP_KEYS.length, label: t(`complete.steps.${STEP_KEYS[step]}`) })}
        </Text>
      </View>
    </View>
  )
}

function Medal({ n, state, look }: { n: number; state: 'done' | 'current' | 'todo'; look: (typeof STEP_LOOK)[number] }) {
  const { colors, fonts } = useTheme()
  const reduce = useReduceMotion()
  const [pop] = useState(() => new Animated.Value(state === 'current' ? 0 : 1))
  useEffect(() => {
    if (state !== 'current') { pop.setValue(1); return }
    if (reduce) { pop.setValue(1); return }
    pop.setValue(0)
    const a = Animated.spring(pop, { toValue: 1, speed: 12, bounciness: 12, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [state, reduce, pop])
  const face = state === 'done' ? '#059669' : state === 'current' ? look.face : colors.bgMuted
  const lip = state === 'done' ? '#065F46' : state === 'current' ? look.lip : colors.border
  const size = state === 'current' ? 40 : 32
  return (
    <Animated.View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: face, alignItems: 'center', justifyContent: 'center',
      borderBottomWidth: 3, borderBottomColor: lip, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }}>
      {state === 'done'
        ? <Glyph name="checkmark" size={17} color="#fff" />
        : state === 'current'
          ? <Glyph name={look.icon} size={19} color="#fff" />
          : <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.textMuted }}>{n}</Text>}
    </Animated.View>
  )
}

function Track({ filled }: { filled: boolean }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(filled ? 1 : 0))
  useEffect(() => {
    const to = filled ? 1 : 0
    if (reduce) { v.setValue(to); return }
    const a = Animated.timing(v, { toValue: to, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [filled, reduce, v])
  return (
    <View style={{ flex: 1, height: 8, marginHorizontal: 4, borderRadius: 4, backgroundColor: colors.bgMuted, overflow: 'hidden' }}>
      <Animated.View style={{ width: '100%', height: '100%', backgroundColor: '#059669', transformOrigin: 'left', transform: [{ scaleX: v }] }} />
    </View>
  )
}

/** A chunky card that groups a step's fields, under its coloured icon. */
function Section({ icon, face, lip, title, note, children }: { icon: Icon; face: string; lip: string; title: string; note?: string; children: ReactNode }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ gap: 14, padding: 16, borderRadius: 22, backgroundColor: colors.bgSurface, borderWidth: 2, borderBottomWidth: 5, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: face, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: lip }}>
          <Glyph name={icon} size={19} color="#fff" />
        </View>
        <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.heading }}>{title}</Text>
        {!!note && (
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: `${face}1F` }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: face }}>{note}</Text>
          </View>
        )}
      </View>
      {children}
    </View>
  )
}
