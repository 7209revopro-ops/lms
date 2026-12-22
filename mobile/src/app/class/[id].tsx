import { useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { Alert, KeyboardAvoidingView, Text, View } from 'react-native'
import { Stack, router, useLocalSearchParams } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { displayStatus, effCourseId, effCourseTitle, effSectionTitle, getSlotStatus, isInteractiveRoom } from '@shared'
import { bookingMapOf, useLiveClasses, useMyBookings, useWatchAccess } from '@/lib/api/classes'
import { enterRoom } from '@/lib/join'
import { useTranslation } from 'react-i18next'
import { useNow } from '@/hooks/useNow'
import { CancelSeat, ClassAction, StatusPill, fmtWhen } from '@/components/classes'
import { Button, Glyph, Notice, ScrollIn } from '@/components/ui'
import { Chunky } from '@/components/game'
import { Emblem, courseHue, courseIcon } from '@/components/emblem'
import { ClassExtras } from '@/components/classExtras'
import { Empty, Failed, Loading } from '@/components/states'
import { useTheme } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

type Icon = ComponentProps<typeof Glyph>['name']

/* One class: what it is, and the way in for its kind —
     Google Meet          → Join (ClassAction, inside the server's window)
     in-app broadcast     → Watch (the native player)
     interactive room     → Enter room (in-app browser hand-off)
     in person            → where to go
   plus its recording once it has one. */
export default function ClassDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const classes = useLiveClasses()
  const bookings = useMyBookings()
  const bookingMap = useMemo(() => bookingMapOf(bookings.data), [bookings.data])
  const lc = classes.data?.find(c => c.id === id)
  const now = useNow(lc ? [lc] : undefined)
  const booking = lc ? bookingMap.get(lc.id) : undefined
  const internal = lc?.type === 'internal'
  const watch = useWatchAccess(id, internal)
  const [entering, setEntering] = useState(false)
  const headerHeight = useHeaderHeight()

  if (classes.isLoading) return <Loading />
  /* A failed load is not "this class is gone" — say so, with a retry (the
     class-schedule silent-error lesson). */
  if (!lc && classes.error) return <><Stack.Screen options={{ title: t('classes.class') }} /><Failed error={classes.error} onRetry={() => void classes.refetch()} /></>
  /* Tapped from "new class scheduled", it can be newer than the list on this
     phone: wait for the fresh list before saying it is gone. */
  if (!lc && classes.isFetching) return <><Stack.Screen options={{ title: t('classes.class') }} /><Loading /></>
  if (!lc) return <><Stack.Screen options={{ title: t('classes.class') }} /><Empty icon="calendar-clear-outline" title={t('classes.gone')} /></>

  /* Same-slot rule: another seat held in this class's weekly group. */
  const status = getSlotStatus(lc, booking, false)
  const held = booking?.status === 'booked' || booking?.status === 'attended'
  const interactive = internal && isInteractiveRoom({ ...lc, ...(watch.data ?? {}) })
  const live = (watch.data?.status ?? lc.status) === 'live' || status === 'live'

  const room = async () => {
    setEntering(true)
    try {
      const r = await enterRoom(lc.id)
      if (!r.ok) Alert.alert(lc.title, r.message)
    } finally {
      setEntering(false)
    }
  }
  /* Without the bookings, a held seat reads as "Book" and has no Cancel —
     say they could not be loaded instead of offering the wrong action. */
  const bookingsFailed = !!bookings.error && !bookings.data

  const course = effCourseTitle(lc)
  const section = effSectionTitle(lc)
  const hue = courseHue(effCourseId(lc) || course || '')
  const inPerson = lc.isOnline === false
  const hasRecording = !!(watch.data?.recordingUrl || lc.recordingUrl)
  let n = 0

  return (
    <>
      <Stack.Screen options={{ title: lc.title }} />
      {/* The homework and rating fields below must stay above the keyboard. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <RevealScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* The class in its course's colour: when, its status, its title. */}
        <ScrollIn index={n++}>
          <Chunky face={hue.face} lip={hue.lip} radius={28} style={{ padding: 18, paddingRight: 120, gap: 10, minHeight: 150, overflow: 'hidden' }}>
            <Emblem icon={courseIcon(`${course ?? ''} ${lc.title}`)} color={hue.face} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Glyph name="calendar" size={15} color="rgba(255,255,255,0.9)" />
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: 'rgba(255,255,255,0.92)' }}>{fmtWhen(lc.scheduledStart)}</Text>
            </View>
            <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 29, color: '#fff' }}>{lc.title}</Text>
            <View style={{ alignSelf: 'flex-start', borderRadius: 999, padding: 2, backgroundColor: '#fff' }}>
              <StatusPill status={displayStatus(status, lc, now)} />
            </View>
          </Chunky>
        </ScrollIn>

        {/* What it is, row by row, each with its coloured icon. */}
        <ScrollIn index={n++}>
          <View style={{ paddingBottom: 4 }}>
            <View style={{ position: 'absolute', left: 0, right: 0, top: 4, bottom: 0, borderRadius: 22, backgroundColor: colors.border }} />
            <View style={{ backgroundColor: colors.bgSurface, borderRadius: 22, borderWidth: 2, borderColor: colors.border, overflow: 'hidden' }}>
              {[
                course ? <Fact key="course" icon="school" tint={hue.face}>{course}{section ? ` · ${section}` : ''}</Fact> : null,
                lc.instructor?.name ? <Fact key="mentor" icon="person" tint="#0057B8">{t('classes.mentor', { name: lc.instructor.name })}</Fact> : null,
                <Fact key="time" icon="time" tint="#D97706">{t('classes.minutes', { mins: lc.durationMins })}{lc.language ? ` · ${lc.language}` : ''}</Fact>,
                <Fact key="mode" icon={inPerson ? 'location' : internal ? (interactive ? 'people' : 'videocam') : 'logo-google'} tint={inPerson ? '#DB2777' : '#0E7C8C'}>
                  {inPerson
                    ? `${t('classes.inPerson')}${lc.location ? ` · ${lc.location}` : ''}${lc.room ? ` · ${lc.room}` : ''}`
                    : internal ? (interactive ? t('classes.viaRoom') : t('classes.viaStream')) : t('classes.viaMeet')}
                </Fact>,
              ].filter(Boolean).map((r, i) => (
                <View key={i}>
                  {i > 0 && <View style={{ height: 2, backgroundColor: colors.bgMuted, marginLeft: 66 }} />}
                  {r}
                </View>
              ))}
              {lc.description ? (
                <View style={{ borderTopWidth: 2, borderTopColor: colors.bgMuted, padding: 14 }}>
                  <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.textSecondary }}>{lc.description}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </ScrollIn>

        {/* Book / cancel / Meet join — the shared rules decide which. */}
        {bookingsFailed
          ? <ScrollIn index={n++} style={{ gap: 8 }}>
              <Notice>{t('classes.bookingsFailed')}</Notice>
              <Button variant="ghost" title={t('common.tryAgain')} onPress={() => void bookings.refetch()} />
            </ScrollIn>
          : !internal || !held ? <ScrollIn index={n++}><ClassAction lc={lc} booking={booking} status={status} now={now} /></ScrollIn> : null}

        {internal && held && lc.isOnline !== false && (
          <ScrollIn index={n++} style={{ gap: 8 }}>
            {interactive
              ? <Button title={live ? t('classes.enterRoom') : t('classes.roomLater')} onPress={() => void room()} loading={entering} disabled={!live} />
              : <Button title={live ? t('classes.watchLive') : t('classes.streamLater')} onPress={() => router.push(`/watch/${lc.id}`)} disabled={!live} />}
            {status === 'booked' && booking && <CancelSeat lc={lc} booking={booking} />}
          </ScrollIn>
        )}

        {hasRecording && (
          <ScrollIn index={n++}>
            <Chunky face="#7C3AED" lip="#5B21B6" radius={20} accessibilityLabel={t('classes.watchRecording')}
              onPress={() => router.push({ pathname: '/watch/[id]', params: { id: lc.id, recording: '1' } })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, overflow: 'hidden' }}>
              <View pointerEvents="none" style={{ position: 'absolute', right: -24, bottom: -30, width: 90, height: 90, borderRadius: 45, backgroundColor: 'rgba(255,255,255,0.1)' }} />
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
                borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.15)' }}>
                <Glyph name="play" size={20} color="#7C3AED" style={{ marginLeft: 2 }} />
              </View>
              <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: '#fff' }}>{t('classes.watchRecording')}</Text>
              <Glyph name="chevron-forward" size={18} color="rgba(255,255,255,0.85)" />
            </Chunky>
          </ScrollIn>
        )}

        <ScrollIn index={n++}>
          <ClassExtras lc={lc} booking={booking}
            ended={lc.status === 'ended' || now > new Date(lc.scheduledStart).getTime() + lc.durationMins * 60_000} />
        </ScrollIn>
      </RevealScrollView>
      </KeyboardAvoidingView>
    </>
  )
}

/** One fact about the class: a coloured square with a white icon, the text. */
function Fact({ icon, tint, children }: { icon: Icon; tint: string; children: ReactNode }) {
  const { colors, fonts } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 58 }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: tint, alignItems: 'center', justifyContent: 'center',
        borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.18)' }}>
        <Glyph name={icon} size={19} color="#fff" />
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20, color: colors.textPrimary }}>{children}</Text>
    </View>
  )
}
