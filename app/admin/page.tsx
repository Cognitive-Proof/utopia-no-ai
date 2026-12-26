import type { Metadata } from 'next'

import { ADMIN_TOKEN } from '@/lib/config'

import { Admin } from './admin'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Staff · Utopia No-AI Registry', robots: { index: false } }

export default function AdminPage() {
  return (
    <>
      <h1>Staff</h1>
      {ADMIN_TOKEN ? <Admin /> : <p>This page is off: ADMIN_TOKEN is not set.</p>}
    </>
  )
}
