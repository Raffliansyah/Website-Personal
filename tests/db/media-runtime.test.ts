import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import type { Pool } from 'pg'
import type { AuthRuntime } from '../../server/auth/auth-runtime.ts'
import { createAssetFiles } from '../../server/media/files.ts'
import { createStorageProvider } from '../../server/media/storage.ts'
import { validateMedia } from '../../server/media/validate.ts'

const id = '11111111-1111-4111-8111-111111111111'
const origin = 'https://fixture.supabase.co'
const secret = `a.${Buffer.from('{"role":"service_role"}').toString('base64url')}.z`
function chunk(name: string, data: Buffer) {
  const result = Buffer.alloc(12 + data.length)
  result.writeUInt32BE(data.length)
  result.write(name, 4, 4, 'ascii')
  data.copy(result, 8)
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
  return result
}
function png(width = 1, height = 1) {
  const data = Buffer.alloc(13)
  data.writeUInt32BE(width)
  data.writeUInt32BE(height, 4)
  data[8] = 8
  data[9] = 2
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', data),
    chunk('IDAT', deflateSync(Buffer.from([0, 255, 255, 255]))), chunk('IEND', Buffer.alloc(0))])
}

test('byte validation rejects spoofed type, damaged PNG checksums and oversized image dimensions', () => {
  assert.deepEqual(validateMedia(png(), 'image/png'), { width: 1, height: 1 })
  assert.throws(() => validateMedia(png(), 'application/pdf'), { code: 'INVALID_REQUEST' })
  assert.throws(() => validateMedia(png(8192, 8192), 'image/png'), { code: 'INVALID_REQUEST' })
  const damaged = png()
  damaged[20] = 1
  assert.throws(() => validateMedia(damaged, 'image/png'), { code: 'INVALID_REQUEST' })
  const body = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n'
  const pdf = Buffer.from(body + 'xref\n0 1\n0000000000 65535 f\ntrailer\n<< /Root 1 0 R >>\nstartxref\n' + body.length + '\n%%EOF\n')
  assert.deepEqual(validateMedia(pdf, 'application/pdf'), { width: null, height: null })
  assert.throws(() => validateMedia(pdf.subarray(0, -7), 'application/pdf'), { code: 'INVALID_REQUEST' })
})

test('mock Storage signer normalizes the only upload destination and rejects unrestricted asset identifiers', async () => {
  const calls: string[] = []
  const storage = createStorageProvider(origin, secret, async (target, options) => {
    calls.push(String(target))
    assert.equal(options?.method, 'POST')
    assert.equal(new Headers(options.headers).get('x-upsert'), 'false')
    return Response.json({ url: 'https://other.invalid/ignored?token=fixture-upload-token' })
  })
  assert.equal(await storage.signUpload('cv', id),
    `${origin}/storage/v1/object/upload/sign/portfolio-cv/v1/${id}/upload?token=fixture-upload-token`)
  await assert.rejects(storage.signUpload('cv', '../bad'), { code: 'INVALID_REQUEST' })
  assert.equal(calls.length, 1)
})

test('private files require a session and an inactive public file never reaches Storage', async () => {
  const storage = createStorageProvider(origin, secret, () => assert.fail('Unexpected Storage access'))
  const pool = {
    async connect() {
      return { async query(sql: string) {
        if (sql.includes('session_user')) return { rows: [{ allowed: true }] }
        if (sql.includes('public_asset_file')) return { rows: [{ file: null }] }
        return { rows: [] }
      }, release() {} }
    },
  } as unknown as Pool
  const auth = { async session() { return undefined } } as unknown as AuthRuntime
  const handler = createAssetFiles(storage, pool, pool, auth, origin)
  const server = createServer(handler)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/api/admin/v1/cms/assets/file/${id}`)).status, 401)
    const unavailable = await fetch(`http://127.0.0.1:${address.port}/api/public/v1/assets/cv/en/${id}`)
    assert.equal(unavailable.status, 404)
    assert.equal(unavailable.headers.get('Cache-Control'), 'private, no-store')
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
})

test('mocked Storage delivery serves active PDFs as downloads and permits inline preview only on the private route', async () => {
  const data = new Uint8Array([80, 68, 70, 10])
  const storage = createStorageProvider(origin, secret, async (target) => {
    assert.equal(String(target), `${origin}/storage/v1/object/authenticated/portfolio-cv/v1/${id}/original`)
    return new Response(data, { headers: { 'Content-Length': String(data.length) } })
  })
  const pool = {
    async connect() {
      return { async query(sql: string) {
        if (sql.includes('session_user')) return { rows: [{ allowed: true }] }
        if (sql.includes('asset_file') || sql.includes('asset_admin_file')) {
          return { rows: [{ file: { id, kind: 'cv', mime: 'application/pdf', size: data.length } }] }
        }
        return { rows: [] }
      }, release() {} }
    },
  } as unknown as Pool
  const auth = { async session() { return { session_id: id, digest: Buffer.alloc(32) } } } as unknown as AuthRuntime
  const server = createServer(createAssetFiles(storage, pool, pool, auth, origin))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const root = `http://127.0.0.1:${address.port}`
    const publicPdf = await fetch(`${root}/api/public/v1/assets/cv/en/${id}`)
    const privatePdf = await fetch(`${root}/api/admin/v1/cms/assets/preview/${id}`)
    assert.equal(publicPdf.status, 200)
    assert.equal(privatePdf.status, 200)
    assert.match(publicPdf.headers.get('content-disposition') ?? '', /^attachment/)
    assert.match(privatePdf.headers.get('content-disposition') ?? '', /^inline/)
    assert.deepEqual(new Uint8Array(await publicPdf.arrayBuffer()), data)
    assert.deepEqual(new Uint8Array(await privatePdf.arrayBuffer()), data)
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
})
