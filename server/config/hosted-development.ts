import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'

export const SUPABASE_DEVELOPMENT_PROJECT_REF = 'fmlbqctyuzasfrnvnmgr'
export const SUPABASE_DEVELOPMENT_POOLER_HOST = 'aws-1-ap-southeast-2.pooler.supabase.com'

export type HostedDatabaseRole = 'auth' | 'cms' | 'projection'
export type HostedRoleConnection = Readonly<{
  role: HostedDatabaseRole
  connectionString: string
  max: number
}>

export type HostedDevelopmentDatabaseConfig = Readonly<{
  projectRef: typeof SUPABASE_DEVELOPMENT_PROJECT_REF
  supabaseUrl: string
  poolerHost: typeof SUPABASE_DEVELOPMENT_POOLER_HOST
  ca: string
  connections: Readonly<Record<HostedDatabaseRole, HostedRoleConnection>>
}>

const failure = () => new Error('Invalid hosted development database configuration')

function required(env: Readonly<Record<string, string | undefined>>, name: string): string {
  const value = env[name]
  if (!value || value.trim() !== value) throw failure()
  return value
}

function readCa(env: Readonly<Record<string, string | undefined>>): string {
  const pem = env.DB_TLS_CA_PEM
  const file = env.DB_TLS_CA_FILE
  if (Boolean(pem) === Boolean(file)) throw failure()

  let contents: string
  try {
    if (pem) {
      contents = pem
    } else {
      if (!file || !isAbsolute(file)) throw failure()
      contents = readFileSync(file, 'utf8')
    }
  } catch {
    throw failure()
  }

  if (contents.length > 64 * 1024 ||
      !/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(contents)) {
    throw failure()
  }
  return contents
}

function parsePoolerConnection(
  env: Readonly<Record<string, string | undefined>>,
  role: HostedDatabaseRole,
): HostedRoleConnection {
  const connectionString = required(env, `DB_${role.toUpperCase()}_URL`)
  try {
    const url = new URL(connectionString)
    const username = decodeURIComponent(url.username)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        url.hostname !== SUPABASE_DEVELOPMENT_POOLER_HOST ||
        url.port !== '5432' ||
        url.pathname !== '/postgres' ||
        username !== `portfolio_${role}_runtime.${SUPABASE_DEVELOPMENT_PROJECT_REF}` ||
        !url.password ||
        url.search ||
        url.hash) {
      throw failure()
    }
    return Object.freeze({ role, connectionString: url.toString(), max: parsePoolMax(env, role) })
  } catch {
    throw failure()
  }
}

function parsePoolMax(
  env: Readonly<Record<string, string | undefined>>,
  role: HostedDatabaseRole,
): number {
  const raw = env[`DB_${role.toUpperCase()}_POOL_MAX`]
  if (raw === undefined) return 1
  if (!/^[12]$/.test(raw)) throw failure()
  return Number(raw)
}

export function parseHostedDevelopmentDatabaseConfig(
  env: Readonly<Record<string, string | undefined>>,
): HostedDevelopmentDatabaseConfig | null {
  const mode = env.HOSTED_DATABASE_MODE
  if (mode === undefined || mode === 'disabled') return null
  if (mode !== 'supabase-development' ||
      env.APP_ENV !== 'hosted-development' ||
      !((env.AUTH_MODE === 'disabled' &&
        (env.AUTH_PROVIDER_MODE ?? 'disabled') === 'disabled' &&
        (env.AUTH_DATABASE_MODE ?? 'disabled') === 'disabled') ||
        (env.AUTH_MODE === 'enabled' && env.AUTH_PROVIDER_MODE === 'supabase-development' &&
          env.AUTH_DATABASE_MODE === 'postgres')) ||
      env.VERCEL_ENV === 'production' ||
      required(env, 'SUPABASE_PROJECT_REF') !== SUPABASE_DEVELOPMENT_PROJECT_REF) {
    throw failure()
  }

  let origin: URL
  try {
    origin = new URL(required(env, 'APP_ORIGIN'))
  } catch {
    throw failure()
  }
  if (origin.protocol !== 'https:' ||
      origin.origin !== env.APP_ORIGIN ||
      origin.username ||
      origin.password ||
      origin.pathname !== '/' ||
      origin.search ||
      origin.hash) {
    throw failure()
  }

  const supabaseUrl = required(env, 'SUPABASE_URL')
  if (supabaseUrl !== `https://${SUPABASE_DEVELOPMENT_PROJECT_REF}.supabase.co`) throw failure()

  const ca = readCa(env)
  const connections = {
    auth: parsePoolerConnection(env, 'auth'),
    cms: parsePoolerConnection(env, 'cms'),
    projection: parsePoolerConnection(env, 'projection'),
  }

  return Object.freeze({
    projectRef: SUPABASE_DEVELOPMENT_PROJECT_REF,
    supabaseUrl,
    poolerHost: SUPABASE_DEVELOPMENT_POOLER_HOST,
    ca,
    connections: Object.freeze(connections),
  })
}
