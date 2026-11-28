[CmdletBinding()]
param(
    [string]$PsqlPath = 'C:\Program Files\PostgreSQL\17\bin\psql.exe',
    [string]$CaPath = (Join-Path $HOME 'Documents\Supabase-Certificates\portfolio-v2-dev\prod-ca-2021.crt')
)

$ErrorActionPreference = 'Stop'
$hostName = 'aws-1-ap-southeast-2.pooler.supabase.com'
$projectRef = 'fmlbqctyuzasfrnvnmgr'
$port = 5432
$database = 'postgres'
$scriptPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'preflight\hosted-development-read-only.sql'
$temporaryDirectory = $null
$passwordText = $null
$previousPassfile = $env:PGPASSFILE
$previousPassword = $env:PGPASSWORD
$previousSslMode = $env:PGSSLMODE
$previousSslRootCert = $env:PGSSLROOTCERT

try {
    if (-not (Test-Path -LiteralPath $PsqlPath -PathType Leaf)) {
        throw 'The configured psql executable was not found.'
    }
    if (-not (Test-Path -LiteralPath $CaPath -PathType Leaf)) {
        throw 'The configured Supabase root certificate was not found.'
    }
    if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) {
        throw 'The read-only preflight SQL file was not found.'
    }

    $role = "portfolio_preflight_reader.$projectRef"
    $securePassword = Read-Host "Password for the temporary read-only role $role" -AsSecureString
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    try {
        $passwordText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
    }
    if ([string]::IsNullOrEmpty($passwordText) -or $passwordText -match '[\r\n]') {
        throw 'The password is empty or contains unsupported line breaks.'
    }

    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $temporaryDirectory = Join-Path $env:LOCALAPPDATA ('PortfolioStudio\preflight-' + [Guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $temporaryDirectory
    $directoryAcl = New-Object Security.AccessControl.DirectorySecurity
    $directoryAcl.SetAccessRuleProtection($true, $false)
    $directoryAcl.SetOwner([Security.Principal.NTAccount]::new($identity))
    $directoryRule = [Security.AccessControl.FileSystemAccessRule]::new(
        $identity,
        [Security.AccessControl.FileSystemRights]::FullControl,
        [Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit,
        [Security.AccessControl.PropagationFlags]::None,
        [Security.AccessControl.AccessControlType]::Allow
    )
    $directoryAcl.AddAccessRule($directoryRule)
    Set-Acl -LiteralPath $temporaryDirectory -AclObject $directoryAcl

    $escapePgpass = {
        param([string]$Value)
        return $Value.Replace('\', '\\').Replace(':', '\:')
    }
    $escapedRole = & $escapePgpass $role
    $escapedPassword = & $escapePgpass $passwordText
    $passfile = Join-Path $temporaryDirectory 'pgpass.conf'
    $passfileContents = '{0}:{1}:{2}:{3}:{4}' -f $hostName, $port, $database, $escapedRole, $escapedPassword
    [IO.File]::WriteAllText($passfile, $passfileContents, [Text.UTF8Encoding]::new($false))
    $passwordText = $null

    $env:PGPASSFILE = $passfile
    $env:PGSSLMODE = 'verify-full'
    $env:PGSSLROOTCERT = $CaPath
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue

    Write-Host "Running read-only preflight against project ref $projectRef using verified TLS."
    & $PsqlPath -X -v ON_ERROR_STOP=1 -h $hostName -p $port -U $role -d $database -f $scriptPath
    if ($LASTEXITCODE -ne 0) {
        throw "psql returned exit code $LASTEXITCODE."
    }
} finally {
    $passwordText = $null
    if ($null -ne $securePassword) { $securePassword.Dispose() }
    if ($null -ne $temporaryDirectory -and
        (Test-Path -LiteralPath $temporaryDirectory) -and
        $temporaryDirectory.StartsWith((Join-Path $env:LOCALAPPDATA 'PortfolioStudio\preflight-'), [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $temporaryDirectory -Recurse -Force
    }
    if ($null -eq $previousPassfile) { Remove-Item Env:PGPASSFILE -ErrorAction SilentlyContinue } else { $env:PGPASSFILE = $previousPassfile }
    if ($null -eq $previousPassword) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue } else { $env:PGPASSWORD = $previousPassword }
    if ($null -eq $previousSslMode) { Remove-Item Env:PGSSLMODE -ErrorAction SilentlyContinue } else { $env:PGSSLMODE = $previousSslMode }
    if ($null -eq $previousSslRootCert) { Remove-Item Env:PGSSLROOTCERT -ErrorAction SilentlyContinue } else { $env:PGSSLROOTCERT = $previousSslRootCert }
}
