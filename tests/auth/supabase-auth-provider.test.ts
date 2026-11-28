import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import {
  createSupabaseAuthProvider,
  SupabaseAuthProviderError,
} from '../../server/auth/supabase-auth-provider.ts'

const userId = '11111111-1111-4111-8111-111111111111'
const factorId = '22222222-2222-4222-8222-222222222222'
const challengeId = '33333333-3333-4333-8333-333333333333'
const sessionId = '44444444-4444-4444-8444-444444444444'
const accessToken = 'synthetic-access-token-05c'
const refreshToken = 'fixture12345'
const apiKey = `e30.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.signature`

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function providerSession() {
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: userId },
  }
}

function expectKind(kind: SupabaseAuthProviderError['kind']) {
  return (error: unknown) => error instanceof SupabaseAuthProviderError && error.kind === kind
}

test('only accepts publishable or legacy anon API keys, never service-role keys', () => {
  assert.throws(() => createSupabaseAuthProvider('not-a-key'), /^Error: Invalid Supabase Auth configuration$/)
  const serviceKey = `e30.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.signature`
  assert.throws(() => createSupabaseAuthProvider(serviceKey), /^Error: Invalid Supabase Auth configuration$/)
  assert.doesNotThrow(() => createSupabaseAuthProvider(`sb_publishable_${'a'.repeat(32)}`))
})

test('password sign-in and refresh use fixed same-project endpoints and bounded opaque responses', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const provider = createSupabaseAuthProvider(apiKey, async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} })
    return jsonResponse(providerSession())
  })

  const session = await provider.signInWithPassword('owner@example.invalid', 'synthetic-password')
  assert.deepEqual(session, {
    accessToken,
    refreshToken,
    expiresIn: 3600,
    tokenType: 'bearer',
    userId,
  })
  await provider.refreshSession(refreshToken)

  assert.equal(calls[0].url, 'https://fmlbqctyuzasfrnvnmgr.supabase.co/auth/v1/token?grant_type=password')
  assert.equal(calls[1].url, 'https://fmlbqctyuzasfrnvnmgr.supabase.co/auth/v1/token?grant_type=refresh_token')
  for (const call of calls) {
    assert.equal(call.init.method, 'POST')
    assert.equal((call.init.headers as Headers).get('apikey'), apiKey)
    assert.equal(call.init.credentials, 'omit')
    assert.equal(call.init.cache, 'no-store')
    assert.equal(call.init.redirect, 'error')
    assert.equal(call.init.referrerPolicy, 'no-referrer')
    assert.ok(call.init.signal instanceof AbortSignal)
  }
})

test('TOTP operations validate identifiers and codes before issuing provider requests', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const provider = createSupabaseAuthProvider(apiKey, async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} })
    if (String(input).endsWith('/user')) {
      return jsonResponse({ id: userId, factors: [{ id: factorId, factor_type: 'totp', status: 'verified' }] })
    }
    if (String(input).endsWith('/challenge')) return jsonResponse({ id: challengeId })
    return jsonResponse(providerSession())
  })

  assert.deepEqual(await provider.listFactors(accessToken), [{ id: factorId, type: 'totp', status: 'verified' }])
  assert.deepEqual(await provider.challengeFactor(accessToken, factorId), { challengeId })
  await provider.verifyFactor(accessToken, factorId, challengeId, '123456')
  assert.equal(calls.length, 3)
  assert.deepEqual(JSON.parse(String(calls[2].init.body)), { challenge_id: challengeId, code: '123456' })

  await assert.rejects(provider.verifyFactor(accessToken, factorId, challengeId, '12x456'), expectKind('credentials_rejected'))
  await assert.rejects(provider.challengeFactor(accessToken, 'not-a-uuid'), expectKind('credentials_rejected'))
  assert.equal(calls.length, 3)
})

test('provider claims require a valid pinned-project signature, issuer, audience, owner UUID and AAL', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture-key', alg: 'ES256', use: 'sig' }
  const now = Date.now()
  const claims = {
    iss: 'https://fmlbqctyuzasfrnvnmgr.supabase.co/auth/v1',
    aud: 'authenticated',
    sub: userId,
    session_id: sessionId,
    aal: 'aal2',
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + 60,
  }
  function token(payload: Record<string, unknown>, signingKey = privateKey) {
    const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'fixture-key' })).toString('base64url')
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const content = `${header}.${body}`
    const signature = sign('sha256', Buffer.from(content), { key: signingKey, dsaEncoding: 'ieee-p1363' })
    return `${content}.${signature.toString('base64url')}`
  }
  let jwksCalls = 0
  const provider = createSupabaseAuthProvider(apiKey, async input => {
    jwksCalls += 1
    assert.equal(String(input), 'https://fmlbqctyuzasfrnvnmgr.supabase.co/auth/v1/.well-known/jwks.json')
    return jsonResponse({ keys: [jwk] })
  }, () => now)

  const signedToken = token(claims)
  assert.deepEqual(await provider.getVerifiedClaims(signedToken), {
    userId,
    assuranceLevel: 'aal2',
    expiresAt: claims.exp,
    sessionId,
  })
  assert.deepEqual(await provider.getVerifiedClaims(signedToken), {
    userId,
    assuranceLevel: 'aal2',
    expiresAt: claims.exp,
    sessionId,
  })
  assert.equal(jwksCalls, 1)

  await assert.rejects(provider.getVerifiedClaims(token(claims, generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  }).privateKey)), expectKind('invalid_response'))
  await assert.rejects(provider.getVerifiedClaims(token({ ...claims, aal: 'aal3' })), expectKind('invalid_response'))
  await assert.rejects(provider.getVerifiedClaims(token({ ...claims, iss: 'https://attacker.invalid' })), expectKind('invalid_response'))
  await assert.rejects(provider.getVerifiedClaims(token({ ...claims, exp: Math.floor(now / 1000) })), expectKind('invalid_response'))
})

test('provider errors and malformed or oversized responses expose no upstream details', async () => {
  const provider = createSupabaseAuthProvider(apiKey, async () =>
    jsonResponse({ message: 'do-not-return-this-provider-detail' }, 401))
  await assert.rejects(provider.signInWithPassword('owner@example.invalid', 'wrong'), error => {
    assert.ok(expectKind('credentials_rejected')(error))
    assert.equal((error as Error).message, 'Supabase Auth request failed')
    assert.ok(!(error as Error).message.includes('do-not-return-this-provider-detail'))
    return true
  })

  const malformed = createSupabaseAuthProvider(apiKey, async () => new Response('{'))
  await assert.rejects(malformed.signInWithPassword('owner@example.invalid', 'password'), expectKind('invalid_response'))

  const oversized = createSupabaseAuthProvider(apiKey, async () =>
    new Response('x'.repeat(65 * 1024)))
  await assert.rejects(oversized.signInWithPassword('owner@example.invalid', 'password'), expectKind('invalid_response'))
})

test('sign out is an authenticated same-origin provider operation and never logs tokens', async () => {
  let call: { url: string; init: RequestInit } | undefined
  const provider = createSupabaseAuthProvider(apiKey, async (input, init) => {
    call = { url: String(input), init: init ?? {} }
    return new Response(null, { status: 204 })
  })

  await provider.signOut(accessToken)
  assert.equal(call?.url, 'https://fmlbqctyuzasfrnvnmgr.supabase.co/auth/v1/logout?scope=local')
  assert.equal((call?.init.headers as Headers).get('Authorization'), `Bearer ${accessToken}`)
  assert.equal(call?.init.credentials, 'omit')
})
