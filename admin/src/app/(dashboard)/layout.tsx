'use client'

import { usePathname } from 'next/navigation'
import { useUIStore } from '@/store/ui.store'
import { AdminSidebar } from '@/components/layout/AdminSidebar'
import { AdminTopbar } from '@/components/layout/AdminTopbar'
import { DemoNotice } from '@/components/layout/DemoNotice'
import { AppMenu, AppTabs } from '@/components/layout/AppMenu'
import { AppDock } from '@/components/layout/AppDock'
import { PageFade } from '@/components/layout/PageFade'
import { AppTopbar } from '@/components/layout/AppTopbar'
import { KitRoot } from '@/components/kit'
import { NoDepartmentNotice } from '@/components/layout/NoDepartmentNotice'
import { DeleteModal } from '@/components/courses/DeleteModal'
import { Toaster } from '@/components/ui/Toaster'
import { ChatNotifier } from '@/components/chat/ChatNotifier'
import { InstallPopup } from '@/components/pwa/InstallPopup'
import { AdminGuard } from '@/components/auth/AdminGuard'
import { KeptFilters } from '@/components/layout/KeptFilters'
import { RootPortalHistoryBridge } from '@/components/RootPortalHistoryBridge'
import { MeetingOutcomeGate } from '@/components/meetings/MeetingOutcomeGate'
import { ClassOutcomeGate } from '@/components/live-classes/ClassOutcomeGate'

/* Pages built from kit blocks alone: these get the spacing between them from here. */
const REDESIGNED = new Set(['/'])

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const sidebarCollapsed = useUIStore(s => s.sidebarCollapsed), oldFrame = useUIStore(s => s.oldFrame), pathname = usePathname()
  const redesigned = REDESIGNED.has(pathname)

  /* ── Why the offset is CSS and not a JS media query ────────────────────
     This used to read `useIsMobile()` and animate `marginLeft` with framer.
     `useIsMobile` is false on the server AND on the first client render — it
     can only learn the real width from an effect — so on a phone the first
     paint put a 240px margin on a 375px screen, leaving 135px of content,
     and then sprang back to 0 once the effect landed. Every hard load
     thrashed.

     A `lg:` class has no such blind spot: it is already correct in the HTML
     the server sends. The collapse width rides on a custom property so the
     topbar (a sibling, not a child of <main>) can follow the same number,
     and the CSS transition keeps the collapse/expand slide. */
  return (
    <AdminGuard><KeptFilters>
      <RootPortalHistoryBridge />
      <div
        /* --dock: how much of a phone's bottom the bar takes. Anything fixed to the bottom, or as tall as the screen, allows for it. */
        className={oldFrame ? 'min-h-dvh bg-k-page' : 'min-h-dvh bg-k-page max-lg:[--dock:calc(61px+env(safe-area-inset-bottom))]'}
        style={{
          '--admin-sb': sidebarCollapsed ? '68px' : '240px',
        } as React.CSSProperties}
      >
        {oldFrame ? <AdminSidebar /> : <AppMenu />}
        <ChatNotifier />
        {oldFrame ? <AdminTopbar /> : <AppTopbar />}

        <main className="min-h-dvh pb-[var(--dock,0px)] pt-[60px] transition-[margin-left] duration-300 ease-out lg:ml-[var(--admin-sb)]">
          {!oldFrame && <AppTabs />}
          <DemoNotice />
          <PageFade>{redesigned ? (
            <KitRoot className="grid min-h-[calc(100dvh-60px-var(--dock,0px))] grid-cols-[minmax(0,1fr)] content-start gap-5 px-4 py-5 sm:px-6 sm:py-6">
              <NoDepartmentNotice kit />
              {children}
            </KitRoot>
          ) : (
            <div className="px-4 py-4 sm:px-6 sm:py-6">
              <NoDepartmentNotice />
              {children}
            </div>
          )}</PageFade>
        </main>
        {!oldFrame && <AppDock />}

        <DeleteModal />
        <Toaster />
        <InstallPopup />
        <MeetingOutcomeGate />
        <ClassOutcomeGate />
      </div>
    </KeptFilters></AdminGuard>
  )
}
