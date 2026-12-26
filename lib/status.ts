// The Bitstring Status List at /status/1. An index counts as valid only once its image is signed: one that is still
// waiting, was given up or was revoked has its bit set. So a restart half-way leaves nothing valid by accident.
import { randomInt } from 'node:crypto'
import { gzipSync } from 'node:zlib'

import { STATUS_LIST_URL, VC_V2_CONTEXT_URL } from './config'
import { REGISTRY_NAME, signJwt } from './credential'
import { declarations } from './db'
import { issuerIdentity } from './identity'

export const LIST_SIZE = 131_072 // the smallest the specification allows
const VALID_MS = 24 * 60 * 60_000

export const randomIndex = () => randomInt(LIST_SIZE)

export function encodeList(indexes: Iterable<number>): string {
  const bits = Buffer.alloc(LIST_SIZE / 8)
  for (const i of indexes) bits[i >> 3]! |= 0x80 >> (i & 7) // the first index is the leftmost bit
  return `u${gzipSync(bits).toString('base64url')}`
}

export async function statusListJwt(now = new Date()): Promise<string> {
  const set = await declarations.find({ state: { $ne: 'active' } }, { projection: { statusIndex: 1 } }).toArray()
  return signJwt({
    '@context': [VC_V2_CONTEXT_URL],
    id: STATUS_LIST_URL,
    type: ['VerifiableCredential', 'BitstringStatusListCredential'],
    issuer: { id: (await issuerIdentity()).did, name: REGISTRY_NAME },
    validFrom: now.toISOString(),
    validUntil: new Date(now.getTime() + VALID_MS).toISOString(),
    credentialSubject: { id: `${STATUS_LIST_URL}#list`, type: 'BitstringStatusList', statusPurpose: 'revocation', encodedList: encodeList(set.map((d) => d.statusIndex)) },
  })
}
