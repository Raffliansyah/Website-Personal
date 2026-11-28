import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareOwnerRegistration } from '../../server/auth/owner-bootstrap.ts'
import { createLocatorCrypto } from '../../server/security/locator-crypto.ts'

const userId = '11111111-1111-4111-8111-111111111111'
const sessionId = '22222222-2222-4222-8222-222222222222'
const factorId = '33333333-3333-4333-8333-333333333333'
const email = 'fixture@example.invalid'
const password = 'fixture-password'
const locator = createLocatorCrypto('fixture', new Map([['fixture', Buffer.alloc(32, 31)]]))

function fixture(mode: 'ok' | 'wrong-user' | 'existing-factor' | 'unverified' | 'logout-fails') {
  const calls: string[] = []
  const session = (accessToken: string) => ({ accessToken, refreshToken: 'fixture-refresh', expiresIn: 300, tokenType: 'bearer' as const, userId })
  const provider = {
    async signInWithPassword() { return session('first-token') },
    async getConfirmedEmail() { return email },
    async getVerifiedClaims(token: string) {
      return {
        userId: mode === 'wrong-user' ? factorId : userId,
        sessionId,
        assuranceLevel: token === 'first-token' ? 'aal1' as const : 'aal2' as const,
        expiresAt: 123,
      }
    },
    async listFactors(token: string) {
      if (token === 'first-token' && mode !== 'existing-factor') return []
      return [{ id: factorId, type: 'totp' as const, status: mode === 'unverified' ? 'unverified' as const : 'verified' as const }]
    },
    async enrollTotp() { calls.push('enroll'); return { factorId, secret: 'fixture-seed', uri: 'fixture-uri' } },
    async challengeFactor() { return { challengeId: factorId } },
    async verifyFactor() { return session('second-token') },
    async signOut(token: string) {
      calls.push(token)
      if (mode === 'logout-fails') throw new Error('Failed to revoke')
    },
  }
  return { calls, provider }
}

test('bootstrap emits guarded manual SQL with bound ciphertext only after verified MFA and logout', async () => {
  const { calls, provider } = fixture('ok')
  const sql = await prepareOwnerRegistration({ userId, email, username: 'Owner.Test', password }, provider, locator, async () => '123456')
  assert.deepEqual(calls, ['enroll', 'second-token'])
  assert.match(sql, /LOCK TABLE private\.admin_account/)
  assert.match(sql, /auth\.mfa_factors/)
  assert.match(sql, /owner\.test/)
  assert.match(sql, /decode\('01[0-9a-f]+', 'hex'\)/)
  for (const value of [email, password, 'fixture-seed', 'second-token', '123456']) assert.ok(!sql.includes(value))
})

for (const [mode, expected] of [
  ['wrong-user', ['first-token']],
  ['existing-factor', ['first-token']],
  ['unverified', ['enroll', 'second-token']],
  ['logout-fails', ['enroll', 'second-token']],
] as const) {
  test(`bootstrap fails closed for ${mode}`, async () => {
    const { calls, provider } = fixture(mode)
    await assert.rejects(prepareOwnerRegistration({ userId, email, username: 'owner', password }, provider, locator, async () => '123456'))
    assert.deepEqual(calls, expected)
  })
}
