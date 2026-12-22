'use client'

import { useUIStore } from '@/store/ui.store'
import { Dashboard } from '@/components/dashboard/Dashboard'
import { OldDashboard } from '@/components/dashboard/OldDashboard'

export default function DashboardPage() {
  return useUIStore(s => s.oldFrame) ? <OldDashboard /> : <Dashboard />
}
