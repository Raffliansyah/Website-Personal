import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Pool, PoolClient } from 'pg'
import type { AuthRuntime } from '../auth/auth-runtime.ts'
import { runMedia } from '../media/runtime.ts'
import type { StorageProvider } from '../media/storage.ts'
import { runContent } from './content-runtime.ts'
import { withHostedDatabaseRole } from '../db/postgres.ts'
import { HttpError, readJsonObject, requireEmptyBody, requireOrigin, singleHeader } from './boundary.ts'

type Profile = {
  id: string
  lockVersion: number
  draftRevisionId: string | null
  latestSealedRevisionId?: string
  editVersion: number | null
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function createCmsRuntime(pool: Pool, auth: AuthRuntime, origin: string, storage?: StorageProvider) {
  return async (route: string, request: IncomingMessage) => {
    const write = request.method !== 'GET'
    if (write || singleHeader(request, 'origin') !== undefined) requireOrigin(request, origin)
    if (!write) requireEmptyBody(request)
    const session = await auth.session(request, write)
    if (!session) throw new HttpError('AUTH_REJECTED')

    const parent = [session.session_id, session.digest]
    const run = <T>(operation: (client: PoolClient) => Promise<T>) => withHostedDatabaseRole(pool, 'cms_operation_login', operation)
    const readProfile = async (client: PoolClient) =>
      (await client.query<{ profile: Profile | null }>('SELECT api.profile_admin_current($1,$2) AS profile', parent)).rows[0].profile

    if (route.startsWith('assets-')) return runMedia(route, request, run, session, auth, storage)

    if (route === 'import') {
      const body = await readJsonObject(request)
      const { source, kind, slug, sortOrder, payload } = body
      if (typeof source !== 'string' || !/^portfolio-v2:[a-z0-9:_-]{1,87}$/.test(source) ||
          typeof kind !== 'string' || !['profile', 'about', 'education', 'experience', 'project', 'skill', 'skill_category',
            'certification', 'organization', 'contact', 'site'].includes(kind) ||
          (slug !== null && (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) ||
          typeof sortOrder !== 'number' || !Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000 ||
          !payload || typeof payload !== 'object' || Array.isArray(payload)) throw new HttpError('INVALID_REQUEST')
      return run(async client => (await client.query('SELECT api.import_portfolio_draft($1,$2,$3,$4,$5,$6,$7) AS result',
        [...parent, source, kind, slug, sortOrder, payload])).rows[0].result)
    }

    if (route === 'dashboard') {
      return run(async client => (await client.query('SELECT api.cms_admin_dashboard($1,$2) AS dashboard', parent)).rows[0].dashboard)
    }
    if (!write && (route === 'media' || route === 'cv')) {
      return run(async client => (await client.query(
        'SELECT api.cms_asset_admin_list($1,$2,$3) AS result', [...parent, route])).rows[0].result)
    }
    if (route.startsWith('content-')) return runContent(request, session, auth, run)
    if (route !== 'profile') throw new HttpError('CMS_UNAVAILABLE')
    if (!write) {
      const profile = await run(readProfile)
      return { items: profile ? [profile] : [], page: 1, pageSize: 1, total: profile ? 1 : 0 }
    }

    const body = await readJsonObject(request)
    const operation = body.operationId
    if (typeof operation !== 'string' || !uuid.test(operation)) throw new HttpError('INVALID_REQUEST')
    const publish = body.action === 'publish'
    const unpublish = body.action === 'unpublish'
    const sensitive = publish || unpublish
    if (!sensitive && body.action !== (request.method === 'PATCH' ? 'save-draft' : 'create')) throw new HttpError('INVALID_REQUEST')
    const code = body.code
    if (sensitive && (request.method !== 'POST' || typeof code !== 'string' || !/^\d{6}$/.test(code))) {
      throw new HttpError('INVALID_REQUEST')
    }
    const profile = await run(readProfile)
    const creating = request.method === 'POST' && !sensitive
    if (creating ? profile : !profile || profile.id !== body.id || profile.lockVersion !== body.lockVersion) {
      throw new HttpError('CONFLICT')
    }
    if (publish && !profile?.draftRevisionId) throw new HttpError('CONFLICT')
    if (sensitive && session.recent_at.getTime() < Date.now() - 600_000) throw new HttpError('RECENT_AUTH_REQUIRED')
    const payload = sensitive ? null : body.payload
    if (!sensitive && (!payload || typeof payload !== 'object' || Array.isArray(payload))) throw new HttpError('INVALID_REQUEST')

    async function mutate(client: PoolClient, args: unknown[], fingerprint: Buffer, proof: string | null, id: string) {
      const result = await client.query(
        "SELECT api.profile_mutate($1,$2,$3,$4,$5,$6,statement_timestamp(),statement_timestamp()+interval '2 minutes',$7,$8,$9,$10,$11,$12,$13) AS result",
        [args[0], ...parent, proof, id, fingerprint, randomUUID(), ...args.slice(1)],
      )
      return result.rows[0].result
    }

    async function fingerprint(client: PoolClient, args: unknown[]) {
      const result = await client.query<{ fingerprint: Buffer }>('SELECT api.profile_fingerprint($1,$2,$3,$4,$5,$6,$7) AS fingerprint', args)
      return result.rows[0].fingerprint
    }

    if (sensitive && profile && typeof code === 'string') {
      const action = publish ? 'publish' : 'unpublish'
      const args = [action, profile.id, publish ? profile.draftRevisionId : null, publish ? profile.editVersion : null, profile.lockVersion, null, null]
      const hash = await run(client => fingerprint(client, args))
      const proof = await auth.authorizeAction(session.digest, action, profile.id, operation, hash, code)
      return run(client => mutate(client, args, hash, proof, operation))
    }

    return run(async client => {
      let current = profile
      if (current && !current.draftRevisionId) {
        const start = current.latestSealedRevisionId
          ? ['restore_revision', current.id, current.latestSealedRevisionId, null, current.lockVersion, null, null]
          : ['start', current.id, null, null, current.lockVersion, null, null]
        current = { ...current, ...await mutate(client, start, await fingerprint(client, start), null, randomUUID()) }
      }
      const args = [creating ? 'create' : 'edit', current?.id ?? null, current?.draftRevisionId ?? null,
        current?.editVersion ?? null, current?.lockVersion ?? null, 1, payload]
      return mutate(client, args, await fingerprint(client, args), null, operation)
    })
  }
}
