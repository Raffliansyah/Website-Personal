import { existsSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { createSupabaseAuthProvider, SupabaseAuthProviderError } from '../auth/supabase-auth-provider.ts'
import { prepareOwnerRegistration } from '../auth/owner-bootstrap.ts'
import { readAuthKeyring } from '../auth/auth-runtime.ts'
import { createLocatorCrypto } from '../security/locator-crypto.ts'
import { SUPABASE_DEVELOPMENT_PROJECT_REF } from '../config/hosted-development.ts'

const outputFile = 'owner-registration.sql.local'

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.APP_ENV !== 'hosted-development' ||
      process.env.SUPABASE_PROJECT_REF !== SUPABASE_DEVELOPMENT_PROJECT_REF ||
      process.env.SUPABASE_URL !== `https://${SUPABASE_DEVELOPMENT_PROJECT_REF}.supabase.co`) {
    throw new Error('Interactive development bootstrap required')
  }
  if (existsSync(outputFile)) throw new Error('Review the existing registration artifact')
  const provider = createSupabaseAuthProvider(process.env.SUPABASE_PUBLISHABLE_KEY ?? '')
  const locator = createLocatorCrypto(process.env.AUTH_LOCATOR_ACTIVE_KEY_ID ?? '', readAuthKeyring(process.env.AUTH_LOCATOR_KEYS))
  let hidden = false
  const terminal = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk)
      done()
    },
  })
  const terminalIo = createInterface({ input: process.stdin, output: terminal, terminal: true })
  const interrupt = new AbortController()
  terminalIo.on('SIGINT', () => interrupt.abort())
  const ask = (label: string) => terminalIo.question(label, { signal: interrupt.signal })
  async function secret(label: string) {
    process.stdout.write(label)
    hidden = true
    try { return await ask('') }
    finally { hidden = false; process.stdout.write('\n') }
  }
  try {
    const userId = (await ask('Exact Dashboard Auth UUID: ')).trim()
    if (process.argv[2] !== userId) throw new Error('Read-only owner precheck did not match the Dashboard identity')
    const email = await secret('Confirmed Auth email (hidden): ')
    const username = await secret('Studio username (hidden): ')
    const password = await secret('Supabase Auth password (hidden): ')
    const sql = await prepareOwnerRegistration({ userId, email, username, password }, provider, locator, async seed => {
      process.stdout.write(`Add this enrollment seed to your authenticator (time-based): ${seed}\n`)
      return secret('Authenticator code (hidden): ')
    })
    writeFileSync(outputFile, sql, { flag: 'wx', mode: 0o600 })
    process.stdout.write(`Review ${outputFile} and apply it manually in the approved project. The bootstrap session is signed out.\n`)
  } finally {
    terminalIo.close()
  }
}

main().catch((error: unknown) => {
  if (error instanceof SupabaseAuthProviderError) {
    process.stderr.write(
      `Bootstrap provider error: ${error.kind}\n`
    )
  }

  if (error instanceof Error) {
    const frames = (error.stack ?? '')
      .split('\n')
      .filter(line =>
        /^\s+at\s/.test(line) &&
        /(?:supabase-auth-provider|owner-bootstrap)\.ts:\d+:\d+/.test(line)
      )

    for (const frame of frames) {
      process.stderr.write(`${frame.trim()}\n`)
    }
  }

  process.stderr.write(
    'Bootstrap stopped. Inspect the user and factor status in the approved Dashboard before retrying.\n'
  )

  process.exitCode = 1
})