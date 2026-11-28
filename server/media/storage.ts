import { createHash } from 'node:crypto'
import { HttpError } from '../http/boundary.ts'
import type { MediaMime } from './validate.ts'

export const assetUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export type AssetKind = 'image' | 'cv'

export function createStorageProvider(origin: string, secret: string, send: typeof fetch = fetch) {
  try {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(secret) ||
        JSON.parse(Buffer.from(secret.split('.')[1], 'base64url').toString()).role !== 'service_role') throw new Error()
  } catch {
    throw new Error('Invalid Storage credentials')
  }

  function key(kind: AssetKind, id: string, quarantine: boolean) {
    if (!assetUuid.test(id) || (kind !== 'image' && kind !== 'cv')) throw new HttpError('INVALID_REQUEST')
    return `${kind === 'cv' ? 'portfolio-cv' : 'portfolio-media'}/v1/${id}/${quarantine ? 'upload' : 'original'}`
  }

  async function request(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers)
    headers.set('Accept-Encoding', 'identity')
    headers.set('apikey', secret)
    headers.set('Authorization', `Bearer ${secret}`)
    try {
      return await send(new URL('/storage/v1/' + path, origin), {
        ...options, headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw new HttpError('CMS_UNAVAILABLE')
    }
  }

  async function read(kind: AssetKind, id: string, quarantine: boolean) {
    const response = await request('object/authenticated/' + key(kind, id, quarantine))
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new HttpError(response.status === 404 ? 'NOT_FOUND' : 'CMS_UNAVAILABLE')
    }
    return response
  }

  async function bytes(kind: AssetKind, id: string, quarantine: boolean, size: number) {
    const response = await read(kind, id, quarantine)
    const reader = response.body!.getReader()
    const chunks: Buffer[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > size) throw new HttpError('INVALID_REQUEST')
        chunks.push(Buffer.from(value))
      }
    } finally {
      await reader.cancel()
    }
    if (total !== size) throw new HttpError('INVALID_REQUEST')
    return Buffer.concat(chunks, total)
  }

  return {
    read,
    bytes,
    async signUpload(kind: AssetKind, id: string) {
      const path = 'object/upload/sign/' + key(kind, id, true)
      const response = await request(path, { method: 'POST', headers: { 'x-upsert': 'false' } })
      if (!response.ok) {
        await response.body?.cancel()
        throw new HttpError('CMS_UNAVAILABLE')
      }
      const body = await response.json() as { url?: unknown }
      if (typeof body.url !== 'string') throw new HttpError('CMS_UNAVAILABLE')
      const token = new URL(body.url, origin).searchParams.get('token')
      if (!token || !/^[\w.-]{10,4096}$/.test(token)) throw new HttpError('CMS_UNAVAILABLE')
      const url = new URL('/storage/v1/' + path, origin)
      url.searchParams.set('token', token)
      return url.toString()
    },
    async store(kind: AssetKind, id: string, mime: MediaMime, data: Buffer, digest: Buffer) {
      const response = await request('object/' + key(kind, id, false), {
        method: 'POST', headers: { 'Content-Type': mime, 'x-upsert': 'false', 'Cache-Control': 'no-store' },
        body: new Uint8Array(data),
      })
      await response.body?.cancel()
      if (!response.ok) {
        if (response.status !== 400 && response.status !== 409) throw new HttpError('CMS_UNAVAILABLE')
        const existing = await bytes(kind, id, false, data.length)
        if (!createHash('sha256').update(existing).digest().equals(digest)) throw new HttpError('CONFLICT')
      }
    },
  }
}

export type StorageProvider = ReturnType<typeof createStorageProvider>
