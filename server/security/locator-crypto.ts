import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { TextDecoder } from 'node:util'
import type { Environment } from '../config/runtime.ts'

const VERSION = 1
const NONCE_BYTES = 12
const TAG_BYTES = 16
const HEADER_BYTES = 1 + NONCE_BYTES + TAG_BYTES
const MAX_EMAIL_BYTES = 254
const keyPattern = /^[a-z0-9][a-z0-9_-]{0,31}$/
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

type Binding = Readonly<{ environment: Environment; ownerId: string; authUserId: string }>
type Envelope = Readonly<{ keyId: string; bytes: Uint8Array }>

const invalid = () => new Error('Invalid owner locator')

function validKeyId(keyId: string) {
  return keyPattern.test(keyId) && !/\s/.test(keyId)
}

function aad(binding: Binding, keyId: string) {
  if (binding.ownerId.length !== 36 || !uuidPattern.test(binding.ownerId) ||
      binding.authUserId.length !== 36 || !uuidPattern.test(binding.authUserId) ||
      !['local-test', 'hosted-development', 'preview', 'production'].includes(binding.environment)) throw invalid()
  return Buffer.from(JSON.stringify([
    'portfolio-owner-email-locator', VERSION, binding.environment, binding.ownerId, binding.authUserId, keyId,
  ]), 'utf8')
}

function validateEmail(email: string) {
  if (email.length > MAX_EMAIL_BYTES || /[^\x21-\x7e]/.test(email)) throw invalid()
  const [local, domain, extra] = email.split('@')
  const atom = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
  if (!local || local.length > 64 || !domain || extra !== undefined ||
      !local.split('.').every(part => atom.test(part)) || !domain.includes('.') ||
      !domain.split('.').every(part => label.test(part))) throw invalid()
}

export function createLocatorCrypto(activeKeyId: string, allowedKeys: ReadonlyMap<string, Uint8Array>) {
  const keys = new Map<string, Buffer>()
  for (const [keyId, key] of allowedKeys) {
    if (!validKeyId(keyId) || key.byteLength !== 32) throw invalid()
    keys.set(keyId, Buffer.from(key))
  }
  const activeKey = keys.get(activeKeyId)
  if (!activeKey) throw invalid()

  return {
    encrypt(email: string, binding: Binding): Envelope {
      validateEmail(email)
      const nonce = randomBytes(NONCE_BYTES)
      const cipher = createCipheriv('aes-256-gcm', activeKey, nonce, { authTagLength: TAG_BYTES })
      cipher.setAAD(aad(binding, activeKeyId))
      const plaintext = Buffer.from(email, 'utf8')
      try {
        const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
        return { keyId: activeKeyId, bytes: Buffer.concat([Buffer.of(VERSION), nonce, cipher.getAuthTag(), ciphertext]) }
      } catch {
        throw invalid()
      } finally {
        plaintext.fill(0)
      }
    },
    decrypt(envelope: Envelope, binding: Binding): string {
      const { keyId, bytes } = envelope
      const key = keys.get(keyId)
      if (!key || bytes.length < HEADER_BYTES + 3 || bytes.length > HEADER_BYTES + MAX_EMAIL_BYTES ||
          bytes[0] !== VERSION) throw invalid()
      let partial: Buffer | undefined
      let tail: Buffer | undefined
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(1, 1 + NONCE_BYTES), { authTagLength: TAG_BYTES })
        decipher.setAAD(aad(binding, keyId))
        decipher.setAuthTag(bytes.subarray(1 + NONCE_BYTES, HEADER_BYTES))
        partial = decipher.update(bytes.subarray(HEADER_BYTES))
        tail = decipher.final()
        const plaintext = Buffer.concat([partial, tail])
        try {
          const email = new TextDecoder('utf-8', { fatal: true }).decode(plaintext)
          validateEmail(email)
          return email
        } finally {
          plaintext.fill(0)
        }
      } catch {
        throw invalid()
      } finally {
        partial?.fill(0)
        tail?.fill(0)
      }
    },
  }
}
