// Makes .env.local with random secrets for local work, unless there is one.
import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'

if (existsSync('.env.local')) console.log('.env.local exists: left as it is')
else {
  const secret = () => randomBytes(32).toString('hex')
  writeFileSync('.env.local', `BETTER_AUTH_SECRET=${secret()}\nADMIN_TOKEN=${secret()}\n`, { mode: 0o600 })
  console.log('made .env.local. ADMIN_TOKEN in it opens /admin')
}
