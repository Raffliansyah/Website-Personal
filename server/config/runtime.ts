const environments = ['local-test', 'hosted-development', 'preview', 'production'] as const
export type Environment = (typeof environments)[number]

export type RuntimeConfig = Readonly<{
  environment: Environment
  origin: string
  authentication: 'disabled' | 'enabled'
  provider: 'disabled' | 'supabase-development'
  database: 'disabled' | 'postgres'
}>

export function parseRuntimeConfig(
  input: Readonly<Record<string, string | undefined>>,
  context: 'platform' | 'isolated-test' = 'platform',
): RuntimeConfig {
  const fail = () => new Error('Invalid BFF configuration')
  const environment = environments.find(value => value === input.APP_ENV)
  if (!environment || (environment === 'local-test') !== (context === 'isolated-test')) throw fail()

  const enabled = input.AUTH_MODE === 'enabled' && environment === 'hosted-development' &&
    input.HOSTED_DATABASE_MODE === 'supabase-development' &&
    input.AUTH_PROVIDER_MODE === 'supabase-development' && input.AUTH_DATABASE_MODE === 'postgres'
  // These flags describe available capabilities, never authorization.
  if (!enabled && (input.AUTH_MODE !== 'disabled' ||
      (input.AUTH_PROVIDER_MODE ?? 'disabled') !== 'disabled' ||
      (input.AUTH_DATABASE_MODE ?? 'disabled') !== 'disabled')) throw fail()

  let url: URL
  try {
    url = new URL(input.APP_ORIGIN ?? '')
  } catch {
    throw fail()
  }
  if (input.APP_ORIGIN !== url.origin ||
      (context === 'platform' && url.protocol !== 'https:') ||
      (context === 'isolated-test' &&
        (!['https:', 'http:'].includes(url.protocol) ||
         !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))) throw fail()

  const platformEnvironment = input.VERCEL_ENV
  if (platformEnvironment !== undefined &&
      !((platformEnvironment === 'production' && environment === 'production') ||
        (platformEnvironment === 'preview' && ['preview', 'hosted-development'].includes(environment)))) throw fail()

  return enabled
    ? Object.freeze({ environment, origin: url.origin, authentication: 'enabled', provider: 'supabase-development', database: 'postgres' })
    : Object.freeze({ environment, origin: url.origin, authentication: 'disabled', provider: 'disabled', database: 'disabled' })
}
