[CmdletBinding()]
param(
    [string]$PsqlPath = 'C:\Program Files\PostgreSQL\17\bin\psql.exe',
    [string]$CaPath = (Join-Path $HOME 'Documents\Supabase-Certificates\portfolio-v2-dev\prod-ca-2021.crt')
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (!(Test-Path -LiteralPath (Join-Path $repo '.env.local') -PathType Leaf)) { throw 'Prepare .env.local first.' }
if (Test-Path -LiteralPath (Join-Path $repo 'owner-registration.sql.local')) { throw 'Review the existing registration artifact.' }
& git -C $repo check-ignore -q -- owner-registration.sql.local
if ($LASTEXITCODE -ne 0) { throw 'Registration artifact must be ignored.' }
$ca = (Resolve-Path -LiteralPath $CaPath).Path
$sql = @"
BEGIN READ ONLY;
SELECT id FROM auth.users
WHERE email_confirmed_at IS NOT NULL
  AND (SELECT count(*) FROM auth.users) = 1
  AND NOT EXISTS (SELECT FROM private.admin_account)
  AND NOT EXISTS (SELECT FROM auth.mfa_factors);
COMMIT;
"@
Write-Host 'Confirm portfolio-v2-dev in Dashboard. PostgreSQL will prompt for the operator password.'
$sslMode = $env:PGSSLMODE
$sslRoot = $env:PGSSLROOTCERT
try {
    $env:PGSSLMODE = 'verify-full'
    $env:PGSSLROOTCERT = $ca
    $arguments = @('-X', '-W', '-qAt', '-v', 'ON_ERROR_STOP=1',
        '-h', 'aws-1-ap-southeast-2.pooler.supabase.com', '-p', '5432',
        '-U', 'postgres.fmlbqctyuzasfrnvnmgr', '-d', 'postgres', '-c', $sql)
    $identity = & $PsqlPath @arguments
    if ($LASTEXITCODE -ne 0 -or $identity -isnot [string] -or
        $identity -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') {
        throw 'Expected one confirmed Auth user, zero owner rows and zero MFA factors.'
    }
} finally {
    $env:PGSSLMODE = $sslMode
    $env:PGSSLROOTCERT = $sslRoot
}
Push-Location -LiteralPath $repo
try {
    & node --env-file=.env.local --experimental-strip-types server/auth/owner-bootstrap-cli.ts $identity
    if ($LASTEXITCODE -ne 0) { throw 'Owner bootstrap did not complete.' }
} finally { Pop-Location }
