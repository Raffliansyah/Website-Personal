import type { Environment } from '../config/runtime.ts'
import { normalizeUsername, type OwnerIdentityLookup } from './identity.ts'

type LocatorDecryptor = Readonly<{
  decrypt(
    envelope: Readonly<{ keyId: string; bytes: Uint8Array }>,
    binding: Readonly<{ environment: Environment; ownerId: string; authUserId: string }>,
  ): string
}>

export type ResolvedOwnerAuthIdentity = Readonly<{
  ownerId: string
  authUserId: string
  ownerEpoch: bigint
  email: string
}>

export function createOwnerAuthIdentityResolver(
  lookup: OwnerIdentityLookup,
  locatorCrypto: LocatorDecryptor,
  environment: Environment,
) {
  return Object.freeze({
    async resolve(username: unknown): Promise<ResolvedOwnerAuthIdentity | null> {
      const normalizedUsername = normalizeUsername(username)
      if (!normalizedUsername) return null

      const owner = await lookup.findEligibleOwner(normalizedUsername)
      if (!owner) return null
      const email = locatorCrypto.decrypt({
        keyId: owner.locatorKeyId,
        bytes: owner.locatorEnvelope,
      }, {
        environment,
        ownerId: owner.ownerId,
        authUserId: owner.authUserId,
      })
      return {
        ownerId: owner.ownerId,
        authUserId: owner.authUserId,
        ownerEpoch: owner.ownerEpoch,
        email,
      }
    },
  })
}
