const normalized = /^[a-z0-9][a-z0-9_.-]{2,63}$/

export function normalizeUsername(input: unknown): string | null {
  if (typeof input !== 'string' || /[^\x20-\x7e]/.test(input)) return null
  const candidate = input.trim().toLowerCase()
  return normalized.test(candidate) ? candidate : null
}

export type OwnerIdentity = Readonly<{
  ownerId: string
  authUserId: string
  ownerEpoch: bigint
  locatorEnvelope: Uint8Array
  locatorKeyId: string
}>

export interface OwnerIdentityLookup {
  findEligibleOwner(normalizedUsername: string): Promise<OwnerIdentity | null>
}
