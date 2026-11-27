[CmdletBinding()]
param(
    [string]$Environment = 'development',
    [string]$Project = 'portfolio-v2-dev',
    [string]$ProjectReference = 'fmlbqctyuzasfrnvnmgr',
    [string]$PoolerHost = 'aws-1-ap-southeast-2.pooler.supabase.com',
    [int]$Port = 5432,
    [string]$Database = 'postgres',
    [string]$PoolerUsername = 'postgres.fmlbqctyuzasfrnvnmgr',
    [switch]$ValidateOnly
)

$ErrorActionPreference = 'Stop'
if ($Environment -cne 'development' -or $Project -cne 'portfolio-v2-dev' -or
    $ProjectReference -cne 'fmlbqctyuzasfrnvnmgr' -or
    $PoolerHost -cne 'aws-1-ap-southeast-2.pooler.supabase.com' -or
    $Port -ne 5432 -or $Database -cne 'postgres' -or
    $PoolerUsername -cne 'postgres.fmlbqctyuzasfrnvnmgr') {
    throw 'Development target rejected. Check the allowlist in supabase/README.md.'
}

$psql = 'C:/Program Files/PostgreSQL/17/bin/psql.exe'
if (-not (Test-Path -LiteralPath $psql -PathType Leaf)) {
    throw 'Expected PostgreSQL 17 client executable is unavailable.'
}

if ($ValidateOnly) {
    [pscustomobject]@{ Target = $Project; TargetValidated = $true; Network = 'NOT RUN' }
    return
}

$client = [Net.Sockets.TcpClient]::new()
try {
    $dns = [Net.Dns]::GetHostAddressesAsync($PoolerHost)
    if (-not $dns.Wait(5000) -or $dns.Result.Length -eq 0) { throw 'DNS failed.' }
} catch {
    $client.Dispose()
    throw 'DNS lookup failed or exceeded five seconds.'
}

try {
    $tcp = $client.ConnectAsync($PoolerHost, $Port)
    if (-not $tcp.Wait(5000) -or -not $client.Connected) { throw 'TCP failed.' }
    [pscustomobject]@{
        Target = $Project
        AddressFamilies = @($dns.Result.AddressFamily | Sort-Object -Unique) -join ', '
        Port = $Port
        TcpConnected = $true
        TlsIdentity = 'NOT RUN'
        Authentication = 'NOT RUN'
    }
} catch {
    throw 'TCP connection failed or exceeded five seconds.'
} finally {
    $client.Dispose()
}
