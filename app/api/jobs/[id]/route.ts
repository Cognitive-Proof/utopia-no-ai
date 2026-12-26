// A job in progress: where it is (the page asks every second or so), or cancel it.
import { NotFound } from '@/lib/errors'
import { json, withUser } from '@/lib/http'
import { cancelJob, getJob } from '@/lib/signing/jobs'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params
  return withUser(async (user) => {
    const job = getJob(user.id, id)
    if (!job) throw new NotFound('This has ended. Start again.')
    return json(job)
  })
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params
  return withUser(async (user) => {
    cancelJob(user.id, id)
    return new Response(null, { status: 204 })
  })
}
