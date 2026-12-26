// Settings from the environment. Nothing here hard-codes the registry's own origin.
import path from 'node:path'

/** The registry's public origin, without a trailing slash: record URLs, the issuer DID and the status list come from it. */
export const PUBLIC_URL = (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 4111}`).replace(/\/$/, '')

export const MONGODB_URI = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27111/no-ai'

/** Where development keys and signed images are kept. */
export const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), 'data')

/** Identifiers, the same whatever origin the registry runs at. */
export const CONTEXT_URL = 'https://no-ai.utopia-world.dev/contexts/NoAiDeclaration/v1.jsonld'
export const VC_V2_CONTEXT_URL = 'https://www.w3.org/ns/credentials/v2'

export const recordUrl = (key: string) => `${PUBLIC_URL}/d/${key}`
export const STATUS_LIST_URL = `${PUBLIC_URL}/status/1`

/** What a person declares, word for word. Changing it needs a new credential version. */
export const STATEMENT = 'No generative AI was used to make or edit this image.'

export const ADMIN_TOKEN = process.env.ADMIN_TOKEN || undefined
if (ADMIN_TOKEN && ADMIN_TOKEN.length < 24) throw new Error('ADMIN_TOKEN needs at least 24 characters')

/** Utopia ID, the OpenID Connect provider that is the registry's only way to sign in. */
export const UTOPIA_ID = {
  issuer: (process.env.UTOPIA_ID_ISSUER ?? 'http://localhost:4102').replace(/\/$/, ''),
  clientId: process.env.UTOPIA_ID_CLIENT_ID ?? 'utopia-no-ai',
  clientSecret: process.env.UTOPIA_ID_CLIENT_SECRET,
}

const isLocal = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)

/** FAKE_LOGIN lets anyone be anyone, so it loads only outside production and with PUBLIC_URL on localhost. */
export const FAKE_LOGIN = Boolean(process.env.FAKE_LOGIN)
if (FAKE_LOGIN && process.env.NODE_ENV === 'production') throw new Error('FAKE_LOGIN is set in production: refusing to start')
if (FAKE_LOGIN && !isLocal(PUBLIC_URL)) throw new Error('FAKE_LOGIN needs PUBLIC_URL on localhost: refusing to start')
