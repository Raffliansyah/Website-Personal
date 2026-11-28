import { Pool, type PoolClient } from 'pg'
import type { HostedDevelopmentDatabaseConfig, HostedRoleConnection } from '../config/hosted-development.ts'

const loopbackHosts = new Set(['127.0.0.1', '::1', '[::1]', 'localhost'])

export type LocalDatabaseConfig = Readonly<{ connectionString: string }>
export type DatabaseRole = 'auth_session_login' | 'cms_operation_login' | 'projection_login'
export type DatabaseRoleSecurityFlags = Readonly<{
  rolcanlogin: boolean
  rolsuper: boolean
  rolcreatedb: boolean
  rolcreaterole: boolean
  rolreplication: boolean
  rolbypassrls: boolean
  rolinherit: boolean
}>

const roleStatements: Readonly<Record<DatabaseRole, string>> = {
  auth_session_login: 'SET LOCAL ROLE auth_session_login',
  cms_operation_login: 'SET LOCAL ROLE cms_operation_login',
  projection_login: 'SET LOCAL ROLE projection_login',
}

export function parseLocalDatabaseConfig(
  env: Readonly<Record<string, string | undefined>>,
): LocalDatabaseConfig | null {
  const mode = env.CMS_DATABASE_MODE
  if (mode === undefined || mode === 'disabled') return null
  if (mode !== 'local-postgres' || !env.CMS_DATABASE_URL) throw new Error('Invalid local CMS database configuration')

  try {
    const url = new URL(env.CMS_DATABASE_URL)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !loopbackHosts.has(url.hostname) ||
        !url.port ||
        !url.username ||
        !url.password ||
        url.pathname.length < 2 ||
        url.search || url.hash) {
      throw new Error()
    }
    return Object.freeze({ connectionString: url.toString() })
  } catch {
    throw new Error('Invalid local CMS database configuration')
  }
}

export function createPostgresPool(config: LocalDatabaseConfig): Pool {
  return new Pool({
    connectionString: config.connectionString,
    ssl: false,
    max: 2,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 10_000,
    query_timeout: 5_000,
    statement_timeout: 5_000,
    application_name: 'portfolio-studio-local',
  })
}

export function createHostedPostgresPool(
  config: HostedDevelopmentDatabaseConfig,
  connection: HostedRoleConnection,
): Pool {
  return new Pool({
    connectionString: connection.connectionString,
    ssl: {
      ca: config.ca,
      rejectUnauthorized: true,
      servername: config.poolerHost,
      minVersion: 'TLSv1.2',
    },
    max: connection.max,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 10_000,
    query_timeout: 5_000,
    statement_timeout: 5_000,
    application_name: `portfolio-studio-dev-${connection.role}`,
  })
}

export function isLeastPrivilegeDatabaseRole(
  flags: DatabaseRoleSecurityFlags,
  mustLogin: boolean,
): boolean {
  return flags.rolcanlogin === mustLogin &&
    !flags.rolsuper &&
    !flags.rolcreatedb &&
    !flags.rolcreaterole &&
    !flags.rolreplication &&
    !flags.rolbypassrls &&
    !flags.rolinherit
}

const hostedLogins: Record<DatabaseRole, string> = {
  auth_session_login: 'portfolio_auth_runtime',
  cms_operation_login: 'portfolio_cms_runtime',
  projection_login: 'portfolio_projection_runtime',
}

export const hostedRoleCheck = `
SELECT session_user = $1 AND current_user = $1
  AND login.rolcanlogin AND login.rolinherit
  AND NOT (login.rolsuper OR login.rolcreatedb OR login.rolcreaterole OR login.rolreplication OR login.rolbypassrls)
  AND NOT capability.rolcanlogin AND NOT capability.rolinherit
  AND NOT (capability.rolsuper OR capability.rolcreatedb OR capability.rolcreaterole OR capability.rolreplication OR capability.rolbypassrls)
  AND (SELECT count(*) FROM pg_catalog.pg_auth_members WHERE member = login.oid) = 1
  AND EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member = login.oid AND roleid = capability.oid
    AND inherit_option AND NOT set_option AND NOT admin_option)
  AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member = capability.oid)
  AND NOT EXISTS (
    SELECT FROM pg_catalog.pg_namespace n
    WHERE n.nspname IN ('private', 'cms', 'auth') AND has_schema_privilege(login.oid, n.oid, 'USAGE')
  )
  AND NOT EXISTS (
    SELECT FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'api' AND has_function_privilege(login.oid, p.oid, 'EXECUTE')
      AND NOT has_function_privilege(capability.oid, p.oid, 'EXECUTE')
  )
  AS allowed
FROM pg_catalog.pg_roles login CROSS JOIN pg_catalog.pg_roles capability
WHERE login.rolname = $1 AND capability.rolname = $2`

async function assertHostedRole(
  client: PoolClient,
  role: DatabaseRole,
): Promise<void> {
  const result = await client.query<{ allowed: boolean }>(hostedRoleCheck, [hostedLogins[role], role])
  if (result.rows.length !== 1 || result.rows[0].allowed !== true) {
    throw new Error('Database role does not meet the runtime privilege policy')
  }
}

async function withDatabaseRoleInternal<T>(
  pool: Pool,
  role: DatabaseRole,
  operation: (client: PoolClient) => Promise<T>,
  validateRuntimeRoles: boolean,
): Promise<T> {
  const client = await pool.connect()
  let released = false
  try {
    await client.query('BEGIN')
    if (validateRuntimeRoles) await assertHostedRole(client, role)
    else await client.query(roleStatements[role])
    const result = await operation(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      const releaseError = rollbackError instanceof Error
        ? rollbackError
        : new Error('CMS transaction rollback failed', { cause: rollbackError })
      client.release(releaseError)
      released = true
      throw new AggregateError(
        [error, rollbackError],
        'CMS database transaction failed',
        { cause: rollbackError },
      )
    }
    throw error
  } finally {
    if (!released) client.release()
  }
}

export function withDatabaseRole<T>(
  pool: Pool,
  role: DatabaseRole,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withDatabaseRoleInternal(pool, role, operation, false)
}

export function withHostedDatabaseRole<T>(
  pool: Pool,
  role: DatabaseRole,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withDatabaseRoleInternal(pool, role, operation, true)
}
