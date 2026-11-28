import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { after, before, test } from 'node:test'
import { createPublicationHandler } from '../../server/http/publication-handler.ts'

const projected = {
  schemaVersion: 1,
  publicationGeneration: 4,
  locale: 'en',
  data: [{ id: 'public-id', kind: 'project', slug: 'public-project', data: { en: { title: 'Published' } } }],
}
let selectedLocale: string | undefined
let selectedProfileLocale: string | undefined
const handler = createPublicationHandler(async locale => {
  selectedLocale = locale
  return { ...projected, locale }
}, undefined, async locale => {
  selectedProfileLocale = locale
  return { schemaVersion: 1, publicationGeneration: 4, locale, data: { id: 'public-profile', name: 'Owner' } }
})
const unavailable = createPublicationHandler(undefined)
const failed = createPublicationHandler(async () => { throw new Error('private database detail') })
const server = createServer((req, res) => {
  if (req.headers['x-test-handler'] === 'unavailable') void unavailable(req, res)
  else if (req.headers['x-test-handler'] === 'failed') void failed(req, res)
  else void handler(req, res)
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

function send(path: string, method = 'GET', handlerName?: string) {
  return new Promise<{ status: number; data: string; headers: import('node:http').IncomingHttpHeaders }>((resolve, reject) => {
    const req = request({
      host: '127.0.0.1',
      port,
      path,
      method,
      headers: handlerName ? { 'x-test-handler': handlerName } : {},
      agent: false,
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => resolve({
        status: res.statusCode ?? 0,
        data: Buffer.concat(chunks).toString(),
        headers: res.headers,
      }))
    })
    req.on('error', reject)
    req.setTimeout(3_000, () => req.destroy(new Error('Harness deadline')))
    req.end()
  })
}

test('public projection is locale-scoped and not cached or cookie-bearing', async () => {
  const en = await send('/api/public/v1/content/en')
  assert.equal(en.status, 200)
  assert.deepEqual(JSON.parse(en.data), projected)
  assert.equal(selectedLocale, 'en')
  assert.equal(en.headers['cache-control'], 'no-store')
  assert.equal(en.headers['set-cookie'], undefined)

  const id = await send('/api/public/v1/content/id')
  assert.equal(id.status, 200)
  assert.equal(JSON.parse(id.data).locale, 'id')
  assert.equal(selectedLocale, 'id')
})

test('published profile projection is locale-scoped and served through its dedicated endpoint', async () => {
  const en = await send('/api/public/v1/profile/en')
  assert.equal(en.status, 200)
  assert.deepEqual(JSON.parse(en.data), {
    schemaVersion: 1,
    publicationGeneration: 4,
    locale: 'en',
    data: { id: 'public-profile', name: 'Owner' },
  })
  assert.equal(selectedProfileLocale, 'en')
  assert.equal(en.headers['cache-control'], 'no-store')
  assert.equal(en.headers['set-cookie'], undefined)

  const id = await send('/api/public/v1/profile/id')
  assert.equal(id.status, 200)
  assert.equal(JSON.parse(id.data).locale, 'id')
  assert.equal(selectedProfileLocale, 'id')
})

test('rejects alternate paths and methods before accessing the projection store', async () => {
  assert.equal((await send('/api/public/v1/content/fr')).status, 404)
  assert.equal((await send('/api/public/v1/content/en?preview=1')).status, 400)
  const method = await send('/api/public/v1/content/en', 'POST')
  assert.equal(method.status, 405)
  assert.equal(method.headers.allow, 'GET')
})

test('unavailable database and query errors fail closed without leaking detail', async () => {
  const disabled = await send('/api/public/v1/content/en', 'GET', 'unavailable')
  assert.equal(disabled.status, 503)
  assert.equal(JSON.parse(disabled.data).error.code, 'CMS_UNAVAILABLE')

  const error = await send('/api/public/v1/content/en', 'GET', 'failed')
  assert.equal(error.status, 503)
  assert.equal(error.data.includes('private database detail'), false)
})
