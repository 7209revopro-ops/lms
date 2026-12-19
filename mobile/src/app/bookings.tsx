import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { Stack, router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import {
  BOOKING_TABS, bookingHaystack, bookingRow, bookingStats, bookingVerdict, inBookingTab,
  type BookingRow, type BookingTab, type BookingVerdict,
} from '@shared'
import { useMyClasses } from '@/lib/myClasses'
import { useLiveClasses } from '@/lib/api/classes'
import { useNow } from '@/hooks/useNow'
import { fmtWhen } from '@/components/classes'
import { SessionRow } from '@/components/missions'
import { Chunky } from '@/components/game'
import { Empty, Failed, Loading } from '@/components/states'
import { Glyph, ProgressBar, ScrollIn, SearchField } from '@/components/ui'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'
import { RevealScrollView } from '@/components/reveal'

/* My bookings — the website's Booking History: the student's figures, a
   search, five tabs (All / Upcoming / Attended / Missed / Cancelled), the
   classes ahead with Join / Cancel, then the history by month. */
export default function Bookings() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const [tab, setTab] = useState<BookingTab>('upcoming')
  const [search, setSearch] = useState('')
  const classes = useLiveClasses()
  const now = useNow(classes.data?.filter(c => c.isBooked))
  const { upcoming, past, bookingMap, isLoading, error, refreshing, refresh } = useMyClasses(now)

  const rows = useMemo(() => [...upcoming, ...past].map(x => ({ ...bookingRow(x.booking), lc: x.lc })), [upcoming, past])
  const stats = useMemo(() => bookingStats(rows), [rows])
  /* Search first, then count, so a tab's number is what pressing it shows. */
  const searched = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? rows.filter(r => bookingHaystack(r.booking).includes(q)) : rows
  }, [rows, search])
  const counts = useMemo(() => Object.fromEntries(BOOKING_TABS.map(k => [k, searched.filter(r => inBookingTab(r, now, k)).length])) as Record<BookingTab, number>,
    [searched, now])

  /* Ahead soonest first; history newest first under month headings. */
  const sections = useMemo(() => {
    const visible = searched.filter(r => inBookingTab(r, now, tab))
    const ahead = visible.filter(r => bookingVerdict(r, now).lane === 'upcoming').sort((a, b) => a.start - b.start)
    const behind = visible.filter(r => bookingVerdict(r, now).lane === 'past').sort((a, b) => b.start - a.start)
    const out: { key: string; title: string; rows: typeof visible; ahead?: boolean }[] = []
    if (ahead.length) out.push({ key: 'ahead', title: t('bookings.upcoming'), rows: ahead, ahead: true })
    for (const r of behind) {
      const d = new Date(r.start)
      const key = `${d.getFullYear()}-${d.getMonth()}`
      if (out[out.length - 1]?.key !== key) out.push({ key, title: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), rows: [] })
      out[out.length - 1]!.rows.push(r)
    }
    return out
  }, [searched, now, tab, t])

  if (isLoading) return <><Stack.Screen options={{ title: t('bookings.title') }} /><Loading /></>
  if (error && rows.length === 0) return <><Stack.Screen options={{ title: t('bookings.title') }} /><Failed error={error} onRetry={refresh} /></>

  const empty = sections.length === 0
  let n = 0
  return (
    <>
      <Stack.Screen options={{ title: t('bookings.title') }} />
      <RevealScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
        {/* The student's figures — over the whole history, never the filter. */}
        <ScrollIn index={n++}><RecordHero stats={stats} /></ScrollIn>

        <ScrollIn index={n++}><SearchField value={search} onChangeText={setSearch} placeholder={t('bookings.search')} /></ScrollIn>

        <ScrollIn index={n++}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist"
            style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 2, gap: 8 }}>
            {BOOKING_TABS.map(k => {
              const on = tab === k
              const look = TAB_LOOK[k]
              return (
                <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  accessibilityLabel={`${t(`bookings.tabs.${k}`)}, ${counts[k]}`}
                  onPress={() => { if (!on) { haptic.select(); setTab(k) } }}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 7, height: 42, paddingHorizontal: 14, borderRadius: 21,
                    borderWidth: 2, borderBottomWidth: pressed ? 2 : 4, marginTop: pressed ? 2 : 0,
                    borderColor: on ? look.lip : colors.border, backgroundColor: on ? look.face : colors.bgSurface })}>
                  <Glyph name={look.icon} size={16} color={on ? '#fff' : look.face} />
                  <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? '#fff' : colors.textSecondary }}>{t(`bookings.tabs.${k}`)}</Text>
                  <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: on ? 'rgba(255,255,255,0.25)' : colors.bgMuted }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: on ? '#fff' : colors.textMuted }}>{counts[k]}</Text>
                  </View>
                </Pressable>
              )
            })}
          </ScrollView>
        </ScrollIn>

        {empty ? (
          <ScrollIn index={n++}>
            {search.trim()
              ? <Empty icon="search-outline" title={t('bookings.noMatch')} action={{ label: t('schedule.clear'), onPress: () => setSearch('') }} />
              : <Empty icon={TAB_LOOK[tab].icon}
                  title={t(`bookings.empty.${tab}.title`)} body={t(`bookings.empty.${tab}.body`)}
                  action={tab === 'all' || tab === 'upcoming' ? { label: t('bookings.browse'), onPress: () => router.navigate('/schedule') } : undefined} />}
          </ScrollIn>
        ) : sections.map(sec => [
          <ScrollIn key={`h-${sec.key}`} index={n++}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 }}>
              <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: sec.ahead ? colors.primary : colors.heading }}>{sec.title}</Text>
              <View style={{ paddingHorizontal: 9, height: 24, borderRadius: 12, justifyContent: 'center', backgroundColor: sec.ahead ? colors.primaryLight : colors.bgMuted }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: sec.ahead ? colors.primary : colors.textMuted }}>{t('schedule.classes', { count: sec.rows.length })}</Text>
              </View>
            </View>
          </ScrollIn>,
          ...sec.rows.map(r => (
            <ScrollIn key={r.booking.id} index={n++}>
              {sec.ahead && r.lc
                ? <SessionRow lc={r.lc} booking={bookingMap.get(r.lc.id)} hasOther={false} now={now} onPress={() => router.push(`/class/${r.lc!.id}`)} />
                : <HistoryRow r={r} verdict={bookingVerdict(r, now).kind} onPress={r.lc ? () => router.push(`/class/${r.lc!.id}`) : undefined} />}
            </ScrollIn>
          )),
        ])}
      </RevealScrollView>
    </>
  )
}

/* Each tab's colour and icon, used on its pill and its empty state. */
const TAB_LOOK: Record<BookingTab, { face: string; lip: string; icon: Parameters<typeof Glyph>[0]['name'] }> = {
  all:       { face: '#0057B8', lip: '#003D80', icon: 'albums' },
  upcoming:  { face: '#0E7C8C', lip: '#095863', icon: 'calendar' },
  attended:  { face: '#059669', lip: '#065F46', icon: 'checkmark-done' },
  missed:    { face: '#DC2626', lip: '#991B1B', icon: 'close-circle' },
  cancelled: { face: '#64748B', lip: '#334155', icon: 'remove-circle' },
}

/** The blue card on top: the attendance score with its bar, and the counts. */
function RecordHero({ stats }: { stats: { total: number; attended: number; missed: number; rate: number | null } }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const rate = stats.rate
  const line = rate == null ? t('bookings.rateNone') : rate >= 80 ? t('bookings.rateGood') : t('bookings.rateLow')
  const cell = (icon: Parameters<typeof Glyph>[0]['name'], tint: string, value: number, label: string) => (
    <View style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)' }}
      accessible accessibilityLabel={`${label}: ${value}`}>
      <Glyph name={icon} size={18} color={tint} />
      <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: '#fff', fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 11, color: '#CFE0F7' }}>{label}</Text>
    </View>
  )
  return (
    <Chunky face={colors.primaryFill} lip={colors.primaryPressed} radius={28} style={{ padding: 18, gap: 14, overflow: 'hidden' }}>
      <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: -50, width: 180, height: 180, borderRadius: 90, borderWidth: 22, borderColor: 'rgba(255,255,255,0.06)' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)', transform: [{ rotate: '-8deg' }] }}>
          <Glyph name="ticket" size={28} color={colors.primaryFill} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: '#CFE0F7' }}>{t('bookings.heroTitle')}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 32, lineHeight: 38, color: '#fff' }}>{rate == null ? '—' : `${rate}%`}</Text>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: '#CFE0F7' }}>{t('bookings.statRate')}</Text>
          </View>
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <ProgressBar percent={rate ?? 0} track="rgba(255,255,255,0.2)" height={12} />
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: '#E2E8F0' }}>{line}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {cell('bookmark', '#FCD34D', stats.total, t('bookings.statBooked'))}
        {cell('checkmark-circle', '#5EE0B0', stats.attended, t('bookings.statAttended'))}
        {cell('close-circle', stats.missed ? '#FCA5A5' : '#A9C2E6', stats.missed, t('bookings.statMissed'))}
      </View>
    </Chunky>
  )
}

function verdictLook(v: BookingVerdict): { face: string; lip: string; icon: Parameters<typeof Glyph>[0]['name'] } {
  switch (v) {
    case 'attended': return { face: '#059669', lip: '#065F46', icon: 'checkmark-circle' }
    case 'missed': return { face: '#DC2626', lip: '#991B1B', icon: 'close-circle' }
    case 'cancelled': return { face: '#64748B', lip: '#334155', icon: 'remove-circle' }
    case 'called-off': return { face: '#D97706', lip: '#92400E', icon: 'calendar-clear' }
    case 'live': return { face: '#EF4444', lip: '#B91C1C', icon: 'radio' }
    case 'unmarked': return { face: '#D97706', lip: '#92400E', icon: 'hourglass' }
    default: return { face: '#0057B8', lip: '#003D80', icon: 'ticket' }
  }
}

/** One past booking: a date tile in the verdict's colour, what it was, the
    verdict — and why, where it needs a word. */
function HistoryRow({ r, verdict, onPress }: { r: BookingRow; verdict: BookingVerdict; onPress?: () => void }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const b = r.booking
  const lc = b.liveClassId
  const look = verdictLook(verdict)
  const course = lc.yourCohort?.courseTitle ?? lc.courseId?.title
  const d = new Date(lc.scheduledStart)
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const note = verdict === 'called-off' ? t('bookings.noteCalledOff') : verdict === 'unmarked' ? t('bookings.noteUnmarked') : null
  return (
    <Chunky face={colors.bgSurface} lip={colors.border} radius={20} onPress={onPress}
      accessibilityLabel={`${lc.title}, ${fmtWhen(lc.scheduledStart)}, ${t(`bookings.verdict.${verdict}`)}`}
      style={{ padding: 12, gap: 10, borderWidth: 2, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 52, height: 58, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
          backgroundColor: look.face, borderBottomWidth: 4, borderBottomColor: look.lip }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: 'rgba(255,255,255,0.85)' }}>{d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}</Text>
          <Text style={{ fontFamily: fonts.bold, fontSize: 21, lineHeight: 24, color: '#fff' }}>{d.getDate()}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textSecondary }}>{fmtWhen(lc.scheduledStart)}</Text>
          <Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{lc.title}</Text>
          {!!course && <Text numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted }}>{course}</Text>}
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 10, height: 26, backgroundColor: `${look.face}1F` }}>
          <Glyph name={look.icon} size={14} color={look.face} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: look.face }}>{t(`bookings.verdict.${verdict}`)}</Text>
        </View>
        <Text numberOfLines={1} style={{ flex: 1, textAlign: 'right', fontFamily: fonts.medium, fontSize: 11, color: colors.textMuted }}>
          {[b.bookedAt && t('bookings.bookedOn', { date: fmtDate(b.bookedAt) }), b.cancelledAt && t('bookings.cancelledOn', { date: fmtDate(b.cancelledAt) })].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {!!note && (
        <View style={{ flexDirection: 'row', gap: 8, borderRadius: 14, padding: 10, backgroundColor: `${look.face}14` }}>
          <Glyph name="information-circle" size={16} color={look.face} />
          <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.textSecondary }}>{note}</Text>
        </View>
      )}
    </Chunky>
  )
}
