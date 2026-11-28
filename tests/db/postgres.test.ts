import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createHostedPostgresPool,
  isLeastPrivilegeDatabaseRole,
  parseLocalDatabaseConfig,
} from '../../server/db/postgres.ts'
import {
  parseHostedDevelopmentDatabaseConfig,
  SUPABASE_DEVELOPMENT_POOLER_HOST,
  SUPABASE_DEVELOPMENT_PROJECT_REF,
} from '../../server/config/hosted-development.ts'

test('local database adapter stays disabled unless explicitly enabled', () => {
  assert.equal(parseLocalDatabaseConfig({}), null)
  assert.equal(parseLocalDatabaseConfig({ CMS_DATABASE_MODE: 'disabled' }), null)
})

test('accepts a credentialed loopback PostgreSQL URL only', () => {
  const config = parseLocalDatabaseConfig({
    CMS_DATABASE_MODE: 'local-postgres',
    CMS_DATABASE_URL: 'postgresql://cms_user:local-only@127.0.0.1:5432/portfolio_local',
  })
  assert.ok(config)
  assert.equal(new URL(config.connectionString).hostname, '127.0.0.1')
})

test('rejects remote hosts, malformed URLs, and connection-string query options', () => {
  for (const connectionString of [
    'postgresql://cms_user:secret@db.example.invalid:5432/portfolio',
    'postgresql://cms_user:secret@127.0.0.1:5432/portfolio?sslmode=require',
    'https://127.0.0.1:5432/portfolio',
    'not-a-dsn',
  ]) {
    assert.throws(
      () => parseLocalDatabaseConfig({ CMS_DATABASE_MODE: 'local-postgres', CMS_DATABASE_URL: connectionString }),
      { message: 'Invalid local CMS database configuration' },
    )
  }
})

test('hosted database roles cannot inherit or hold elevated PostgreSQL privileges', () => {
  const login = {
    rolcanlogin: true,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
    rolinherit: false,
  }
  const group = { ...login, rolcanlogin: false }
  assert.equal(isLeastPrivilegeDatabaseRole(login, true), true)
  assert.equal(isLeastPrivilegeDatabaseRole(group, false), true)
  for (const flag of [
    'rolsuper', 'rolcreatedb', 'rolcreaterole', 'rolreplication', 'rolbypassrls', 'rolinherit',
  ] as const) {
    assert.equal(isLeastPrivilegeDatabaseRole({ ...login, [flag]: true }, true), false, flag)
  }
  assert.equal(isLeastPrivilegeDatabaseRole(login, false), false)
})

const hostedEnv = {
  APP_ENV: 'hosted-development',
  APP_ORIGIN: 'https://admin.example.invalid',
  AUTH_MODE: 'disabled',
  AUTH_PROVIDER_MODE: 'disabled',
  AUTH_DATABASE_MODE: 'disabled',
  HOSTED_DATABASE_MODE: 'supabase-development',
  SUPABASE_PROJECT_REF: SUPABASE_DEVELOPMENT_PROJECT_REF,
  SUPABASE_URL: `https://${SUPABASE_DEVELOPMENT_PROJECT_REF}.supabase.co`,
  DB_TLS_CA_PEM: '-----BEGIN CERTIFICATE-----\nZmFrZS1jZXJ0aWZpY2F0ZQ==\n-----END CERTIFICATE-----',
  DB_AUTH_URL: `postgresql://portfolio_auth_runtime.${SUPABASE_DEVELOPMENT_PROJECT_REF}:synthetic-auth@${SUPABASE_DEVELOPMENT_POOLER_HOST}:5432/postgres`,
  DB_CMS_URL: `postgresql://portfolio_cms_runtime.${SUPABASE_DEVELOPMENT_PROJECT_REF}:synthetic-cms@${SUPABASE_DEVELOPMENT_POOLER_HOST}:5432/postgres`,
  DB_PROJECTION_URL: `postgresql://portfolio_projection_runtime.${SUPABASE_DEVELOPMENT_PROJECT_REF}:synthetic-projection@${SUPABASE_DEVELOPMENT_POOLER_HOST}:5432/postgres`,
}

test('hosted development requires the exact project, role-specific pooler users, and explicit CA', () => {
  const config = parseHostedDevelopmentDatabaseConfig(hostedEnv)
  assert.ok(config)
  assert.equal(config.projectRef, SUPABASE_DEVELOPMENT_PROJECT_REF)
  assert.equal(config.poolerHost, SUPABASE_DEVELOPMENT_POOLER_HOST)
  assert.equal(config.connections.auth.max, 1)
  assert.equal(config.connections.cms.max, 1)
  assert.equal(config.connections.projection.max, 1)
  assert.equal(parseHostedDevelopmentDatabaseConfig({ HOSTED_DATABASE_MODE: 'disabled' }), null)

  const pool = createHostedPostgresPool(config, config.connections.projection)
  const ssl = pool.options.ssl
  assert.ok(ssl && typeof ssl === 'object')
  assert.equal(ssl.rejectUnauthorized, true)
  assert.equal(ssl.servername, SUPABASE_DEVELOPMENT_POOLER_HOST)
  void pool.end()
})

for (const [name, overrides] of Object.entries({
  'another project reference': { SUPABASE_PROJECT_REF: 'another-project-ref' },
  'another Supabase endpoint': { SUPABASE_URL: 'https://another-project-ref.supabase.co' },
  'production environment': { APP_ENV: 'production' },
  'production Vercel deployment': { VERCEL_ENV: 'production' },
  'enabled but unimplemented authentication': { AUTH_MODE: 'enabled' },
  'wrong auth database role': {
    DB_AUTH_URL: `postgresql://postgres.${SUPABASE_DEVELOPMENT_PROJECT_REF}:synthetic@${SUPABASE_DEVELOPMENT_POOLER_HOST}:5432/postgres`,
  },
  'wrong pooler host': {
    DB_PROJECTION_URL: `postgresql://portfolio_projection_runtime.${SUPABASE_DEVELOPMENT_PROJECT_REF}:synthetic@db.example.invalid:5432/postgres`,
  },
  'unenforced TLS options': {
    DB_CMS_URL: `postgresql://portfolio_cms_runtime.${SUPABASE_DEVELOPMENT_PROJECT_REF}:synthetic@${SUPABASE_DEVELOPMENT_POOLER_HOST}:5432/postgres?sslmode=disable`,
  },
  'missing CA': { DB_TLS_CA_PEM: undefined },
  'two CA sources': { DB_TLS_CA_FILE: 'C:\\certs\\ca.crt' },
  'invalid pool size': { DB_AUTH_POOL_MAX: '3' },
  'Vite-prefixed connection string only': { DB_AUTH_URL: undefined, VITE_DB_AUTH_URL: hostedEnv.DB_AUTH_URL },
})) {
  test(`rejects hosted database configuration with ${name}`, () => {
    assert.throws(() => parseHostedDevelopmentDatabaseConfig({ ...hostedEnv, ...overrides }),
      { message: 'Invalid hosted development database configuration' })
  })
}

test('hosted transactions validate exact inherited capability and never switch roles', async () => {
  const { withHostedDatabaseRole, hostedRoleCheck } = await import('../../server/db/postgres.ts')
  const calls: Array<{ text: string; values?: string[] }> = []
  let allowed = true
  const pool = {
    async connect() {
      return {
        async query(text: string, values?: string[]) {
          calls.push({ text, values })
          return { rows: text === hostedRoleCheck ? [{ allowed }] : [] }
        },
        release() {},
      }
    },
  } as unknown as import('pg').Pool
  assert.equal(await withHostedDatabaseRole(pool, 'cms_operation_login', async () => 'ok'), 'ok')
  assert.deepEqual(calls.map(call => call.text), ['BEGIN', hostedRoleCheck, 'COMMIT'])
  assert.deepEqual(calls[1].values, ['portfolio_cms_runtime', 'cms_operation_login'])
  assert.match(hostedRoleCheck, /session_user = \$1 AND current_user = \$1/)
  assert.match(hostedRoleCheck, /inherit_option AND NOT set_option AND NOT admin_option/)
  allowed = false
  calls.length = 0
  await assert.rejects(withHostedDatabaseRole(pool, 'auth_session_login', async () => assert.fail('callback entered')))
  assert.deepEqual(calls.map(call => call.text), ['BEGIN', hostedRoleCheck, 'ROLLBACK'])
  assert.deepEqual(calls[1].values, ['portfolio_auth_runtime', 'auth_session_login'])
})
