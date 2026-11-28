import { randomUUID } from 'node:crypto'
import { normalizeUsername } from './identity.ts'
import type { createSupabaseAuthProvider, ProviderSession } from './supabase-auth-provider.ts'
import type { createLocatorCrypto } from '../security/locator-crypto.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
type Provider = Pick<ReturnType<typeof createSupabaseAuthProvider>,
  'signInWithPassword' | 'getVerifiedClaims' | 'getConfirmedEmail' | 'listFactors' | 'enrollTotp' |
  'challengeFactor' | 'verifyFactor' | 'signOut'>

export async function prepareOwnerRegistration(
  input: Readonly<{ userId: string; email: string; username: string; password: string }>,
  provider: Provider,
  locator: ReturnType<typeof createLocatorCrypto>,
  enterCode: (secret: string) => Promise<string>,
) {
  const username = normalizeUsername(input.username)
  if (!uuid.test(input.userId) || !username || !input.password || Buffer.byteLength(input.password) > 1024) {
    throw new Error('Invalid owner input')
  }
  let session: ProviderSession | undefined
  let verificationSession: ProviderSession | undefined
  try {
    session = await provider.signInWithPassword(input.email, input.password)
    const first = await provider.getVerifiedClaims(session.accessToken)
    if (session.userId !== input.userId || first.userId !== input.userId || first.assuranceLevel !== 'aal1' ||
        !first.sessionId || await provider.getConfirmedEmail(session.accessToken, input.userId) !== input.email ||
        (await provider.listFactors(session.accessToken)).length !== 0) {
      throw new Error('Owner identity or existing TOTP does not allow bootstrap')
    }

    const ownerId = randomUUID()
    const encrypted = locator.encrypt(input.email, { environment: 'hosted-development', ownerId, authUserId: input.userId })
    const factor = await provider.enrollTotp(session.accessToken)
    if (!uuid.test(factor.factorId)) throw new Error('Invalid enrollment factor')
    const code = await enterCode(factor.secret)
    if (!/^\d{6}$/.test(code)) throw new Error('Invalid TOTP code')
    const challenge = await provider.challengeFactor(session.accessToken, factor.factorId)
    verificationSession = await provider.verifyFactor(session.accessToken, factor.factorId, challenge.challengeId, code)
    const claims = await provider.getVerifiedClaims(verificationSession.accessToken)
    if (verificationSession.userId !== input.userId || claims.userId !== input.userId ||
        claims.sessionId !== first.sessionId || claims.assuranceLevel !== 'aal2' ||
        await provider.getConfirmedEmail(verificationSession.accessToken, input.userId) !== input.email ||
        !(await provider.listFactors(verificationSession.accessToken)).some(item =>
          item.id === factor.factorId && item.type === 'totp' && item.status === 'verified')) {
      throw new Error('AAL2 owner enrollment was not verified')
    }

    // All interpolated values are validated UUIDs, normalized ASCII IDs, or hex ciphertext.
    return `BEGIN;
LOCK TABLE private.admin_account IN SHARE ROW EXCLUSIVE MODE;
DO $owner$
BEGIN
    IF EXISTS (SELECT FROM private.admin_account)
        OR (SELECT count(*) FROM auth.users) <> 1
        OR NOT EXISTS (SELECT FROM auth.users
            WHERE id = '${input.userId}'::uuid AND email_confirmed_at IS NOT NULL)
        OR NOT EXISTS (SELECT FROM auth.mfa_factors
            WHERE id = '${factor.factorId}'::uuid AND user_id = '${input.userId}'::uuid
              AND factor_type = 'totp' AND status = 'verified')
    THEN
        RAISE EXCEPTION 'Owner registration prerequisites changed';
    END IF;
    INSERT INTO private.admin_account (id, auth_user_id, username_norm, locator_envelope, locator_key_id, enabled, disabled_at)
    VALUES ('${ownerId}', '${input.userId}', '${username}', decode('${Buffer.from(encrypted.bytes).toString('hex')}', 'hex'),
        '${encrypted.keyId}', true, NULL);
END
$owner$;
COMMIT;
`
  } finally {
    const latest = verificationSession ?? session
    if (latest) await provider.signOut(latest.accessToken)
  }
}
