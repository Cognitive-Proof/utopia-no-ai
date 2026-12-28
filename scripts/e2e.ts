// End to end, against a running development registry: npm run setup, npm run db, npm run build:signer,
// npm run dev:fakes, then npm run test:e2e. The wallet is credo-cawg's, with a certificate from the development CAWG
// root in data/, so it must run on the same machine and folder as the registry.
import assert from 'node:assert/strict'
import { createPublicKey, randomBytes } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

import { registryUrls } from '@cognitive-proof/credo-cawg'
import { compactVerify, decodeJwt } from 'jose'
import sharp from 'sharp'

import { ASSERTION_LABEL, imageId } from '../lib/credential'
import { contentHash, type ImageFormat } from '../lib/image'
import { signingPki } from '../lib/signing/pki'
import { readImage } from '../lib/signing/signer'
import type { JobView } from '../lib/signing/jobs'
import { testWallet } from './test-wallet'

const BASE = (process.env.PUBLIC_URL ?? 'http://localhost:4111').replace(/\/$/, '')
const TOKEN = process.env.ADMIN_TOKEN
assert.ok(TOKEN, 'ADMIN_TOKEN is not set: npm run setup')
const ok = (what: string) => console.log(`  ✓ ${what}`)

/** A new picture each time: noise, so no two runs share a hash. */
const picture = (format: 'jpeg' | 'png') => sharp(randomBytes(64 * 48 * 3), { raw: { width: 64, height: 48, channels: 3 } })[format]().toBuffer()

async function user(name: string) {
  const res = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ name, email: `${name.toLowerCase()}-${Date.now()}@example.test`, password: 'correct-horse-battery' }),
  })
  assert.equal(res.status, 200, 'sign-up (is it running with npm run dev:fakes?)')
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const req = (method: string, url: string, body?: BodyInit) => fetch(BASE + url, { method, headers: { cookie, origin: BASE }, body })
  const upload = (bytes: Uint8Array, filename: string, declared = 'yes') => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array(bytes)], filename))
    form.set('declared', declared)
    return req('POST', '/api/jobs', form)
  }
  const until = async (id: string, ...states: string[]): Promise<JobView> => {
    for (let i = 0; i < 200; i++) {
      const job: JobView = await (await req('GET', `/api/jobs/${id}`)).json()
      if (states.includes(job.state)) return job
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error(`the job never became ${states}`)
  }
  const start = async (bytes: Uint8Array, filename: string): Promise<JobView> => {
    const res = await upload(bytes, filename)
    const body = await res.json()
    assert.equal(res.status, 201, JSON.stringify(body))
    assert.equal(body.state, 'validating')
    return until(body.id, 'waiting', 'refused', 'failed')
  }
  return { req, upload, until, start }
}

async function registryKey() {
  const did = await (await fetch(`${BASE}/.well-known/did.json`)).json()
  return createPublicKey({ key: did.verificationMethod[0].publicKeyJwk, format: 'jwk' })
}
/** The bit of a credential on the published status list, as a verifier reads it. */
async function revoked(credential: string) {
  const { credentialStatus: entry } = decodeJwt(credential) as { credentialStatus: { statusListCredential: string; statusListIndex: string } }
  const { payload } = await compactVerify(await (await fetch(entry.statusListCredential)).text(), await registryKey())
  const list = JSON.parse(new TextDecoder().decode(payload))
  assert.equal(list.id, entry.statusListCredential)
  const bits = gunzipSync(Buffer.from(list.credentialSubject.encodedList.slice(1), 'base64url'))
  assert.equal(bits.length * 8, 131_072)
  const i = Number(entry.statusListIndex)
  return Boolean(bits[i >> 3]! & (0x80 >> (i & 7)))
}
const staff = (path: string, body?: unknown, token = TOKEN) =>
  fetch(`${BASE}/api/admin/declarations${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })

async function main() {
  const pki = await signingPki() // makes the development certificates, if nobody did yet
  const wallet = await testWallet()
  const alice = await user('Alice')
  const other = await user('Other')
  let last = { key: '', credential: '', original: Buffer.alloc(0), signed: Buffer.alloc(0) }

  for (const kind of ['png', 'jpeg'] as const) {
    const format: ImageFormat = `image/${kind}`
    const original = await picture(kind)
    const job = await alice.start(original, `holiday.${kind}`)
    assert.equal(job.state, 'waiting', job.error)
    assert.ok(job.checks.length === 4 && job.checks.every((c) => c.state === 'passed' && c.result))
    const signoff = await wallet.start(job.invitation!.url)
    assert.ok(signoff.request.purpose.includes('No generative AI') && signoff.request.purpose.includes(job.code))
    const announced = signoff.request.assertions.find((a) => a.label === ASSERTION_LABEL)!.content as { credential: string }
    assert.equal(await revoked(announced.credential), true)
    const outcome = await signoff.approve()
    assert.equal(outcome.status, 'signed')
    const done = await alice.until(job.id, 'signed', 'failed')
    assert.equal(done.state, 'signed', done.error)
    const key = done.record!.split('/').pop()!

    const file = await alice.req('GET', `/api/declarations/${key}/file`)
    assert.equal(file.status, 200)
    const signed = Buffer.from(await file.arrayBuffer())
    const store = await readImage(format, signed, pki.settings)
    assert.equal(store.validation_state, 'Trusted')
    const assertions = store.manifests[store.active_manifest!]!.assertions
    const { credential } = assertions.find((a) => a.label === ASSERTION_LABEL)!.data as { credential: string }
    assert.deepEqual(registryUrls(assertions.find((a) => a.label === 'cawg.registry')!.data as never), [`${BASE}/d/${key}`])

    const { payload } = await compactVerify(credential, await registryKey())
    const vc = JSON.parse(new TextDecoder().decode(payload))
    assert.equal(vc.credentialSubject.declaration.declaredBy.name, 'Alice')
    assert.equal(vc.credentialSubject.backing.backedBy.id, vc.issuer.id)
    assert.equal(vc.credentialSubject.id, imageId(contentHash(signed, format)))
    assert.equal(vc.credentialSubject.id, imageId(contentHash(original, format)))
    assert.equal(await revoked(credential), false)
    assert.ok((await sharp(signed).raw().toBuffer()).equals(await sharp(original).raw().toBuffer()))
    last = { key, credential, original, signed }
    ok(`${kind}: validated, approved in the wallet, and the credential in the file is Alice's, the registry's, for this image and not revoked`)
  }

  assert.equal((await other.req('GET', `/api/declarations/${last.key}/file`)).status, 404)
  const page = await (await fetch(`${BASE}/d/${last.key}`)).text()
  assert.ok(page.includes('Alice') && page.includes('Backed'))
  ok('others see the public record, not the file')

  const again = await alice.start(last.signed, 'again.jpeg')
  await (await wallet.start(again.invitation!.url)).approve()
  assert.equal((await alice.until(again.id, 'signed', 'failed')).state, 'signed')
  ok('an image that already has Content Credentials can be declared')

  const ai = await sharp(await picture('jpeg')).withExif({ IFD0: { ImageDescription: 'x\nSteps: 20, Sampler: Euler a' } }).jpeg().toBuffer()
  const no = await alice.start(ai, 'ai.jpg')
  assert.equal(no.state, 'refused')
  assert.match(no.error!, /metadata says that AI was used/)
  const cut = await alice.start((await picture('jpeg')).subarray(0, -900), 'cut.jpg')
  assert.equal(cut.state, 'refused')
  ok('refused: an image that says it is AI, and a damaged one')

  const declined = await alice.start(await picture('png'), 'no.png')
  const ask = await wallet.start(declined.invitation!.url)
  const { credential: unused } = ask.request.assertions.find((a) => a.label === ASSERTION_LABEL)!.content as { credential: string }
  await ask.decline()
  assert.equal((await alice.until(declined.id, 'declined', 'failed')).state, 'declined')
  assert.equal(await revoked(unused), true)
  assert.equal((await fetch(decodeJwt(unused).id as string)).status, 404)
  const cancelled = await alice.start(await picture('png'), 'cancel.png')
  await alice.req('DELETE', `/api/jobs/${cancelled.id}`)
  assert.equal((await alice.until(cancelled.id, 'failed')).error, 'Cancelled.')
  ok('declined or cancelled: its credential never counts')

  const unlisted = await testWallet({ revocationList: false })
  const unchecked = await alice.start(await picture('png'), 'unchecked.png')
  await (await unlisted.start(unchecked.invitation!.url)).approve().then(() => assert.fail('signed without a revocation list'), () => undefined)
  assert.match((await alice.until(unchecked.id, 'failed', 'signed')).error ?? '', /status of the certificate/)
  await unlisted.close()
  ok('refused: a certificate that doesn’t say where its revocation list is')

  assert.equal((await alice.upload(await picture('png'), 'x.png', 'no')).status, 400)
  assert.equal((await alice.upload(Buffer.from('not an image'), 'x.png')).status, 400)
  assert.equal((await alice.upload(new Uint8Array(21 * 1024 * 1024), 'big.png')).status, 413)
  assert.equal((await fetch(`${BASE}/api/jobs`, { method: 'POST', body: new FormData() })).status, 401)
  ok('refused: not declared, not an image, over 20 MB, signed out')

  assert.equal((await staff('', undefined, 'a-wrong-token-of-enough-length')).status, 401)
  assert.equal((await fetch(`${BASE}/api/admin/declarations`)).status, 401)
  assert.equal((await staff(`/${last.key}/revoke`, { reason: 'x' }, 'a-wrong-token-of-enough-length')).status, 401)
  const found = await (await staff(`?q=${last.key}`)).json()
  assert.ok(found.length === 1 && found[0].person === 'Alice' && found[0].signer.email === wallet.email && found[0].thumbnail.startsWith('data:image/jpeg'))
  assert.equal((await staff(`/${last.key}/revoke`, { reason: ' ' })).status, 400)
  assert.equal((await staff(`/${last.key}/revoke`, { reason: 'It was made with AI' })).status, 200)
  assert.equal((await staff(`/${last.key}/revoke`, { reason: 'Again' })).status, 400)
  assert.equal(await revoked(last.credential), true)
  assert.ok((await (await fetch(`${BASE}/d/${last.key}`)).text()).includes('It was made with AI'))
  assert.equal((await alice.req('GET', `/api/declarations/${last.key}/file`)).status, 404)
  ok('staff find it and revoke it with a reason; the status list and the record say so')

  for (const bytes of [last.original, last.signed]) {
    const retry = await other.start(bytes, 'retry.jpg')
    assert.equal(retry.state, 'refused')
    assert.match(retry.error!, /revoked before/)
  }
  ok('nobody can declare a revoked image again')
  await wallet.close()
}

main().then(
  () => (console.log('\nall passed'), process.exit(0)),
  (e) => (console.error('\nFAILED:', e), process.exit(1)),
)
