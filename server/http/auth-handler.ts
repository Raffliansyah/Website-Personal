import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AuthRuntime } from '../auth/auth-runtime.ts'
import { SupabaseAuthProviderError } from '../auth/supabase-auth-provider.ts'
import type { RuntimeConfig } from '../config/runtime.ts'
import { exactPath, HttpError, readJsonObject, requireEmptyBody, requireOrigin, singleHeader } from './boundary.ts'

const sessionPath = '/api/admin/v1/auth/session'
const loginPath = '/api/admin/v1/auth/login'
const logoutPath = '/api/admin/v1/auth/logout'

type LogRecord = Readonly<{
  requestId: string
  event: 'bff.request'
  route: 'login' | 'session' | 'mfa' | 'logout' | 'unknown'
  status: number
  durationMs: number
  environment: RuntimeConfig['environment'] | 'unconfigured'
  errorCode?: HttpError['code']
}>

export type AnonymousSessionProbe = () => 'anonymous'

export function createAuthHandler(
  config: RuntimeConfig | undefined,
  log: (record: LogRecord) => void,
  probe?: AnonymousSessionProbe,
  runtime?: AuthRuntime,
) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    const requestId = randomUUID()
    const start = performance.now()
    let route: LogRecord['route'] = 'unknown'
    let status = 200
    let errorCode: HttpError['code'] | undefined
    let body: unknown

    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Request-Id', requestId)

    try {
      const path = exactPath(request.url)
      if (path !== sessionPath && path !== loginPath && path !== logoutPath && path !== '/api/admin/v1/auth/mfa') throw new HttpError('NOT_FOUND')
      route =
        path === sessionPath ? 'session' :
        path === loginPath ? 'login' :
        path === logoutPath ? 'logout' :
        'mfa'
      if (config && runtime && config.authentication === 'enabled') {
        const method = path === sessionPath ? 'GET' : 'POST'
        if (request.method !== method) {
          response.setHeader('Allow', method)
          throw new HttpError('METHOD_NOT_ALLOWED')
        }
        if (method === 'POST' || singleHeader(request, 'origin') !== undefined) requireOrigin(request, config.origin)
        if (method === 'GET') requireEmptyBody(request)
        body = await runtime.handle(path.split('/').at(-1) ?? '', request, response,
          method === 'POST' ? await readJsonObject(request) : {})
      } else if (path !== sessionPath) {
        if (request.method !== 'POST') {
          response.setHeader('Allow', 'POST')
          throw new HttpError('METHOD_NOT_ALLOWED')
        }
        if (config) requireOrigin(request, config.origin)
        throw new HttpError('AUTH_UNAVAILABLE')
      } else {
        if (request.method !== 'GET') {
          response.setHeader('Allow', 'GET')
          throw new HttpError('METHOD_NOT_ALLOWED')
        }
        requireEmptyBody(request)
        if (!config) throw new HttpError('AUTH_UNAVAILABLE')
        if (singleHeader(request, 'origin') !== undefined) requireOrigin(request, config.origin)
        if (config.environment !== 'local-test' || probe?.() !== 'anonymous') throw new HttpError('AUTH_UNAVAILABLE')
        body = { state: 'anonymous' }
      }
    } catch (cause) {
      const error = cause instanceof HttpError ? cause
        : cause instanceof SupabaseAuthProviderError && cause.kind === 'credentials_rejected'
          ? new HttpError('AUTH_REJECTED')
          : new HttpError(runtime ? 'AUTH_UNAVAILABLE' : 'INTERNAL_ERROR')
      status = error.status
      errorCode = error.code
      body = { error: { code: error.code, requestId, message: error.message } }
    }

    response.statusCode = status
    response.end(JSON.stringify(body))
    try {
      log({ requestId, event: 'bff.request', route, status, durationMs: Math.round(performance.now() - start),
        environment: config?.environment ?? 'unconfigured', errorCode })
    } catch {
      // A fault in the log sink cannot change an already determined response.
    }
  }
}
