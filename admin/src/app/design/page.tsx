import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DesignPreview } from './DesignPreview'

export const metadata: Metadata = { title: 'Design parts', robots: { index: false } }

/** The redesign's shared parts on made-up data. Never served in production. */
export default function DesignPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <DesignPreview />
}
