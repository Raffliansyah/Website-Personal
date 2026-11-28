import type { Pool, PoolClient } from 'pg'
import type { OwnerIdentity, OwnerIdentityLookup } from './identity.ts'
import { withHostedDatabaseRole } from '../db/postgres.ts'

type IdentityQueryClient = Pick<PoolClient, 'query'>
type AuthRoleTransaction = <T>(operation: (client: IdentityQueryClient) => Promise<T>) => Promise<T>

type OwnerIdentityRow = Readonly<{
  owner_id: unknown
  auth_user_id: unknown
  owner_epoch: unknown
  locator_envelope: unknown
  locator_key_id: unknown
}>

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const usernamePattern = /^[a-z0-9][a-z0-9_.-]{2,63}$/
const keyIdPattern = /^[a-z0-9][a-z0-9_-]{0,31}$/

function invalidIdentityResult(): Error {
  return new Error('Invalid owner identity result')
}

function parseOwnerIdentity(row: OwnerIdentityRow): OwnerIdentity {
  if (typeof row.owner_id !== 'string' || !uuidPattern.test(row.owner_id) ||
      typeof row.auth_user_id !== 'string' || !uuidPattern.test(row.auth_user_id) ||
      (typeof row.owner_epoch !== 'string' && typeof row.owner_epoch !== 'number' &&
        typeof row.owner_epoch !== 'bigint') ||
      typeof row.locator_key_id !== 'string' || !keyIdPattern.test(row.locator_key_id) ||
      !Buffer.isBuffer(row.locator_envelope) ||
      row.locator_envelope.byteLength < 32 || row.locator_envelope.byteLength > 283) {
    throw invalidIdentityResult()
  }

  let ownerEpoch: bigint
  try {
    ownerEpoch = BigInt(row.owner_epoch)
  } catch {
    throw invalidIdentityResult()
  }
  if (ownerEpoch < 0n ||
      (typeof row.owner_epoch === 'number' && !Number.isSafeInteger(row.owner_epoch))) {
    throw invalidIdentityResult()
  }

  return {
    ownerId: row.owner_id,
    authUserId: row.auth_user_id,
    ownerEpoch,
    locatorEnvelope: Buffer.from(row.locator_envelope),
    locatorKeyId: row.locator_key_id,
  }
}

export function createPostgresOwnerIdentityLookup(pool: Pool): OwnerIdentityLookup {
  const withAuthRole: AuthRoleTransaction = operation =>
    withHostedDatabaseRole(pool, 'auth_session_login', operation)

  return createOwnerIdentityLookup(withAuthRole)
}

export function createOwnerIdentityLookup(withAuthRole: AuthRoleTransaction): OwnerIdentityLookup {
  return Object.freeze({
    async findEligibleOwner(normalizedUsername: string): Promise<OwnerIdentity | null> {
      if (!usernamePattern.test(normalizedUsername)) return null
      return withAuthRole(async client => {
        const result = await client.query<OwnerIdentityRow>(
          `SELECT owner_id, auth_user_id, owner_epoch, locator_envelope, locator_key_id
           FROM api.lookup_owner_identity($1::text)`,
          [normalizedUsername],
        )
        if (result.rows.length === 0) return null
        if (result.rows.length !== 1) throw invalidIdentityResult()
        return parseOwnerIdentity(result.rows[0])
      })
    },
  })
}
