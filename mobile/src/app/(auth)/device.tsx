import { Image, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Button, Screen } from '@/components/ui'
import { Hero } from '@/components/hero'

/* A device refusal (DEVICE_PENDING / DEVICE_LIMIT / DEVICE_REVOKED) — the
   admin approves phones on the Devices page, same as browsers. The server's
   own sentence explains limit and revoked; pending gets the friendlier
   version with what to do next. */
export default function DeviceRefused() {
  const { t } = useTranslation()
  const { code, message } = useLocalSearchParams<{ code: string; message: string }>()
  const title = code === 'DEVICE_LIMIT' ? t('device.limitTitle') : code === 'DEVICE_REVOKED' ? t('device.revokedTitle') : t('device.pendingTitle')
  const body = code === 'DEVICE_PENDING' ? t('device.pendingBody') : (message ?? '')
  /* Waiting is amber, a full device list orange, removed access red. */
  const look = code === 'DEVICE_LIMIT' ? { icon: 'phone-portrait' as const, face: '#EA580C', lip: '#9A3412' }
    : code === 'DEVICE_REVOKED' ? { icon: 'ban' as const, face: '#DC2626', lip: '#991B1B' }
    : { icon: 'hourglass' as const, face: '#D97706', lip: '#92400E' }
  return (
    <Screen scroll={false}>
      <View style={{ alignItems: 'flex-start', marginTop: 24 }}>
        <Image source={require('../../../assets/icon.png')} style={{ width: 56, height: 56, borderRadius: 14 }} accessibilityIgnoresInvertColors />
      </View>
      <Hero icon={look.icon} face={look.face} lip={look.lip} title={title} body={body} />
      {code === 'DEVICE_PENDING' && <Button title={t('device.checkAgain')} onPress={() => router.back()} />}
      {code !== 'DEVICE_PENDING' && <Button variant="ghost" title={t('common.back')} onPress={() => router.back()} />}
    </Screen>
  )
}
