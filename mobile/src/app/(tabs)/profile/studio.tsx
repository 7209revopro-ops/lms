import { useState, type ComponentProps, type ReactNode } from 'react'
import { Image, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Buddy } from '@/components/buddy'
import { Pop } from '@/components/fx'
import { Chunky } from '@/components/game'
import { Gradient } from '@/components/media'
import { StatusStrip } from '@/components/pageHeader'
import { Scene, SCENE_SKY } from '@/components/scene'
import { Glyph } from '@/components/ui'
import { HATS, MOVES, OUTFITS, SCENES, buddyAct, buddyLookAt, setBuddyLook, useBuddyLook, type Move, type SceneName } from '@/lib/buddy'
import { BODY, HAT } from '@/lib/buddyAssets'
import { useDockSpace } from '@/lib/dock'
import { haptic } from '@/lib/haptics'
import { useTheme } from '@/theme'

/* Dee's studio (docs/MOBILE_CHARACTER.md): Dee on a stage in the chosen scene,
   and under him what he can wear, where he stands and what he can do. A
   choice shows on him at once and is kept for every Dee in the app. */

type Icon = ComponentProps<typeof Glyph>['name']
type Tab = 'hats' | 'outfits' | 'scenes' | 'moves'
const TABS: { key: Tab; icon: Icon }[] = [
  { key: 'hats', icon: 'school' }, { key: 'outfits', icon: 'shirt' }, { key: 'scenes', icon: 'image' }, { key: 'moves', icon: 'flash' },
]
const MOVE_ICON: Record<Move, Icon> = { wave: 'hand-left', jump: 'arrow-up-circle', cheer: 'sparkles', dance: 'musical-notes', around: 'eye', nod: 'checkmark-done' }
const SCENE_ICON: Record<SceneName, Icon> = { campus: 'business', sunset: 'sunny', forest: 'leaf', space: 'planet' }
const GOLD = '#F5B800'

export default function Studio() {
  const { t } = useTranslation()
  const { colors, fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const dock = useDockSpace()
  const look = useBuddyLook()
  const [tab, setTab] = useState<Tab>('hats')
  const [cheer, setCheer] = useState(0)
  const stageH = Math.round(Math.min(height * 0.44, 400))
  const dee = Math.min(stageH - insets.top - 62, 250)
  const tile = (width - 16 * 2 - 12 * 2) / 3

  /* A new hat or outfit: he looks pleased with it. */
  const wear = (change: Parameters<typeof setBuddyLook>[0]) => { haptic.select(); setBuddyLook(change); setCheer(c => c + 1) }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bgPage }}>
      <View style={{ height: stageH, backgroundColor: '#003D80', borderBottomLeftRadius: 36, borderBottomRightRadius: 36 }}
        onTouchStart={e => buddyLookAt(e.nativeEvent.pageX, width / 2, width)}>
        <View style={{ flex: 1, marginBottom: 6, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, overflow: 'hidden' }}>
          <Scene name={look.scene} />
          <View style={{ position: 'absolute', alignSelf: 'center', bottom: 14 }}>
            <Buddy size={dee} cheer={cheer} label={t('studio.dee')} />
          </View>
          <View style={{ position: 'absolute', left: 14, right: 14, top: insets.top + 6, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Pressable onPress={() => { haptic.select(); if (router.canGoBack()) router.back(); else router.replace('/profile') }} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={10}
              style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
                borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: pressed ? 'rgba(0,20,60,0.5)' : 'rgba(0,20,60,0.32)' })}>
              <Glyph name="chevron-back" size={22} color="#fff" />
            </Pressable>
            <View style={{ height: 42, paddingHorizontal: 16, borderRadius: 21, justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(0,20,60,0.32)' }}>
              <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 19, color: '#fff' }}>{t('studio.title')}</Text>
            </View>
          </View>
        </View>
      </View>

      {/* What to change: one row of four. */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 16 }} accessibilityRole="tablist">
        {TABS.map(x => {
          const on = x.key === tab
          return (
            <Pressable key={x.key} onPress={() => { haptic.select(); setTab(x.key) }} accessibilityRole="tab" accessibilityLabel={t(`studio.tab.${x.key}`)} accessibilityState={{ selected: on }}
              style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 16, backgroundColor: on ? colors.primaryFill : colors.bgSurface,
                borderBottomWidth: 4, borderBottomColor: on ? '#003D80' : colors.border }}>
              <Glyph name={x.icon} size={20} color={on ? '#fff' : colors.textSecondary} />
              <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 12, color: on ? '#fff' : colors.textSecondary }}>{t(`studio.tab.${x.key}`)}</Text>
            </Pressable>
          )
        })}
      </View>

      <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 16, paddingBottom: 24 + dock }} showsVerticalScrollIndicator={false}>
        {tab === 'hats' && HATS.map((h, i) => (
          <Item key={h} index={i} size={tile} on={look.hat === h} label={t(`studio.hat.${h}`)} onPress={() => wear({ hat: h })}>
            {h === 'none'
              ? <Glyph name="close-circle-outline" size={34} color={colors.textMuted} />
              : <Crop size={tile - 34} scale={1.7} top={0.02}><Image source={HAT[h][3]} style={{ width: '100%', height: '100%' }} /></Crop>}
          </Item>
        ))}
        {tab === 'outfits' && OUTFITS.map((o, i) => (
          <Item key={o} index={i} size={tile} on={look.outfit === o} label={t(`studio.outfit.${o}`)} onPress={() => wear({ outfit: o })}>
            <Crop size={tile - 34} scale={2.3} top={0.58}><Image source={BODY[o]} style={{ width: '100%', height: '100%' }} /></Crop>
          </Item>
        ))}
        {tab === 'scenes' && SCENES.map((s, i) => (
          <Item key={s} index={i} size={tile} on={look.scene === s} label={t(`studio.scene.${s}`)} onPress={() => { haptic.select(); setBuddyLook({ scene: s }) }}>
            <Gradient vertical colors={SCENE_SKY[s]} style={{ width: tile - 34, height: tile - 34, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
              <Glyph name={SCENE_ICON[s]} size={30} color="#fff" />
            </Gradient>
          </Item>
        ))}
        {tab === 'moves' && MOVES.map((m, i) => (
          <Item key={m} index={i} size={tile} label={t(`studio.move.${m}`)} onPress={() => { haptic.tap(); buddyAct(m) }}>
            <View style={{ width: tile - 34, height: tile - 34, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight }}>
              <Glyph name={MOVE_ICON[m]} size={32} color={colors.primary} />
            </View>
          </Item>
        ))}
      </ScrollView>
      <StatusStrip color="transparent" />
    </View>
  )
}

/** One thing to pick: its picture over its name; the one in use wears gold. */
function Item({ children, label, on, size, index, onPress }: { children: ReactNode; label: string; on?: boolean; size: number; index: number; onPress: () => void }) {
  const { colors, fonts } = useTheme()
  return (
    <Pop delay={index * 45}>
      <Chunky face={colors.bgSurface} lip={on ? GOLD : colors.border} radius={20} onPress={onPress} accessibilityLabel={label}
        style={{ width: size, alignItems: 'center', gap: 6, paddingTop: 10, paddingBottom: 8, borderWidth: 2, borderColor: on ? GOLD : colors.border }}>
        {children}
        <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: colors.textPrimary }}>{label}</Text>
        {on && (
          <View style={{ position: 'absolute', right: 6, top: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD }}>
            <Glyph name="checkmark" size={15} color="#3D2A00" />
          </View>
        )}
      </Chunky>
    </Pop>
  )
}

/** A window onto part of one of Dee's pictures: `top` is how far down to look. */
function Crop({ children, size, scale, top }: { children: ReactNode; size: number; scale: number; top: number }) {
  const { colors } = useTheme()
  const full = size * scale
  return (
    <View style={{ width: size, height: size, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.primaryLight }}>
      <View style={{ position: 'absolute', width: full, height: full, left: (size - full) / 2, top: -full * top }}>{children}</View>
    </View>
  )
}
