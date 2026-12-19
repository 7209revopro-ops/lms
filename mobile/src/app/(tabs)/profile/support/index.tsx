import { useState, type ComponentProps } from 'react'
import { RefreshControl, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useMyTickets, type SupportCategory, type SupportStatus, type SupportTicket } from '@/lib/api/support'
import { fmtShort } from '@/components/classes'
import { Glyph, ScrollIn } from '@/components/ui'
import { Chunky } from '@/components/game'
import { Empty, Failed, Loading } from '@/components/states'
import { useTheme } from '@/theme'
import { RevealFlatList } from '@/components/reveal'
import { Hero } from '@/components/hero'

type Icon = ComponentProps<typeof Glyph>['name']

/* Each status as a coloured pill; each topic as a coloured icon tile. */
const STATUS_LOOK: Record<SupportStatus, { face: string; lip: string; icon: Icon }> = {
  open:     { face: '#0057B8', lip: '#003D80', icon: 'chatbubble-ellipses' },
  pending:  { face: '#D97706', lip: '#92400E', icon: 'hourglass' },
  resolved: { face: '#059669', lip: '#065F46', icon: 'checkmark-circle' },
  closed:   { face: '#64748B', lip: '#334155', icon: 'lock-closed' },
}
const TOPIC_LOOK: Record<SupportCategory, { face: string; lip: string; icon: Icon }> = {
  account:   { face: '#0057B8', lip: '#003D80', icon: 'person' },
  course:    { face: '#0E7C8C', lip: '#095863', icon: 'school' },
  technical: { face: '#7C3AED', lip: '#5B21B6', icon: 'construct' },
  billing:   { face: '#D97706', lip: '#92400E', icon: 'card' },
  other:     { face: '#DB2777', lip: '#9D174D', icon: 'chatbubbles' },
}

/* The student's support requests, newest activity first. */
export default function SupportList() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const mine = useMyTickets()
  const [refreshing, setRefreshing] = useState(false)
  const refresh = async () => {
    setRefreshing(true)
    try { await mine.refetch() } finally { setRefreshing(false) }
  }
  if (mine.isLoading) return <Loading />
  if (mine.error && !mine.data) return <Failed error={mine.error} onRetry={() => void refresh()} />
  const open = (mine.data ?? []).filter(x => x.status === 'open' || x.status === 'pending').length
  return (
    <RevealFlatList
      data={mine.data ?? []}
      keyExtractor={x => x.id}
      contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
      ListHeaderComponent={<ScrollIn index={0}><SupportHero open={open} /></ScrollIn>}
      ListHeaderComponentStyle={{ marginBottom: 6 }}
      ListEmptyComponent={<Empty icon="help-buoy-outline" title={t('support.none')} body={t('support.noneBody')} />}
      renderItem={({ item }) => <TicketRow tk={item} />}
    />
  )
}

/** The green card on top: what the page is for, how many are open, and the
    way to start a new request. */
function SupportHero({ open }: { open: number }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const face = '#059669'
  return (
    <Hero icon="help-buoy" face={face} lip="#065F46" title={t('support.title')} body={t('support.heroBody')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Chunky face="#fff" lip="#A7E3CC" radius={17} onPress={() => router.push('/profile/support/new')} accessibilityLabel={t('support.newTicket')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, height: 38 }}>
          <Glyph name="add-circle" size={18} color={face} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: face }}>{t('support.newTicket')}</Text>
        </Chunky>
        {open > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, height: 30, borderRadius: 15, marginBottom: 5,
            backgroundColor: 'rgba(255,255,255,0.18)' }}>
            <Glyph name="chatbubble-ellipses" size={14} color="#fff" />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#fff' }}>{t('support.openCount', { count: open })}</Text>
          </View>
        )}
      </View>
    </Hero>
  )
}

/** A status as a small coloured pill. */
function StatusPill({ status }: { status: SupportStatus }) {
  const { t } = useTranslation()
  const { fonts, scheme } = useTheme()
  const look = STATUS_LOOK[status]
  /* The mid tones are dim as text on the dark page: lift them there. */
  const ink = scheme === 'dark' ? LIGHT_INK[status] : look.face
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingHorizontal: 10, height: 26, borderRadius: 13,
      backgroundColor: `${look.face}22` }}>
      <Glyph name={look.icon} size={14} color={ink} />
      <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: ink }}>{t(`support.status.${status}`)}</Text>
    </View>
  )
}
const LIGHT_INK: Record<SupportStatus, string> = { open: '#6EA8FE', pending: '#FBBF5A', resolved: '#5EE0B0', closed: '#CBD5E1' }

function TicketRow({ tk }: { tk: SupportTicket }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const topic = TOPIC_LOOK[tk.category] ?? TOPIC_LOOK.other
  const unread = tk.userUnread
  return (
    <Chunky face={colors.bgSurface} lip={unread ? colors.primaryFill : colors.border} radius={20}
      onPress={() => router.push({ pathname: '/profile/support/[id]', params: { id: tk.id, subject: tk.subject } })}
      accessibilityLabel={`${tk.subject}, ${t(`support.status.${tk.status}`)} · ${t(`support.categories.${tk.category}`)}, ${fmtShort(tk.lastMessageAt)}`}
      style={{ flexDirection: 'row', gap: 12, padding: 14, borderWidth: 2, borderColor: unread ? colors.primaryFill : colors.border }}>
      <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: topic.face,
        borderBottomWidth: 3, borderBottomColor: topic.lip }}>
        <Glyph name={topic.icon} size={22} color="#fff" />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <Text numberOfLines={2} style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, color: colors.textPrimary }}>{tk.subject}</Text>
          <Text style={{ fontFamily: unread ? fonts.bold : fonts.medium, fontSize: 12, lineHeight: 20, color: unread ? colors.primary : colors.textMuted }}>{fmtShort(tk.lastMessageAt)}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <StatusPill status={tk.status} />
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 12, color: colors.textMuted }}>{t(`support.categories.${tk.category}`)}</Text>
          {unread && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primaryFill }} />}
        </View>
      </View>
    </Chunky>
  )
}
