# Supabase development integration

## Current state

The approved target details supplied by the owner are:

- Project `portfolio-v2-dev`, ref `fmlbqctyuzasfrnvnmgr`, region `ap-southeast-2`.
- Session pooler `aws-1-ap-southeast-2.pooler.supabase.com:5432`, database `postgres`.
- Root certificate `Documents\Supabase-Certificates\portfolio-v2-dev\prod-ca-2021.crt`.

The owner reports that migrations 001–008, backup, and runtime database-role provisioning are complete for this target. The application checks the role shape at connection time. A verified hosted Studio login still requires a confirmed Auth user and owner bootstrap.

## Local Studio and owner bootstrap

1. In **Authentication → Users**, use **Add user → Create new user** with an owner-controlled email and unique password. Confirm the address and copy the Auth UUID from the user details. Keep public signups disabled and check that TOTP MFA enrollment and verification are available for this project.
2. From the repository root, use Windows PowerShell 5.1. When you have an approved, browser-trusted localhost PEM certificate and private key outside the repository, use:

   ```powershell
   & '.\scripts\Initialize-LocalRuntime.ps1' -LocalHttps
   & '.\scripts\Start-OwnerBootstrap.ps1'
   ```

   The first command appends missing server settings to the ignored environment file and preserves existing keys. The second runs an operator read-only check and then prompts for the Dashboard UUID, email, username and password. Add the TOTP setup key directly to your authenticator and enter its current code. Use a private terminal without transcription for this step.

3. Review the ignored `owner-registration.sql.local` file in a local editor. In **SQL Editor** for the exact development project, paste the reviewed transaction and run it once. The transaction checks that the owner table is empty, the sole Auth user is confirmed, and the exact TOTP factor is verified. It stores an encrypted locator and enables the owner in the same transaction.
4. Run `npm run dev` and open `https://localhost:5173/admin/login` after the certificate is trusted by the browser. Studio uses the same BFF routes locally and on Vercel.
5. If approved local HTTPS files are unavailable, run the configuration helper without `-LocalHttps` and use the exact protected branch Preview origin. On an explicitly approved Preview deployment, scope the server settings to `redesign/portfolio-v2` and use `DB_TLS_CA_PEM` instead of a local certificate path. The existing locator keyring must be identical across development runtimes using the same owner row. Preview variables belong in the project secret store. [Vercel preview environments](https://vercel.com/docs/deployments/environments)

If the bootstrap stops after enrollment, inspect the factor status in Dashboard. Retain the existing factor and encrypted locator keyring while reconciling the state. Repeat enrollment attempts are rejected.

## Safe read-only inspection prerequisites

Before running the preflight:

1. In Supabase Dashboard, independently verify the project name and project
   reference are for `portfolio-v2-dev`.
2. The helper connects only as `portfolio_preflight_reader.fmlbqctyuzasfrnvnmgr`.
   It checks the connected identity has no role memberships, elevated role
   flags, database/schema CREATE, table or column writes, sequence writes, or
   executable SECURITY DEFINER functions in any non-system schema. It rejects
   effective SELECT on `auth`, `private`, `cms`, and `storage.objects`; only
   migration-ledger and `storage.buckets` metadata reads are allowed. The
   guard includes privileges inherited through PUBLIC, role memberships, and
   column grants, and
   requires a 2-connection limit with a password-validity deadline no more than
   24 hours away. No credential for the required read-only role was present in
   the local environment, so its existence and privileges on Supabase are
   **NOT VERIFIED**.
3. The owner has authorized only the one-time creation of
   `portfolio_preflight_reader` with the exact least-privilege scope in the
   reviewed script. Provisioning has **not** been performed. The script refuses
   to recreate or reset an existing role; inspect an existing role and stop
   rather than changing it. The reviewed SQL is
   [provision-read-only-role.psql](../../supabase/preflight/provision-read-only-role.psql).
   It creates a non-inheriting login role with no elevated flags, a 2-connection
   limit, a 24-hour expiry, and SELECT only on the migration ledger and Storage
   bucket metadata when those objects exist. It uses psql's hidden `\password`
   prompt rather than embedding a password in SQL. Only the owner should run
   it manually after reviewing the complete SQL below; this does not authorize
   any migration, runtime-role, Auth, Storage, or owner-account write.
4. Once the role is approved and provisioned, use the supplied CA file and
   PowerShell helper. The password is prompted as
   a SecureString and written only to a short-lived, current-user-only
   `pgpass.conf`; it is not placed in process arguments or shell history. The
   helper connects with `sslmode=verify-full` and runs the SQL inside a
   read-only transaction with a 10-second statement timeout.
5. The SQL only reads server identity/TLS, migration ledger, catalog schemas,
   roles/memberships, RLS, function owners/ACLs, default/table grants, Auth
   catalog shape, and Storage bucket configuration. It does not read Auth user
   rows or write database state.

The read-only SQL file is
[hosted-development-read-only.sql](../../supabase/preflight/hosted-development-read-only.sql).
Run it after the required read-only identity is available:

```powershell
& .\supabase\scripts\Invoke-HostedDevelopmentPreflight.ps1
```

Default locations are the PostgreSQL 17 `psql.exe` and the certificate path
provided above. The helper does not apply migrations or use an application
runtime identity.

The preferred local procedure is psql because `\password` keeps the new role
password out of SQL text and command history. From the repository root, the
owner can run the reviewed script as the database administrator:

```powershell
$previousPgPassword = $env:PGPASSWORD
$previousPgpassFile = $env:PGPASSFILE
$previousSslMode = $env:PGSSLMODE
$previousSslRootCert = $env:PGSSLROOTCERT
$previousConnectTimeout = $env:PGCONNECT_TIMEOUT
Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
Remove-Item Env:PGPASSFILE -ErrorAction SilentlyContinue
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = Join-Path $HOME 'Documents\Supabase-Certificates\portfolio-v2-dev\prod-ca-2021.crt'
$env:PGCONNECT_TIMEOUT = '5'
try {
  & 'C:\Program Files\PostgreSQL\17\bin\psql.exe' `
    -X -W -v ON_ERROR_STOP=1 `
    -h 'aws-1-ap-southeast-2.pooler.supabase.com' -p 5432 `
    -U 'postgres.fmlbqctyuzasfrnvnmgr' -d postgres `
    -f '.\supabase\preflight\provision-read-only-role.psql'
  if ($LASTEXITCODE -ne 0) { throw "psql provisioning failed with exit code $LASTEXITCODE" }
} finally {
  if ($null -eq $previousPgPassword) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue } else { $env:PGPASSWORD = $previousPgPassword }
  if ($null -eq $previousPgpassFile) { Remove-Item Env:PGPASSFILE -ErrorAction SilentlyContinue } else { $env:PGPASSFILE = $previousPgpassFile }
  if ($null -eq $previousSslMode) { Remove-Item Env:PGSSLMODE -ErrorAction SilentlyContinue } else { $env:PGSSLMODE = $previousSslMode }
  if ($null -eq $previousSslRootCert) { Remove-Item Env:PGSSLROOTCERT -ErrorAction SilentlyContinue } else { $env:PGSSLROOTCERT = $previousSslRootCert }
  if ($null -eq $previousConnectTimeout) { Remove-Item Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue } else { $env:PGCONNECT_TIMEOUT = $previousConnectTimeout }
}
```

`-W` forces a hidden administrator-password prompt; psql then prompts twice for
the temporary reader password. The command suppresses inherited `PGPASSWORD`
and `PGPASSFILE` for this connection and restores them afterward. Do not put
either password in a connection string or paste the provisioning file into SQL
Editor (`\password` is a psql command, not SQL). Verify the target project ref
in Dashboard immediately before running. After preflight, remove the temporary
role only through a separately reviewed revoke/drop action; expiry alone does
not remove it.

Compare the ledger and live schema with these six local migrations:

- `20261127000100_core_schema.sql`
- `20261127000200_database_security.sql`
- `20261127000300_profile_publication.sql`
- `20261127000400_storage_foundation.sql`
- `20261127000500_owner_identity_locator.sql`
- `20261128000600_cms_content_operations.sql`

A matching migration version alone does not establish that grants, policies,
ownership, or function bodies match the local foundation. Treat differences as
a blocker for separate review.

## Application environment variables

The secret-free reference template is
[SUPABASE-DEV-ENVIRONMENT.example](./SUPABASE-DEV-ENVIRONMENT.example). Never
copy actual credentials into a tracked file, `VITE_*`, frontend code, chat, or
screenshots. `.env.local` is ignored by Git, but is not a substitute for an
approved secret store. Prefer server-side deployment settings for a future
runtime; use `DB_TLS_CA_FILE` only for local server processes and `DB_TLS_CA_PEM`
for a server-side secret setting.

| Variable | Purpose | Supabase source | Required | Server-only |
| --- | --- | --- | --- | --- |
| `APP_ENV` | Select `hosted-development` explicitly | Application runtime configuration | When hosted DB mode is enabled | Yes |
| `APP_ORIGIN` | Exact HTTPS origin used by BFF security checks | Approved development app origin | When hosted DB mode is enabled | Yes |
| `AUTH_MODE` | Use `enabled` only for approved hosted development | Application runtime configuration | Yes | Yes |
| `AUTH_PROVIDER_MODE`, `AUTH_DATABASE_MODE` | Use `supabase-development` and `postgres` for enabled Auth | Application runtime configuration | Optional; defaults to disabled | Yes |
| `HOSTED_DATABASE_MODE` | `disabled` by default; exact opt-in is `supabase-development` | Application runtime configuration | Yes | Yes |
| `SUPABASE_PROJECT_REF` | Must exactly match the approved development project | Project Settings → General | When hosted DB mode is enabled | Yes |
| `SUPABASE_URL` | Validates project identity; exact HTTPS project URL | Project Settings → API | When hosted DB mode is enabled | Yes |
| `SUPABASE_PUBLISHABLE_KEY` | User-scoped Auth API key consumed by the server-only provider adapter; never a secret/service-role key | Project Settings → API Keys → Publishable key (legacy `anon` key is also accepted) | When Auth is enabled | Yes |
| `DB_AUTH_URL` | Auth-role pooler DSN used for session and rate-limit operations | Project Settings → Database → Connection string → Session pooler, plus separately approved role | When hosted DB mode is enabled | Yes |
| `DB_CMS_URL` | CMS-role pooler DSN used for owner-authorized content operations | Same as above, plus separately approved role | When hosted DB mode is enabled | Yes |
| `DB_PROJECTION_URL` | Published projection-role pooler DSN | Same as above, plus separately approved role | When hosted DB mode is enabled | Yes |
| `DB_TLS_CA_FILE` or `DB_TLS_CA_PEM` | One trusted root certificate source; never both | Supplied local CA file or owner-managed server secret store | When hosted DB mode is enabled | Yes |
| `DB_AUTH_POOL_MAX`, `DB_CMS_POOL_MAX`, `DB_PROJECTION_POOL_MAX` | Per-role pool cap, 1 by default, maximum 2 | Application runtime configuration | Optional | Yes |

The enabled configuration uses the exact tuple from the [environment template](./SUPABASE-DEV-ENVIRONMENT.example). Hosted database operations verify the literal login as both session and current user before running SQL. Each login inherits precisely one NOLOGIN capability with INHERIT TRUE, SET FALSE and ADMIN FALSE. The pool verifies the configured CA and hostname. The local disposable PostgreSQL adapter retains its separate role-switching behavior.

The exact pooler usernames are `portfolio_auth_runtime.<project-ref>`, `portfolio_cms_runtime.<project-ref>` and `portfolio_projection_runtime.<project-ref>`.

## Pending additive SQL

Migration 009 adds slug-free creation for non-project editorial content and owner-authorized Media/CV metadata lists. Apply only the pending migration after reviewing it against the hosted ledger and approving the development change. Media uploads and CV activation need separately scoped Storage and database write capabilities.

Generate the local inventory without contacting Supabase:

```powershell
& .\supabase\scripts\Get-MigrationPlan.ps1 | ConvertTo-Json -Depth 6
```

## Readiness

One TCP/TLS negotiation to the approved pooler was verified; no database
identity or SQL was accessed. Hosted settings remain opt-in. Local provider
and identity adapters have automated unit coverage, but Admin login, MFA
flows, durable sessions/rate limiting, CMS read/write, publication step-up,
and owner provisioning are **NOT IMPLEMENTED/NOT VERIFIED**. The preflight and
migration decision process are prepared, but hosted readiness remains
**NO-GO**.

## Published portfolio cutover

The public app consumes the database projections for EN and ID. An empty or
unavailable response does not restore older static content. The original
content sources are inputs to the offline import tool.

After approval, apply pending migration 010 once in the development environment.
Generate the offline report and a reviewable manifest from the repository root.

```powershell
node --experimental-strip-types scripts/portfolio-import.mjs
node --experimental-strip-types scripts/portfolio-import.mjs --out portfolio-import.local
```

Optionally pass `--inventory existing-source-keys.json` to model existing imports
in the dry run. An omitted inventory models an empty target. Review the manifest
before selecting it in **Portfolio Studio → Dashboard → Import portfolio drafts**.
Imports are owner-only, idempotent by source key, and create private drafts.
Publish approved records individually through the existing MFA flow. Review
excluded confidential projects and certificates with missing issuers separately.

Prepare and publish the required content in protected Preview before production
review. Storage-backed attachments and CV activation require their own
implementation and authorization gates.
