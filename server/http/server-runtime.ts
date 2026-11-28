import type { IncomingMessage, ServerResponse } from 'node:http'
import { parseHostedDevelopmentDatabaseConfig } from '../config/hosted-development.ts'
import { parseRuntimeConfig } from '../config/runtime.ts'
import {
  createHostedPostgresPool,
  createPostgresPool,
  parseLocalDatabaseConfig,
  withDatabaseRole,
  withHostedDatabaseRole,
} from '../db/postgres.ts'
import { createStorageProvider } from '../media/storage.ts'
import { createAssetFiles, isAssetFilePath } from '../media/files.ts'
import { createAuthRuntime } from '../auth/auth-runtime.ts'
import { createCmsRuntime } from './cms-runtime.ts'
import { createAuthHandler } from './auth-handler.ts'
import { createAdminCmsHandler, isAdminCmsPath } from './admin-cms-handler.ts'
import { createPublicationHandler, isPublishedProjectionPath } from './publication-handler.ts'

export function createServerRuntime(env: NodeJS.ProcessEnv, log: (record: unknown) => void = () => undefined) {
  const pools: ReturnType<typeof createPostgresPool>[] = []
  let runtime: ReturnType<typeof parseRuntimeConfig> | undefined
  try {
    runtime = parseRuntimeConfig(env)
  } catch {
    // Leave authentication unavailable when configuration is absent or invalid.
  }

  let authRuntime: ReturnType<typeof createAuthRuntime> | undefined
  let cmsRuntime: ReturnType<typeof createCmsRuntime> | undefined
  let assetFiles = createAssetFiles(undefined, undefined, undefined, undefined, undefined)
  let publication: ReturnType<typeof createPublicationHandler>
  try {
    const hostedDatabase = parseHostedDevelopmentDatabaseConfig(env)
    const localDatabase = parseLocalDatabaseConfig(env)
    if (hostedDatabase && localDatabase) throw new Error('Database modes conflict')
    const pool = hostedDatabase
      ? createHostedPostgresPool(hostedDatabase, hostedDatabase.connections.projection)
      : localDatabase
        ? createPostgresPool(localDatabase)
        : undefined
    if (pool) pools.push(pool)
    const runWithRole = hostedDatabase ? withHostedDatabaseRole : withDatabaseRole
    publication = createPublicationHandler(pool
      ? async locale => runWithRole(pool, 'projection_login', async client => {
          const result = await client.query<{ content: Readonly<Record<string, unknown>> }>(
            'SELECT api.published_content($1) AS content',
            [locale],
          )
          const content = result.rows[0]?.content
          if (!content) throw new Error('Published content query returned no result')
          return content
        })
      : undefined, log, pool
      ? async locale => runWithRole(pool, 'projection_login', async client => {
            const result = await client.query<{ profile: Readonly<Record<string, unknown>> }>(
              'SELECT api.published_profile($1) AS profile',
              [locale],
            )
            const profile = result.rows[0]?.profile
            if (!profile) throw new Error('Published profile query returned no result')
            return profile
          })
        : undefined)
    if (hostedDatabase) {
      let storage: ReturnType<typeof createStorageProvider> | undefined
      try {
        if (env.SUPABASE_STORAGE_SERVICE_ROLE_KEY) {
          storage = createStorageProvider(hostedDatabase.supabaseUrl, env.SUPABASE_STORAGE_SERVICE_ROLE_KEY)
        }
      } catch {
        // Storage stays closed when its server credential is missing or invalid.
      }
      assetFiles = createAssetFiles(storage, pool, undefined, undefined, undefined)
      if (runtime?.authentication === 'enabled') {
        try {
          const authPool = createHostedPostgresPool(hostedDatabase, hostedDatabase.connections.auth)
          const cmsPool = createHostedPostgresPool(hostedDatabase, hostedDatabase.connections.cms)
          pools.push(authPool, cmsPool)
          authRuntime = createAuthRuntime(authPool, env)
          cmsRuntime = createCmsRuntime(cmsPool, authRuntime, runtime.origin, storage)
          assetFiles = createAssetFiles(storage, pool, cmsPool, authRuntime, runtime.origin)
        } catch {
          // Missing Auth secrets close Studio while the independent projection remains available.
        }
      }
    }
  } catch {
    publication = createPublicationHandler(undefined, log)
  }

  const handle = createAuthHandler(runtime, log, undefined, authRuntime)
  const adminCms = createAdminCmsHandler(log, cmsRuntime)

  function handleRequest(request: IncomingMessage, response: ServerResponse) {
    if (isAssetFilePath(request.url)) return assetFiles(request, response)
    if (isAdminCmsPath(request.url)) {
      return adminCms(request, response)
    }
    if (isPublishedProjectionPath(request.url)) {
      return publication(request, response)
    }
    return handle(request, response)
  }
  return { handle: handleRequest, close: () => Promise.all(pools.map(pool => pool.end())) }
}
