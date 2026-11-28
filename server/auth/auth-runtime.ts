import { isIP } from 'node:net'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Pool, QueryResultRow } from 'pg'
import { normalizeUsername } from './identity.ts'
import { createOwnerAuthIdentityResolver } from './owner-auth-identity.ts'
import { createPostgresOwnerIdentityLookup } from './postgres-owner-identity-lookup.ts'
import { createSupabaseAuthProvider, SupabaseAuthProviderError } from './supabase-auth-provider.ts'
import type { ProviderSession } from './supabase-auth-provider.ts'
import { withHostedDatabaseRole } from '../db/postgres.ts'
import { createAuthSessionSecurity } from '../security/auth-session-security.ts'
import { createLocatorCrypto } from '../security/locator-crypto.ts'
import { HttpError, singleHeader } from '../http/boundary.ts'

const environment = 'hosted-development'
const cookies = { bootstrap: '__Host-ps_bootstrap', flow: '__Host-ps_flow', session: '__Host-ps_session' } as const
type Purpose = keyof typeof cookies
type SessionRow = {
  session_id: string
  owner_id: string
  auth_user_id: string
  owner_epoch: string
  recent_at: Date
  encrypted_tokens: Buffer
  token_key_id: string
}
type FlowRow = Omit<SessionRow, 'session_id'> & {
  flow_id: string
  claim_epoch: string
  flow_state: { factorId: string; challengeId: string; providerSessionId: string }
}

export function readAuthKey(value: string | undefined) {
  const bytes = Buffer.from(value ?? '', 'base64url')
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) throw new Error('Invalid Auth key')
  return bytes
}

export function readAuthKeyring(value: string | undefined) {
  const values = new Map<string, Buffer>()
  for (const entry of (value ?? '').split(',')) {
    const [id, value, extra] = entry.split(':')
    if (!id || !value || extra !== undefined || values.has(id)) throw new Error('Invalid Auth keyring')
    values.set(id, readAuthKey(value))
  }
  return values
}

function readCookie(request: IncomingMessage, purpose: Purpose) {
  const name = cookies[purpose]
  const values = (request.headers.cookie ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(name + '=')).map(part => part.slice(name.length + 1))
  if (values.length > 1 || (values.length === 1 &&
      (!/^[A-Za-z0-9_-]{43}$/.test(values[0]) || Buffer.from(values[0], 'base64url').toString('base64url') !== values[0]))) {
    throw new HttpError('INVALID_REQUEST')
  }
  return values[0]
}

function setCookie(response: ServerResponse, purpose: Purpose, value: string, maxAge: number) {
  const existing = response.getHeader('Set-Cookie')
  const cookie = `${cookies[purpose]}=${value}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Lax`
  response.setHeader('Set-Cookie', [...(Array.isArray(existing) ? existing : []), cookie])
}

export function createAuthRuntime(pool: Pool, env: NodeJS.ProcessEnv = process.env) {
  const security = createAuthSessionSecurity(environment, {
    activeTokenKeyId: env.AUTH_TOKEN_ACTIVE_KEY_ID ?? '',
    tokenKeys: readAuthKeyring(env.AUTH_TOKEN_KEYS),
    sessionDigestKey: readAuthKey(env.AUTH_SESSION_DIGEST_KEY),
    csrfKey: readAuthKey(env.AUTH_CSRF_KEY),
    rateKey: readAuthKey(env.AUTH_RATE_KEY),
  })
  const locator = createLocatorCrypto(env.AUTH_LOCATOR_ACTIVE_KEY_ID ?? '', readAuthKeyring(env.AUTH_LOCATOR_KEYS))
  const resolve = createOwnerAuthIdentityResolver(createPostgresOwnerIdentityLookup(pool), locator, environment)
  const provider = createSupabaseAuthProvider(env.SUPABASE_PUBLISHABLE_KEY ?? '')
  const globalDigest = security.keyedDigest('global', environment)

  async function sql<T extends QueryResultRow>(statement: string, values: unknown[]) {
    return withHostedDatabaseRole(pool, 'auth_session_login', async client => (await client.query<T>(statement, values)).rows[0])
  }

  async function limit(scope: string, digest: Buffer, secondary: Buffer | null = null) {
    const row = await sql<{ allowed: boolean; retry_after_seconds: number }>(
      'SELECT * FROM api.auth_rate_limit($1,$2,$3,$4)', [scope, digest, secondary, globalDigest],
    )
    if (!row?.allowed) throw new HttpError('RATE_LIMITED')
  }

  function csrf(request: IncomingMessage, token: string | undefined, purpose: Purpose) {
    if (!token || !security.verifyCsrf(token, purpose, singleHeader(request, 'x-csrf-token') ?? '')) {
      throw new HttpError('CSRF_REJECTED')
    }
  }

  async function session(request: IncomingMessage, protect = false, touch = true) {
    const token = readCookie(request, 'session')
    if (protect) csrf(request, token, 'session')
    if (!token) return
    const digest = security.digestCookie(token, 'session')
    const row = await sql<SessionRow>('SELECT * FROM api.auth_session_read($1,$2)', [digest, touch])
    if (row) return { ...row, token, digest }
  }

  function binding(row: Omit<SessionRow, 'session_id' | 'encrypted_tokens' | 'token_key_id' | 'recent_at'>, sessionId: string, purpose: 'login' | 'session'): import('../security/auth-session-security.ts').AuthSessionBinding {
    return { environment, purpose, ownerId: row.owner_id, authUserId: row.auth_user_id, ownerEpoch: BigInt(row.owner_epoch), sessionId }
  }

  async function verified(result: ProviderSession, userId: string, assurance: 'aal1' | 'aal2', previousSessionId?: string) {
    if (result.userId !== userId) throw new HttpError('AUTH_REJECTED')
    const claims = await provider.getVerifiedClaims(result.accessToken)
    if (claims.userId !== userId || !claims.sessionId || claims.assuranceLevel !== assurance ||
        (previousSessionId && claims.sessionId !== previousSessionId) ||
        (await provider.getUser(result.accessToken)).id !== userId) throw new HttpError('AUTH_REJECTED')
    return claims
  }

  return {
    session,
    async authorizeAction(digest: Buffer, action: 'publish' | 'unpublish' | 'archive', target: string, operation: string, fingerprint: Buffer, code: string) {
      await limit('step_up_flow', security.keyedDigest('step_up_flow', Buffer.concat([digest, fingerprint]).toString('hex')))
      const lease = await sql<SessionRow & { refresh_epoch: string }>(
        'SELECT * FROM api.auth_session_refresh_claim($1)', [digest])
      if (!lease) throw new HttpError('AUTH_REJECTED')
      const sessionBinding = binding(lease, lease.session_id, 'session')
      let accepted = false
      try {
        let tokens = security.decryptProviderTokens({ bytes: lease.encrypted_tokens, keyId: lease.token_key_id }, sessionBinding)
        if (tokens.expiresAt <= Math.floor(Date.now() / 1000) + 30) {
          const result = await provider.refreshSession(tokens.refreshToken)
          const claims = await verified(result, lease.auth_user_id, 'aal2')
          tokens = { ...pickTokens(result), expiresAt: claims.expiresAt }
        }
        const before = await provider.getVerifiedClaims(tokens.accessToken)
        if (before.userId !== lease.auth_user_id || before.assuranceLevel !== 'aal2' || !before.sessionId) {
          throw new HttpError('AUTH_REJECTED')
        }
        const factor = (await provider.listFactors(tokens.accessToken)).find(item => item.status === 'verified')
        if (!factor) throw new HttpError('AUTH_REJECTED')
        const challenge = await provider.challengeFactor(tokens.accessToken, factor.id)
        const result = await provider.verifyFactor(tokens.accessToken, factor.id, challenge.challengeId, code).catch((error: unknown) => {
          if (error instanceof SupabaseAuthProviderError && error.kind === 'credentials_rejected') return
          throw error
        })
        if (result) {
          const claims = await verified(result, lease.auth_user_id, 'aal2', before.sessionId)
          tokens = { ...pickTokens(result), expiresAt: claims.expiresAt }
          accepted = true
        }
        const envelope = security.encryptProviderTokens(tokens, sessionBinding)
        const completed = await sql<{ completed: boolean }>('SELECT api.auth_session_refresh_complete($1,$2,$3,$4,$5) AS completed',
          [lease.session_id, digest, lease.refresh_epoch, envelope.bytes, envelope.keyId])
        if (!completed?.completed) throw new HttpError('AUTH_REJECTED')
      } catch (error) {
        await sql('SELECT api.auth_session_revoke($1)', [digest])
        throw error
      }
      if (!accepted) throw new HttpError('AUTH_REJECTED')
      const proofId = randomUUID()
      const proofDigest = security.digestCookie(security.newOpaqueToken(), 'step_up')
      await sql('SELECT * FROM api.auth_step_up_create($1,$2,$3,$4,$5,$6,$7)',
        [proofId, proofDigest, digest, action, target, operation, fingerprint])
      await sql('SELECT * FROM api.auth_step_up_verify($1,$2,$3)', [proofId, proofDigest, digest])
      return proofId
    },
    async handle(route: string, request: IncomingMessage, response: ServerResponse, body: Record<string, unknown>) {
      if (route === 'session') {
        if (readCookie(request, 'session')) await limit('global', globalDigest)
        const current = await session(request)
        if (current) return { state: 'authenticated', csrf: security.csrfToken(current.token, 'session') }
        const flow = readCookie(request, 'flow')
        if (flow) return { state: 'mfa', csrf: security.csrfToken(flow, 'flow') }
        const token = security.newOpaqueToken()
        setCookie(response, 'bootstrap', token, 600)
        return { state: 'anonymous', csrf: security.csrfToken(token, 'bootstrap') }
      }

      if (route === 'login') {
        csrf(request, readCookie(request, 'bootstrap'), 'bootstrap')
        const username = normalizeUsername(body.username)
        if (typeof body.password !== 'string' || !body.password || Buffer.byteLength(body.password) > 1024) {
          throw new HttpError('AUTH_REJECTED')
        }
        // Only Vercel's edge-provided single client address is accepted. Unknown sources share a bucket.
        const forwarded = env.VERCEL === '1' ? singleHeader(request, 'x-forwarded-for') : undefined
        const address = forwarded && isIP(forwarded) ? new URL(isIP(forwarded) === 6 ? `http://[${forwarded}]` : `http://${forwarded}`).hostname : 'unknown'
        await limit('login_pair', security.keyedDigest('login_pair', JSON.stringify([username, address])),
          security.keyedDigest('login_source', address))
        const owner = await resolve.resolve(username)
        if (!owner) throw new HttpError('AUTH_REJECTED')
        const result = await provider.signInWithPassword(owner.email, body.password)
        const claims = await verified(result, owner.authUserId, 'aal1')
        const factor = (await provider.listFactors(result.accessToken)).find(item => item.status === 'verified')
        if (!factor) throw new HttpError('AUTH_REJECTED')
        const { challengeId } = await provider.challengeFactor(result.accessToken, factor.id)
        const flowId = randomUUID()
        const token = security.newOpaqueToken()
        const envelope = security.encryptProviderTokens({ ...pickTokens(result), expiresAt: claims.expiresAt },
          { environment, purpose: 'login', ownerId: owner.ownerId, authUserId: owner.authUserId, ownerEpoch: owner.ownerEpoch, sessionId: flowId })
        await sql('SELECT api.auth_flow_create($1,$2,$3,$4,clock_timestamp()+interval \'5 minutes\',$5,$6,$7)', [
          flowId, owner.ownerId, owner.ownerEpoch, security.digestCookie(token, 'flow'), envelope.bytes, envelope.keyId,
          { factorId: factor.id, challengeId, providerSessionId: claims.sessionId },
        ])
        setCookie(response, 'bootstrap', '', 0)
        setCookie(response, 'flow', token, 300)
        return { state: 'mfa', csrf: security.csrfToken(token, 'flow') }
      }

      if (route === 'mfa') {
        const token = readCookie(request, 'flow')
        csrf(request, token, 'flow')
        if (!token || typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) throw new HttpError('INVALID_REQUEST')
        const digest = security.digestCookie(token, 'flow')
        await limit('mfa_flow', security.keyedDigest('mfa_flow', token))
        const flow = await sql<FlowRow>('SELECT * FROM api.auth_flow_claim($1)', [digest])
        if (!flow) throw new HttpError('AUTH_REJECTED')
        const { factorId, challengeId, providerSessionId } = flow.flow_state
        try {
          const tokens = security.decryptProviderTokens({ bytes: flow.encrypted_tokens, keyId: flow.token_key_id },
            binding(flow, flow.flow_id, 'login'))
          console.info('[MFA] Starting provider verification')

        const result = await provider.verifyFactor(
            tokens.accessToken,
            factorId,
            challengeId,
            body.code
        ).catch((error: unknown) => {
            console.warn('[MFA] Provider verification failed', {
                kind: error instanceof SupabaseAuthProviderError
                    ? error.kind
                    : 'unexpected',
            })

            throw error
        })

        console.info('[MFA] Provider verification succeeded')

        const diagnosticClaims = await provider.getVerifiedClaims(
            result.accessToken
        )

        console.info('[MFA] Claims validation', {
            responseUserMatches:
                result.userId === flow.auth_user_id,
            claimsUserMatches:
                diagnosticClaims.userId === flow.auth_user_id,
            assuranceLevel:
                diagnosticClaims.assuranceLevel,
            hasSessionId:
                Boolean(diagnosticClaims.sessionId),
            sessionIdMatches:
                diagnosticClaims.sessionId === providerSessionId,
        })

        const claims = await verified(
            result,
            flow.auth_user_id,
            'aal2',
            providerSessionId
        )

        console.info('[MFA] Claims verification succeeded')
          const sessionId = randomUUID()
          const sessionToken = security.newOpaqueToken()
          const envelope = security.encryptProviderTokens({ ...pickTokens(result), expiresAt: claims.expiresAt },
            binding(flow, sessionId, 'session'))
          await sql('SELECT * FROM api.auth_session_issue($1,$2,$3,$4,$5,$6,$7)', [
            flow.flow_id, digest, flow.claim_epoch, sessionId, security.digestCookie(sessionToken, 'session'),
            envelope.bytes, envelope.keyId,
          ])
          setCookie(response, 'flow', '', 0)
          setCookie(response, 'session', sessionToken, 28_800)
          return { state: 'authenticated', csrf: security.csrfToken(sessionToken, 'session') }
        } catch (error) {
          const retry = error instanceof SupabaseAuthProviderError && error.kind === 'credentials_rejected'
          await sql('SELECT api.auth_flow_release($1,$2,$3,$4,$5)', [flow.flow_id, digest, flow.claim_epoch, flow.flow_state, !retry])
          if (!retry) setCookie(response, 'flow', '', 0)
          throw error
        }
      }

      const current = await session(request, true, false)
      if (current) {
        await sql('SELECT api.auth_session_revoke($1)', [current.digest])
        try {
          const tokens = security.decryptProviderTokens({ bytes: current.encrypted_tokens, keyId: current.token_key_id },
            binding(current, current.session_id, 'session'))
          await limit('global', globalDigest)
          await provider.signOut(tokens.accessToken)
        } catch {
          // The application session has already been revoked.
        }
      }
      setCookie(response, 'session', '', 0)
      setCookie(response, 'flow', '', 0)
      return { state: 'anonymous' }
    },
  }
}

function pickTokens(result: ProviderSession) {
  return { accessToken: result.accessToken, refreshToken: result.refreshToken }
}

export type AuthRuntime = ReturnType<typeof createAuthRuntime>
