import { createPublicKey, verify as verifySignature, type JsonWebKey } from 'node:crypto'

const projectRef = 'fmlbqctyuzasfrnvnmgr'
const projectUrl = `https://${projectRef}.supabase.co`
const maxResponseBytes = 64 * 1024
const maxTotpEnrollmentResponseBytes = 2 * 1024 * 1024
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const keyIdPattern = /^[A-Za-z0-9._-]{1,128}$/
const tokenPattern = /^[A-Za-z0-9._~-]{16,8192}$/
const refreshTokenPattern = /^(?:[a-z0-9]{12}|[A-Za-z0-9._~-]{16,8192})$/

export type ProviderAssurance = 'aal1' | 'aal2'

export type ProviderSession = Readonly<{
  accessToken: string
  refreshToken: string
  expiresIn: number
  tokenType: 'bearer'
  userId: string
}>

export type ProviderFactor = Readonly<{
  id: string
  type: 'totp'
  status: 'verified' | 'unverified'
}>

export type TotpEnrollment = Readonly<{
  factorId: string
  secret: string
  uri: string
}>

export type VerifiedProviderClaims = Readonly<{
  userId: string
  assuranceLevel: ProviderAssurance
  expiresAt: number
  sessionId?: string
}>

export type SupabaseAuthErrorKind =
  | 'credentials_rejected'
  | 'provider_rejected'
  | 'unavailable'
  | 'invalid_response'

export class SupabaseAuthProviderError extends Error {
  readonly kind: SupabaseAuthErrorKind

  constructor(kind: SupabaseAuthErrorKind) {
    super('Supabase Auth request failed')
    this.name = 'SupabaseAuthProviderError'
    this.kind = kind
  }
}

type JsonRecord = Record<string, unknown>
type JsonWebKeyRecord = JsonWebKey & Readonly<{ kid?: string; alg?: string; use?: string }>

function providerError(kind: SupabaseAuthErrorKind): SupabaseAuthProviderError {
  return new SupabaseAuthProviderError(kind)
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPublicApiKey(value: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(value)) return true
  const parts = value.split('.')
  if (parts.length !== 3 || !parts[1] || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return false
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as unknown
    return isRecord(payload) && payload.role === 'anon'
  } catch {
    return false
  }
}

function decodeBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw providerError('invalid_response')
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.toString('base64url') !== value) throw providerError('invalid_response')
  return bytes
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw providerError('invalid_response')
  }
}

async function readBoundedJson(
  response: Response,
  maxBytes: number = maxResponseBytes,
): Promise<unknown> {
  const declaredSize = Number(
    response.headers.get('content-length'),
  )

  if (
    Number.isFinite(declaredSize) &&
    declaredSize > maxBytes
  ) {
    throw providerError('invalid_response')
  }

  if (!response.body) {
    throw providerError('invalid_response')
  }

  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let size = 0

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) break

      size += value.byteLength

      if (size > maxBytes) {
        if (process.env.APP_ENV === 'hosted-development') {
          console.warn('[Auth response size exceeded]', {
            receivedBytes: size,
            allowedBytes: maxBytes,
          })
        }

        await reader.cancel()
        throw providerError('invalid_response')
      }

      chunks.push(Buffer.from(value))
    }
  } catch (error) {
    if (error instanceof SupabaseAuthProviderError) {
      throw error
    }

    throw providerError('unavailable')
  } finally {
    reader.releaseLock()
  }

  if (
    process.env.APP_ENV === 'hosted-development' &&
    maxBytes === maxTotpEnrollmentResponseBytes
  ) {
    console.info('[MFA response size]', {
      receivedBytes: size,
      allowedBytes: maxBytes,
    })
  }

  try {
    return parseJson(
      new TextDecoder('utf-8', {
        fatal: true,
      }).decode(Buffer.concat(chunks)),
    )
  } catch (error) {
    if (error instanceof SupabaseAuthProviderError) {
      throw error
    }

    throw providerError('invalid_response')
  }
}

function parseUserId(value: unknown): string {
  if (!isRecord(value) || typeof value.id !== 'string' || !uuidPattern.test(value.id)) {
    throw providerError('invalid_response')
  }
  return value.id.toLowerCase()
}

function parseSession(value: unknown): ProviderSession {
  if (!isRecord(value) ||
      typeof value.access_token !== 'string' || !tokenPattern.test(value.access_token) ||
      typeof value.refresh_token !== 'string' || !refreshTokenPattern.test(value.refresh_token) ||
      typeof value.expires_in !== 'number' || !Number.isSafeInteger(value.expires_in) ||
      value.expires_in < 1 || value.expires_in > 31 * 24 * 60 * 60 ||
      typeof value.token_type !== 'string' || value.token_type.toLowerCase() !== 'bearer') {
    throw providerError('invalid_response')
  }
  return {
    accessToken: value.access_token,
    refreshToken: value.refresh_token,
    expiresIn: value.expires_in,
    tokenType: 'bearer',
    userId: parseUserId(value.user),
  }
}

function parseJwks(value: unknown): readonly JsonWebKeyRecord[] {
  if (!isRecord(value) || !Array.isArray(value.keys) || value.keys.length > 32) {
    throw providerError('invalid_response')
  }
  const keys = value.keys.filter((item): item is JsonWebKeyRecord =>
    isRecord(item) && typeof item.kid === 'string' && keyIdPattern.test(item.kid) &&
    (item.use === undefined || item.use === 'sig') &&
    !['d', 'p', 'q', 'dp', 'dq', 'qi'].some(name => name in item) &&
    (item.alg === undefined || item.alg === 'ES256' || item.alg === 'RS256') &&
    ((item.kty === 'EC' && item.crv === 'P-256' &&
      typeof item.x === 'string' && typeof item.y === 'string') ||
      (item.kty === 'RSA' && typeof item.n === 'string' && typeof item.e === 'string')),
  )
  if (keys.length !== value.keys.length || new Set(keys.map(key => key.kid)).size !== keys.length) {
    throw providerError('invalid_response')
  }
  return keys
}

function parseClaims(
  headerValue: unknown,
  claimsValue: unknown,
  token: string,
  keys: readonly JsonWebKeyRecord[],
  nowSeconds: number,
): VerifiedProviderClaims {
  if (!isRecord(headerValue) || !isRecord(claimsValue) ||
      (headerValue.alg !== 'ES256' && headerValue.alg !== 'RS256') ||
      typeof headerValue.kid !== 'string' || !keyIdPattern.test(headerValue.kid) ||
      (headerValue.typ !== undefined && headerValue.typ !== 'JWT') ||
      typeof claimsValue.iss !== 'string' || claimsValue.iss !== `${projectUrl}/auth/v1` ||
      !(claimsValue.aud === 'authenticated' ||
        (Array.isArray(claimsValue.aud) && claimsValue.aud.includes('authenticated'))) ||
      typeof claimsValue.sub !== 'string' || !uuidPattern.test(claimsValue.sub) ||
      (claimsValue.aal !== 'aal1' && claimsValue.aal !== 'aal2') ||
      typeof claimsValue.exp !== 'number' || !Number.isSafeInteger(claimsValue.exp) ||
      claimsValue.exp <= nowSeconds ||
      (claimsValue.nbf !== undefined &&
        (typeof claimsValue.nbf !== 'number' || !Number.isSafeInteger(claimsValue.nbf))) ||
      (claimsValue.iat !== undefined &&
        (typeof claimsValue.iat !== 'number' || !Number.isSafeInteger(claimsValue.iat))) ||
      (typeof claimsValue.nbf === 'number' && claimsValue.nbf > nowSeconds + 30) ||
      (typeof claimsValue.iat === 'number' && claimsValue.iat > nowSeconds + 30)) {
    throw providerError('invalid_response')
  }

  const key = keys.find(candidate => candidate.kid === headerValue.kid &&
    (candidate.alg === undefined || candidate.alg === headerValue.alg) &&
    candidate.kty === (headerValue.alg === 'ES256' ? 'EC' : 'RSA'))
  if (!key) throw providerError('invalid_response')

  const parts = token.split('.')
  const signature = decodeBase64Url(parts[2])
  const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii')
  let valid: boolean
  try {
    const publicKey = createPublicKey({ key, format: 'jwk' })
    valid = headerValue.alg === 'ES256'
      ? verifySignature('sha256', signedContent, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
      : verifySignature('RSA-SHA256', signedContent, publicKey, signature)
  } catch {
    throw providerError('invalid_response')
  }
  if (!valid) throw providerError('invalid_response')

  const sessionId = typeof claimsValue.session_id === 'string' && uuidPattern.test(claimsValue.session_id)
    ? claimsValue.session_id.toLowerCase()
    : undefined
  return {
    userId: claimsValue.sub.toLowerCase(),
    assuranceLevel: claimsValue.aal,
    expiresAt: claimsValue.exp,
    ...(sessionId ? { sessionId } : {}),
  }
}

export function createSupabaseAuthProvider(
  apiKey: string,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
) {
  if (typeof apiKey !== 'string' || !isPublicApiKey(apiKey)) {
    throw new Error('Invalid Supabase Auth configuration')
  }

  let jwksCache: Readonly<{ expiresAt: number; keys: readonly JsonWebKeyRecord[] }> | undefined
  let jwksRequest: Promise<readonly JsonWebKeyRecord[]> | undefined

  async function request(path: string, method: 'GET' | 'POST', accessToken?: string, body?: unknown): Promise<Response> {
    const headers = new Headers({
      Accept: 'application/json',
      apikey: apiKey,
    })
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    let response: Response
    try {
      response = await fetcher(new URL(`/auth/v1/${path}`, projectUrl), {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(5_000),
      })
    } catch {
      throw providerError('unavailable')
    }
    if (!response.ok) {
      try {
        await response.body?.cancel()
      } catch {
        // The provider response is already rejected; cancellation is best-effort cleanup.
      }
      throw providerError(response.status === 400 || response.status === 401 || response.status === 422
        ? 'credentials_rejected'
        : 'unavailable')
    }
    return response
  }

  async function loadJwks(): Promise<readonly JsonWebKeyRecord[]> {
    if (jwksCache && jwksCache.expiresAt > now()) return jwksCache.keys
    if (!jwksRequest) {
      jwksRequest = (async () => {
        const response = await request('.well-known/jwks.json', 'GET')
        const keys = parseJwks(await readBoundedJson(response))
        jwksCache = { keys, expiresAt: now() + 5 * 60 * 1000 }
        return keys
      })()
    }
    try {
      return await jwksRequest
    } finally {
      jwksRequest = undefined
    }
  }

  return Object.freeze({
    async signInWithPassword(email: string, password: string): Promise<ProviderSession> {
      if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' ||
          password.length === 0 || Buffer.byteLength(password, 'utf8') > 1024) {
        throw providerError('credentials_rejected')
      }
      const response = await request('token?grant_type=password', 'POST', undefined, { email, password })
      return parseSession(await readBoundedJson(response))
    },

    async refreshSession(refreshToken: string): Promise<ProviderSession> {
      if (typeof refreshToken !== 'string' || !refreshTokenPattern.test(refreshToken)) {
        throw providerError('credentials_rejected')
      }
      const response = await request('token?grant_type=refresh_token', 'POST', undefined, {
        refresh_token: refreshToken,
      })
      return parseSession(await readBoundedJson(response))
    },

    async getUser(accessToken: string): Promise<Readonly<{ id: string }>> {
      if (typeof accessToken !== 'string' || !tokenPattern.test(accessToken)) {
        throw providerError('credentials_rejected')
      }
      const response = await request('user', 'GET', accessToken)
      return { id: parseUserId(await readBoundedJson(response)) }
    },

    async getConfirmedEmail(accessToken: string, userId: string): Promise<string> {
      if (!tokenPattern.test(accessToken) || !uuidPattern.test(userId)) throw providerError('credentials_rejected')
      const response = await request('user', 'GET', accessToken)
      const value = await readBoundedJson(response)
      if (!isRecord(value) || parseUserId(value) !== userId || typeof value.email !== 'string' ||
          typeof value.email_confirmed_at !== 'string' || !Number.isFinite(Date.parse(value.email_confirmed_at))) {
        throw providerError('credentials_rejected')
      }
      return value.email
    },

    async getVerifiedClaims(accessToken: string): Promise<VerifiedProviderClaims> {
      if (typeof accessToken !== 'string' || !tokenPattern.test(accessToken)) {
        throw providerError('credentials_rejected')
      }
      const parts = accessToken.split('.')
      if (parts.length !== 3) throw providerError('invalid_response')
      const header = parseJson(decodeBase64Url(parts[0]).toString('utf8'))
      const claims = parseJson(decodeBase64Url(parts[1]).toString('utf8'))
      return parseClaims(header, claims, accessToken, await loadJwks(), Math.floor(now() / 1000))
    },

    async listFactors(accessToken: string): Promise<readonly ProviderFactor[]> {
      if (typeof accessToken !== 'string' || !tokenPattern.test(accessToken)) {
        throw providerError('credentials_rejected')
      }
      const response = await request('user', 'GET', accessToken)
      const value = await readBoundedJson(response)
      if (!isRecord(value) || typeof value.id !== 'string' || !uuidPattern.test(value.id)) throw providerError('invalid_response')
      if (value.factors === undefined) return []
      if (!Array.isArray(value.factors) || value.factors.length > 32) {
        throw providerError('invalid_response')
      }
      return value.factors.flatMap((factor): ProviderFactor[] => {
        if (!isRecord(factor)) throw providerError('invalid_response')
        if (factor.factor_type !== 'totp') return []
        if (typeof factor.id !== 'string' || !uuidPattern.test(factor.id) ||
            (factor.status !== 'verified' && factor.status !== 'unverified')) {
          throw providerError('invalid_response')
        }
        return [{ id: factor.id.toLowerCase(), type: 'totp', status: factor.status }]
      })
    },

    async enrollTotp(accessToken: string): Promise<TotpEnrollment> {
      if (
        typeof accessToken !== 'string' ||
        !tokenPattern.test(accessToken)
      ) {
        throw providerError('credentials_rejected')
      }

      const response = await request('factors', 'POST', accessToken, {
        factor_type: 'totp',
        friendly_name: 'Portfolio Studio',
        issuer: 'Portfolio Studio',
      })

      const value = await readBoundedJson(response, maxTotpEnrollmentResponseBytes)

      const validRecord = isRecord(value)
      const validId =
        validRecord &&
        typeof value.id === 'string' &&
        uuidPattern.test(value.id)

      const totp = validRecord && isRecord(value.totp)
        ? value.totp
        : undefined

      const validSecret =
        typeof totp?.secret === 'string' &&
        /^[A-Z2-7]{16,128}$/.test(totp.secret)

      const validUri =
        typeof totp?.uri === 'string' &&
        totp.uri.length <= 1024

      if (process.env.APP_ENV === 'hosted-development') {
        console.info('[MFA enrollment response]', {
          validRecord,
          validId,
          hasTotp: Boolean(totp),
          validSecret,
          validUri,
        })
      }

      if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        !uuidPattern.test(value.id) ||
        !isRecord(value.totp) ||
        typeof value.totp.secret !== 'string' ||
        !/^[A-Z2-7]{16,128}$/.test(value.totp.secret) ||
        typeof value.totp.uri !== 'string' ||
        value.totp.uri.length > 1024
      ) {
        throw providerError('invalid_response')
      }

      let uri: URL

      try {
        uri = new URL(value.totp.uri)
      } catch {
        throw providerError('invalid_response')
      }

      const checks = {
        validProtocol: uri.protocol === 'otpauth:',
        validHostname: uri.hostname === 'totp',
        noCredentials: !uri.username && !uri.password,
        noHash: !uri.hash,
        matchingSecret:
          uri.searchParams.get('secret') === value.totp.secret,
        matchingIssuer:
          uri.searchParams.get('issuer') === 'Portfolio Studio',
      }

      if (process.env.APP_ENV === 'hosted-development') {
        console.info('[MFA enrollment URI]', checks)
      }

      if (!Object.values(checks).every(Boolean)) {
        throw providerError('invalid_response')
      }

      return {
        factorId: value.id.toLowerCase(),
        secret: value.totp.secret,
        uri: value.totp.uri,
      }
    },

    async challengeFactor(accessToken: string, factorId: string): Promise<Readonly<{ challengeId: string }>> {
      if (typeof accessToken !== 'string' || !tokenPattern.test(accessToken) || !uuidPattern.test(factorId)) {
        throw providerError('credentials_rejected')
      }
      const response = await request(`factors/${factorId.toLowerCase()}/challenge`, 'POST', accessToken, {})
      const value = await readBoundedJson(response)
      if (!isRecord(value) || typeof value.id !== 'string' || !uuidPattern.test(value.id)) {
        throw providerError('invalid_response')
      }
      return { challengeId: value.id.toLowerCase() }
    },

    async verifyFactor(
      accessToken: string,
      factorId: string,
      challengeId: string,
      code: string,
    ): Promise<ProviderSession> {
      if (typeof accessToken !== 'string' || !tokenPattern.test(accessToken) ||
          !uuidPattern.test(factorId) || !uuidPattern.test(challengeId) || !/^\d{6}$/.test(code)) {
        throw providerError('credentials_rejected')
      }
      const response = await request(`factors/${factorId.toLowerCase()}/verify`, 'POST', accessToken, {
        challenge_id: challengeId.toLowerCase(),
        code,
      })
      return parseSession(await readBoundedJson(response))
    },

    async signOut(accessToken: string): Promise<void> {
      if (typeof accessToken !== 'string' || !tokenPattern.test(accessToken)) {
        throw providerError('credentials_rejected')
      }
      const response = await request('logout?scope=local', 'POST', accessToken, {})
      try {
        await response.body?.cancel()
      } catch {
        // The provider has already confirmed logout; cancellation is best-effort cleanup.
      }
    },
  })
}
