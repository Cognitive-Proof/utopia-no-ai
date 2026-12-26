// Small helpers shared by the route handlers.
import { createHash, timingSafeEqual } from 'node:crypto'

import { currentUser } from './auth'
import { ADMIN_TOKEN } from './config'
import { Busy, InputError, NotFound } from './errors'
import { IssuerNotCertified } from './identity'
import { ClaimSignerNotReady } from './signing/pki'

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
export const problem = (status: number, message: string) => json({ error: message }, status)

async function answer(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof InputError) return problem(400, e.message)
    if (e instanceof NotFound) return problem(404, e.message)
    if (e instanceof Busy || e instanceof IssuerNotCertified || e instanceof ClaimSignerNotReady) return problem(503, e.message)
    throw e
  }
}

export type User = { id: string; name: string }

export async function withUser(fn: (user: User) => Promise<Response>): Promise<Response> {
  const user = await currentUser()
  return user ? answer(() => fn(user)) : problem(401, 'Sign in first')
}

const digest = (s: string) => createHash('sha256').update(s).digest()

/** Staff only: `Authorization: Bearer <ADMIN_TOKEN>`. No cookie, so no other site can act through a staff browser. */
export async function withStaff(req: Request, fn: () => Promise<Response>): Promise<Response> {
  if (!ADMIN_TOKEN) return problem(404, 'The staff page is off: ADMIN_TOKEN is not set')
  const given = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!given || !timingSafeEqual(digest(given), digest(ADMIN_TOKEN))) return problem(401, 'That is not the staff token')
  return answer(fn)
}
