[CmdletBinding()]
param([switch]$LocalHttps)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$file = Join-Path $repo '.env.local'
& git -C $repo check-ignore -q -- .env.local
if ($LASTEXITCODE -ne 0) { throw '.env.local must be ignored before writing secrets.' }
if ((Test-Path -LiteralPath $file) -and ((Get-Item -LiteralPath $file).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw '.env.local must be a regular file.'
}
$original = if (Test-Path -LiteralPath $file) { [IO.File]::ReadAllText($file) } else { '' }
$present = @{}
foreach ($line in ($original -split '\r?\n')) {
    if ($line -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=') {
        if ($present.ContainsKey($Matches[1])) { throw 'Resolve duplicate .env.local entries before continuing.' }
        $present[$Matches[1]] = $true
    }
}
$pending = [Collections.Generic.List[string]]::new()
function Put([string]$Name, [string]$Value) {
    if ($Value -match "[\r\n']") { throw "Unsupported character in $Name." }
    $pending.Add("$Name='$Value'")
    $present[$Name] = $true
}
function Read-Secret([string]$Label, [scriptblock]$Transform) {
    $secret = Read-Host $Label -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try { & $Transform ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)) }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secret.Dispose()
    }
}
function New-Key {
    $bytes = [byte[]]::new(32)
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
        [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $rng.Dispose()
    }
}
$defaults = [ordered]@{
    APP_ENV = 'hosted-development'
    AUTH_MODE = 'enabled'
    AUTH_PROVIDER_MODE = 'supabase-development'
    AUTH_DATABASE_MODE = 'postgres'
    HOSTED_DATABASE_MODE = 'supabase-development'
    SUPABASE_PROJECT_REF = 'fmlbqctyuzasfrnvnmgr'
    SUPABASE_URL = 'https://fmlbqctyuzasfrnvnmgr.supabase.co'
}
foreach ($entry in $defaults.GetEnumerator()) {
    if (!$present.ContainsKey($entry.Key)) { Put $entry.Key $entry.Value }
}
if (!$present.ContainsKey('APP_ORIGIN')) {
    $origin = if ($LocalHttps) { 'https://localhost:5173' } else { Read-Host 'Exact approved HTTPS origin (no trailing slash)' }
    $uri = [uri]$origin
    if (!$uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or $origin -cne $uri.GetLeftPart([UriPartial]::Authority)) { throw 'Invalid HTTPS origin.' }
    Put 'APP_ORIGIN' $origin
}
if (!$present.ContainsKey('SUPABASE_PUBLISHABLE_KEY')) {
    $publishable = Read-Secret 'Supabase Publishable Key' { param($value) $value }
    if ($publishable -cnotmatch '^sb_publishable_[A-Za-z0-9_-]{16,}$') { throw 'Invalid Publishable Key.' }
    Put 'SUPABASE_PUBLISHABLE_KEY' $publishable
}
foreach ($role in 'auth', 'cms', 'projection') {
    $name = "DB_$($role.ToUpperInvariant())_URL"
    if (!$present.ContainsKey($name)) {
        $password = Read-Secret "DB password for portfolio_${role}_runtime" {
            param($value)
            if (!$value) { throw 'Empty database password.' }
            [Uri]::EscapeDataString($value).Replace("'", '%27')
        }
        Put $name "postgresql://portfolio_${role}_runtime.fmlbqctyuzasfrnvnmgr:${password}@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres"
    }
}
if ($present.ContainsKey('DB_TLS_CA_FILE') -and $present.ContainsKey('DB_TLS_CA_PEM')) { throw 'Configure exactly one DB TLS CA source.' }
if (!$present.ContainsKey('DB_TLS_CA_FILE') -and !$present.ContainsKey('DB_TLS_CA_PEM')) {
    $ca = Join-Path $HOME 'Documents\Supabase-Certificates\portfolio-v2-dev\prod-ca-2021.crt'
    if (!(Test-Path -LiteralPath $ca -PathType Leaf)) { $ca = Read-Host 'Absolute path to the project CA certificate' }
    Put 'DB_TLS_CA_FILE' (Resolve-Path -LiteralPath $ca).Path
}
if ($LocalHttps) {
    foreach ($name in 'DEV_HTTPS_TLS_CERT_FILE', 'DEV_HTTPS_TLS_KEY_FILE') {
        if (!$present.ContainsKey($name)) {
            $path = Read-Host "Path for $name (trusted localhost PEM)"
            Put $name (Resolve-Path -LiteralPath $path).Path
        }
    }
}
foreach ($name in 'AUTH_TOKEN_ACTIVE_KEY_ID', 'AUTH_TOKEN_KEYS', 'AUTH_LOCATOR_ACTIVE_KEY_ID',
    'AUTH_LOCATOR_KEYS', 'AUTH_SESSION_DIGEST_KEY', 'AUTH_CSRF_KEY', 'AUTH_RATE_KEY') {
    if (!$present.ContainsKey($name)) {
        $existing = [Environment]::GetEnvironmentVariable($name, 'Process')
        if ($existing) { Put $name $existing }
    }
}
foreach ($purpose in 'TOKEN', 'LOCATOR') {
    $active = "AUTH_${purpose}_ACTIVE_KEY_ID"
    $ring = "AUTH_${purpose}_KEYS"
    if ($present.ContainsKey($active) -xor $present.ContainsKey($ring)) { throw "A $purpose keyring is incomplete. Restore it before continuing." }
    if (!$present.ContainsKey($ring)) {
        $keyId = 'initial'
        Put $active $keyId
        Put $ring "${keyId}:$(New-Key)"
    }
}
foreach ($name in 'AUTH_SESSION_DIGEST_KEY', 'AUTH_CSRF_KEY', 'AUTH_RATE_KEY') {
    if (!$present.ContainsKey($name)) { Put $name (New-Key) }
}
if ($pending.Count) {
    $separator = if ($original -and !$original.EndsWith("`n")) { "`r`n" } else { '' }
    [IO.File]::AppendAllText($file, $separator + ($pending -join "`r`n") + "`r`n", [Text.UTF8Encoding]::new($false))
}
Write-Host 'Server environment prepared. Existing entries were preserved.'
