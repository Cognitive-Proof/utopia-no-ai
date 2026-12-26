import Link from 'next/link'
import { redirect } from 'next/navigation'

import { currentUser } from '@/lib/auth'
import { mine } from '@/lib/declarations'
import { KEPT_DAYS } from '@/lib/signing/store'

export const dynamic = 'force-dynamic'

export default async function Mine() {
  const user = await currentUser()
  if (!user) redirect('/login?next=/declarations')
  const list = await mine(user.id)
  return (
    <>
      <h1>My images</h1>
      {!list.length && (
        <p>
          You haven&apos;t declared any images yet. <Link href="/declare">Declare one</Link>
        </p>
      )}
      <div className="list">
        {list.map((d) => (
          <div className="card row spread" key={d._id}>
            <div>
              <strong>{d.filename}</strong>
              <div className="muted small">
                {d.signedAt?.toLocaleDateString('en-GB', { dateStyle: 'medium' })}
                {d.reason && ` · Revoked: ${d.reason}`}
              </div>
            </div>
            <div className="row">
              <span className={`pill ${d.state === 'active' ? 'pill-ok' : 'pill-accent'}`}>{d.state === 'active' ? 'Backed' : 'Revoked'}</span>
              <Link href={`/d/${d._id}`}>Record</Link>
              {d.state === 'active' && d.signedAt && Date.now() - d.signedAt.getTime() < KEPT_DAYS * 86_400_000 && <a href={`/api/declarations/${d._id}/file`}>Download</a>}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
