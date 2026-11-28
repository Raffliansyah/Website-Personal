import assert from 'node:assert/strict'
import { createCipheriv, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { normalizeUsername, type OwnerIdentity, type OwnerIdentityLookup } from '../../server/auth/identity.ts'
import { createOwnerAuthIdentityResolver } from '../../server/auth/owner-auth-identity.ts'
import { createLocatorCrypto } from '../../server/security/locator-crypto.ts'

const email = 'locator-sentinel-05c@example.invalid'
const binding = {
  environment: 'local-test',
  ownerId: '11111111-1111-4111-8111-111111111111',
  authUserId: '22222222-2222-4222-8222-222222222222',
} as const
const current = randomBytes(32)
const previous = randomBytes(32)
const crypto = createLocatorCrypto('current', new Map([['current', current], ['previous', previous]]))
const rejected = /^Error: Invalid owner locator$/

test('ASCII normalization agrees with normalized username shape and rejects controls and confusables', () => {
  for (const [raw, expected] of [
    ['abc', 'abc'], ['  A_B.C-D9  ', 'a_b.c-d9'], ['a'.repeat(64), 'a'.repeat(64)],
    ['ab', null], ['a'.repeat(65), null], ['аbc', null], ['ab\u200bc', null], ['ab\nc', null],
    ['abc\n', null], ['\tabc', null], ['abc\r', null], ['abc\u00a0', null],
    ['abc+', null], ['_abc', null], ['ab c', null], ['', null], ['   ', null], [null, null], [42, null],
  ] as const) {
    assert.equal(normalizeUsername(raw), expected)
    assert.equal(normalizeUsername(raw), expected)
  }
})

test('synthetic adapter resolves only eligible owner metadata, with ciphertext and separate key ID', async () => {
  const sealed = crypto.encrypt(email, binding)
  const owner: OwnerIdentity = { ownerId: binding.ownerId, authUserId: binding.authUserId,
    ownerEpoch: 7n, locatorEnvelope: sealed.bytes, locatorKeyId: sealed.keyId }
  const eligible = new Map([['fixture-owner', owner]])
  const lookup: OwnerIdentityLookup = { async findEligibleOwner(username) { return eligible.get(username) ?? null } }
  const username = normalizeUsername(' Fixture-Owner ')
  assert.ok(username)
  const result = await lookup.findEligibleOwner(username)
  assert.equal(result, owner)
  assert.equal(await lookup.findEligibleOwner('not-found'), null)
  eligible.clear()
  assert.equal(await lookup.findEligibleOwner(username), null)
})

test('owner auth identity resolution normalizes usernames and decrypts only server-side locator metadata', async () => {
  const sealed = crypto.encrypt(email, binding)
  const owner: OwnerIdentity = {
    ownerId: binding.ownerId,
    authUserId: binding.authUserId,
    ownerEpoch: 7n,
    locatorEnvelope: sealed.bytes,
    locatorKeyId: sealed.keyId,
  }
  const seen: string[] = []
  const lookup: OwnerIdentityLookup = {
    async findEligibleOwner(username) {
      seen.push(username)
      return username === 'fixture-owner' ? owner : null
    },
  }
  const resolver = createOwnerAuthIdentityResolver(lookup, crypto, 'local-test')

  assert.deepEqual(await resolver.resolve(' Fixture-Owner '), {
    ownerId: binding.ownerId,
    authUserId: binding.authUserId,
    ownerEpoch: 7n,
    email,
  })
  assert.equal(await resolver.resolve('bad\u200busername'), null)
  assert.deepEqual(seen, ['fixture-owner'])
  await assert.rejects(createOwnerAuthIdentityResolver(lookup, crypto, 'production')
    .resolve('fixture-owner'), rejected)
})

test('AES-GCM round trip uses active key, fresh 96-bit nonces, and different ciphertext', () => {
  const results = Array.from({ length: 64 }, () => crypto.encrypt(email, binding))
  assert.equal(new Set(results.map(result => Buffer.from(result.bytes.subarray(1, 13)).toString('hex'))).size, 64)
  assert.equal(new Set(results.map(result => Buffer.from(result.bytes.subarray(29)).toString('hex'))).size, 64)
  for (const result of results) {
    assert.equal(result.keyId, 'current')
    assert.equal(crypto.decrypt(result, binding), email)
    assert.ok(!Buffer.from(result.bytes).includes(email))
  }
  const retired = createLocatorCrypto('previous', new Map([['previous', previous]])).encrypt(email, binding)
  assert.equal(crypto.decrypt(retired, binding), email)
  assert.throws(() => createLocatorCrypto('current', new Map([['current', current]])).decrypt(retired, binding), rejected)
})

test('wrong key, key ID, binding, version, nonce, tag and ciphertext fail closed', () => {
  const sealed = crypto.encrypt(email, binding)
  const wrongKey = createLocatorCrypto('current', new Map([['current', previous]]))
  assert.throws(() => wrongKey.decrypt(sealed, binding), rejected)
  assert.throws(() => crypto.decrypt({ ...sealed, keyId: 'unknown' }, binding), rejected)
  assert.throws(() => createLocatorCrypto('current', new Map([['current', current], ['alias', current]]))
    .decrypt({ ...sealed, keyId: 'alias' }, binding), rejected)
  assert.throws(() => crypto.decrypt(sealed, { ...binding, environment: 'production' }), rejected)
  assert.throws(() => crypto.decrypt(sealed, { ...binding, ownerId: binding.authUserId }), rejected)
  assert.throws(() => crypto.decrypt(sealed, { ...binding, authUserId: binding.ownerId }), rejected)
  for (const index of [0, 1, 13, 29]) {
    const bytes = Buffer.from(sealed.bytes)
    bytes[index] ^= 1
    assert.throws(() => crypto.decrypt({ ...sealed, bytes }, binding), rejected)
  }
  const nonce = randomBytes(12)
  const otherPurpose = createCipheriv('aes-256-gcm', current, nonce, { authTagLength: 16 })
  otherPurpose.setAAD(Buffer.from(JSON.stringify(['different-purpose', 1, binding.environment,
    binding.ownerId, binding.authUserId, 'current'])))
  const data = Buffer.concat([otherPurpose.update(email, 'utf8'), otherPurpose.final()])
  const bytes = Buffer.concat([Buffer.of(1), nonce, otherPurpose.getAuthTag(), data])
  assert.throws(() => crypto.decrypt({ ...sealed, bytes }, binding), rejected)
})

test('malformed envelopes, invalid key length and invalid plaintext fail with generic errors and no log', t => {
  const log = t.mock.method(console, 'log', () => {})
  const errorLog = t.mock.method(console, 'error', () => {})
  for (const bytes of [Buffer.alloc(0), Buffer.of(1), Buffer.concat([Buffer.of(1), Buffer.alloc(283)])]) {
    assert.throws(() => crypto.decrypt({ keyId: 'current', bytes }, binding), rejected)
  }
  assert.throws(() => createLocatorCrypto('current', new Map([['current', randomBytes(31)]])), rejected)
  assert.throws(() => createLocatorCrypto('invalid\n', new Map([['invalid\n', current]])), rejected)
  assert.throws(() => createLocatorCrypto('missing', new Map([['current', current]])), rejected)
  for (const badEmail of [email+'\n', 'a'.repeat(65)+'@example.invalid', 'a..b@example.invalid',
    'a@example', 'a@-example.invalid', 'a@b@c.invalid', 'a@'+('b.'.repeat(130))+'invalid']) {
    assert.throws(() => crypto.encrypt(badEmail, binding), (error: unknown) =>
      error instanceof Error && rejected.test(String(error)) && !JSON.stringify({ message: error.message }).includes(email))
  }
  assert.equal(log.mock.callCount(), 0)
  assert.equal(errorLog.mock.callCount(), 0)
})
