// Staff: the latest declarations, or those that match ?q=.
import { staffList } from '@/lib/declarations'
import { json, withStaff } from '@/lib/http'

export const GET = (req: Request) => withStaff(req, async () => json(await staffList(new URL(req.url).searchParams.get('q') ?? '')))
