# Protected Portfolio Studio Preview

Target the existing development Supabase project, ref `fmlbqctyuzasfrnvnmgr`,
and the existing Vercel project. The following steps are for the owner after
explicit approval. Keep the production domain and production branch settings.

## Backup and pending migrations

From a private PowerShell session with PostgreSQL 17 and the project root CA
already available, create a database archive outside the repository. The
pooler prompts for the operator password.

```powershell
$pg = 'C:\Program Files\PostgreSQL\17\bin'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = Join-Path $HOME 'Documents\Supabase-Certificates\portfolio-v2-dev\prod-ca-2021.crt'
$backup = Join-Path $HOME ('Documents\portfolio-v2-dev-before-media-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump')
& (Join-Path $pg 'pg_dump.exe') -W -Fc -h aws-1-ap-southeast-2.pooler.supabase.com -p 5432 -U postgres.fmlbqctyuzasfrnvnmgr -d postgres -f $backup
if ($LASTEXITCODE -ne 0) { throw 'Backup failed.' }
& (Join-Path $pg 'pg_restore.exe') --list $backup | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Backup catalog could not be read.' }
```

Confirm the project identity and migration ledger before applying anything.
The pending set may contain `20261129001000_portfolio_draft_import.sql`
followed by `20261129001100_media_cv_runtime.sql`. Apply only the versions
the ledger identifies as pending. If the linked CLI working directory lacks
configuration, use a temporary local directory for `supabase init`, copy
this repository's full `supabase/migrations` directory into its
`supabase` directory, and run the following there.

```powershell
supabase link --project-ref fmlbqctyuzasfrnvnmgr
supabase db push --linked --dry-run
# Execute the following only after reviewing the reported pending migration set.
supabase db push --linked
```

## Private Storage and server settings

In Supabase Dashboard **Storage**, verify or create these exact buckets.

| Bucket | Public | Per-file limit | Allowed types |
| --- | --- | --- | --- |
| `portfolio-media` | Off | 5,000,000 bytes | `image/jpeg`, `image/png`, `image/webp` |
| `portfolio-cv` | Off | 10,000,000 bytes | `application/pdf` |

In **Storage → Policies**, inspect policies that match these buckets,
including all-bucket policies. For these buckets browser roles must have
no raw object read/write grants from Storage policies. The server issues a
signed upload grant for one immutable quarantine key and does the authenticated
read and insert on the final key. The server returns private downloads as
same-origin, uncached responses after authorizing each request. The UI
gets neither a general-purpose Storage token nor the server credential.

In Vercel **Settings → Environment Variables**, retain the established
server variables. Add **`SUPABASE_STORAGE_SERVICE_ROLE_KEY`** to **Preview**
and restrict it to **`redesign/portfolio-v2`**. This adapter accepts the
project's legacy service-role JWT. Keep it in Vercel's server secret store.
Retain the exact **`APP_ORIGIN`** for the protected Preview origin.
Review **Settings → Deployment Protection** for the Preview before pushing.
After approval and a reviewed commit, push only the development branch.

```powershell
git branch --show-current
git diff --check
git push origin redesign/portfolio-v2
```

## Acceptance against protected Preview

1. Sign in as the owner and verify TOTP, dashboard status, and session expiry.
2. Review `portfolio-import.local` alongside
   `portfolio-import-rejected.json.local`. Import through **Studio →
   Dashboard → Import portfolio drafts**. Repeat with the same manifest and
   confirm already imported sources are skipped. Publish reviewed content.
3. In **Media Library**, upload the approved portrait and any approved
   project and certificate files. Check progress and validation. Add EN/ID
   alternative text and attach each file to the correct working draft.
   Before publishing, verify the public asset response for a new image is
   unavailable. Publish via step-up, verify the correct asset and language,
   replace the attachment with a new asset, and verify the prior public
   asset path stops resolving when it has no published references.
4. In **CV Management**, upload a real PDF, save a version in EN, ID or
   Shared, and test preview and private download. Activate it using TOTP.
   Verify the Hero shows download only in the authorized locale. Withdraw
   through TOTP and verify the direct public URL returns 404. Confirm that
   Studio can still download the historical version.
5. From a signed-out browser, verify private files and all mutation routes
   deny access. Verify desktop, tablet and mobile in EN and ID, dark and light.
   Logout and repeat the protected route checks.

Validation checks file structure and dimensions. Images are limited to static
PNG, supported single-frame JPEG and WebP. PDF preview depends on the
browser PDF viewer. The application archives unused assets logically,
retaining object identity and history. For storage retention, separately
review expired quarantine keys and failed upload records with the owner.
