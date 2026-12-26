'use client'

import { useEffect, useState } from 'react'

import type { JobView } from '@/lib/signing/jobs'

import { CopyField } from '../components/copy-field'

const MAX_BYTES = 20 * 1024 * 1024
const STEPS = ['Scan the code with your wallet', 'Approve in the wallet', 'Put the credential in the image']
const STEP_OF: Partial<Record<JobView['state'], number>> = { waiting: 0, connected: 1, approved: 2 }
const TITLES: Partial<Record<JobView['state'], string>> = { refused: 'We can’t back this image', declined: 'Declined', failed: 'Not signed' }

export function Declare({ name, statement }: { name: string; statement: string }) {
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState('')
  const [declared, setDeclared] = useState(false)
  const [job, setJob] = useState<JobView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const id = job?.id
  const live = Boolean(job && (job.state === 'validating' || job.state in STEP_OF))

  useEffect(() => {
    if (!file) return setPreview('')
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  useEffect(() => {
    if (!id || !live) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const res = await fetch(`/api/jobs/${id}`, { cache: 'no-store' })
        const body = await res.json()
        if (stopped) return
        if (res.ok) setJob(body)
        else if (res.status < 500) {
          setJob(null)
          setError(body.error ?? 'This has ended. Start again.')
          return
        }
      } catch {
        // The network came and went: ask again
      }
      if (!stopped) timer = setTimeout(poll, 400)
    }
    timer = setTimeout(poll, 300)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [id, live])

  async function start(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!file) return setError('Choose an image first.')
    if (file.size > MAX_BYTES) return setError('The file is larger than 20 MB.')
    setBusy(true)
    try {
      const form = new FormData()
      form.set('file', file)
      form.set('declared', 'yes')
      const res = await fetch('/api/jobs', { method: 'POST', body: form })
      const body = await res.json().catch(() => ({}))
      if (res.ok) setJob(body)
      else setError(body.error ?? 'The upload failed. Try again.')
    } catch {
      setError('The upload failed. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  function again() {
    setJob(null)
    setFile(undefined)
    setDeclared(false)
  }
  async function cancel() {
    if (id) await fetch(`/api/jobs/${id}`, { method: 'DELETE' }).catch(() => undefined)
    setJob(null)
  }

  if (!job) {
    return (
      <form className="card form sign" onSubmit={start}>
        <label>
          Image
          <input type="file" accept="image/jpeg,image/png" disabled={busy} onChange={(e) => setFile(e.target.files?.[0])} />
        </label>
        <p className="muted small flush">JPEG or PNG, up to 20 MB.</p>
        {preview && <img className="preview" src={preview} alt="The image you chose" />}
        <label className="declare">
          <input type="checkbox" checked={declared} disabled={busy} onChange={(e) => setDeclared(e.target.checked)} />
          <span>
            I, {name}, declare: “{statement}”
          </span>
        </label>
        <p className="muted small flush">
          Your name goes into the image and its public record. We keep a small copy of the image for our staff. A false declaration will be revoked.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="button" disabled={busy || !file || !declared}>
            {busy ? 'Uploading…' : 'Declare'}
          </button>
        </div>
      </form>
    )
  }

  const picture = preview && <img className="preview" src={preview} alt={job.filename} />

  if (job.state === 'validating' || job.state === 'refused') {
    return (
      <div className="card sign">
        <div className="sign-scan">
          {picture}
          <div className="form">
            <h2 className="flush" aria-live="polite">
              {job.state === 'refused' ? TITLES.refused : 'The Utopia No-AI Registry is validating your declaration'}
            </h2>
            <ol className="sign-steps">
              {job.checks.map((c) => (
                <li key={c.id} data-state={c.state === 'passed' ? 'done' : c.state} aria-current={c.state === 'now' ? 'step' : undefined}>
                  <span>
                    {c.label}
                    {c.result && <small>{c.result}</small>}
                  </span>
                </li>
              ))}
            </ol>
            {job.error && (
              <p className="error" role="alert">
                {job.error}
              </p>
            )}
          </div>
        </div>
        <div>
          <button className="button button-ghost" onClick={job.state === 'refused' ? again : cancel}>
            {job.state === 'refused' ? 'Choose another image' : 'Cancel'}
          </button>
        </div>
      </div>
    )
  }

  if (job.state === 'signed') {
    return (
      <div className="card sign">
        <div className="sign-scan">
          {picture}
          <div className="form">
            <h2 className="flush">Declared and backed</h2>
            <p className="flush">
              {name} declares that no generative AI was used, and the Utopia No-AI Registry backs them. The credential is in the image.
            </p>
            {job.signer && (
              <p className="muted small flush">
                Signed with the certificate of {job.signer.name ?? job.signer.email}
                {job.signer.name && job.signer.email ? ` (${job.signer.email})` : ''}.
              </p>
            )}
            <div className="row">
              <a className="button" href={`/api/declarations/${job.record!.split('/').pop()}/file`}>
                Download the image
              </a>
              <a className="button button-ghost" href={job.record}>
                Public record
              </a>
            </div>
            <p className="muted small flush">The image can be downloaded for 7 days, from My images too.</p>
          </div>
        </div>
        <div>
          <button className="button button-ghost" onClick={again}>
            Declare another
          </button>
        </div>
      </div>
    )
  }

  const step = STEP_OF[job.state]
  if (step === undefined) {
    return (
      <div className="card sign" role="alert">
        <div>
          <h2 className="flush">{TITLES[job.state]}</h2>
          <p>{job.error}</p>
        </div>
        <div>
          <button className="button" onClick={() => setJob(null)}>
            Try again
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="card sign">
      <div>
        <h2 className="flush">The registry backs you. Now sign.</h2>
      </div>
      <div className="sign-scan">
        {job.invitation ? <div className="qr" role="img" aria-label="Invitation for your wallet" dangerouslySetInnerHTML={{ __html: job.invitation.qr }} /> : picture}
        <div className="form">
          <ol className="sign-steps" aria-live="polite">
            {STEPS.map((text, i) => (
              <li key={text} data-state={i < step ? 'done' : i === step ? 'now' : 'later'} aria-current={i === step ? 'step' : undefined}>
                {text}
              </li>
            ))}
          </ol>
          {step < 2 && (
            <div>
              <div className="muted small">Your wallet shows this code. If it doesn&apos;t match, decline.</div>
              <div className="match-code">{job.code}</div>
            </div>
          )}
          {job.invitation && <CopyField value={job.invitation.url} label="Invitation link" />}
          {job.invitation && (
            <p className="muted small flush">
              Your wallet needs a certificate from the <a href="https://ca.utopia-world.dev">Utopia Certificate Authority</a>.
            </p>
          )}
        </div>
      </div>
      <div>
        <button className="button button-ghost" onClick={cancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
