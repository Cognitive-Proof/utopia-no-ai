// Takes an image and the person's declaration: a multipart form with `file` and `declared=yes`.
import { InputError } from '@/lib/errors'
import { json, problem, withUser } from '@/lib/http'
import { MAX_IMAGE_BYTES, startJob } from '@/lib/signing/jobs'

export async function POST(req: Request) {
  return withUser(async (user) => {
    // Before reading any of it
    const length = Number(req.headers.get('content-length'))
    if (!length) return problem(411, 'The upload has no length')
    if (length > MAX_IMAGE_BYTES + 64 * 1024) return problem(413, 'The file is larger than 20 MB')
    const form = await req.formData().catch(() => {
      throw new InputError('The upload is not a form')
    })
    const file = form.get('file')
    if (!(file instanceof File)) throw new InputError('Choose an image')
    if (form.get('declared') !== 'yes') throw new InputError('Tick the declaration first')
    return json(startJob(user, { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) }), 201)
  })
}
