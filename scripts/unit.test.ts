// Reading files, without a server or a database: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'

import jsonld from 'jsonld'
import sharp from 'sharp'

import { CONTEXT_URL, VC_V2_CONTEXT_URL } from '../lib/config'
import { credentialFor, imageId } from '../lib/credential'
import { didDocumentFor } from '../lib/identity'
import { contentHash, imageFormat, metadataText } from '../lib/image'
import { aiMarker } from '../lib/markers'

const picture = sharp({ create: { width: 60, height: 40, channels: 3, background: '#3a7' } })
const jpeg = await picture.clone().jpeg().toBuffer()
const png = await picture.clone().png().toBuffer()

function chunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(8 + body.length)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), 4 + body.length)
  return out
}
/** After the PNG header chunk, or after the JPEG's start. */
const pngWith = (...c: Buffer[]) => Buffer.concat([png.subarray(0, 33), ...c, png.subarray(33)])
function jpegWith(marker: number, data: Buffer) {
  const head = Buffer.from([0xff, marker, 0, 0])
  head.writeUInt16BE(data.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), head, data, jpeg.subarray(2)])
}
const markerIn = (bytes: Buffer) => aiMarker(metadataText(bytes, imageFormat(bytes)))

test('tells JPEG and PNG from anything else', () => {
  assert.equal(imageFormat(jpeg), 'image/jpeg')
  assert.equal(imageFormat(png), 'image/png')
  assert.throws(() => imageFormat(Buffer.from('GIF89a, not one of ours')), /JPEG or PNG/)
})

test('a plain image has no AI marker', () => {
  assert.equal(markerIn(jpeg), undefined)
  assert.equal(markerIn(png), undefined)
  assert.equal(markerIn(jpegWith(0xe1, Buffer.from('Exif\0\0Canon EOS R5, Adobe Photoshop 26.0'))), undefined)
})

test('finds AI markers wherever metadata can be', () => {
  const settings = 'a cat in a hat\nSteps: 20, Sampler: Euler a, CFG scale: 7'
  const xmp = '<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>'
  assert.ok(markerIn(pngWith(chunk('tEXt', Buffer.from(`parameters\0${settings}`)))))
  assert.ok(markerIn(pngWith(chunk('zTXt', Buffer.concat([Buffer.from('parameters\0\0'), deflateSync(settings)])))))
  assert.ok(markerIn(pngWith(chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\0\0\0\0'), Buffer.from(xmp)])))))
  assert.ok(markerIn(pngWith(chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\x01\0\0\0'), deflateSync(xmp)])))))
  assert.ok(markerIn(pngWith(chunk('tEXt', Buffer.from('prompt\0{"3":{"class_type": "KSampler"}}')))))
  assert.ok(markerIn(jpegWith(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${xmp}`))))
  assert.ok(markerIn(jpegWith(0xe1, Buffer.concat([Buffer.from('Exif\0\0UNICODE\0'), Buffer.from(settings, 'utf16le')]))))
  assert.ok(markerIn(jpegWith(0xfe, Buffer.from('Made with Midjourney'))))
})

test('the content hash leaves out the C2PA manifest and nothing else', () => {
  assert.equal(contentHash(pngWith(chunk('caBX', Buffer.from('a manifest'))), 'image/png'), contentHash(png, 'image/png'))
  assert.notEqual(contentHash(pngWith(chunk('tEXt', Buffer.from('Title\0x'))), 'image/png'), contentHash(png, 'image/png'))
  const uuid = Buffer.from('6332706100110010800000aa00389b71', 'hex')
  const segment = (n: number, z: number, content: Buffer) => {
    const head = Buffer.alloc(16)
    head.write('JP')
    head.writeUInt16BE(n, 2)
    head.writeUInt32BE(z, 4)
    head.write('jumb', 12)
    return Buffer.concat([head, content])
  }
  assert.equal(contentHash(jpegWith(0xeb, segment(1, 1, uuid)), 'image/jpeg'), contentHash(jpeg, 'image/jpeg'))
  assert.notEqual(contentHash(jpegWith(0xeb, segment(1, 1, Buffer.from('another kind of JUMBF'))), 'image/jpeg'), contentHash(jpeg, 'image/jpeg'))
})

test('a file cut short is refused', () => {
  assert.throws(() => contentHash(png.subarray(0, png.length - 6), 'image/png'), /damaged/)
  assert.throws(() => contentHash(jpeg.subarray(0, 60), 'image/jpeg'), /damaged/)
})

test('every term in the credential is defined by its contexts', async () => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../vocab/${f}`, import.meta.url), 'utf8'))
  const contexts: Record<string, unknown> = { [VC_V2_CONTEXT_URL]: read('credentials-v2.jsonld'), [CONTEXT_URL]: read('NoAiDeclaration-v1.json') }
  const credential = credentialFor('did:web:no-ai.utopia-world.dev', {
    key: 'abc', name: 'Alice', statement: 's', format: 'image/png', contentHash: contentHash(png, 'image/png'), statusIndex: 7, checks: [{ id: 'x', label: 'l', result: 'r' }], at: new Date(),
  })
  const documentLoader = async (url: string) => {
    if (!contexts[url]) throw new Error(`unexpected ${url}`)
    return { documentUrl: url, document: contexts[url] as object, contextUrl: undefined }
  }
  // Safe mode throws on any term that would be dropped
  const quads = await jsonld.toRDF(credential as object, { documentLoader, safe: true, format: 'application/n-quads' } as never)
  assert.match(String(quads), /no-ai\.utopia-world\.dev\/vocab\/backedBy/)
  assert.match(imageId(contentHash(png, 'image/png')), /^ni:\/\/\/sha-256;[\w-]{43}$/)
})

test('the DID document has every published key, and says which is ours', () => {
  const did = 'did:web:no-ai.utopia-world.dev'
  const [old, own, next] = ['b2xk', 'b3du', 'bmV4dA'].map((x) => ({ kty: 'OKP' as const, crv: 'Ed25519' as const, x }))
  const alone = didDocumentFor(did, own!, ['certificate'])
  assert.equal(alone.kid, `${did}#key-1`)
  assert.deepEqual(alone.didDocument.assertionMethod, [`${did}#key-1`])

  const keys = [{ kid: 'key-1', ...old, x5c: ['old certificate'] }, { kid: 'key-2', ...own }, { kid: 'key-3', ...next, d: 'private' }]
  const { kid, didDocument } = didDocumentFor(did, own!, ['certificate'], JSON.stringify({ keys }))
  assert.equal(kid, `${did}#key-2`)
  assert.deepEqual(didDocument.assertionMethod, [1, 2, 3].map((n) => `${did}#key-${n}`))
  assert.deepEqual(
    didDocument.verificationMethod.map((m) => m.publicKeyJwk),
    [{ ...old, x5c: ['old certificate'] }, { ...own, x5c: ['certificate'] }, next],
  )
  // Never sign with a key that nobody can find, nor list two under one name
  assert.throws(() => didDocumentFor(did, own!, [], JSON.stringify({ keys: [keys[0]] })), /not in PUBLISHED_KEYS/)
  assert.throws(() => didDocumentFor(did, own!, [], JSON.stringify({ keys: [keys[0], { ...keys[1], kid: 'key-1' }] })), /same kid/)
})
