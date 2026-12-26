// What the registry checks before it backs a declaration. None of it proves that no AI was used: it finds images that
// say themselves that it was, and ones the registry has already turned its back on.
import sharp from 'sharp'

import { declarations } from './db'
import { contentHash, metadataText, type ImageFormat } from './image'
import { AI_SOURCE, aiMarker } from './markers'
import { readImage, type ManifestStore } from './signing/signer'

export type CheckResult = { id: string; label: string; result: string }
export type Upload = { bytes: Buffer; format: ImageFormat; settings: string }

/** The registry won't back this one; the message is for the person. */
export class Refused extends Error {}

export const MAX_PIXELS = 50_000_000

async function opens({ bytes }: Upload) {
  const meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).stats().then(() => sharp(bytes).metadata()).catch(() => null)
  if (!meta) throw new Refused('The image can’t be opened. It may be damaged or too large.')
  return `${meta.width} × ${meta.height} pixels`
}

async function credentials({ bytes, format, settings }: Upload) {
  let store: ManifestStore
  try {
    store = await readImage(format, bytes, settings)
  } catch (e) {
    if (/no JUMBF data found/i.test((e as Error).message)) return 'None in the file'
    throw new Refused('The image has Content Credentials that can’t be read.')
  }
  // Every manifest in the file, so the earlier versions and the parts it was made from too
  if (AI_SOURCE.test(JSON.stringify(store.manifests))) throw new Refused('Its Content Credentials say that AI was used.')
  const failed = store.validation_results?.activeManifest?.failure ?? []
  if (failed.some((f) => /^assertion\..*mismatch$/.test(f.code))) throw new Refused('The image was changed after its Content Credentials were made.')
  return 'Present, and they don’t mention AI'
}

async function metadata({ bytes, format }: Upload) {
  const marker = aiMarker(metadataText(bytes, format))
  if (marker) throw new Refused(`Its metadata says that AI was used: ${marker}.`)
  return 'No mention of AI'
}

async function history({ bytes, format }: Upload) {
  if (await declarations.findOne({ contentHash: contentHash(bytes, format), state: 'revoked' })) {
    throw new Refused('A declaration for this same image was revoked before.')
  }
  return 'Not revoked before'
}

export const CHECKS: { id: string; label: string; run: (upload: Upload) => Promise<string> }[] = [
  { id: 'opens', label: 'The image opens and is complete', run: opens },
  { id: 'credentials', label: 'Its Content Credentials don’t say AI', run: credentials },
  { id: 'metadata', label: 'Its metadata has no trace of an AI generator', run: metadata },
  { id: 'history', label: 'This image wasn’t revoked before', run: history },
]

/** A small JPEG of the image, for the wallet and for staff. Made here, so it shows what was uploaded. */
export const thumbnailOf = (bytes: Buffer) =>
  sharp(bytes, { limitInputPixels: MAX_PIXELS }).rotate().resize(400, 400, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 75 }).toBuffer()
