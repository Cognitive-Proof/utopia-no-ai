'use client'

import { useState } from 'react'

import type { StaffView } from '@/lib/declarations'

/** The token stays in this page's memory: a reload asks for it again. */
export function Admin() {
  const [token, setToken] = useState('')
  const [search, setSearch] = useState('')
  const [list, setList] = useState<StaffView[] | null>(null)
  const [revoking, setRevoking] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function ask<T>(url: string, body?: unknown): Promise<T | undefined> {
    setBusy(true)
    setError('')
    try {
      const res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${token.trim()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
      const answer = await res.json()
      if (res.ok) return answer
      setError(answer.error ?? 'That did not work. Try again.')
    } catch {
      setError('The registry is not answering. Try again.')
    } finally {
      setBusy(false)
    }
  }
  async function load(e?: React.FormEvent) {
    e?.preventDefault()
    const found = await ask<StaffView[]>(`/api/admin/declarations?q=${encodeURIComponent(search)}`)
    if (found) setList(found)
  }
  async function revoke(e: React.FormEvent) {
    e.preventDefault()
    const done = await ask<StaffView>(`/api/admin/declarations/${revoking}/revoke`, { reason })
    if (!done) return
    setList((l) => l && l.map((d) => (d.id === done.id ? done : d)))
    setRevoking('')
    setReason('')
  }
  const problem = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )

  if (!list) {
    return (
      <form className="card form auth" onSubmit={load}>
        <label>
          Staff token
          <input type="password" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        {problem}
        <div>
          <button className="button" disabled={busy}>
            Open
          </button>
        </div>
      </form>
    )
  }
  return (
    <>
      <form className="row search" onSubmit={load}>
        <input type="search" aria-label="Search declarations" placeholder="Name, email, file name or record link" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="button" disabled={busy}>
          Search
        </button>
      </form>
      {!revoking && problem}
      {!list.length && <p>No declarations found.</p>}
      <div className="list">
        {list.map((d) => (
          <div className="card staff" key={d.id}>
            <img src={d.thumbnail} alt={d.filename} />
            <div className="form">
              <div className="row">
                <strong>{d.person}</strong>
                <span className={`pill ${d.state === 'active' ? 'pill-ok' : 'pill-accent'}`}>{d.state === 'active' ? 'Backed' : 'Revoked'}</span>
              </div>
              <div className="small">
                {d.filename} · {d.signedAt && new Date(d.signedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
              </div>
              <div className="small muted">Certificate: {[d.signer.name, d.signer.email].filter(Boolean).join(', ') || 'names nobody'}</div>
              {d.reason && <div className="small">Revoked: {d.reason}</div>}
              <div className="row">
                <a href={d.url} target="_blank" rel="noreferrer">
                  Public record
                </a>
                {d.state === 'active' && revoking !== d.id && (
                  <button className="button button-ghost button-sm" onClick={() => (setRevoking(d.id), setReason(''), setError(''))}>
                    Revoke
                  </button>
                )}
              </div>
              {revoking === d.id && (
                <form className="form" onSubmit={revoke}>
                  <label>
                    Reason (anyone can read it)
                    <input required minLength={3} maxLength={300} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
                  </label>
                  {problem}
                  <div className="row">
                    <button className="button button-sm" disabled={busy}>
                      Revoke for good
                    </button>
                    <button type="button" className="button button-ghost button-sm" onClick={() => setRevoking('')}>
                      Keep
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ))}
      </div>
      {list.length === 50 && <p className="muted small">Showing the latest 50. Search to find others.</p>}
    </>
  )
}
