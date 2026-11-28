import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { PoolClient } from 'pg'
import type { AuthRuntime } from '../auth/auth-runtime.ts'
import { HttpError, readJsonObject } from '../http/boundary.ts'
import { assetUuid } from './storage.ts'
import type { StorageProvider } from './storage.ts'
import { isMediaMime, mediaLimit, validateMedia } from './validate.ts'

export type RunCms = <T>(operation: (client: PoolClient) => Promise<T>) => Promise<T>

function uuid(value: unknown) {
  if (typeof value !== 'string' || !assetUuid.test(value)) throw new HttpError('INVALID_REQUEST')
  return value
}
function integer(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new HttpError('INVALID_REQUEST')
  return value
}
function text(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length > max || /\p{Cc}/u.test(value)) throw new HttpError('INVALID_REQUEST')
  return value.trim()
}
function bilingual(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError('INVALID_REQUEST')
  return Object.fromEntries(Object.entries(value).map(([locale, entry]) => {
    if (locale !== 'en' && locale !== 'id') throw new HttpError('INVALID_REQUEST')
    return [locale, text(entry, 1000)]
  }))
}

export async function runMedia(route: string, request: IncomingMessage, run: RunCms,
  session: NonNullable<Awaited<ReturnType<AuthRuntime['session']>>>, auth: AuthRuntime, storage?: StorageProvider) {
  async function query<T>(sql: string, ...params: unknown[]) {
    return run(async client => (await client.query<{ result: T }>(sql, [session.session_id, session.digest, ...params])).rows[0].result)
  }
  if (route === 'assets-cv-history') return query('SELECT api.cv_admin_history($1,$2) AS result')
  const body = await readJsonObject(request)
  switch (route) {
    case 'assets-list': {
      const { offset, search, kind } = body
      if (!['all', 'image', 'cv'].includes(typeof kind === 'string' ? kind : '')) throw new HttpError('INVALID_REQUEST')
      return query('SELECT api.asset_admin_list($1,$2,$3,$4,$5) AS result', integer(offset, 10000), text(search, 100), kind)
    }
    case 'assets-begin': {
      if (!storage) throw new HttpError('CMS_UNAVAILABLE')
      const { mime, size, name } = body
      if (!isMediaMime(mime)) throw new HttpError('INVALID_REQUEST')
      const number = integer(size, mediaLimit(mime))
      const filename = text(name, 255)
      if (!number || !filename || /[\\/]/.test(filename)) throw new HttpError('INVALID_REQUEST')
      const kind = mime === 'application/pdf' ? 'cv' : 'image'
      const { id } = await query<{ id: string }>('SELECT api.asset_upload_begin($1,$2,$3,$4,$5,$6) AS result', kind, filename, mime, number)
      return { id, url: await storage.signUpload(kind, id) }
    }
    case 'assets-finish': {
      if (!storage) throw new HttpError('CMS_UNAVAILABLE')
      const id = uuid(body.id)
      const claim = await query<{ ready: boolean; kind: 'image' | 'cv'; mime: unknown; size: number; epoch: number } | null>(
        'SELECT api.asset_upload_claim($1,$2,$3) AS result', id)
      if (!claim) throw new HttpError('CONFLICT')
      if (claim.ready) return { id }
      const { kind, mime, size, epoch } = claim
      if (!isMediaMime(mime) || size < 1 || size > mediaLimit(mime)) throw new HttpError('CMS_UNAVAILABLE')
      const complete = (hash: Buffer | null, width: number | null, height: number | null) =>
        query<boolean>('SELECT api.asset_upload_complete($1,$2,$3,$4,$5,$6,$7) AS result', id, epoch, hash, width, height)
      let data: Buffer
      let dimensions: ReturnType<typeof validateMedia>
      try {
        data = await storage.bytes(kind, id, true, size)
        dimensions = validateMedia(data, mime)
      } catch (error) {
        if (error instanceof HttpError && error.code === 'INVALID_REQUEST') await complete(null, null, null)
        throw error
      }
      const digest = createHash('sha256').update(data).digest()
      await storage.store(kind, id, mime, data, digest)
      if (!await complete(digest, dimensions.width, dimensions.height)) throw new HttpError('CONFLICT')
      return { id }
    }
    case 'assets-change': {
      if (typeof body.archive !== 'boolean') throw new HttpError('INVALID_REQUEST')
      const result = await query<boolean>('SELECT api.asset_admin_change($1,$2,$3,$4,$5,$6) AS result',
        uuid(body.id), bilingual(body.alt), bilingual(body.caption), body.archive)
      if (!result) throw new HttpError('CONFLICT')
      return { updated: true }
    }
    case 'assets-attach': {
      const { role } = body
      if (typeof role !== 'string' || !['profile_photo','project_thumbnail','project_gallery','certificate_image'].includes(role)) {
        throw new HttpError('INVALID_REQUEST')
      }
      const result = await query<boolean>('SELECT api.asset_attach($1,$2,$3,$4,$5,$6,$7) AS result',
        uuid(body.entity), integer(body.lock), body.asset === null ? null : uuid(body.asset), role, integer(body.position, 11))
      if (!result) throw new HttpError('CONFLICT')
      return { updated: true }
    }
    case 'assets-cv-create': {
      if (body.scope !== 'en' && body.scope !== 'id' && body.scope !== 'shared') throw new HttpError('INVALID_REQUEST')
      const id = await query('SELECT api.cv_admin_create($1,$2,$3,$4,$5) AS result', uuid(body.asset), body.scope, text(body.label, 120))
      return { id }
    }
    case 'assets-cv-publish': {
      const { action, scope, code } = body
      if ((action !== 'publish' && action !== 'unpublish') ||
          (scope !== 'en' && scope !== 'id' && scope !== 'shared') ||
          typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new HttpError('INVALID_REQUEST')
      if (session.recent_at.getTime() < Date.now() - 600_000) throw new HttpError('RECENT_AUTH_REQUIRED')
      const version = uuid(body.version)
      const operation = uuid(body.operation)
      const args = [action, version, scope, integer(body.en), integer(body.id)]
      const hash = await run(async client => (await client.query<{ hash: Buffer }>(
        'SELECT api.cv_fingerprint($1,$2,$3,$4,$5) AS hash', args)).rows[0].hash)
      const proof = await auth.authorizeAction(session.digest, action, version, operation, hash, code)
      const result = await query<boolean>('SELECT api.cv_admin_publish($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result',
        ...args, operation, proof)
      if (!result) throw new HttpError('CONFLICT')
      return { updated: true }
    }
    default: throw new HttpError('NOT_FOUND')
  }
}
