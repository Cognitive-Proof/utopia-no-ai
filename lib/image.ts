// Reads the outer structure of JPEG and PNG files: their type, their metadata, and their hash without a C2PA manifest.
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'

import { InputError } from './errors'

export type ImageFormat = 'image/jpeg' | 'image/png'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
/** The JUMBF type of a C2PA manifest store. */
const C2PA_UUID = Buffer.from('6332706100110010800000aa00389b71', 'hex')
const MAX_INFLATED = 4 * 1024 * 1024

export function imageFormat(bytes: Buffer): ImageFormat {
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.subarray(0, 8).equals(PNG)) return 'image/png'
  throw new InputError('Choose a JPEG or PNG image')
}

type Part = { type: string; start: number; end: number; data: Buffer }

/** JPEG: the marker segments before the picture data. PNG: the chunks. */
function parts(bytes: Buffer, format: ImageFormat): Part[] {
  const out: Part[] = []
  if (format === 'image/png') {
    for (let at = 8; at < bytes.length; ) {
      if (at + 12 > bytes.length) throw new InputError('This image is damaged or incomplete')
      const end = at + 12 + bytes.readUInt32BE(at)
      if (end > bytes.length) throw new InputError('This image is damaged or incomplete')
      const type = bytes.toString('latin1', at + 4, at + 8)
      out.push({ type, start: at, end, data: bytes.subarray(at + 8, end - 4) })
      at = end
      if (type === 'IEND') return out
    }
    throw new InputError('This image is damaged or incomplete')
  }
  for (let at = 2; at + 4 <= bytes.length; ) {
    if (bytes[at] !== 0xff) break
    const marker = bytes[at + 1]!
    if (marker === 0xff) { at++; continue } // padding
    if (marker === 0xda) return out // the picture data starts
    const end = at + 2 + bytes.readUInt16BE(at + 2)
    if (end > bytes.length || end < at + 4) break
    out.push({ type: marker.toString(16), start: at, end, data: bytes.subarray(at + 4, end) })
    at = end
  }
  throw new InputError('This image is damaged or incomplete')
}

/** The parts that hold a C2PA manifest store. In a JPEG it is split over APP11 segments with the same box number. */
function manifestParts(all: Part[], format: ImageFormat): Part[] {
  if (format === 'image/png') return all.filter((p) => p.type === 'caBX')
  const jumbf = all.filter((p) => p.type === 'eb' && p.data.toString('latin1', 0, 2) === 'JP' && p.data.length > 8)
  const c2pa = new Set(jumbf.filter((p) => p.data.readUInt32BE(4) === 1 && p.data.subarray(0, 64).includes(C2PA_UUID)).map((p) => p.data.readUInt16BE(2)))
  return jumbf.filter((p) => c2pa.has(p.data.readUInt16BE(2)))
}

/** SHA-256 (hex) of everything but the C2PA manifest, so signing doesn't change it and any other change does. */
export function contentHash(bytes: Buffer, format: ImageFormat): string {
  const hash = createHash('sha256')
  let at = 0
  for (const p of manifestParts(parts(bytes, format), format)) {
    hash.update(bytes.subarray(at, p.start))
    at = p.end
  }
  return hash.update(bytes.subarray(at)).digest('hex')
}

const inflate = (b: Buffer) => {
  try {
    return inflateSync(b, { maxOutputLength: MAX_INFLATED })
  } catch {
    return Buffer.alloc(0)
  }
}

/** All the text an image's metadata may hold (EXIF, XMP, comments, PNG text), without picture data or C2PA manifests. */
export function metadataText(bytes: Buffer, format: ImageFormat): string {
  const all = parts(bytes, format)
  const skip = new Set(manifestParts(all, format))
  const texts: Buffer[] = []
  for (const p of all) {
    if (skip.has(p)) continue
    if (format === 'image/jpeg') {
      if (p.type === 'fe' || /^e[0-9a-f]$/.test(p.type)) texts.push(p.data)
    } else if (p.type === 'tEXt' || p.type === 'eXIf') texts.push(p.data)
    else if (p.type === 'zTXt' || p.type === 'iTXt') {
      const key = p.data.indexOf(0)
      if (key < 0) continue
      texts.push(p.data.subarray(0, key + 1))
      if (p.type === 'zTXt') texts.push(inflate(p.data.subarray(key + 2)))
      else {
        // keyword \0 compressed? method language \0 translated keyword \0 text
        const text = p.data.indexOf(0, p.data.indexOf(0, key + 3) + 1) + 1
        texts.push(p.data[key + 1] === 1 ? inflate(p.data.subarray(text)) : p.data.subarray(text))
      }
    }
  }
  // EXIF comments are often UTF-16: without the zero bytes, their ASCII reads the same
  return texts.map((t) => t.toString('latin1').replaceAll('\0', '')).join('\n')
}
