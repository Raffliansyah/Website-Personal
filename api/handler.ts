import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServerRuntime } from '../server/http/server-runtime.ts'

const runtime = createServerRuntime(
  process.env,
  record => console.info(JSON.stringify(record))
)

export default function handler(
  request: IncomingMessage,
  response: ServerResponse
) {
  const target = request.url ?? ''
  const queryIndex = target.indexOf('?')

  if (queryIndex !== -1) {
    const pathname = target.slice(0, queryIndex)
    const query = target.slice(queryIndex + 1)

    const validPath =
      /^\/api\/[a-z0-9/_-]+$/.test(pathname) &&
      !pathname.includes('//') &&
      !pathname.endsWith('/')

    const routePath = pathname.slice('/api/'.length)

    const matchingRewriteParameter =
      query === `path=${routePath}` ||
      query === `path=${encodeURIComponent(routePath)}`

    if (
      process.env.VERCEL === '1' &&
      validPath &&
      matchingRewriteParameter
    ) {
      request.url = pathname
    }

    console.info(JSON.stringify({
      event: 'vercel.routing',
      hasQuery: true,
      validPath,
      matchingRewriteParameter,
      normalized: request.url !== target
    }))
  }

  return runtime.handle(request, response)
}