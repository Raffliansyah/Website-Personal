[CmdletBinding()]
param([switch]$RunDisposable)

$ErrorActionPreference = 'Stop'
if (-not $RunDisposable) { throw 'Explicit -RunDisposable is required.' }

$bin = 'C:\Program Files\PostgreSQL\17\bin'
$port = 56486
$root = Join-Path ([IO.Path]::GetTempPath()) ('portfolio-preflight-test-' + [Guid]::NewGuid().ToString('N'))
$data = Join-Path $root 'data'
$psql = Join-Path $bin 'psql.exe'
$pgctl = Join-Path $bin 'pg_ctl.exe'
$preflightSql = (Resolve-Path (Join-Path $PSScriptRoot '..\preflight\hosted-development-read-only.sql')).Path
$started = $false

function Invoke-Psql([string]$Database, [string[]]$Arguments, [switch]$ExpectPrivilegeRejection) {
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = & $psql -X -w -v ON_ERROR_STOP=1 -d $Database @Arguments 2>&1
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousPreference
    }

    if ($ExpectPrivilegeRejection) {
        if ($exitCode -eq 0 -or ($output -join ' ') -notmatch 'least-privilege read-only') {
            throw 'Preflight did not reject an unsafe privilege fixture.'
        }
    } elseif ($exitCode -ne 0) {
        throw "psql failed with exit code $exitCode."
    }
}

try {
    if (-not (Test-Path -LiteralPath $psql -PathType Leaf) -or
        -not (Test-Path -LiteralPath (Join-Path $bin 'initdb.exe') -PathType Leaf) -or
        -not (Test-Path -LiteralPath $pgctl -PathType Leaf)) {
        throw 'PostgreSQL 17 command-line tools were not found.'
    }

    $null = New-Item -ItemType Directory -Path $root
    & (Join-Path $bin 'initdb.exe') -D $data -U postgres --auth=trust -E UTF8 --no-locale | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the disposable PostgreSQL cluster.' }

    & $pgctl -D $data -l (Join-Path $root 'server.log') -o "-h 127.0.0.1 -p $port" -w -t 20 start
    if ($LASTEXITCODE -ne 0) { throw 'Could not start the disposable PostgreSQL cluster.' }
    $started = $true

    $expiresAt = (Get-Date).ToUniversalTime().AddHours(12).ToString('yyyy-MM-dd HH:mm:ssZ')
    $setup = @"
CREATE ROLE portfolio_preflight_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2 VALID UNTIL '$expiresAt';
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text, name text);
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects(id text);
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid);
CREATE SCHEMA private;
CREATE TABLE private.admin_session(secret bytea);
CREATE SCHEMA cms;
CREATE TABLE cms.content(id uuid);
GRANT CONNECT ON DATABASE postgres TO portfolio_preflight_reader;
GRANT USAGE ON SCHEMA supabase_migrations, storage TO portfolio_preflight_reader;
GRANT SELECT ON supabase_migrations.schema_migrations, storage.buckets TO portfolio_preflight_reader;
"@
    $admin = "host=127.0.0.1 port=$port dbname=postgres user=postgres sslmode=disable"
    $reader = "host=127.0.0.1 port=$port dbname=postgres user=portfolio_preflight_reader sslmode=disable"
    Invoke-Psql $admin @('-c', $setup)
    Invoke-Psql $reader @('-f', $preflightSql)
    Write-Host 'PASS: least-privilege read-only identity.'

    Invoke-Psql $admin @('-c', 'GRANT SELECT ON private.admin_session TO PUBLIC')
    Invoke-Psql $reader @('-f', $preflightSql) -ExpectPrivilegeRejection
    Write-Host 'PASS: PUBLIC table SELECT is rejected.'

    Invoke-Psql $admin @('-c', 'REVOKE SELECT ON private.admin_session FROM PUBLIC; GRANT SELECT(secret) ON private.admin_session TO PUBLIC')
    Invoke-Psql $reader @('-f', $preflightSql) -ExpectPrivilegeRejection
    Write-Host 'PASS: PUBLIC column SELECT is rejected.'

    Invoke-Psql $admin @('-c', 'REVOKE SELECT(secret) ON private.admin_session FROM PUBLIC; CREATE ROLE inherited_probe; GRANT SELECT ON private.admin_session TO inherited_probe; GRANT inherited_probe TO portfolio_preflight_reader')
    Invoke-Psql $reader @('-f', $preflightSql) -ExpectPrivilegeRejection
    Write-Host 'PASS: inherited role membership is rejected.'

    Invoke-Psql $admin @('-c', 'REVOKE inherited_probe FROM portfolio_preflight_reader; CREATE FUNCTION public.elevated_probe() RETURNS integer LANGUAGE sql SECURITY DEFINER AS ''SELECT 1''')
    Invoke-Psql $reader @('-f', $preflightSql) -ExpectPrivilegeRejection
    Write-Host 'PASS: PUBLIC SECURITY DEFINER execution is rejected.'
} finally {
    if ($started) {
        & $pgctl -D $data -m fast -w -t 20 stop
        if ($LASTEXITCODE -ne 0) { throw 'Could not stop the disposable PostgreSQL cluster.' }
    }
    if (Test-Path -LiteralPath $root) {
        $resolvedRoot = (Resolve-Path -LiteralPath $root).Path
        $tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\')
        if ((Split-Path $resolvedRoot -Parent) -ne $tempRoot -or
            (Split-Path $resolvedRoot -Leaf) -notlike 'portfolio-preflight-test-*') {
            throw 'Refusing to remove an unexpected temporary path.'
        }
        Remove-Item -LiteralPath $resolvedRoot -Recurse -Force
    }
}
