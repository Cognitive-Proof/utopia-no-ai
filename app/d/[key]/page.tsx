// The public record of a declaration. The image's cawg.registry assertion links here.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { imageId, REGISTRY_NAME } from '@/lib/credential'
import { publicDeclaration } from '@/lib/declarations'

export const dynamic = 'force-dynamic'
// It names a person: for whoever has the image, not for search engines
export const metadata: Metadata = { title: 'Declaration · Utopia No-AI Registry', robots: { index: false } }

const day = (d?: Date) => d?.toLocaleDateString('en-GB', { dateStyle: 'long' })

export default async function Record({ params }: { params: Promise<{ key: string }> }) {
  const d = await publicDeclaration((await params).key)
  if (!d) notFound()
  const revoked = d.state === 'revoked'
  return (
    <article className="record">
      <span className={`pill ${revoked ? 'pill-accent' : 'pill-ok'}`}>{revoked ? 'Revoked' : 'Backed'}</span>
      <h1>{revoked ? 'The registry no longer backs this declaration' : `${d.ownerName} declares that no AI was used`}</h1>
      {revoked && (
        <div className="banner">
          Revoked on {day(d.revokedAt)}: {d.reason}
        </div>
      )}
      <blockquote>“{d.statement}”</blockquote>
      <p className="muted">
        Declared by {d.ownerName} on {day(d.signedAt)}{revoked ? '' : `, and backed by the ${REGISTRY_NAME}`}.
      </p>
      <h2>What the registry checked</h2>
      <ul>
        {d.checks.map((c) => (
          <li key={c.id}>
            {c.label}. <span className="muted">{c.result}</span>
          </li>
        ))}
      </ul>
      <p className="muted small">These checks read what the file says about itself. The registry did not analyse the picture for signs of AI.</p>
      <h2>For verifiers</h2>
      <p>
        This record is for one exact image. <a href={`/d/${d._id}/credential`}>Credential</a> · <a href="/status/1">Status list</a>
      </p>
      <code className="hash">{imageId(d.contentHash)}</code>
    </article>
  )
}
