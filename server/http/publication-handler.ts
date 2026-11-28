import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { exactPath, HttpError, requireEmptyBody } from './boundary.ts'

const routePrefix = '/api/public/v1/'
type Locale = 'en' | 'id'
type PublishedContentStore = (locale: Locale) => Promise<Readonly<Record<string, unknown>>>

type LogRecord = Readonly<{
  requestId: string
  event: 'bff.request'
  route: 'published-content' | 'published-profile' | 'unknown'
  status: number
  durationMs: number
  errorCode?: HttpError['code']
}>

export function createPublicationHandler(
  store: PublishedContentStore | undefined,
  log: (record: LogRecord) => void = () => undefined,
  profileStore?: PublishedContentStore,
) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    const requestId = randomUUID()
    const start = performance.now()
    let route: LogRecord['route'] = 'unknown'
    let status = 200
    let errorCode: HttpError['code'] | undefined
    let body: Readonly<Record<string, unknown>> | { error: { code: HttpError['code']; requestId: string; message: string } }

    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Request-Id', requestId)

    try {
      const path = exactPath(request.url)
      const contentMatch = /^\/api\/public\/v1\/content\/(en|id)$/.exec(path)
      const profileMatch = /^\/api\/public\/v1\/profile\/(en|id)$/.exec(path)
      const match = contentMatch ?? profileMatch
      if (!match) throw new HttpError('NOT_FOUND')
      route = profileMatch ? 'published-profile' : 'published-content'
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET')
        throw new HttpError('METHOD_NOT_ALLOWED')
      }
      requireEmptyBody(request)
      const projectionStore = profileMatch ? profileStore : store
      if (!projectionStore) throw new HttpError('CMS_UNAVAILABLE')
      const locale: Locale = match[1] === 'en' ? 'en' : 'id'
      const content = await projectionStore(locale)
      if (typeof content !== 'object' || content === null || Array.isArray(content)) {
        throw new HttpError('CMS_UNAVAILABLE')
      }
      body = content
    } catch (cause) {
      const error = cause instanceof HttpError ? cause : new HttpError('CMS_UNAVAILABLE')
      status = error.status
      errorCode = error.code
      body = { error: { code: error.code, requestId, message: error.message } }
    }

    response.statusCode = status
    response.end(JSON.stringify(body))
    try {
      log({ requestId, event: 'bff.request', route, status, durationMs: Math.round(performance.now() - start), errorCode })
    } catch {
      // Logging failures must not change the response.
    }
  }
}

export function isPublishedProjectionPath(target: string | undefined) {
  return target?.startsWith(`${routePrefix}content/`) === true ||
    target?.startsWith(`${routePrefix}profile/`) === true
}
