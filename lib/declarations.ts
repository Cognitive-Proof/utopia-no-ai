// The declarations in the database, from issuing to revoking.
import { randomBytes } from 'node:crypto'

import { Binary, MongoServerError } from 'mongodb'

import type { CheckResult } from './checks'
import { recordUrl, STATEMENT } from './config'
import { issueCredential } from './credential'
import { dbReady, declarations, type Declaration } from './db'
import { InputError, NotFound } from './errors'
import { randomIndex } from './status'

const KEY = /^[A-Za-z0-9_-]{16}$/

/** Issues the credential and stores it as `pending`. */
export async function createDeclaration(d: Pick<Declaration, 'ownerId' | 'ownerName' | 'filename' | 'format' | 'contentHash'> & { checks: CheckResult[]; thumbnail: Buffer }) {
  await dbReady() // two declarations must never share a status index
  for (let tries = 0; ; tries++) {
    const key = randomBytes(12).toString('base64url')
    const statusIndex = randomIndex()
    const createdAt = new Date()
    const credential = await issueCredential({ key, name: d.ownerName, statement: STATEMENT, format: d.format, contentHash: d.contentHash, statusIndex, checks: d.checks, at: createdAt })
    try {
      const doc: Declaration = { ...d, _id: key, thumbnail: new Binary(d.thumbnail), statement: STATEMENT, statusIndex, state: 'pending', credential, createdAt }
      await declarations.insertOne(doc)
      return doc
    } catch (e) {
      // Another declaration has this index
      if (!(e instanceof MongoServerError && e.code === 11000) || tries >= 20) throw e
    }
  }
}

export async function activate(key: string, signer: Declaration['signer']) {
  const done = await declarations.updateOne({ _id: key, state: 'pending' }, { $set: { state: 'active', signedAt: new Date(), signer: signer ?? {} } })
  if (!done.matchedCount) throw new Error('the declaration is no longer pending')
}
export const abandon = (key: string) => declarations.updateOne({ _id: key, state: 'pending' }, { $set: { state: 'abandoned' } })

/** One that was signed, revoked or not; null otherwise. */
export async function publicDeclaration(key: string) {
  return KEY.test(key) ? declarations.findOne({ _id: key, state: { $in: ['active', 'revoked'] } }) : null
}

export const mine = (ownerId: string) =>
  declarations.find({ ownerId, state: { $in: ['active', 'revoked'] } }, { projection: { thumbnail: 0, credential: 0 } }).sort({ createdAt: -1 }).limit(200).toArray()

export type StaffView = ReturnType<typeof staffView>
const staffView = (d: Declaration) => ({
  id: d._id,
  url: recordUrl(d._id),
  state: d.state,
  person: d.ownerName,
  signer: d.signer ?? {},
  filename: d.filename,
  contentHash: d.contentHash,
  signedAt: d.signedAt?.toISOString(),
  revokedAt: d.revokedAt?.toISOString(),
  reason: d.reason,
  checks: d.checks,
  thumbnail: `data:image/jpeg;base64,${Buffer.from(d.thumbnail.buffer).toString('base64')}`,
})

export async function staffList(search: string) {
  const query = search.trim().slice(0, 200)
  const like = { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
  const found = await declarations
    .find({
      state: { $in: ['active', 'revoked'] },
      ...(query ? { $or: [{ ownerName: like }, { filename: like }, { 'signer.name': like }, { 'signer.email': like }, { contentHash: query.toLowerCase() }, { _id: query.split('/').pop()! }] } : {}),
    })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()
  return found.map(staffView)
}

/** For good: there is no way back. The reason is public. */
export async function revoke(key: string, reason: unknown) {
  const text = typeof reason === 'string' ? reason.trim() : ''
  if (text.length < 3 || text.length > 300) throw new InputError('Give a reason, up to 300 characters')
  const done = await declarations.findOneAndUpdate({ _id: key, state: 'active' }, { $set: { state: 'revoked', revokedAt: new Date(), reason: text } }, { returnDocument: 'after' })
  if (done) return staffView(done)
  throw (await publicDeclaration(key)) ? new InputError('It is already revoked') : new NotFound('No such declaration')
}
