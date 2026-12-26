import type { Metadata } from 'next'
import Link from 'next/link'

import { AuthNav } from './components/auth-nav'
import './globals.css'

export const metadata: Metadata = {
  title: 'Utopia No-AI Registry',
  description: 'Declare that your image was made without generative AI. The registry backs you with a credential inside the image.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="header">
          <div className="wrap header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden />
              <span>
                <span className="brand-name">Utopia No-AI Registry</span>
                <span className="brand-sub">For images made without generative AI</span>
              </span>
            </Link>
            <AuthNav />
          </div>
        </header>
        <main className="wrap main">{children}</main>
        <footer className="footer">
          <div className="wrap">
            A test registry in Utopia World. Utopia is fictional: its credentials and certificates must never be trusted outside it.
          </div>
        </footer>
      </body>
    </html>
  )
}
