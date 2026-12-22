import { Appearance } from 'react-native'

/** At launch: tell the phone this app is light, so what the system draws for
    us (keyboard, date pickers, alerts, the tab bar) is light too, even on a
    phone in dark mode. Our own colours are fixed in theme/index.ts. */
export function lightOnly(): void {
  Appearance.setColorScheme('light')
}
