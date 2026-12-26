import context from '@/vocab/NoAiDeclaration-v1.json'

export const dynamic = 'force-static'
export const GET = () =>
  new Response(JSON.stringify(context, null, 2), { headers: { 'content-type': 'application/ld+json', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' } })
