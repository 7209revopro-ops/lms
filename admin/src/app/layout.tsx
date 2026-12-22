import type { Metadata, Viewport } from 'next'
import { Providers } from './providers'
import { THEME_SCRIPT } from '@/components/kit/theme-script'
import { PwaRegister } from '@/components/PwaRegister'
import './globals.css'

export const metadata: Metadata = {
  title: { template: '%s — Delta Admin', default: 'Delta Institutions Admin' },
  description: 'Delta Institutions administration portal',
  /* Same Delta 'd' mark the client uses (client/public/icons/icone.png,
     copied in verbatim), not the generic blue-triangle icon.svg placeholder
     — a browser tab told the two apps apart only by which one had the real
     logo. */
  icons: {
    icon:     [{ url: '/icons/icone.png', type: 'image/png' }],
    shortcut: '/icons/icone.png',
    apple:    '/icons/icone.png',
  },
  manifest:        '/manifest.webmanifest',
  applicationName: 'Delta Institutions Admin',
  appleWebApp: {
    capable:        true,
    title:          'Delta Admin',
    statusBarStyle: 'default',
  },
}

export const viewport: Viewport = {
  themeColor:   'var(--k-link)',
  width:        'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* The script sets data-theme before React arrives, which React must not call a mistake. */}
      <body className="kit" suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <Providers>{children}</Providers>
        <PwaRegister />
      </body>
    </html>
  )
}
