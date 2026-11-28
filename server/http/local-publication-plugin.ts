import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import { createServerRuntime } from './server-runtime.ts'

export function developmentRuntime(env: NodeJS.ProcessEnv): Plugin {
  return {
    name: 'portfolio-development-runtime',
    config() {
      const { DEV_HTTPS_TLS_CERT_FILE: cert, DEV_HTTPS_TLS_KEY_FILE: key } = env
      if (!cert && !key && env.AUTH_MODE !== 'enabled') return
      const origin = new URL(env.APP_ORIGIN ?? '')
      if (!cert || !key || origin.protocol !== 'https:' || origin.hostname !== 'localhost' ||
          origin.origin !== env.APP_ORIGIN || !origin.port) throw new Error('Development Auth requires an HTTPS localhost origin and certificate')
      return {
        server: {
          host: 'localhost', port: Number(origin.port), strictPort: true,
          https: { cert: readFileSync(cert), key: readFileSync(key) },
          fs: { deny: ['.env', '.env.*', '*.local', '*.{crt,pem,key,p12,pfx,cer,der}',
            '.npmrc', '.yarnrc.yml', '**/.git/**', '**/server/**', '**/api/**'] },
        },
      }
    },
    configureServer(server) {
      const runtime = createServerRuntime(env)
      server.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith('/api/')) return next()
        void runtime.handle(request, response)
      })
      server.httpServer?.once('close', () => { void runtime.close() })
    },
  }
}
