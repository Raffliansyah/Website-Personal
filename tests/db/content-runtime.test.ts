import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import { test } from 'node:test'
import type { PoolClient } from 'pg'
import type { AuthRuntime } from '../../server/auth/auth-runtime.ts'
import { runContent } from '../../server/http/content-runtime.ts'

const id = '11111111-1111-4111-8111-111111111111'
const revisionId = '22222222-2222-4222-8222-222222222222'
const operationId = '33333333-3333-4333-8333-333333333333'
const hash = Buffer.alloc(32, 66)
const digest = Buffer.alloc(32, 67)
const proof = '44444444-4444-4444-8444-444444444444'
type Args = NonNullable<Awaited<ReturnType<AuthRuntime['session']>>>

function fixture(method: string, url: string, body: object = {}, rowKind = 'project') {
  const json = Buffer.from(JSON.stringify(body))
  const request = Object.assign(Readable.from([json]), {
    method, url, headersDistinct: { 'content-type': ['application/json'], 'content-length': [String(json.length)] },
  }) as unknown as IncomingMessage
  const session = { session_id: id, digest, recent_at: new Date() } as Args
  const calls = new Map<string, unknown[]>()
  const auth = {
    async authorizeAction(...args: unknown[]): Promise<typeof proof> {
      calls.set('authorizeAction', args)
      return proof
    },
  }
  const client = {
    async query(sql: string, args: unknown[]) {
      calls.set(sql, args)
      if (sql.includes('content_admin_read')) return { rows: [{ result: {
        entityId: id, kind: rowKind, lockVersion: 4, draft: { id: revisionId, editVersion: 2, sortOrder: 1 },
      } }] }
      if (sql.includes('content_fingerprint')) return { rows: [{ hash }] }
      if (sql.includes('content_mutate')) return { rows: [{ result: { entityId: id, lockVersion: 5 } }] }
      throw new Error('Unexpected query')
    },
  } as unknown as PoolClient
  return { calls, run: () => runContent(request, session, auth, operation => operation(client)) }
}

test('generic publication binds provider step-up to action, entity, operation and database fingerprint', async () => {
  const { calls, run } = fixture('POST', `/api/admin/v1/cms/content/project/${id}/publish`,
    { operationId, lockVersion: 4, code: '123456' })
  assert.deepEqual(await run(), { entityId: id, lockVersion: 5 })
  assert.deepEqual(calls.get('authorizeAction'), [digest, 'publish', id, operationId, hash, '123456'])
  const [statement, args] = [...calls.entries()].find(([sql]) => sql.includes('content_mutate')) ?? []
  assert.ok(statement)
  assert.deepEqual(args?.slice(0, 6), ['publish', id, digest, proof, operationId, hash])
  assert.ok(!args?.includes('123456'))
})

test('generic publication denies stale versions and records from another kind before provider step-up', async () => {
  for (const [version, kind, code] of [[3, 'project', 'CONFLICT'], [4, 'education', 'NOT_FOUND']] as const) {
    const { calls, run } = fixture('POST', `/api/admin/v1/cms/content/project/${id}/publish`,
      { operationId, lockVersion: version, code: '123456' }, kind)
    await assert.rejects(run(), { code })
    assert.equal(calls.has('authorizeAction'), false)
  }
})
