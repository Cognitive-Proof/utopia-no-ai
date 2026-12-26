// The credential itself, as it is in the image. Whether it was revoked is on the status list.
import { VC_JWT } from '@/lib/credential'
import { publicDeclaration } from '@/lib/declarations'

export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const found = await publicDeclaration((await params).key)
  if (!found) return Response.json({ error: 'No such declaration' }, { status: 404 })
  return new Response(found.credential, { headers: { 'content-type': VC_JWT, 'access-control-allow-origin': '*' } })
}
