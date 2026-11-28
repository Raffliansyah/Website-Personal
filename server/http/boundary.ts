import type { IncomingMessage } from 'node:http'
import { TextDecoder } from 'node:util'

export const BODY_LIMIT = 8 * 1024

const errors = {
  INVALID_REQUEST: [400, 'Invalid request'],
  MALFORMED_JSON: [400, 'Invalid JSON'],
  ORIGIN_REJECTED: [403, 'Origin rejected'],
  NOT_FOUND: [404, 'Route not found'],
  METHOD_NOT_ALLOWED: [405, 'Method not allowed'],
  REQUEST_TIMEOUT: [408, 'Request timed out'],
  BODY_TOO_LARGE: [413, 'Request body too large'],
  UNSUPPORTED_MEDIA_TYPE: [415, 'Content type not supported'],
  AUTH_REJECTED: [401, 'Authentication rejected. Check your credentials or start again.'],
  CSRF_REJECTED: [403, 'Request token rejected'],
  RECENT_AUTH_REQUIRED: [403, 'Sign out and sign in again before publishing. Your saved draft is retained.'],
  CONFLICT: [409, 'Content changed. Reload before retrying.'],
  RATE_LIMITED: [429, 'Too many attempts. Try again later.'],
  AUTH_UNAVAILABLE: [503, 'Authentication unavailable'],
  CMS_UNAVAILABLE: [503, 'Published content unavailable'],
  INTERNAL_ERROR: [500, 'Internal error'],
} as const

export class HttpError extends Error {
  readonly code: keyof typeof errors

  constructor(code: keyof typeof errors) {
    super(errors[code][1])
    this.code = code
  }

  get status() { return errors[this.code][0] }
}

export function singleHeader(request: IncomingMessage, name: string) {
  const values = request.headersDistinct[name]
  if (values && (values.length !== 1 || values[0].includes(','))) throw new HttpError('INVALID_REQUEST')
  return values?.[0]
}

export function requireOrigin(request: IncomingMessage, expected: string) {
  if (singleHeader(request, 'origin') !== expected) throw new HttpError('ORIGIN_REJECTED')
}

export function exactPath(target: string | undefined) {
  // Check the raw request-target before a URL parser can normalize dot segments.
  if (!target || !/^\/[a-z0-9/_-]*$/.test(target) || target.includes('//') ||
      (target.length > 1 && target.endsWith('/'))) throw new HttpError('INVALID_REQUEST')
  return target
}

function declaredLength(request: IncomingMessage) {
  const length = singleHeader(request, 'content-length')
  if (length !== undefined && !/^(0|[1-9]\d*)$/.test(length)) throw new HttpError('INVALID_REQUEST')
  return length === undefined ? 0 : Number(length)
}

export function requireEmptyBody(request: IncomingMessage) {
  if (declaredLength(request) !== 0 || singleHeader(request, 'transfer-encoding') !== undefined) {
    throw new HttpError('INVALID_REQUEST')
  }
}

export async function readJsonObject(request: IncomingMessage, timeoutMs = 2_000): Promise<Record<string, unknown>> {
  const contentType = singleHeader(request, 'content-type')
  if (!contentType || !/^application\/json(?:[ \t]*;[ \t]*charset=utf-8)?$/i.test(contentType) ||
      singleHeader(request, 'content-encoding') !== undefined) throw new HttpError('UNSUPPORTED_MEDIA_TYPE')
  if (declaredLength(request) > BODY_LIMIT) throw new HttpError('BODY_TOO_LARGE')

  const chunks: Buffer[] = []
  let size = 0
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new HttpError('REQUEST_TIMEOUT')), timeoutMs)
  try {
    await new Promise<void>((resolve, reject) => {
      function finish(error?: HttpError) {
        request.off('data', onData).off('end', onEnd).off('error', onError).off('close', onError)
        controller.signal.removeEventListener('abort', onTimeout)
        if (error) {
          request.pause()
          reject(error)
        } else resolve()
      }
      function onData(chunk: Buffer) {
        size += chunk.length
        if (size > BODY_LIMIT) finish(new HttpError('BODY_TOO_LARGE'))
        else chunks.push(chunk)
      }
      function onEnd() { finish() }
      function onError() { finish(new HttpError('INVALID_REQUEST')) }
      function onTimeout() { finish(new HttpError('REQUEST_TIMEOUT')) }

      if (request.readableEnded || request.destroyed) {
        reject(new HttpError('INVALID_REQUEST'))
        return
      }
      controller.signal.addEventListener('abort', onTimeout, { once: true })
      request.on('data', onData).once('end', onEnd).once('error', onError).once('close', onError)
    })
  } finally {
    clearTimeout(timer)
  }

  if (size === 0) throw new HttpError('INVALID_REQUEST')
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)))
  } catch {
    throw new HttpError('MALFORMED_JSON')
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError('INVALID_REQUEST')
  return value as Record<string, unknown>
}
