import { Pressable, RefreshControl, Text, View } from 'react-native'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useTranslation } from 'react-i18next'
import { useMyOrders, type MyOrder } from '@/lib/api/account'
import { Glyph, ScrollIn } from '@/components/ui'
import { Chunky } from '@/components/game'
import { courseHue, courseIcon } from '@/components/emblem'
import { Img } from '@/components/media'
import { Empty, Failed, Loading } from '@/components/states'
import { fmtShort } from '@/components/classes'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'
import { RevealFlatList } from '@/components/reveal'

/* Purchases — the website's Orders page: what was bought, when, for how much,
   and the invoice when the gateway issued one. A record, not a shop: buying
   stays off the app (plan.md M6). */
export default function Purchases() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const orders = useMyOrders()

  if (orders.isLoading) return <View style={{ padding: 16 }}><Loading cards={3} /></View>
  if (orders.error && !orders.data) return <Failed error={orders.error} onRetry={() => void orders.refetch()} />

  const list = orders.data ?? []
  return (
    <RevealFlatList
      data={list}
      keyExtractor={o => o.id}
      contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={orders.isRefetching} onRefresh={() => void orders.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={list.length ? <ScrollIn><Hero orders={list} /></ScrollIn> : undefined}
      ListEmptyComponent={<Empty icon="receipt-outline" title={t('account.purchasesNone')} body={t('account.purchasesNoneBody')} />}
      renderItem={({ item }) => <OrderCard o={item} />}
    />
  )
}

const TONE = { paid: 'success', pending: 'warning', refunded: 'muted', cancelled: 'danger' } as const

/* Each status's colour and icon, on its pill. */
const LOOK: Record<keyof typeof TONE | 'unknown', { face: string; icon: React.ComponentProps<typeof Glyph>['name'] }> = {
  paid: { face: '#059669', icon: 'checkmark-circle' },
  pending: { face: '#D97706', icon: 'hourglass' },
  refunded: { face: '#64748B', icon: 'return-down-back' },
  cancelled: { face: '#DC2626', icon: 'close-circle' },
  unknown: { face: '#64748B', icon: 'help-circle' },
}

function money(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase() }).format(minor / 100)
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`
  }
}

/** The teal card on top: a receipt medal and how many courses were bought. */
function Hero({ orders }: { orders: MyOrder[] }) {
  const { t } = useTranslation()
  const { fonts } = useTheme()
  const paid = orders.filter(o => o.status === 'paid').length
  return (
    <View style={{ marginBottom: 4 }}>
      <Chunky face="#0E7C8C" lip="#095863" radius={26} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 16, overflow: 'hidden' }}>
        <View pointerEvents="none" style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, borderWidth: 20, borderColor: 'rgba(255,255,255,0.08)' }} />
        <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
          borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.15)', transform: [{ rotate: '-8deg' }] }}>
          <Glyph name="receipt" size={30} color="#0E7C8C" />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: '#CFF3F7' }}>{t('account.purchases')}</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 27, color: '#fff' }}>{t('account.purchasesCount', { count: orders.length })}</Text>
          {paid > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Glyph name="checkmark-circle" size={14} color="#5EE0B0" />
              <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: 'rgba(255,255,255,0.88)' }}>{t('account.purchasesPaid', { count: paid })}</Text>
            </View>
          )}
        </View>
      </Chunky>
    </View>
  )
}

function OrderCard({ o }: { o: MyOrder }) {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const known = o.status in TONE ? (o.status as keyof typeof TONE) : null
  const look = LOOK[known ?? 'unknown']
  const course = o.courseId
  const hue = courseHue(course?.slug ?? course?.title ?? '')
  return (
    <Chunky face={colors.bgSurface} lip={colors.border} radius={20}
      onPress={course?.slug ? () => router.push({ pathname: '/learning/[slug]', params: { slug: course.slug } }, { withAnchor: true }) : undefined}
      accessibilityLabel={course?.title} style={{ padding: 12, gap: 10, borderWidth: 2, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 58, height: 58, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
          backgroundColor: hue.face, borderBottomWidth: 4, borderBottomColor: hue.lip }}>
          <Glyph name={courseIcon(course?.title ?? '')} size={26} color="#fff" />
          {!!course?.thumbnailUrl && <Img cover uri={course.thumbnailUrl} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} placeholderColor={hue.face} />}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textSecondary }}>{fmtShort(o.createdAt)}</Text>
          <Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }}>{course?.title ?? '—'}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          {!!o.discountAmount && (
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted, textDecorationLine: 'line-through' }}>
              {money(o.amount + o.discountAmount, o.currency)}
            </Text>
          )}
          <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.heading, fontVariant: ['tabular-nums'] }}>{money(o.amount, o.currency)}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 10, height: 26, backgroundColor: `${look.face}1F` }}>
          <Glyph name={look.icon} size={14} color={look.face} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: look.face }}>{t(`account.orderStatus.${known ?? 'unknown'}`)}</Text>
        </View>
        {!!o.stripeInvoiceUrl && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('account.invoice')} hitSlop={6}
            onPress={() => { haptic.tap(); void WebBrowser.openBrowserAsync(o.stripeInvoiceUrl!) }}
            style={({ pressed }) => ({ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16,
              borderWidth: 2, borderBottomWidth: pressed ? 2 : 4, marginTop: pressed ? 2 : 0, borderColor: colors.border, backgroundColor: colors.bgSurface })}>
            <Glyph name="document-text" size={15} color={colors.primary} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.primary }}>{t('account.invoice')}</Text>
          </Pressable>
        )}
      </View>
    </Chunky>
  )
}
