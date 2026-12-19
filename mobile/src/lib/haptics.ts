import * as Haptics from 'expo-haptics'
import { play } from './sound'

/* Light, meaningful vibration, each with its sound (lib/sound) — on a choice,
   a success, a refusal. Never on every tap. expo-haptics looks its native module up optionally, so on a build
   without it these simply do nothing; errors are swallowed for the same reason
   (a phone with haptics switched off rejects the call). */
const quietly = (p: Promise<void>) => { p.catch(() => {}) }

export const haptic = {
  /** A selection changed: a chip, a tab, a radio. */
  select: () => { play('select'); quietly(Haptics.selectionAsync()) },
  /** A light physical confirmation of a press that starts something. */
  tap: () => { play('tap'); quietly(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)) },
  /** Something worked: booked, submitted, completed. */
  success: () => { play('success'); quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)) },
  /** Refused or failed. */
  warning: () => { play('error'); quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)) },
  /** XP earned: a sparkle and a light double tap. */
  xp: () => { play('xp'); quietly(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)) },
  /** A new level: the fanfare and a strong success. */
  levelUp: () => { play('levelup'); quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)) },
}
