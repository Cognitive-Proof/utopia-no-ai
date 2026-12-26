// The signed image, for whoever declared it, until it is deleted (7 days).
import { publicDeclaration } from '@/lib/declarations'
import { NotFound } from '@/lib/errors'
import { withUser } from '@/lib/http'
import { getImage } from '@/lib/signing/store'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return withUser(async (user) => {
    const declaration = await publicDeclaration(id)
    if (declaration?.ownerId !== user.id) throw new NotFound('No such image')
    if (declaration.state === 'revoked') throw new NotFound('This declaration was revoked, so its image can’t be downloaded.')
    const image = await getImage(user.id, id)
    if (!image) throw new NotFound('This file is gone: signed images are kept for 7 days.')
    const ascii = image.filename.replace(/[^\x20-\x7e]|["\\%]/g, '_')
    return new Response(image.body, {
      headers: {
        'content-type': image.format,
        'content-length': String(image.size),
        'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(image.filename)}`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  })
}
