// The Bitstring Status List, signed when it is asked for. Verifiers in a browser may read it.
import { VC_JWT } from '@/lib/credential'
import { statusListJwt } from '@/lib/status'

export const dynamic = 'force-dynamic'
export const GET = async () =>
  new Response(await statusListJwt(), { headers: { 'content-type': VC_JWT, 'cache-control': 'public, max-age=60', 'access-control-allow-origin': '*' } })
