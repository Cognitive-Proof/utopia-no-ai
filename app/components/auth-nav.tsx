'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { signOut, useSession } from '@/lib/auth-client'

export function AuthNav() {
  const { data: session, isPending } = useSession()
  const router = useRouter()
  if (isPending) return <nav className="nav" />
  if (!session) {
    return (
      <nav className="nav">
        <Link href="/login" className="button button-sm">
          Sign in
        </Link>
      </nav>
    )
  }
  return (
    <nav className="nav">
      <Link href="/declare">Declare an image</Link>
      <Link href="/declarations">My images</Link>
      <span className="nav-user">{session.user.name}</span>
      <button
        className="button button-ghost button-sm"
        onClick={async () => {
          await signOut()
          router.push('/')
          router.refresh()
        }}
      >
        Sign out
      </button>
    </nav>
  )
}
