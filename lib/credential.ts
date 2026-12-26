// The credential: a W3C VC 2.0 as a VC-JWT. The person declares; the registry backs them by issuing it.
import { CompactSign } from 'jose'

import type { CheckResult } from './checks'
import { CONTEXT_URL, recordUrl, STATUS_LIST_URL, VC_V2_CONTEXT_URL } from './config'
import { IssuerNotCertified, issuerIdentity } from './identity'

export const REGISTRY_NAME = 'Utopia No-AI Registry'
export const VC_JWT = 'application/vc+jwt'
/** The C2PA assertion that carries the credential. */
export const ASSERTION_LABEL = 'dev.utopia-world.no-ai'

const seconds = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')
/** RFC 6920: names the image by its hash. */
export const imageId = (hashHex: string) => `ni:///sha-256;${Buffer.from(hashHex, 'hex').toString('base64url')}`

export type Facts = { key: string; name: string; statement: string; format: string; contentHash: string; statusIndex: number; checks: CheckResult[]; at: Date }

export function credentialFor(issuer: string, f: Facts) {
  return {
    '@context': [VC_V2_CONTEXT_URL, CONTEXT_URL],
    id: recordUrl(f.key),
    type: ['VerifiableCredential', 'NoAiDeclaration'],
    issuer: { id: issuer, name: REGISTRY_NAME },
    validFrom: seconds(f.at),
    credentialStatus: {
      id: `${STATUS_LIST_URL}#${f.statusIndex}`,
      type: 'BitstringStatusListEntry',
      statusPurpose: 'revocation',
      statusListIndex: String(f.statusIndex),
      statusListCredential: STATUS_LIST_URL,
    },
    credentialSubject: {
      id: imageId(f.contentHash),
      type: 'Image',
      mediaType: f.format,
      declaration: { type: 'Declaration', declaredBy: { type: 'Person', name: f.name }, statement: f.statement, declaredAt: seconds(f.at) },
      backing: {
        type: 'Backing',
        backedBy: { id: issuer, name: REGISTRY_NAME },
        check: f.checks.map((c) => ({ type: 'Check', name: c.label, result: c.result })),
        limits: 'The registry checked what the file says about itself. It did not analyse the picture for signs of AI.',
      },
    },
  }
}

export async function signJwt(credential: object): Promise<string> {
  const id = await issuerIdentity()
  if (!id.x5c.length) throw new IssuerNotCertified()
  return new CompactSign(new TextEncoder().encode(JSON.stringify(credential)))
    .setProtectedHeader({ alg: 'EdDSA', typ: 'vc+jwt', cty: 'vc', kid: id.kid, x5c: id.x5c })
    .sign(id.privateKey)
}

export const issueCredential = async (f: Facts) => signJwt(credentialFor((await issuerIdentity()).did, f))
