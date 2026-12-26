import { redirect } from 'next/navigation'

import { currentUser } from '@/lib/auth'
import { STATEMENT } from '@/lib/config'

import { Declare } from './declare'

export const dynamic = 'force-dynamic'

export default async function DeclarePage() {
  const user = await currentUser()
  if (!user) redirect('/login?next=/declare')
  return (
    <>
      <h1>Declare an image</h1>
      <Declare name={user.name} statement={STATEMENT} />
    </>
  )
}
