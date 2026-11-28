import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { PoolClient } from 'pg'
import type { AuthRuntime } from '../auth/auth-runtime.ts'
import { exactPath, HttpError, readJsonObject } from './boundary.ts'

type Row = {
  entityId: string
  kind: string
  slug: string | null
  lockVersion: number
  archivedAt: string | null
  publishedRevisionId: string | null
  draft: { id: string; editVersion: number; sortOrder: number; payload: unknown } | null
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export async function runContent(
  request: IncomingMessage,
  session: NonNullable<Awaited<ReturnType<AuthRuntime['session']>>>,
  auth: Pick<AuthRuntime, 'authorizeAction'>,
  run: <T>(operation: (client: PoolClient) => Promise<T>) => Promise<T>,
) {
  const [, , , , , namespace, kind, target, endpoint] = exactPath(request.url).split('/')
  if (namespace !== 'content' || !kind || kind === 'reorder') throw new HttpError('NOT_FOUND')
  const parent = [session.session_id, session.digest]
  if (request.method === 'GET' && (!target || target === 'page')) {
    const page = target === 'page' ? Number(endpoint) : 1
    if (!Number.isSafeInteger(page) || page < 1 || page > 101) throw new HttpError('INVALID_REQUEST')
    return run(async client => {
      const result = await client.query<{ result: { items: unknown[]; total: number } }>(
        'SELECT api.content_admin_list($1,$2,$3,NULL,100,$4) AS result', [...parent, kind, (page - 1) * 100])
      return { ...result.rows[0].result, page, pageSize: 100 }
    })
  }
  async function current() {
    const row = await run(async client => (await client.query<{ result: Row | null }>(
      'SELECT api.content_admin_read($1,$2,$3,false) AS result', [...parent, target])).rows[0].result)
    if (!row || row.kind !== kind) throw new HttpError('NOT_FOUND')
    return row
  }
  if (request.method === 'GET' && target) {
    const row = await current()
    if (endpoint === 'history') {
      return run(async client => (await client.query('SELECT api.content_admin_read($1,$2,$3,true) AS result', [...parent, target])).rows[0].result)
    }
    return { id: row.entityId, kind, slug: row.slug, lockVersion: row.lockVersion,
      status: row.archivedAt ? 'archived' : row.draft ? 'draft' : row.publishedRevisionId ? 'published' : 'unpublished',
      sortOrder: row.draft?.sortOrder, payload: row.draft?.payload }
  }

  if (request.method === 'DELETE') throw new HttpError('METHOD_NOT_ALLOWED')
  const requestedAction = endpoint === 'restore' ? 'restore_archive' : endpoint ??
    (request.method === 'PATCH' ? 'edit' : 'create')
  let action = requestedAction
  if (!['publish', 'unpublish', 'archive', 'restore_archive', 'start', 'reorder', 'edit', 'create'].includes(action) ||
      ((action === 'create') === Boolean(target))) throw new HttpError('INVALID_REQUEST')
  const body = await readJsonObject(request)
  const operation = body.operationId
  if (typeof operation !== 'string' || !uuid.test(operation)) throw new HttpError('INVALID_REQUEST')
  const row = target ? await current() : undefined
  if (row && row.lockVersion !== body.lockVersion) throw new HttpError('CONFLICT')

  let restoreRevision: string | null = null
  if (action === 'restore_archive' && row && !row.archivedAt) {
    if (row.draft || row.publishedRevisionId) throw new HttpError('CONFLICT')
    const history = await run(async client => (await client.query<{ result: { id: string; sealed_at: string | null }[] }>(
      'SELECT api.content_admin_read($1,$2,$3,true) AS result', [...parent, target])).rows[0].result)
    restoreRevision = history.find(revision => revision.sealed_at && uuid.test(revision.id))?.id ?? null
    if (!restoreRevision) throw new HttpError('NOT_FOUND')
    action = 'restore_revision'
  }
  const edits = action === 'edit' || action === 'create'
  const payload = edits ? body.payload : null
  if (edits && (!payload || typeof payload !== 'object' || Array.isArray(payload))) throw new HttpError('INVALID_REQUEST')
  const slug = action === 'create' && kind === 'project' ? body.slug : null
  if (slug !== null && (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120)) {
    throw new HttpError('INVALID_REQUEST')
  }
  const needsRevision = action === 'edit' || action === 'publish' || action === 'reorder'
  if (needsRevision && !row?.draft) throw new HttpError('CONFLICT')
  const edit = action === 'edit' || action === 'publish' ? row?.draft?.editVersion : null
  const sort = edits || action === 'reorder' ? body.sortOrder ?? row?.draft?.sortOrder ?? 0 : null
  if (sort !== null && (typeof sort !== 'number' || !Number.isInteger(sort) || sort < 0 || sort > 2147483647)) throw new HttpError('INVALID_REQUEST')

  const args = [action, kind, target ?? null, slug, needsRevision ? row?.draft?.id : restoreRevision, edit,
    row?.lockVersion ?? null, edits ? 1 : null, sort, payload]
  const hash = await run(async client => (await client.query<{ hash: Buffer }>(
    'SELECT api.content_fingerprint($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS hash', args)).rows[0].hash)
  let proof: string | null = null
  if (action === 'publish' || action === 'unpublish' || action === 'archive') {
    if (!target || typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) throw new HttpError('INVALID_REQUEST')
    if (session.recent_at.getTime() < Date.now() - 600_000) throw new HttpError('RECENT_AUTH_REQUIRED')
    proof = await auth.authorizeAction(session.digest, action, target, operation, hash, body.code)
  }
  return run(async client => (await client.query(
    "SELECT api.content_mutate($1,$2,$3,$4,$5,$6,statement_timestamp(),statement_timestamp()+interval '2 minutes',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) AS result",
    [action, ...parent, proof, operation, hash, randomUUID(), ...args.slice(1)])).rows[0].result)
}
