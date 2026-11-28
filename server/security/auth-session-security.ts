import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { TextDecoder } from 'node:util'
import type { Environment } from '../config/runtime.ts'

const version = 1
const nonceBytes = 12
const tagBytes = 16
const headerBytes = 1 + nonceBytes + tagBytes
const keyIdPattern = /^[a-z0-9][a-z0-9_-]{0,31}$/
const tokenPattern = /^[A-Za-z0-9._~-]{16,8192}$/
const refreshTokenPattern = /^(?:[a-z0-9]{12}|[A-Za-z0-9._~-]{16,8192})$/
const opaqueTokenPattern = /^[A-Za-z0-9_-]{43}$/

export type ProviderTokens = Readonly<{
  accessToken: string
  refreshToken: string
  expiresAt: number
}>

export type AuthSessionSecurityConfig = Readonly<{
  activeTokenKeyId: string
  tokenKeys: ReadonlyMap<string, Uint8Array>
  sessionDigestKey: Uint8Array
  csrfKey: Uint8Array
  rateKey: Uint8Array
}>

export type AuthSessionBinding = Readonly<{
  environment: Environment
  purpose: 'login' | 'session'
  ownerId: string
  authUserId: string
  ownerEpoch: bigint
  sessionId: string
}>

const invalid = () => new Error('Invalid authentication session material')

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
}

function validateBinding(binding: AuthSessionBinding, keyId: string) {
  if (!['local-test', 'hosted-development', 'preview', 'production'].includes(binding.environment) ||
      !['login', 'session'].includes(binding.purpose) ||
      !isValidUuid(binding.ownerId) || !isValidUuid(binding.authUserId) ||
      !isValidUuid(binding.sessionId) || binding.ownerEpoch < 0n ||
      !keyIdPattern.test(keyId)) throw invalid()
}

function associatedData(binding: AuthSessionBinding, keyId: string): Buffer {
  validateBinding(binding, keyId)
  return Buffer.from(JSON.stringify([
    'portfolio-auth-provider-tokens', version, binding.environment, binding.purpose,
    binding.ownerId, binding.authUserId, binding.ownerEpoch.toString(), binding.sessionId, keyId,
  ]), 'utf8')
}

function canonicalToken(token: string): Buffer {
  if (!opaqueTokenPattern.test(token)) throw invalid()
  const bytes = Buffer.from(token, 'base64url')
  if (bytes.byteLength !== 32 || bytes.toString('base64url') !== token) throw invalid()
  return bytes
}

function validKey(key: Uint8Array): Buffer {
  if (key.byteLength !== 32) throw invalid()
  return Buffer.from(key)
}

function parseTokenEnvelope(value: unknown): ProviderTokens {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid()
  const record = value as Record<string, unknown>
  if (typeof record.accessToken !== 'string' || !tokenPattern.test(record.accessToken) ||
      typeof record.refreshToken !== 'string' || !refreshTokenPattern.test(record.refreshToken) ||
      typeof record.expiresAt !== 'number' || !Number.isSafeInteger(record.expiresAt) ||
      record.expiresAt <= 0 ||
      Object.keys(record).some(key => !['accessToken', 'refreshToken', 'expiresAt'].includes(key))) {
    throw invalid()
  }
  return {
    accessToken: record.accessToken,
    refreshToken: record.refreshToken,
    expiresAt: record.expiresAt,
  }
}

export function createAuthSessionSecurity(
  environment: Environment,
  config: AuthSessionSecurityConfig,
) {
  if (!['local-test', 'hosted-development', 'preview', 'production'].includes(environment)) throw invalid()
  if (!keyIdPattern.test(config.activeTokenKeyId) || config.tokenKeys.size === 0) throw invalid()

  const tokenKeys = new Map<string, Buffer>()
  for (const [keyId, key] of config.tokenKeys) {
    if (!keyIdPattern.test(keyId)) throw invalid()
    tokenKeys.set(keyId, validKey(key))
  }
  if (!tokenKeys.has(config.activeTokenKeyId)) throw invalid()
  const sessionDigestKey = validKey(config.sessionDigestKey)
  const csrfKey = validKey(config.csrfKey)
  const rateKey = validKey(config.rateKey)

  function digest(domain: string, value: string): Buffer {
    return createHmac('sha256', sessionDigestKey)
      .update(`portfolio-auth-session-v1\0${environment}\0${domain}\0`, 'utf8')
      .update(value, 'utf8')
      .digest()
  }

  return Object.freeze({
    newOpaqueToken(): string {
      return randomBytes(32).toString('base64url')
    },

    digestCookie(token: string, purpose: 'flow' | 'session' | 'step_up'): Buffer {
      canonicalToken(token)
      return digest(purpose, token)
    },

    csrfToken(token: string, purpose: string): string {
      canonicalToken(token)
      if (!/^[a-z][a-z0-9:_-]{1,63}$/.test(purpose)) throw invalid()
      return createHmac('sha256', csrfKey)
        .update(`portfolio-csrf-v1\0${environment}\0${purpose}\0`, 'utf8')
        .update(token, 'utf8')
        .digest('base64url')
    },

    verifyCsrf(token: string, purpose: string, submitted: string): boolean {
      if (typeof submitted !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(submitted)) return false
      let expected: Buffer
      try {
        expected = Buffer.from(this.csrfToken(token, purpose), 'base64url')
      } catch {
        return false
      }
      const actual = Buffer.from(submitted, 'base64url')
      return actual.byteLength === expected.byteLength && timingSafeEqual(actual, expected)
    },

    keyedDigest(scope: string, value: string): Buffer {
      if (!/^[a-z][a-z0-9:_-]{1,63}$/.test(scope) ||
          typeof value !== 'string' || value.length === 0 || Buffer.byteLength(value, 'utf8') > 1024) {
        throw invalid()
      }
      return createHmac('sha256', rateKey)
        .update(`portfolio-auth-rate-v1\0${environment}\0${scope}\0`, 'utf8')
        .update(value, 'utf8')
        .digest()
    },

    encryptProviderTokens(tokens: ProviderTokens, binding: AuthSessionBinding): Readonly<{ keyId: string; bytes: Buffer }> {
      const parsed = parseTokenEnvelope(tokens)
      const keyId = config.activeTokenKeyId
      const key = tokenKeys.get(keyId)
      if (!key) throw invalid()
      const nonce = randomBytes(nonceBytes)
      const plaintext = Buffer.from(JSON.stringify(parsed), 'utf8')
      try {
        const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: tagBytes })
        cipher.setAAD(associatedData(binding, keyId))
        const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
        return {
          keyId,
          bytes: Buffer.concat([Buffer.of(version), nonce, cipher.getAuthTag(), ciphertext]),
        }
      } catch {
        throw invalid()
      } finally {
        plaintext.fill(0)
      }
    },

    decryptProviderTokens(
      envelope: Readonly<{ keyId: string; bytes: Uint8Array }>,
      binding: AuthSessionBinding,
    ): ProviderTokens {
      const key = tokenKeys.get(envelope.keyId)
      const bytes = Buffer.from(envelope.bytes)
      if (!key || bytes.byteLength < headerBytes + 2 || bytes.byteLength > headerBytes + 20 * 1024 ||
          bytes[0] !== version) throw invalid()
      let plaintext: Buffer | undefined
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(1, 1 + nonceBytes), {
          authTagLength: tagBytes,
        })
        decipher.setAAD(associatedData(binding, envelope.keyId))
        decipher.setAuthTag(bytes.subarray(1 + nonceBytes, headerBytes))
        plaintext = Buffer.concat([
          decipher.update(bytes.subarray(headerBytes)),
          decipher.final(),
        ])
        const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext)) as unknown
        return parseTokenEnvelope(parsed)
      } catch {
        throw invalid()
      } finally {
        plaintext?.fill(0)
        bytes.fill(0)
      }
    },
  })
}
