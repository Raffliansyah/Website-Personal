[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$migrationDirectory = Join-Path (Split-Path -Parent $PSScriptRoot) 'migrations'
$entries = @()
if (Test-Path -LiteralPath $migrationDirectory) {
    $directory = Get-Item -LiteralPath $migrationDirectory -Force
    if (-not $directory.PSIsContainer -or ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected a regular migrations directory.'
    }

    $utf8 = [Text.UTF8Encoding]::new($false, $true)
    $versions = @{}
    $entries = @(Get-ChildItem -LiteralPath $migrationDirectory -File -Force -Filter '*.sql' |
        Sort-Object -Property Name | ForEach-Object {
            if (($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                $_.Name -cnotmatch '^([0-9]{14})_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$') {
                throw 'Unexpected migration filename or linked file.'
            }
            $version = $Matches[1]
            if ($versions.ContainsKey($version)) { throw "Duplicate migration version: $version" }
            $versions[$version] = $true

            $bytes = [IO.File]::ReadAllBytes($_.FullName)
            try { $sql = $utf8.GetString($bytes) } catch { throw "Invalid UTF-8: $version" }
            if ([string]::IsNullOrWhiteSpace($sql) -or $sql[0] -eq [char]0xFEFF -or $sql.Contains([string][char]0)) {
                throw "Expected nonempty UTF-8 SQL without BOM or NUL: $version"
            }
            $sha = [Security.Cryptography.SHA256]::Create()
            try { $hash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '') }
            finally { $sha.Dispose() }
            [pscustomobject]@{ Version = $version; File = $_.Name; SHA256 = $hash }
        })
}

[pscustomobject]@{
    Mode = 'Local inventory only'
    HostedHistory = 'NOT CHECKED'
    Migrations = $entries
}
