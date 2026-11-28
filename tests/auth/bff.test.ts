import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { after, before, test } from 'node:test'
import platform from '../../api/[...path].ts'
import { parseRuntimeConfig } from '../../server/config/runtime.ts'
import { createAuthHandler } from '../../server/http/auth-handler.ts'
import { BODY_LIMIT, HttpError, readJsonObject, requireOrigin } from '../../server/http/boundary.ts'

const local = { APP_ENV: 'local-test', APP_ORIGIN: 'http://127.0.0.1:4321', AUTH_MODE: 'disabled' }
const hosted = { APP_ENV: 'production', APP_ORIGIN: 'https://example.invalid', AUTH_MODE: 'disabled' }
const session = '/api/admin/v1/auth/session'
const secret = 'synthetic-credential-sentinel-05b'
const logs: unknown[] = []
const config = parseRuntimeConfig(local, 'isolated-test')
const handler = createAuthHandler(config, record => logs.push(record), () => 'anonymous')
const failing = createAuthHandler(config, record => logs.push(record), () => { throw new Error(secret) })
const disabled = createAuthHandler(parseRuntimeConfig(hosted), record => logs.push(record), () => 'anonymous')

const server = createServer(async (req, res) => {
  // This route and its fixtures exist only in the test process.
  if (req.url === '/__test/body') {
    try {
      requireOrigin(req, config.origin)
      await readJsonObject(req, 100)
      res.statusCode = 204
    } catch (error) {
      res.statusCode = error instanceof HttpError ? error.status : 500
    }
    res.setHeader('Connection', 'close')
    res.end()
    return
  }
  const select = req.headers['x-test-handler']
  const handle = select === 'fail' ? failing : select === 'disabled' ? disabled : select === 'platform' ? platform : handler
  handle(req, res)
})

let port: number
before(async () => {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No loopback port')
  port = address.port
})
after(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})

function send(path: string, method = 'GET', headers: Record<string, string | string[]> = {}, body?: string | Buffer, stall = false) {
  return new Promise<{ status: number; data: string; headers: import('node:http').IncomingHttpHeaders }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers, agent: false }, res => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode ?? 0, data: Buffer.concat(chunks).toString(), headers: res.headers }))
    })
    req.on('error', reject)
    req.setTimeout(3_000, () => req.destroy(new Error('Harness deadline')))
    if (body !== undefined) req.write(body)
    if (stall) req.flushHeaders()
    else req.end()
  })
}

test('local config requires isolated injection and accepts explicit hosted classifications', () => {
  assert.equal(config.environment, 'local-test')
  assert.throws(() => parseRuntimeConfig(local))
  assert.throws(() => parseRuntimeConfig(hosted, 'isolated-test'))
  assert.equal(parseRuntimeConfig({ ...hosted, APP_ENV: 'preview', VERCEL_ENV: 'preview' }).environment, 'preview')
  assert.equal(parseRuntimeConfig({ ...hosted, APP_ENV: 'hosted-development' }).environment, 'hosted-development')
})

for (const [name, overrides] of Object.entries({
  'missing classification': { APP_ENV: undefined },
  'unknown classification': { APP_ENV: 'surprise' },
  'invalid application origin': { APP_ORIGIN: '???' },
  'ambiguous origin': { APP_ORIGIN: 'https://example.invalid/' },
  'credentials in origin': { APP_ORIGIN: `https://${secret}@example.invalid` },
  'hosted HTTP': { APP_ORIGIN: 'http://example.invalid' },
  'production fixture': { AUTH_MODE: 'fixture' },
  'preview fixture': { APP_ENV: 'preview', AUTH_MODE: 'fixture' },
  'missing auth mode': { AUTH_MODE: undefined },
  'provider capability without configuration': { AUTH_PROVIDER_MODE: 'enabled' },
  'database activation': { AUTH_DATABASE_MODE: 'enabled' },
  'conflicting environment': { VERCEL_ENV: 'preview' },
  'real authentication': { AUTH_MODE: 'real' },
  'NODE_ENV cannot activate a fixture': { AUTH_MODE: 'fixture', NODE_ENV: 'test' },
})) {
  test(`rejects ${name} with a generic configuration error`, () => {
    assert.throws(() => parseRuntimeConfig({ ...hosted, ...overrides }), /^Error: Invalid BFF configuration$/)
  })
}

test('session returns anonymous only in injected harness and has security headers', async () => {
  const result = await send(session)
  assert.equal(result.status, 200)
  assert.deepEqual(JSON.parse(result.data), { state: 'anonymous' })
  assert.equal(result.headers['cache-control'], 'no-store')
  assert.equal(result.headers['x-content-type-options'], 'nosniff')
  assert.equal(result.headers['cross-origin-resource-policy'], 'same-origin')
  assert.equal(result.headers['referrer-policy'], 'no-referrer')
  assert.equal(result.headers['set-cookie'], undefined)
  assert.equal(result.headers['access-control-allow-origin'], undefined)
})

test('platform adapter and hosted configuration cannot give an authorized session', async () => {
  for (const select of ['platform', 'disabled']) {
    const result = await send(session, 'GET', { 'x-test-handler': select })
    assert.equal(result.status, 503)
    assert.equal(JSON.parse(result.data).error.code, 'AUTH_UNAVAILABLE')
    assert.equal(result.headers['set-cookie'], undefined)
    assert.equal(result.headers['cache-control'], 'no-store')
  }
})

test('routing handles unknown, unimplemented, method, traversal and ambiguous targets as JSON', async () => {
  for (const [path, method, status] of [
    [session + '/extra', 'GET', 404], [session + '/', 'GET', 400], [session + '?test=1', 'GET', 400],
    [session.replace('/auth/', '/auth//'), 'GET', 400], [session + '/%2e%2e', 'GET', 400],
    [session + '/../login', 'GET', 400], [session + '%2f', 'GET', 400], [session + '/..\\login', 'GET', 400],
    ['/api/admin/v1/auth/login', 'POST', 503], ['/api/admin/v1/auth/logout', 'POST', 503],
    ['/api/admin/v1/auth/login', 'GET', 405], ['/api/unknown', 'GET', 404],
    [session, 'POST', 405], [session, 'OPTIONS', 405],
  ] as const) {
    const response = await send(path, method,
      path === '/api/admin/v1/auth/login' || path === '/api/admin/v1/auth/logout' ? { origin: config.origin } : {})
    assert.equal(response.status, status, path)
    assert.match(response.headers['content-type'] ?? '', /^application\/json/)
    assert.equal(JSON.parse(response.data).error.requestId, response.headers['x-request-id'])
    if (status === 405) assert.equal(response.headers.allow, path === '/api/admin/v1/auth/login' ? 'POST' : 'GET')
  }
})

test('known CMS API routes fail closed until an authenticated runtime is configured', async () => {
  const response = await send('/api/admin/v1/cms/dashboard', 'GET', { 'x-test-handler': 'platform' })
  assert.equal(response.status, 503)
  assert.equal(JSON.parse(response.data).error.code, 'AUTH_UNAVAILABLE')
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.headers['set-cookie'], undefined)

  const unknown = await send('/api/admin/v1/cms/unsupported', 'GET', { 'x-test-handler': 'platform' })
  assert.equal(unknown.status, 404)
  assert.equal(JSON.parse(unknown.data).error.code, 'NOT_FOUND')
})

test('origin grants no trust to forwarding, lookalikes, null, ports, or duplicate origins', async () => {
  assert.equal((await send(session, 'GET', { origin: config.origin })).status, 200)
  for (const origin of ['https://127.0.0.1:4321', 'http://127.0.0.1:4322',
    'http://127.0.0.1.example.invalid:4321', 'https://other.vercel.app', 'null']) {
    assert.equal((await send(session, 'GET', { origin, 'x-forwarded-host': '127.0.0.1:4321' })).status, 403)
  }
  assert.equal((await send(session, 'GET', { origin: [config.origin, config.origin] })).status, 400)
})

test('request utility bounds declared and actual JSON, validates UTF-8/shape, and times out', async () => {
  const path = '/__test/body'
  const json = { origin: config.origin, 'content-type': 'application/json; charset=utf-8' }
  assert.equal((await send(path, 'POST', json, '{}')).status, 204)
  assert.equal((await send(path, 'POST', { ...json, origin: 'null' }, '{}')).status, 403)
  assert.equal((await send(path, 'POST', { 'content-type': 'application/json' }, '{}')).status, 403)
  assert.equal((await send(path, 'POST', { ...json, 'content-type': 'text/plain' }, '{}')).status, 415)
  assert.equal((await send(path, 'POST', { ...json, 'content-type': ['application/json', 'application/json'] }, '{}')).status, 400)
  assert.equal((await send(path, 'POST', json, '{')).status, 400)
  assert.equal((await send(path, 'POST', json, Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]))).status, 400)
  assert.equal((await send(path, 'POST', json, '[]')).status, 400)
  assert.equal((await send(path, 'POST', json)).status, 400)
  assert.equal((await send(path, 'POST', { ...json, 'content-length': String(BODY_LIMIT + 1) })).status, 413)
  assert.equal((await send(path, 'POST', json, 'x'.repeat(BODY_LIMIT + 1))).status, 413)
  assert.equal((await send(path, 'POST', { ...json, 'content-length': '4' }, '{', true)).status, 408)
  assert.equal((await send(session, 'GET', { 'content-length': '2' }, '{}')).status, 400)
})

test('unexpected errors and structured logs exclude credentials, request body and stack', async () => {
  const response = await send(session, 'GET', { 'x-test-handler': 'fail', 'x-request-id': secret,
    authorization: secret, cookie: `session=${secret}` })
  assert.equal(response.status, 500)
  assert.equal(JSON.parse(response.data).error.code, 'INTERNAL_ERROR')
  await send(session, 'POST', { authorization: secret }, JSON.stringify({ password: secret }))
  assert.ok(!response.data.includes(secret))
  assert.ok(!JSON.stringify(logs).includes(secret))
  assert.ok(!response.data.includes('stack'))
  assert.ok(logs.every(log => Object.keys(log as object).every(key =>
    ['requestId', 'event', 'route', 'status', 'durationMs', 'environment', 'errorCode'].includes(key))))
})
