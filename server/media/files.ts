import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Pool } from 'pg'
import { pipeline } from 'node:stream/promises'
import type { AuthRuntime } from '../auth/auth-runtime.ts'
import { withHostedDatabaseRole } from '../db/postgres.ts'
import { exactPath, HttpError, requireEmptyBody, requireOrigin, singleHeader } from '../http/boundary.ts'
import type { AssetKind, StorageProvider } from './storage.ts'
import { assetUuid } from './storage.ts'
import { isMediaMime, mediaLimit } from './validate.ts'

const publicRoot = '/api/public/v1/assets/'
const adminRoot = '/api/admin/v1/cms/assets/file/'
const previewRoot = '/api/admin/v1/cms/assets/preview/'
type FileInfo = { id: string; kind: AssetKind; mime: unknown; size: number | string }

export const isAssetFilePath = (url: string | undefined) => url?.startsWith(publicRoot) || url?.startsWith(adminRoot) || url?.startsWith(previewRoot)

export function createAssetFiles(storage: StorageProvider | undefined, projection: Pool | undefined,
  admin: Pool | undefined, auth: AuthRuntime | undefined, origin: string | undefined) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader('Cache-Control', 'private, no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    response.setHeader('Referrer-Policy', 'no-referrer')
    try {
      const path = exactPath(request.url)
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET')
        throw new HttpError('METHOD_NOT_ALLOWED')
      }
      requireEmptyBody(request)
      if (!storage) throw new HttpError('CMS_UNAVAILABLE')
      let file: FileInfo | null
      const preview = path.startsWith(previewRoot)
      if (path.startsWith(adminRoot) || preview) {
        if (!admin || !auth || !origin) throw new HttpError('AUTH_UNAVAILABLE')
        if (singleHeader(request, 'origin') !== undefined) requireOrigin(request, origin)
        const current = await auth.session(request, false, false)
        if (!current) throw new HttpError('AUTH_REJECTED')
        const id = path.slice(preview ? previewRoot.length : adminRoot.length)
        if (!assetUuid.test(id)) throw new HttpError('NOT_FOUND')
        file = await withHostedDatabaseRole(admin, 'cms_operation_login', async client =>
          (await client.query<{ file: FileInfo | null }>('SELECT api.asset_admin_file($1,$2,$3) AS file',
            [current.session_id, current.digest, id])).rows[0].file)
      } else {
        if (!projection) throw new HttpError('CMS_UNAVAILABLE')
        const [type, value, id, extra] = path.slice(publicRoot.length).split('/')
        if (type === 'index' && (value === 'en' || value === 'id') && id === undefined) {
          const data = await withHostedDatabaseRole(projection, 'projection_login', async client =>
            (await client.query('SELECT api.public_asset_index($1) AS data', [value])).rows[0].data)
          response.setHeader('Content-Type', 'application/json; charset=utf-8')
          response.end(JSON.stringify(data))
          return
        }
        const locale = type === 'cv' ? value : null
        const asset = type === 'cv' ? id : value
        if (extra !== undefined || (type !== 'cv' && (type !== 'image' || id !== undefined)) ||
            (locale !== null && locale !== 'en' && locale !== 'id') || !asset || !assetUuid.test(asset)) throw new HttpError('NOT_FOUND')
        file = await withHostedDatabaseRole(projection, 'projection_login', async client =>
          (await client.query<{ file: FileInfo | null }>('SELECT api.public_asset_file($1,$2) AS file', [asset, locale])).rows[0].file)
      }
      if (!file) throw new HttpError('NOT_FOUND')
      const size = Number(file.size)
      if (!isMediaMime(file.mime) || !Number.isSafeInteger(size) || size < 1 || size > mediaLimit(file.mime)) throw new HttpError('CMS_UNAVAILABLE')
      const object = await storage.read(file.kind, file.id, false)
      if (Number(object.headers.get('content-length')) !== size || object.headers.get('content-encoding')) {
        await object.body?.cancel()
        throw new HttpError('CMS_UNAVAILABLE')
      }
      response.setHeader('Content-Type', file.mime)
      response.setHeader('Content-Length', size)
      if (file.kind === 'cv') response.setHeader('Content-Disposition', `${preview ? 'inline' : 'attachment'}; filename="portfolio-cv.pdf"`)
      if (preview) response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'self'")
      await pipeline(object.body!, response)
    } catch (cause) {
      if (response.headersSent) {
        response.destroy()
        return
      }
      const error = cause instanceof HttpError ? cause : new HttpError('CMS_UNAVAILABLE')
      response.removeHeader('Content-Length')
      response.removeHeader('Content-Disposition')
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.statusCode = error.status
      response.end(JSON.stringify({ error: { code: error.code, message: error.message } }))
    }
  }
}
