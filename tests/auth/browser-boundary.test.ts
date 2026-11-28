import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { isAbsolute, relative, resolve } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'

const root = process.cwd()
const src = resolve(root, 'src')
const shared = resolve(root, 'shared/contracts')
const options: ts.CompilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  allowImportingTsExtensions: true,
}

function within(path: string, folder: string) {
  const part = relative(folder, path)
  return part !== '..' && !part.startsWith('..\\') && !part.startsWith('../') && !isAbsolute(part)
}

function imports(file: string, source: string) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const result = ts.preProcessFile(source, true, true).importedFiles.map(entry => entry.fileName)

  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
        const argument = node.arguments[0]
        if (!argument || !ts.isStringLiteral(argument)) throw new Error('Nonliteral browser import')
        result.push(argument.text)
      }
      if (ts.isPropertyAccessExpression(node.expression) &&
          ts.isMetaProperty(node.expression.expression) && node.expression.name.text === 'glob') {
        throw new Error('Review browser glob imports before use')
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  return new Set(result)
}

function walk(file: string, visited = new Set<string>(), overrides = new Map<string, string>()) {
  if (visited.has(file)) return
  visited.add(file)
  for (const specifier of imports(file, overrides.get(file) ?? readFileSync(file, 'utf8'))) {
    if (isBuiltin(specifier)) throw new Error('Node builtin in browser graph')
    const resolution = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule
    if (resolution?.isExternalLibraryImport && within(resolve(resolution.resolvedFileName), resolve(root, 'node_modules'))) continue

    const target = resolve(resolution?.resolvedFileName ?? resolve(file, '..', specifier.split('?')[0]))
    if (!within(target, src) && !within(target, shared)) throw new Error('Import outside browser boundary')
    if (resolution) walk(target, visited, overrides)
    else if (!/\.(css|webp|png|svg|jpe?g|woff2?)$/.test(target) || !ts.sys.fileExists(target)) {
      throw new Error('Unresolved browser import')
    }
  }
}

test('frontend and shared TypeScript imports stay inside the browser boundary', () => {
  const visited = new Set<string>()
  for (const folder of [src, shared]) {
    if (!ts.sys.directoryExists(folder)) continue
    for (const file of ts.sys.readDirectory(folder, ['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.cts', '.cjs'])) {
      walk(resolve(file), visited)
    }
  }
})

test('isolated in-memory invalid imports trigger the boundary check', () => {
  const fixture = resolve(src, 'isolated-boundary-fixture.ts')
  for (const specifier of ['node:crypto', 'crypto', '../server/config/runtime.ts', '../api/[...path].ts?raw',
    '../server/security/locator-crypto.ts', '../server/auth/identity.ts']) {
    assert.throws(() => walk(fixture, new Set(), new Map([[fixture, `import '${specifier}'`]])), /browser/)
  }
  assert.throws(() => walk(fixture, new Set(), new Map([[fixture, 'import(path)']])), /Nonliteral/)
})

test('browser build assets exclude known server implementation and secret markers', () => {
  const output = resolve(root, 'dist')
  assert.ok(ts.sys.fileExists(resolve(output, 'index.html')), 'Run npm run build before this suite')
  const assets = readdirSync(output, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(?:js|css|html|json|map)$/i.test(file))
  assert.ok(assets.some(file => file.endsWith('.js')))
  const markers = ['Invalid BFF configuration', 'AUTH_PROVIDER_MODE', 'AUTH_DATABASE_MODE', 'AUTH_TOKEN_KEYS',
    'AUTH_TICKET_KEYS', 'DB_AUTH_URL', 'AUTH_SESSION_DIGEST_KEYS', 'synthetic-credential-sentinel-05b',
    'refresh_token', 'node:crypto', 'portfolio-owner-email-locator',
    'Invalid owner locator', 'locator-sentinel-05c@example.invalid', 'lookup_owner_identity', 'findEligibleOwner']
  for (const asset of assets) {
    const content = readFileSync(resolve(output, asset), 'utf8')
    for (const marker of markers) assert.ok(!content.includes(marker), `${asset} contains a server marker`)
  }
})
