// Staff: revoke a declaration, for good. Body: { "reason": "…" }, which is public.
import { revoke } from '@/lib/declarations'
import { json, withStaff } from '@/lib/http'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return withStaff(req, async () => {
    const body = (await req.json().catch(() => null)) as { reason?: unknown } | null
    return json(await revoke(id, body?.reason))
  })
}
