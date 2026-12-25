import { View } from 'react-native'
import type { SceneName } from '@/lib/buddy'
import { Float } from './fx'
import { Gradient } from './media'

/* The backdrops Dee can stand in (docs/MOBILE_CHARACTER.md): each is drawn
   from plain shapes, with a little life in it (clouds, fireflies, stars). */

export const SCENE_SKY: Record<SceneName, [string, string]> = {
  campus: ['#4AA8F5', '#C9E9FF'],
  sunset: ['#F2673A', '#FFC56E'],
  forest: ['#071D3A', '#12566B'],
  space: ['#070A26', '#33206B'],
}
const GROUND: Record<SceneName, [string, string]> = {
  campus: ['#57C56B', '#2F9E58'], sunset: ['#C9622B', '#8E3A1C'], forest: ['#1F6B55', '#0E3F3A'], space: ['#8D93B8', '#4C5280'],
}

const dot = (size: number, color: string) => ({ width: size, height: size, borderRadius: size / 2, backgroundColor: color })
const at = (left: string, top: string) => ({ position: 'absolute' as const, left: left as `${number}%`, top: top as `${number}%` })

export function Scene({ name }: { name: SceneName }) {
  const [g0, g1] = GROUND[name]
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' }}>
      <Gradient vertical colors={SCENE_SKY[name]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      {name === 'campus' && <>
        <View style={[at('70%', '16%'), dot(74, '#FFE27A'), { borderWidth: 10, borderColor: 'rgba(255,255,255,0.35)' }]} />
        <Float by={5} ms={2600} style={at('6%', '30%')}><Cloud width={96} /></Float>
        <Float by={4} ms={3200} delay={500} style={at('52%', '36%')}><Cloud width={64} /></Float>
        {/* the academy on the hill */}
        <View style={[at('8%', '55%'), { width: 86, height: 70, borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: '#E9F3FF' }]} />
        <View style={[at('8%', '50%'), { width: 86, height: 14, borderRadius: 4, backgroundColor: '#0057B8' }]} />
        <View style={[at('72%', '58%'), { width: 64, height: 60, borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: '#D5E8FF' }]} />
      </>}
      {name === 'sunset' && <>
        <View style={[at('24%', '30%'), dot(190, '#FFE08A'), { opacity: 0.9 }]} />
        <View style={[at('-6%', '48%'), { width: 120, height: 130, borderTopLeftRadius: 26, borderTopRightRadius: 40, backgroundColor: '#A8431F' }]} />
        <View style={[at('74%', '40%'), { width: 130, height: 160, borderTopLeftRadius: 44, borderTopRightRadius: 22, backgroundColor: '#B54D24' }]} />
        <View style={[at('60%', '56%'), { width: 60, height: 90, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#8E3A1C' }]} />
        <Float by={4} ms={3000} style={at('58%', '14%')}><Cloud width={70} color="rgba(255,236,200,0.75)" /></Float>
      </>}
      {name === 'forest' && <>
        <View style={[at('66%', '12%'), dot(64, '#EAF6FF'), { opacity: 0.92 }]} />
        {[['-8%', 150, '#0B3B44'], ['14%', 110, '#0E4A50'], ['62%', 130, '#0E4A50'], ['82%', 170, '#0B3B44']].map(([left, h, c]) => (
          <View key={left as string} style={{ position: 'absolute', left: left as `${number}%`, bottom: '22%', alignItems: 'center' }}>
            <View style={{ width: 0, height: 0, borderLeftWidth: 46, borderRightWidth: 46, borderBottomWidth: h as number, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: c as string }} />
          </View>
        ))}
        {[['20%', '40%', 0], ['78%', '34%', 400], ['36%', '58%', 800], ['66%', '62%', 200], ['10%', '66%', 600]].map(([l, t, d]) => (
          <Float key={`${l}${t}`} by={7} ms={1700} delay={d as number} style={at(l as string, t as string)}><View style={[dot(7, '#FFE98A'), { shadowColor: '#FFE98A', shadowOpacity: 0.9, shadowRadius: 6 }]} /></Float>
        ))}
      </>}
      {name === 'space' && <>
        {[['12%', '14%', 3], ['30%', '30%', 2], ['48%', '10%', 4], ['64%', '26%', 2], ['86%', '16%', 3], ['20%', '50%', 2], ['90%', '46%', 3], ['74%', '54%', 2], ['40%', '44%', 3]].map(([l, t, s], i) => (
          <Float key={`${l}${t}`} by={2} ms={1200 + i * 170} delay={i * 130} style={at(l as string, t as string)}><View style={dot(s as number, '#fff')} /></Float>
        ))}
        <Float by={6} ms={3400} style={at('64%', '20%')}>
          <View style={[dot(84, '#F59E6B')]}><View style={{ position: 'absolute', left: -18, top: 34, width: 120, height: 14, borderRadius: 7, borderWidth: 4, borderColor: '#FFE1B8', transform: [{ rotate: '-16deg' }] }} /></View>
        </Float>
        <View style={[at('10%', '26%'), dot(30, '#7DD3FC')]} />
      </>}
      {/* the ground he stands on */}
      <View style={{ position: 'absolute', left: '-25%', right: '-25%', bottom: '-34%', height: '62%', borderRadius: 999, backgroundColor: g1 }} />
      <View style={{ position: 'absolute', left: '-25%', right: '-25%', bottom: '-37%', height: '62%', borderRadius: 999, backgroundColor: g0 }} />
    </View>
  )
}

function Cloud({ width, color = 'rgba(255,255,255,0.9)' }: { width: number; color?: string }) {
  const h = width * 0.36
  return (
    <View style={{ width, height: h * 1.5 }}>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h, borderRadius: h / 2, backgroundColor: color }} />
      <View style={[dot(h * 1.1, color), { position: 'absolute', left: width * 0.18, bottom: h * 0.3 }]} />
      <View style={[dot(h * 0.8, color), { position: 'absolute', left: width * 0.5, bottom: h * 0.35 }]} />
    </View>
  )
}
