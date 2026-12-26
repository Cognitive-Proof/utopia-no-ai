// MongoDB: Better Auth's users and sessions, and the declarations. No transactions, so Firestore's compatibility will do.
import { MongoClient, type Binary, type Collection } from 'mongodb'

import type { CheckResult } from './checks'
import { MONGODB_URI } from './config'

/**
 * pending: the credential exists, and the person hasn't signed the image yet. active: signed. abandoned: never signed.
 * revoked: withdrawn by the registry, for good. Only `active` counts as valid on the status list.
 */
export type DeclarationState = 'pending' | 'active' | 'abandoned' | 'revoked'

export type Declaration = {
  _id: string // the key in /d/{key}
  ownerId: string
  ownerName: string
  filename: string
  format: string
  /** SHA-256 (hex) of the image without its C2PA manifest: the same before and after signing. */
  contentHash: string
  statement: string
  checks: CheckResult[]
  statusIndex: number
  state: DeclarationState
  credential: string // VC-JWT
  thumbnail: Binary // JPEG, for staff
  createdAt: Date
  signedAt?: Date
  /** Who the wallet's certificate says signed. It can name somebody else than the Citizen Card did. */
  signer?: { name?: string; email?: string }
  revokedAt?: Date
  reason?: string
}

type Db = { client: MongoClient; ready: Promise<void> }
const g = globalThis as typeof globalThis & { __noAiDb?: Db }

function open(): Db {
  const client = new MongoClient(MONGODB_URI)
  const c = client.db().collection('declarations')
  const ready = (async () => {
    await client.connect()
    await c.createIndex({ statusIndex: 1 }, { unique: true })
    await c.createIndex({ ownerId: 1, createdAt: -1 })
    await c.createIndex({ state: 1, createdAt: -1 })
    await c.createIndex({ contentHash: 1 })
  })()
  ready.catch(() => undefined) // whoever awaits dbReady() gets the error
  return { client, ready }
}

const state = (g.__noAiDb ??= open())
export const db = state.client.db()
export const declarations: Collection<Declaration> = db.collection<Declaration>('declarations')
export const dbReady = () => state.ready
