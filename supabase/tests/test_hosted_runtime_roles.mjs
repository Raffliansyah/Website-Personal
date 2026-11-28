// This test mutates role catalog entries only in the marked disposable cluster.
import assert from 'node:assert/strict'
import { Client } from 'pg'
import { hostedRoleCheck } from '../../server/db/postgres.ts'

const nonce = process.argv[2]
assert.match(nonce ?? '', /^[a-f0-9-]{36}$/)
assert.ok(process.env.PGPASSFILE && !process.env.PGPASSWORD)
const client = new Client({ host: '127.0.0.1', port: 56485, database: 'portfolio_05r_test',
  user: 'portfolio_test', ssl: false, connectionTimeoutMillis: 8000 })
await client.connect()
try {
  const identity = await client.query(
    "SELECT shobj_description(oid, 'pg_database') AS nonce, session_user AS actor FROM pg_database WHERE datname=current_database()")
  assert.deepEqual(identity.rows, [{ nonce, actor: 'portfolio_test' }])
  await client.query('BEGIN')
  const role = 'portfolio_cms_runtime'
  const capability = 'cms_operation_login'
  async function allowed() {
    await client.query('SET LOCAL SESSION AUTHORIZATION portfolio_cms_runtime')
    try {
      const { rows } = await client.query(hostedRoleCheck, [role, capability])
      return rows[0]?.allowed
    } finally {
      await client.query('RESET SESSION AUTHORIZATION')
    }
  }
  await client.query('CREATE ROLE portfolio_cms_runtime LOGIN INHERIT')
  await client.query('GRANT cms_operation_login TO portfolio_cms_runtime WITH INHERIT TRUE, SET FALSE, ADMIN FALSE')
  assert.equal(await allowed(), true)
  await client.query('GRANT projection_login TO portfolio_cms_runtime WITH INHERIT TRUE, SET FALSE')
  assert.equal(await allowed(), false)
  await client.query('REVOKE projection_login FROM portfolio_cms_runtime')
  for (const mode of ['SET TRUE', 'INHERIT FALSE', 'ADMIN TRUE']) {
    await client.query('SAVEPOINT membership_mode')
    await client.query(`GRANT cms_operation_login TO portfolio_cms_runtime WITH ${mode}`)
    assert.equal(await allowed(), false)
    await client.query('ROLLBACK TO membership_mode')
    await client.query('RELEASE membership_mode')
  }
  await client.query('GRANT USAGE ON SCHEMA private TO portfolio_cms_runtime')
  assert.equal(await allowed(), false)
  await client.query('REVOKE USAGE ON SCHEMA private FROM portfolio_cms_runtime')
  await client.query('ALTER ROLE portfolio_cms_runtime BYPASSRLS')
  assert.equal(await allowed(), false)
  console.log('PASS real PostgreSQL inherited capability model and negative role cases')
} finally {
  await client.query('ROLLBACK')
  await client.end()
}
