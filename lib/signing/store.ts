// Where signed images wait to be downloaded: a Cloud Storage bucket (SIGNED_IMAGES_BUCKET), whose lifecycle rule deletes
// them after 7 days, or a folder in DATA_DIR for development. Each is under its owner's id, so that nobody else can ask
// for it, and nothing about it is kept in the database.
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { DATA_DIR } from '../config'

export const KEPT_DAYS = 7
const BUCKET = process.env.SIGNED_IMAGES_BUCKET
const DIR = path.join(DATA_DIR, 'signed-images')

export type StoredImage = { filename: string; format: string }
const SAFE = /^[A-Za-z0-9_-]{1,64}$/

function nameOf(ownerId: string, id: string) {
  if (!SAFE.test(ownerId) || !SAFE.test(id)) throw new Error('unexpected id')
  return `${ownerId}/${id}`
}

/** An access token for the service's own account, from Cloud Run's metadata server. */
async function token() {
  const res = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'metadata-flavor': 'Google' } })
  if (!res.ok) throw new Error(`no access token: HTTP ${res.status}`)
  return ((await res.json()) as { access_token: string }).access_token
}
const object = (name: string) => `https://storage.googleapis.com/storage/v1/b/${BUCKET}/o/${encodeURIComponent(name)}`

export async function putImage(ownerId: string, id: string, bytes: Uint8Array, image: StoredImage) {
  const name = nameOf(ownerId, id)
  if (!BUCKET) {
    if (process.env.NODE_ENV === 'production') throw new Error('SIGNED_IMAGES_BUCKET is not set')
    await sweep()
    await mkdir(path.dirname(path.join(DIR, name)), { recursive: true })
    await writeFile(path.join(DIR, `${name}.bin`), bytes)
    await writeFile(path.join(DIR, `${name}.json`), JSON.stringify(image))
    return
  }
  const boundary = `registry-${id}`
  const metadata = { name, contentType: image.format, cacheControl: 'private, no-store', metadata: { filename: image.filename } }
  const res = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${BUCKET}/o?uploadType=multipart`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await token()}`, 'content-type': `multipart/related; boundary=${boundary}` },
    body: Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\ncontent-type: ${image.format}\r\n\r\n`),
      bytes,
      Buffer.from(`\r\n--${boundary}--`),
    ]),
  })
  if (!res.ok) throw new Error(`could not store the signed image: HTTP ${res.status}`)
}

/** The image as a stream, or null once it is gone. */
export async function getImage(ownerId: string, id: string): Promise<(StoredImage & { body: BodyInit; size: number }) | null> {
  if (!SAFE.test(ownerId) || !SAFE.test(id)) return null
  const name = nameOf(ownerId, id)
  if (!BUCKET) {
    try {
      const image = JSON.parse(await readFile(path.join(DIR, `${name}.json`), 'utf8')) as StoredImage
      const bytes = await readFile(path.join(DIR, `${name}.bin`))
      return { ...image, body: new Uint8Array(bytes), size: bytes.length }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }
  const authorization = `Bearer ${await token()}`
  const info = await fetch(object(name), { headers: { authorization } })
  if (info.status === 404) return null
  if (!info.ok) throw new Error(`could not read the signed image: HTTP ${info.status}`)
  const { contentType, size, metadata } = (await info.json()) as { contentType: string; size: string; metadata?: { filename?: string } }
  const media = await fetch(`${object(name)}?alt=media`, { headers: { authorization } })
  if (media.status === 404) return null
  if (!media.ok || !media.body) throw new Error(`could not read the signed image: HTTP ${media.status}`)
  return { filename: metadata?.filename ?? 'signed-image.jpg', format: contentType, body: media.body, size: Number(size) }
}

/** Development: what the bucket's lifecycle rule does in production. */
async function sweep() {
  for (const owner of await readdir(DIR).catch(() => [])) {
    for (const file of await readdir(path.join(DIR, owner)).catch(() => [])) {
      const full = path.join(DIR, owner, file)
      if (Date.now() - (await stat(full)).mtimeMs > KEPT_DAYS * 86_400_000) await rm(full, { force: true })
    }
  }
}
