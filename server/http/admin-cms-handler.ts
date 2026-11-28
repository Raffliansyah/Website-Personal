import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { SupabaseAuthProviderError } from '../auth/supabase-auth-provider.ts'
import type { createCmsRuntime } from './cms-runtime.ts'
import { exactPath, HttpError } from './boundary.ts'

const prefix = '/api/admin/v1/cms'
const kinds = new Set([
  'about', 'experience', 'education', 'project', 'skill', 'skill_category',
  'certification', 'organization', 'contact', 'site',
])
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'

type Route = Readonly<{ allowed: readonly string[]; name: string }>

function resolveRoute(path: string): Route | undefined {
  const assetAction = /^\/api\/admin\/v1\/cms\/assets\/(list|begin|finish|change|attach|cv-history|cv-create|cv-publish)$/.exec(path)
  if (assetAction) return { allowed: [assetAction[1] === 'cv-history' ? 'GET' : 'POST'], name: `assets-${assetAction[1]}` }
  if (path === `${prefix}/import`) return { allowed: ['POST'], name: 'import' }
  if (path === `${prefix}/dashboard`) return { allowed: ['GET'], name: 'dashboard' }
  if (path === `${prefix}/content/reorder`) return { allowed: ['POST'], name: 'content-reorder' }
  if (path === `${prefix}/profile`) return { allowed: ['GET', 'POST', 'PATCH'], name: 'profile' }
  if (path === `${prefix}/security`) return { allowed: ['GET'], name: 'security' }

  const listPage = new RegExp(`^${prefix}/content/([a-z_]+)/page/([1-9][0-9]{0,2})$`).exec(path)
  if (listPage && kinds.has(listPage[1]) && Number(listPage[2]) <= 101) {
    return { allowed: ['GET'], name: `content-${listPage[1]}` }
  }

  const content = new RegExp(`^${prefix}/content/([a-z_]+)(?:/(${uuid})(?:/(history|preview|publish|unpublish|archive|restore|start|reorder))?)?$`).exec(path)
  if (content && kinds.has(content[1])) {
    if (!content[2]) return { allowed: ['GET', 'POST'], name: `content-${content[1]}` }
    if (!content[3]) return { allowed: ['GET', 'PATCH'], name: `content-${content[1]}-item` }
    if (content[3] === 'history') return { allowed: ['GET'], name: 'content-history' }
    return { allowed: ['POST'], name: `content-${content[3]}` }
  }

  const media = new RegExp(`^${prefix}/media(?:/(${uuid}))?(?:/(archive|restore))?$`).exec(path)
  if (media) {
    if (!media[1]) return { allowed: ['GET', 'POST'], name: 'media' }
    if (!media[2]) return { allowed: ['GET', 'PATCH', 'DELETE'], name: 'media-item' }
    return { allowed: ['POST'], name: `media-${media[2]}` }
  }

  const cv = new RegExp(`^${prefix}/cv(?:/(en|id)(?:/(history|activate|withdraw))?)?$`).exec(path)
  if (cv) {
    if (!cv[1]) return { allowed: ['GET', 'POST'], name: 'cv' }
    if (!cv[2]) return { allowed: ['GET'], name: 'cv-locale' }
    return { allowed: [cv[2] === 'history' ? 'GET' : 'POST'], name: `cv-${cv[2]}` }
  }

  return undefined
}

export function isAdminCmsPath(target: string | undefined) {
  return target?.startsWith(`${prefix}/`) ?? false
}

export function createAdminCmsHandler(log: (record: Readonly<{
  requestId: string
  event: 'bff.request'
  route: string
  status: number
  errorCode?: HttpError['code']
}>) => void = () => undefined, runtime?: ReturnType<typeof createCmsRuntime>) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    const requestId = randomUUID()
    let route = 'unknown'
    let outcome: unknown
    let status = 200
    let errorCode: HttpError['code'] | undefined
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Request-Id', requestId)

    try {
      const path = exactPath(request.url)
      const resolved = resolveRoute(path)
      if (!resolved) throw new HttpError('NOT_FOUND')
      route = resolved.name
      if (!resolved.allowed.includes(request.method ?? '')) {
        response.setHeader('Allow', resolved.allowed.join(', '))
        throw new HttpError('METHOD_NOT_ALLOWED')
      }
      if (!runtime) throw new HttpError('AUTH_UNAVAILABLE')
      outcome = await runtime(route, request)
    } catch (cause) {
      const sqlCode = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined
      const error = cause instanceof HttpError ? cause : new HttpError(sqlCode === '42501' || (cause instanceof SupabaseAuthProviderError && cause.kind === 'credentials_rejected') ? 'AUTH_REJECTED'
        : sqlCode === 'P0001' || sqlCode === '23505' || sqlCode === '23514' || sqlCode === '40001' ? 'CONFLICT'
          : sqlCode === '22023' ? 'INVALID_REQUEST' : 'CMS_UNAVAILABLE')
      status = error.status
      errorCode = error.code
      outcome = { error: { code: error.code, requestId, message: error.message } }
    }

    response.statusCode = status
    response.end(JSON.stringify(outcome))
    try {
      log({ requestId, event: 'bff.request', route, status, errorCode })
    } catch {
      // The response must not depend on telemetry availability.
    }
  }
}
