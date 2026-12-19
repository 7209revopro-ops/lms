import { useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react'
import { Animated, Easing, Pressable, ScrollView, Text, View, type ViewStyle } from 'react-native'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useTranslation } from 'react-i18next'
import {
  CENTERS, CMA_PROGRAM_ID, EXPERIENCE, EMPTY_FORM, GENDERS, HEAR_ABOUT, ID_TYPES, PAYMENT_METHODS, PROGRAM_GROUPS, REFERRAL, STEPS,
  formatIdNumber, fullBody, isoDate, problemOf, refusedFields, validateStep,
  type Errors, type IdType, type RegisterForm,
} from '@shared'
import { useAuth } from '@/lib/auth'
import { apiPost } from '@/lib/http'
import { handleSignInError } from '@/lib/authErrors'
import { env } from '@/lib/env'
import { forgetUpload, phoneOk, uploadSignupDoc, type PreparedFile } from '@/lib/register'
import { Body, Button, Chip, Field, Glyph, Notice, Reveal, Screen, Title } from '@/components/ui'
import { haptic } from '@/lib/haptics'
import { useReduceMotion } from '@/lib/motion'
import { COUNTRY_OPTIONS, Checkbox, DateField, FieldError, FileField, PhoneField, Select } from '@/components/form'
import { useTheme } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

/* ─────────────────────────────────────────────────────────────
   Create an account — the website's full registration (Express is hidden
   there since 2026-10-22): Personal → Address & documents → Program →
   Account. The passport / ID / photo go up first (POST /uploads/signup-doc);
   the email is proven with a 6-digit code (POST /auth/register/code) instead
   of a password, and the account is signed in straight away as "pending" —
   browse only until an admin approves it, exactly as on the website.
───────────────────────────────────────────────────────────── */

type Files = { photo: PreparedFile | null; passport: PreparedFile | null; idDoc: PreparedFile | null }

/* The four steps the rules know (STEPS), asked as nine small pages: one
   topic a screen. Each page shows only the errors of its own fields; a field
   no page lists belongs to the first page of its step. */
type PageKey = 'photo' | 'contact' | 'about' | 'identity' | 'address' | 'documents' | 'learning' | 'programs' | 'account'
const PAGES: { key: PageKey; step: number; fields: (keyof RegisterForm)[] }[] = [
  { key: 'photo', step: 0, fields: ['hasPhoto'] },
  { key: 'contact', step: 0, fields: ['name', 'email', 'phone', 'emergencyContact'] },
  { key: 'about', step: 0, fields: ['gender', 'dateOfBirth', 'nationality', 'homeCountry', 'occupation'] },
  { key: 'identity', step: 0, fields: ['idType', 'idNumber'] },
  { key: 'address', step: 1, fields: ['countryAttendance', 'villa', 'city', 'addressCountry'] },
  { key: 'documents', step: 1, fields: ['hasPassport', 'hasIdDoc'] },
  { key: 'learning', step: 2, fields: ['experienceLevel', 'preferredStartDate', 'hearAboutUs', 'referralName'] },
  { key: 'programs', step: 2, fields: ['programs'] },
  { key: 'account', step: 3, fields: ['organizationSlug', 'paymentMethod', 'emailCode', 'terms', 'password', 'confirmPassword'] },
]
const LAST = PAGES.length - 1
const firstPageOf = (step: number) => Math.max(0, PAGES.findIndex(p => p.step === step))
/** The page a field is asked on. */
const pageOfField = (k: string, step: number) => {
  const i = PAGES.findIndex(p => (p.fields as string[]).includes(k))
  return i >= 0 ? i : firstPageOf(step)
}
/** A step's errors, cut to one page. */
const errorsOn = (page: number, e: Errors): Errors =>
  Object.fromEntries(Object.entries(e).filter(([k]) => pageOfField(k, PAGES[page]!.step) === page)) as Errors
/** The first page holding any of these errors. */
const firstPageWith = (e: Errors, step: number) => Math.min(...Object.keys(e).map(k => pageOfField(k, step)))
const opts = (xs: readonly string[]) => xs.map(x => ({ value: x, label: x }))

export default function Register() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const { register } = useAuth()
  /* Full registration only — the website hid Express on 2026-10-22. */
  const mode = 'full' as 'express' | 'full'
  const [codeSent, setCodeSent] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [page, setPage] = useState(0)
  const pg = PAGES[page]!.key
  const [f, setF] = useState<RegisterForm>(EMPTY_FORM)
  const [files, setFiles] = useState<Files>({ photo: null, passport: null, idDoc: null })
  const [errors, setErrors] = useState<Errors>({})
  const [banner, setBanner] = useState<{ text: string; signIn?: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)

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

  const fail = (e: unknown) => {
    const p = problemOf(e)
    if (p.kind === 'refused' && (p.code === 'INVALID_CODE' || p.code === 'CODE_REQUIRED')) {
      setPage(LAST)
      setErrors(x => ({ ...x, emailCode: 'emailCodeWrong' }))
      setBanner({ text: p.message })
    } else if (p.kind === 'refused' && p.code === 'EMAIL_TAKEN') {
      setBanner({ text: t('register.emailTaken'), signIn: true })
    } else if (p.kind === 'refused' && p.code === 'VALIDATION_ERROR') {
      const bad = refusedFields((e as { response?: { data?: { error?: { details?: unknown } } } }).response?.data?.error?.details)
      if (mode === 'full' && bad[0]) setPage(firstPageOf(bad[0].step))
      setBanner({ text: bad.length ? t('register.checkFields', { fields: bad.map(b => b.label).join(', ') }) : p.message })
    } else if (e instanceof Error && !(e as { isAxiosError?: boolean }).isAxiosError) {
      /* An upload's own sentence (lib/register.ts). */
      setBanner({ text: e.message })
    } else {
      /* Device refusals get their own screen, as on sign-in. */
      const msg = handleSignInError(e, t)
      if (msg) setBanner({ text: msg })
    }
    top()
  }

  const done = (outcome: 'signedIn' | 'verify') => {
    /* Signed in: the app's guard swaps this screen for the tabs by itself. */
    if (outcome === 'verify') setVerifyEmail(f.email.trim())
  }

  const next = () => {
    const e = errorsOn(page, validateStep(PAGES[page]!.step, f, phoneOk, new Date(), true))
    setErrors(e)
    const n = Object.keys(e).length
    if (n) { haptic.warning(); setBanner({ text: t('register.fixFields', { count: n }) }); top(); return }
    setBanner(null)
    setPage(p => p + 1)
    top()
  }

  /* Step 4 verifies the email with a code instead of a password (the
     website since 2026-10-22). Same answer whether or not the address has an account. */
  const sendCode = async () => {
    setBanner(null); setSending(true)
    try {
      await apiPost('/auth/register/code', { email: f.email.trim().toLowerCase() })
      setCodeSent(f.email.trim())
    } catch (x) {
      fail(x)
    } finally {
      setSending(false)
    }
  }

  const submitFull = async () => {
    setBanner(null)
    /* Every step again — something may have changed since it was passed. */
    for (let s = 0; s < STEPS.length; s++) {
      const e = validateStep(s, f, phoneOk, new Date(), true)
      if (Object.keys(e).length) { setErrors(e); setPage(firstPageWith(e, s)); top(); return }
    }
    try {
      const passportLabel = t('register.passport')
      setBusy(t('register.uploading', { label: passportLabel }))
      const passportUrl = await uploadSignupDoc(files.passport!, 'kyc', passportLabel)
      let idDocUrl = passportUrl
      if (f.idType !== 'Passport') {
        const idLabel = ID_TYPES.find(x => x.value === f.idType)!.doc
        setBusy(t('register.uploading', { label: idLabel }))
        idDocUrl = await uploadSignupDoc(files.idDoc!, 'kyc', idLabel)
      }
      setBusy(t('register.uploading', { label: t('register.photo') }))
      const photoUrl = await uploadSignupDoc(files.photo!, 'photo', t('register.photo'))
      setBusy(t('register.submitting'))
      done(await register(fullBody(f, { passportUrl, idDocUrl, photoUrl }), 45_000))
    } catch (x) {
      fail(x)
    } finally {
      setBusy(null)
    }
  }

  if (verifyEmail) {
    return (
      <Screen scroll={false}>
        <Title>{t('register.verifyTitle')}</Title>
        <Body>{t('register.verifyBody', { email: verifyEmail })}</Body>
        <Button title={t('auth.signIn')} onPress={() => router.replace('/sign-in')} />
      </Screen>
    )
  }

  const terms = (
    <Checkbox checked={f.terms} onChange={v => set('terms', v)} error={err('terms')}
      label={`${t('register.terms')}${mode === 'full' ? t('register.termsFull') : ''}`}>
      <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>
        {t('register.terms')}{mode === 'full' ? t('register.termsFull') : ''}
      </Text>
      <View style={{ flexDirection: 'row', gap: 16, marginTop: 6 }}>
        <Text onPress={() => void WebBrowser.openBrowserAsync(`${env.siteUrl}/terms`)} style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.primary }}>{t('register.readTerms')}</Text>
        <Text onPress={() => void WebBrowser.openBrowserAsync(`${env.siteUrl}/privacy`)} style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.primary }}>{t('register.readPrivacy')}</Text>
        {f.programs.includes(CMA_PROGRAM_ID) && (
          <Text onPress={() => void WebBrowser.openBrowserAsync(`${env.siteUrl}/terms/cma`)} style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.primary }}>{t('register.readCmaTerms')}</Text>
        )}
      </View>
    </Checkbox>
  )
  const center = <Select label={t('register.center')} value={f.organizationSlug} options={CENTERS} onChange={v => set('organizationSlug', v as RegisterForm['organizationSlug'])} error={err('organizationSlug')} />
  const name = (
    <View style={{ gap: 6 }}>
      <Field label={t('register.name')} invalid={!!err('name')} value={f.name} onChangeText={v => set('name', v)} maxLength={120} autoComplete="name" textContentType="name" />
      <FieldError text={err('name')} />
    </View>
  )
  const email = (
    <View style={{ gap: 6 }}>
      <Field label={t('register.email')} invalid={!!err('email')} value={f.email} onChangeText={v => set('email', v)} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
      <FieldError text={err('email')} />
    </View>
  )

  const idMeta = ID_TYPES.find(x => x.value === f.idType)

  return (
    <Screen scroll={false}>
      <RevealScrollView ref={scroll} contentContainerStyle={{ gap: 16 }} keyboardShouldPersistTaps="handled">
        <Title>{t('register.expressTitle')}</Title>
        <Stepper page={page} />
        {banner && (
          <View style={{ gap: 8 }}>
            <Notice>{banner.text}</Notice>
            {banner.signIn && <Button variant="ghost" title={t('auth.signIn')} onPress={() => router.replace('/sign-in')} />}
          </View>
        )}


        {mode === 'full' && PAGES[page]!.step === 0 && <Reveal key={`p${page}`} style={{ gap: 16 }}>
          {pg === 'photo' && <Section icon="camera" title={t('register.sections.photo')}>
            <FileField label={t('register.photo')} hint={t('register.photoHint')} kind="avatar" value={files.photo} onChange={setFile('photo', 'hasPhoto')} error={err('hasPhoto')} />
          </Section>}
          {pg === 'contact' && <Section icon="person" title={t('register.sections.contact')}>
          {name}{email}
          <PhoneField label={t('register.phone')} value={f.phone} onChange={v => set('phone', v)} error={err('phone')} placeholder="50 000 0000" />
          <PhoneField label={t('register.emergency')} value={f.emergencyContact} onChange={v => set('emergencyContact', v)} error={err('emergencyContact')} />
          </Section>}
          {pg === 'about' && <Section icon="id-card" title={t('register.sections.about')}>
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
          {pg === 'identity' && <Section icon="shield-checkmark" title={t('register.sections.identity')}>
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
        </Reveal>}

        {mode === 'full' && PAGES[page]!.step === 1 && <Reveal key={`p${page}`} style={{ gap: 16 }}>
          {pg === 'address' && <Section icon="home" title={t('register.sections.address')}>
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
          {pg === 'documents' && <Section icon="document-attach" title={t('register.sections.documents')}>
          <FileField label={t('register.passport')} kind="doc" value={files.passport} onChange={setFile('passport', 'hasPassport')} error={err('hasPassport')} />
          {f.idType === 'Passport'
            ? <Notice tone="info">{t('register.passportIsId')}</Notice>
            : <FileField label={idMeta?.doc ?? 'ID Document Copy'} kind="doc" value={files.idDoc} onChange={setFile('idDoc', 'hasIdDoc')} error={err('hasIdDoc')} />}
          </Section>}
        </Reveal>}

        {mode === 'full' && PAGES[page]!.step === 2 && <Reveal key={`p${page}`} style={{ gap: 16 }}>
          {pg === 'learning' && <Section icon="school" title={t('register.sections.learning')}>
          <Select label={t('register.experience')} value={f.experienceLevel} options={opts(EXPERIENCE)} onChange={v => set('experienceLevel', v)} error={err('experienceLevel')} />
          <DateField label={t('register.startDate')} value={f.preferredStartDate} onChange={v => set('preferredStartDate', v)} error={err('preferredStartDate')}
            min={new Date(`${isoDate(new Date())}T00:00:00`)} />
          <Select label={t('register.hear')} value={f.hearAboutUs} options={opts(HEAR_ABOUT)} onChange={v => set('hearAboutUs', v)} error={err('hearAboutUs')} />
          {f.hearAboutUs === REFERRAL && (
            <Field label={t('register.referral')} value={f.referralName} onChangeText={v => set('referralName', v)} maxLength={120} />
          )}
          </Section>}
          {pg === 'programs' && <Section icon="sparkles" title={t('register.programs')} note={f.programs.length ? t('register.chosen', { count: f.programs.length }) : undefined}>
          <View style={{ gap: 10 }}>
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
        </Reveal>}

        {mode === 'full' && PAGES[page]!.step === 3 && <Reveal key={`p${page}`} style={{ gap: 16 }}>
          {pg === 'account' && <Section icon="checkmark-done" title={t('register.sections.review')}>
            {[
              [t('register.name'), f.name, 1], [t('register.email'), f.email, 1], [t('register.phone'), f.phone, 1],
              [t('register.city'), [f.city, f.addressCountry].filter(Boolean).join(', '), 4],
              [t('register.programs'), PROGRAM_GROUPS.flatMap(g => [...g.items] as { id: string; label: string }[]).filter(p => f.programs.includes(p.id)).map(p => p.label).join(', '), 7],
            ].map(([label, value, back]) => (
              <Pressable key={label as string} accessibilityRole="button" accessibilityLabel={`${label}: ${value || '—'}. ${t('register.edit')}`}
                onPress={() => { haptic.select(); setPage(back as number); top() }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{label as string}</Text>
                  <Text numberOfLines={2} style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.textPrimary }}>{(value as string) || '—'}</Text>
                </View>
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.primary }}>{t('register.edit')}</Text>
              </Pressable>
            ))}
          </Section>}
          {pg === 'account' && <Section icon="key" title={t('register.sections.account')}>
          {center}
          <Select label={t('register.payment')} value={f.paymentMethod} options={opts(PAYMENT_METHODS)} onChange={v => set('paymentMethod', v)} error={err('paymentMethod')} />
          <VerifyEmail email={f.email.trim()} sentTo={codeSent} sending={sending} code={f.emailCode}
            onCode={v => set('emailCode', v.replace(/\D/g, '').slice(0, 6))} error={err('emailCode')}
            onSend={() => void sendCode()} />
          {terms}
          </Section>}
        </Reveal>}

        {!!busy && <Body muted>{busy}</Body>}
        {page === 0 && <Button variant="ghost" title={t('register.haveAccount')} onPress={() => router.replace('/sign-in')} />}
      </RevealScrollView>

      {/* Back / Continue stay in reach however long the step is. */}
      <View style={{ flexDirection: 'row', gap: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
        {page > 0 && <View style={{ flex: 1 }}><Button variant="secondary" title={t('register.back')} disabled={!!busy} onPress={() => { setErrors({}); setBanner(null); setPage(p => p - 1); top() }} /></View>}
        <View style={{ flex: 2 }}>
          {page < LAST
            ? <Button title={t('register.next')} onPress={next} />
            : <Button title={busy ?? t('register.submit')} loading={!!busy} onPress={() => void submitFull()} />}
        </View>
      </View>
    </Screen>
  )
}

/** The steps as a row of segments that fill as you go, with the current
    step's number and name under it. */
function Stepper({ page }: { page: number }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const p = PAGES[page]!
  return (
    <View style={{ gap: 10 }} accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: PAGES.length, now: page + 1, text: `${t(`register.sections.${p.key}`)}, ${t('register.ofSteps', { n: page + 1, total: PAGES.length })}` }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {PAGES.map((_, i) => <Segment key={i} filled={i <= page} />)}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.8, color: colors.primary }}>{t(`register.steps.${STEPS[p.step]}`).toUpperCase()}</Text>
        <View style={{ flex: 1 }} />
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted }}>{t('register.ofSteps', { n: page + 1, total: PAGES.length })}</Text>
      </View>
    </View>
  )
}

function Segment({ filled }: { filled: boolean }) {
  const { colors } = useTheme()
  const reduce = useReduceMotion()
  const [v] = useState(() => new Animated.Value(filled ? 1 : 0))
  useEffect(() => {
    const to = filled ? 1 : 0
    if (reduce) { v.setValue(to); return }
    Animated.timing(v, { toValue: to, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [filled, reduce, v])
  return (
    <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.bgMuted, overflow: 'hidden' }}>
      <Animated.View style={{ width: '100%', height: '100%', backgroundColor: colors.primaryFill, transformOrigin: 'left', transform: [{ scaleX: v }] }} />
    </View>
  )
}

/** A titled card that groups a step's fields. */
function Section({ icon, title, note, children }: { icon: ComponentProps<typeof Glyph>['name']; title: string; note?: string; children: ReactNode }) {
  const { colors, fonts, radius } = useTheme()
  const card: ViewStyle = { gap: 14, padding: 16, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgSurface }
  return (
    <View style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
          <Glyph name={icon} size={17} color={colors.primary} />
        </View>
        <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 18, color: colors.heading }}>{title}</Text>
        {!!note && <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.primary }}>{note}</Text>}
      </View>
      {children}
    </View>
  )
}

/** Step 4: prove the email with a 6-digit code (no password). */
function VerifyEmail({ email, sentTo, sending, code, onCode, onSend, error }: {
  email: string; sentTo: string | null; sending: boolean; code: string
  onCode: (v: string) => void; onSend: () => void; error?: string
}) {
  const { t } = useTranslation()
  const { colors, fonts, radius } = useTheme()
  /* A code sent to another address (the email was edited since) does not count. */
  const sent = !!sentTo && sentTo.toLowerCase() === email.toLowerCase()
  return (
    <View style={{ gap: 10, padding: 14, borderRadius: radius.lg, borderWidth: 1, borderColor: error ? colors.danger : colors.border, backgroundColor: colors.bgSurface }}>
      <Text accessibilityRole="header" style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.textPrimary }}>{t('register.verifyEmailTitle')}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>
        {sent ? t('register.codeSentTo', { email }) : t('register.verifyEmailBody', { email })}
      </Text>
      {sent && (
        <Field label={t('auth.code')} invalid={!!error} value={code} onChangeText={onCode} keyboardType="number-pad"
          textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} />
      )}
      <FieldError text={error} />
      <Button variant={sent ? 'ghost' : 'primary'} title={sent ? t('register.resendCode') : t('register.sendCode')} loading={sending} onPress={onSend} />
      <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{t('register.noPassword')}</Text>
    </View>
  )
}
