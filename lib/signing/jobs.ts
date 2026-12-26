// One image, from the upload to the signed file:
//   validating → waiting (for the wallet) → connected → approved → signed        or refused, declined, failed
//
// The registry checks the image, issues the credential, and asks the person's wallet to sign for the image with the
// credential in it. A job is kept in memory only: its image is there too, and the wallet's WebSocket ends at this
// process, so the registry runs as one instance. The declaration is in the database, and counts only once it's signed.
import { createHash, randomBytes, randomInt, sign } from 'node:crypto'

import { CawgSignoffRequester, SignoffDeclined, SignoffExpired, SignoffRefusal, SignoffWalletProblem } from '@cognitive-proof/credo-cawg'
import QRCode from 'qrcode'

import { CHECKS, Refused, thumbnailOf, type CheckResult } from '../checks'
import { PUBLIC_URL, recordUrl, STATEMENT } from '../config'
import { ASSERTION_LABEL, REGISTRY_NAME, VC_JWT } from '../credential'
import { abandon, activate, createDeclaration } from '../declarations'
import { Busy, InputError } from '../errors'
import type { User } from '../http'
import { IssuerNotCertified, issuerIdentity } from '../identity'
import { contentHash, imageFormat, type ImageFormat } from '../image'
import { didcommAgent } from './didcomm'
import { signingPki } from './pki'
import { signImage } from './signer'
import { putImage } from './store'

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
/** For the wallet to connect and the person to approve. */
const APPROVE_MS = 10 * 60_000
/** Each check stays on the page at least this long, so that people can read what is being checked. */
const CHECK_MS = Number(process.env.CHECK_MS ?? 700)
const KEEP_FINISHED_MS = 30 * 60_000
const MAX_OPEN = 20
const MAX_SIGNING = 3
const REGISTRY = 'cawg.registry'
const ACTIONS = 'c2pa.actions.v2'

export type JobState = 'validating' | 'waiting' | 'connected' | 'approved' | 'signed' | 'refused' | 'declined' | 'failed'
export type CheckView = { id: string; label: string; state: 'later' | 'now' | 'passed' | 'refused'; result?: string }
export type JobView = {
  id: string
  state: JobState
  filename: string
  checks: CheckView[]
  code: string
  invitation?: { url: string; qr: string }
  signer?: { name?: string; email?: string }
  record?: string
  error?: string
}
type Job = JobView & { ownerId: string; key?: string; signoff?: CawgSignoffRequester; finishedAt?: number; ended?: string }

const g = globalThis as typeof globalThis & { __noAiJobs?: Map<string, Job>; __noAiSigning?: { n: number } }
const jobs = (g.__noAiJobs ??= new Map())
const signing = (g.__noAiSigning ??= { n: 0 })

const finished = (job: Job) => ['signed', 'refused', 'declined', 'failed'].includes(job.state)
class Ended extends Error {}

/** Ends a job from this side: whatever it waits for stops, and the page shows `why`. */
function end(job: Job, why: string) {
  job.ended = why
  job.signoff?.close(why)
}
const goOn = (job: Job) => {
  if (job.ended) throw new Ended(job.ended)
}

function messageFor(job: Job, e: unknown): string {
  if (job.ended) return job.ended
  if (e instanceof Refused || e instanceof Busy || e instanceof SignoffWalletProblem || e instanceof IssuerNotCertified) return e.message
  if (e instanceof SignoffDeclined) return 'Declined in the wallet.'
  if (e instanceof SignoffExpired) return `${e.message}.`
  if (e instanceof SignoffRefusal) return `The wallet’s answer was refused: ${e.message}.`
  return 'The image could not be signed. Try again in a moment.'
}

const cleanName = (name: string) => name.replace(/\p{C}|[\\/"]/gu, ' ').trim().slice(0, 120) || 'image'
const signedName = (name: string, format: ImageFormat) => `${name.replace(/\.[A-Za-z0-9]{1,5}$/, '')}-no-ai${format === 'image/png' ? '.png' : '.jpg'}`

function view(job: Job): JobView {
  const { id, state, filename, checks, code, invitation, signer, key, error } = job
  return { id, state, filename, checks, code, ...(state === 'waiting' ? { invitation } : {}), signer, ...(state === 'signed' ? { record: recordUrl(key!) } : {}), error }
}

const own = (ownerId: string, id: string) => {
  const job = jobs.get(id)
  return job?.ownerId === ownerId ? job : undefined
}
export function getJob(ownerId: string, id: string): JobView | null {
  const job = own(ownerId, id)
  return job ? view(job) : null
}
export function cancelJob(ownerId: string, id: string) {
  const job = own(ownerId, id)
  if (job && !finished(job)) end(job, 'Cancelled.')
}

/** Takes an image and the person's declaration. The rest goes on by itself. */
export function startJob(user: User, file: { name: string; bytes: Buffer }): JobView {
  if (!file.bytes.length) throw new InputError('The file is empty')
  if (file.bytes.length > MAX_IMAGE_BYTES) throw new InputError('The file is larger than 20 MB')
  const format = imageFormat(file.bytes)

  for (const [id, job] of jobs) {
    if (job.finishedAt && Date.now() - job.finishedAt > KEEP_FINISHED_MS) jobs.delete(id)
    // One at a time for each person: a new one takes the place of one still going
    else if (job.ownerId === user.id && !finished(job)) end(job, 'Replaced by a newer image.')
  }
  if ([...jobs.values()].filter((j) => !finished(j)).length >= MAX_OPEN) throw new Busy('Too many images are being handled. Try again in a few minutes.')

  const job: Job = {
    id: randomBytes(16).toString('hex'),
    ownerId: user.id,
    state: 'validating',
    filename: cleanName(file.name),
    checks: CHECKS.map(({ id, label }) => ({ id, label, state: 'later' })),
    code: String(randomInt(10_000)).padStart(4, '0'),
  }
  jobs.set(job.id, job)
  void run(job, user, file.bytes, format)
    .catch(async (e: unknown) => {
      job.state = e instanceof Refused ? 'refused' : e instanceof SignoffDeclined ? 'declined' : 'failed'
      job.error = messageFor(job, e)
      if (job.state === 'failed' && !job.ended) console.warn(`job ${job.id} failed: ${e instanceof Error ? e.message : String(e)}`)
      if (job.key) await abandon(job.key)
      await job.signoff?.fail(e)
    })
    .catch((e: unknown) => console.warn(`job ${job.id}: could not clean up: ${(e as Error).message}`))
    .finally(() => {
      job.finishedAt = Date.now()
    })
  return view(job)
}

async function validate(job: Job, bytes: Buffer, format: ImageFormat, settings: string): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  for (const [i, check] of CHECKS.entries()) {
    goOn(job)
    const shown = job.checks[i]!
    shown.state = 'now'
    const [outcome] = await Promise.allSettled([check.run({ bytes, format, settings }), new Promise((r) => setTimeout(r, CHECK_MS))])
    if (outcome.status === 'rejected') {
      if (outcome.reason instanceof Refused) shown.state = 'refused'
      throw outcome.reason
    }
    shown.state = 'passed'
    shown.result = outcome.value
    results.push({ id: check.id, label: check.label, result: outcome.value })
  }
  return results
}

async function run(job: Job, user: User, bytes: Buffer, format: ImageFormat) {
  const pki = await signingPki()
  const checks = await validate(job, bytes, format, pki.settings)
  const [identity, agent, thumbnail] = await Promise.all([issuerIdentity(), didcommAgent(), thumbnailOf(bytes)])
  goOn(job)

  const hash = contentHash(bytes, format)
  const declaration = await createDeclaration({ ownerId: user.id, ownerName: user.name, filename: job.filename, format, contentHash: hash, checks, thumbnail })
  job.key = declaration._id
  const registry = { registries: [{ url: recordUrl(declaration._id) }] }
  const backed = { statement: STATEMENT, mediaType: VC_JWT, credential: declaration.credential }

  const signoff = (job.signoff = await CawgSignoffRequester.create(agent, {
    label: REGISTRY_NAME,
    goal: 'Declare that an image was made without generative AI',
    domain: `${PUBLIC_URL}/sign-off`,
    purpose: `You declare for ${job.filename}: “${STATEMENT}” The ${REGISTRY_NAME} backs you. Code ${job.code}`,
    requesterDid: identity.did,
    requesterKey: { kid: identity.kid, sign: async (data) => sign(null, data, identity.privateKey) },
    asset: { format, sha256: createHash('sha256').update(bytes).digest('base64url'), title: job.filename },
    thumbnail,
    assertions: [
      { label: ACTIONS, summary: `Opened by the ${REGISTRY_NAME}; the picture is unchanged` },
      { label: ASSERTION_LABEL, summary: `${declaration.ownerName} declares: ${STATEMENT}`, content: backed },
      { label: REGISTRY, summary: `Its public record is ${recordUrl(declaration._id)}`, content: registry },
    ],
    role: [],
    acceptedRoots: pki.cawgRoots,
    approvalMs: APPROVE_MS,
  }))
  goOn(job)
  job.invitation = { url: signoff.invitationUrl, qr: await QRCode.toString(signoff.invitationUrl, { type: 'svg', errorCorrectionLevel: 'L', margin: 2 }) }
  job.state = 'waiting'

  await signoff.connected()
  job.state = 'connected'
  const signer = await signoff.consent()
  job.signer = { name: /CN=([^,+]+)/.exec(signer.subject)?.[1], email: signer.emails[0] }
  job.state = 'approved'
  if (signing.n >= MAX_SIGNING) throw new Busy('Too many images are being signed. Try again in a minute.')
  signing.n++
  try {
    const { signed, identity: identityAssertion, store } = await signImage(
      format,
      bytes,
      {
        manifest: {
          title: job.filename,
          claim_generator_info: [{ name: REGISTRY_NAME, version: '1.0' }],
          assertions: [
            { label: ASSERTION_LABEL, data: backed, created: true },
            { label: REGISTRY, data: registry, created: true },
          ],
        },
        claimChainPem: pki.claimChainPem,
        claimKeyPem: pki.claimKeyPem,
        walletChain: signer.chain.map((c) => Buffer.from(c).toString('base64')),
        walletKey: Buffer.from(signer.publicKey).toString('base64'),
        referenced: [ACTIONS, ASSERTION_LABEL, REGISTRY],
        roles: [],
        checked: [ASSERTION_LABEL, REGISTRY],
        settings: pki.settings,
      },
      (toBeSigned, checked) => signoff.sign(toBeSigned, checked),
    )
    // Nothing leaves the registry that a validator wouldn't accept
    const results = store.validation_results?.activeManifest
    const succeeded = (results?.success ?? []).map((s) => s.code)
    const missing = ['signingCredential.trusted', 'assertion.dataHash.match', 'cawg.x509.credential.trusted'].filter((c) => !succeeded.includes(c))
    if (!results || results.failure.length || missing.length || store.validation_state === 'Invalid') {
      throw new Error(`the signed file did not validate: ${[...(results?.failure ?? []).map((f) => f.code), ...missing.map((c) => `no ${c}`)].join(', ')}`)
    }
    // The credential names the image by this hash
    if (contentHash(Buffer.from(signed), format) !== hash) throw new Error('signing changed more than the manifest')
    goOn(job)
    await putImage(user.id, declaration._id, signed, { filename: signedName(job.filename, format), format })
    await activate(declaration._id, job.signer)
    job.state = 'signed'
    await signoff.ack({ asset: signed, manifestLabel: store.active_manifest!, identity: identityAssertion }).catch((e: unknown) => console.warn('sign-off: the ack was not delivered:', (e as Error).message))
  } finally {
    signing.n--
  }
}
