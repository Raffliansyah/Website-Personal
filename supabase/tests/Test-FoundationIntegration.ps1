[CmdletBinding()]
param([switch]$RunDisposable, [switch]$WithOwnerLocator)

$ErrorActionPreference = 'Stop'
if (-not $RunDisposable) { throw 'Explicit -RunDisposable is required.' }
if (Test-Path Env:PGPASSWORD) { throw 'Run with PGPASSWORD unset so only the disposable passfile is used.' }
$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$bin = 'C:\Program Files\PostgreSQL\17\bin'
$port = 56485
$tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\')
$expected = [ordered]@{
    '20261127000100_core_schema.sql' = '7099BF99FE4FA5B04FB04A26CC039BB8C464382DA657C3F8C148641862911B22'
    '20261127000200_database_security.sql' = '2C1A2BAA2F0E762598D19DD7DE3EE7B8C6FB61452C398B04E70BCE549BCF57AB'
    '20261127000300_profile_publication.sql' = '1756EBAD50A8C3FFE3D67F3FEB540CE4BE7C86BA7BF1A02DA79427117A52222C'
    '20261127000400_storage_foundation.sql' = '6D65298DD0308547005AE40447F2D3A04F7361F263BA6CD37F06849272D04A60'
}
foreach ($file in $expected.Keys) {
    $actual = (Get-FileHash -LiteralPath (Join-Path $repo "supabase/migrations/$file")).Hash
    if ($actual -ne $expected[$file]) { throw "Unexpected migration checksum: $file" }
}
$locatorMigration = '20261127000500_owner_identity_locator.sql'
$cmsMigration = '20261128000600_cms_content_operations.sql'
$authMigration = '20261129000700_auth_session_runtime.sql'
$profileAdminMigration = '20261129000800_studio_runtime_integration.sql'
$contentCreateMigration = '20261129000900_cms_studio_operations.sql'
$importMigration = '20261129001000_portfolio_draft_import.sql'
$mediaMigration = '20261129001100_media_cv_runtime.sql'
$plan = & (Join-Path $repo 'supabase/scripts/Get-MigrationPlan.ps1')
if (($plan.Migrations.File -join ',') -cne ((@($expected.Keys) + $locatorMigration + $cmsMigration + $authMigration + $profileAdminMigration + $contentCreateMigration + $importMigration + $mediaMigration) -join ',')) {
    throw 'Unexpected migration inventory.'
}
if ($plan.Migrations[4].SHA256 -cne '7C7C2FC5CA247248C6EC626A37CF15CBB20AF8D6027D89CE6027DD6C348E3C89') {
    throw 'Unexpected owner locator migration checksum.'
}
# Keep the original checkpoint and the current supplied 006 revision explicit.
if ($plan.Migrations[5].SHA256 -cnotin @(
    '869563927D295A298DDCC73F5EDD4E9A81E7FF6DDD5FE4CAB9A35A8471B6AA0A',
    'A94FF3AB3F2BCDF5E6F49BF325A92E2FD2FDC774E39DEE306159150B9461CA61'
)) {
    throw 'Unexpected CMS content operations migration checksum.'
}

function Invoke-PgTool([string]$Tool, [string[]]$Arguments) {
    & (Join-Path $bin "$Tool.exe") @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit $LASTEXITCODE." }
}
function Invoke-ClusterControl([string]$Arguments) {
    # Avoid a PowerShell native-output pipeline while postgres is starting.
    $info = [Diagnostics.ProcessStartInfo]::new((Join-Path $bin 'pg_ctl.exe'), $Arguments)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $process = [Diagnostics.Process]::Start($info)
    try {
        if (-not $process.WaitForExit(35000)) { throw 'pg_ctl timed out.' }
        if ($process.ExitCode -ne 0) { throw "pg_ctl failed with exit $($process.ExitCode)." }
    } finally { $process.Dispose() }
}
function Invoke-Sql([string]$Database, [string[]]$Arguments) {
    $connection = "host=127.0.0.1 port=$port dbname=$Database user=portfolio_test connect_timeout=10 sslmode=disable"
    Invoke-PgTool 'psql' (@('-X','-w','-v','ON_ERROR_STOP=1','-d',$connection) + $Arguments)
}
function Initialize-GuardedCluster([string]$Root) {
    $password = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $bootstrap = Join-Path $Root 'bootstrap.pw'
    $passfile = Join-Path $Root 'pgpass.conf'
    try {
        [IO.File]::WriteAllText($bootstrap, $password)
        [IO.File]::WriteAllText($passfile, "127.0.0.1:${port}:*:portfolio_test:${password}`n")
        $env:PGPASSFILE = $passfile
        Invoke-PgTool initdb @('-D',"$Root\data",'-U','portfolio_test','--auth=scram-sha-256',
            '--pwfile',$bootstrap,'-E','UTF8','--no-locale') | Out-Host
    } finally {
        if (Test-Path -LiteralPath $bootstrap) { Remove-Item -LiteralPath $bootstrap }
    }
    Invoke-ClusterControl "-D `"$Root\data`" -l `"$Root\server.log`" -o `"-h 127.0.0.1 -p $port`" -w -t 20 start"
}
function Remove-DisposableCluster([string]$Root) {
    if (Test-Path -LiteralPath "$Root\data\postmaster.pid") {
        Invoke-ClusterControl "-D `"$Root\data`" -m fast -w -t 20 stop"
    }
    $resolved = (Resolve-Path -LiteralPath $Root).Path
    if ($resolved -cne $Root -or (Split-Path $resolved -Parent) -cne $tempRoot) { throw 'Unsafe cleanup path.' }
    Remove-Item -LiteralPath $resolved -Recurse
    if (Test-Path -LiteralPath $Root) { throw 'Temporary cluster cleanup incomplete.' }
}
function Initialize-SyntheticRoles {
    Invoke-Sql postgres @('-c','CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE portfolio_migrator CREATEROLE NOINHERIT;') | Out-Null
}
function Initialize-SyntheticAuth([string]$Database) {
    Invoke-Sql $Database @('-c','CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); GRANT USAGE ON SCHEMA auth TO portfolio_migrator; GRANT REFERENCES ON auth.users TO portfolio_migrator;') | Out-Null
}
function Assert-Isolated([string]$Database, [string]$Nonce, [string]$Root) {
    $actual = Invoke-Sql $Database @('-At','-c',@"
SELECT current_database() || '|' || session_user || '|' || host(inet_server_addr()) || '|'
    || inet_server_port() || '|' || shobj_description(oid,'pg_database') || '|'
    || current_setting('data_directory')
FROM pg_database WHERE datname=current_database()
"@)
    $prefix = "$Database|portfolio_test|127.0.0.1|$port|$Nonce|"
    if (-not ($actual -is [string]) -or -not $actual.StartsWith($prefix,[StringComparison]::Ordinal)) {
        throw 'Unexpected SQL server identity.'
    }
    $actualData = (Resolve-Path -LiteralPath $actual.Substring($prefix.Length)).Path
    if ($actualData -cne (Resolve-Path -LiteralPath (Join-Path $Root 'data')).Path) {
        throw 'Unexpected SQL server data directory.'
    }
}
function Invoke-ExpectedSeedDenial([string]$Nonce, [string]$ExpectedText) {
    # Capture expected SQL diagnostics without turning native stderr into a PowerShell failure.
    $prior = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $attempt = & (Join-Path $bin 'psql.exe') -X -w -v ON_ERROR_STOP=1 -v "fixture_nonce=$Nonce" `
            -d "host=127.0.0.1 port=$port dbname=portfolio_05r_test user=portfolio_test connect_timeout=10 sslmode=disable" `
            -f supabase/tests/test_foundation_integration.sql 2>&1
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $prior }
    if ($code -eq 0 -or ($attempt -join ' ') -notlike "*$ExpectedText*") {
        throw 'Seed guard did not reject input as expected.'
    }
}
function Get-ExactDigest([string]$Database) {
    $tables = [ordered]@{
        'auth.users'='id'; 'private.admin_account'='id'; 'private.admin_session'='id'
        'private.rate_limit_bucket'='scope, key_digest, window_start'
        'private.publication_control'='id'; 'private.content_operation'='operation_id'; 'private.audit_event'='id'
        'cms.entity'='id'; 'cms.revision'='id'; 'cms.publication_state'='entity_id'; 'cms.media_asset'='id'
        'cms.revision_media'='revision_id, media_role, position'; 'cms.cv_version'='id'; 'cms.cv_activation'='locale'
    }
    $parts = foreach($table in $tables.Keys) { "(SELECT jsonb_agg(to_jsonb(t) ORDER BY $($tables[$table])) FROM $table t)" }
    Invoke-Sql $Database @('-At','-c',"SELECT encode(sha256(convert_to(jsonb_build_array($($parts -join ','))::text,'UTF8')),'hex')")
}
function Get-SecurityCatalog([string]$Database) {
    Invoke-Sql $Database @('-At','-c',@'
WITH app_schema AS (
    SELECT oid,nspname FROM pg_namespace WHERE nspname IN ('cms','private','api')
), tables AS (
    SELECT c.* FROM pg_class c JOIN app_schema s ON s.oid=c.relnamespace WHERE c.relkind='r'
)
SELECT jsonb_build_object(
    'tables',(SELECT count(*) FROM tables),
    'forceRls',(SELECT count(*) FROM tables WHERE relrowsecurity AND relforcerowsecurity),
    'roles',(SELECT count(*) FROM pg_roles WHERE rolname IN ('projection_login','cms_operation_login',
        'auth_session_login','portfolio_projection_owner','portfolio_cms_owner','portfolio_auth_owner')),
    'routines',(SELECT jsonb_agg(jsonb_build_array(s.nspname,p.proname,pg_get_function_identity_arguments(p.oid),
        pg_get_userbyid(p.proowner),p.prosecdef,p.proconfig,p.proacl) ORDER BY s.nspname,p.proname)
        FROM pg_proc p JOIN app_schema s ON s.oid=p.pronamespace),
    'triggers',(SELECT jsonb_agg(pg_get_triggerdef(g.oid) ORDER BY t.relname,g.tgname)
        FROM pg_trigger g JOIN tables t ON t.oid=g.tgrelid WHERE NOT g.tgisinternal),
    'constraints',(SELECT count(*) FROM pg_constraint c JOIN tables t ON t.oid=c.conrelid),
    'indexes',(SELECT count(*) FROM pg_index i JOIN tables t ON t.oid=i.indrelid),
    'policies',(SELECT count(*) FROM pg_policy p JOIN tables t ON t.oid=p.polrelid)
)
'@)
}
function Get-SecurityDefinitions([string]$Database) {
    Invoke-Sql $Database @('-At','-c',@'
WITH app_schema AS (
    SELECT oid,nspname,nspowner,nspacl FROM pg_namespace WHERE nspname IN ('cms','private','api')
), relations AS (
    SELECT c.*,s.nspname FROM pg_class c JOIN app_schema s ON s.oid=c.relnamespace WHERE c.relkind='r'
), app_roles AS (
    SELECT * FROM pg_roles WHERE rolname IN ('projection_login','cms_operation_login','auth_session_login',
        'portfolio_projection_owner','portfolio_cms_owner','portfolio_auth_owner','portfolio_migrator',
        'anon','authenticated','service_role','portfolio_test')
)
SELECT jsonb_build_object(
    'schemas',(SELECT jsonb_agg(jsonb_build_array(nspname,pg_get_userbyid(nspowner),
        ARRAY(SELECT acl::text FROM unnest(coalesce(nspacl,acldefault('n',nspowner))) acl ORDER BY acl::text))
                  ORDER BY nspname) FROM app_schema),
    'tableAcl',(SELECT jsonb_agg(jsonb_build_array(nspname,relname,pg_get_userbyid(relowner),
        ARRAY(SELECT acl::text FROM unnest(coalesce(relacl,acldefault('r',relowner))) acl ORDER BY acl::text))
                    ORDER BY nspname,relname) FROM relations),
    'columnAcl',(SELECT jsonb_agg(jsonb_build_array(t.nspname,t.relname,a.attname,
        ARRAY(SELECT acl::text FROM unnest(a.attacl) acl ORDER BY acl::text))
                     ORDER BY t.nspname,t.relname,a.attnum)
        FROM pg_attribute a JOIN relations t ON t.oid=a.attrelid WHERE a.attnum>0 AND NOT a.attisdropped),
    'roles',(SELECT jsonb_agg(jsonb_build_array(rolname,rolcanlogin,rolinherit,rolsuper,
                rolcreaterole,rolcreatedb,rolreplication,rolbypassrls) ORDER BY rolname) FROM app_roles),
    'memberships',(SELECT jsonb_agg(jsonb_build_array(parent.rolname,child.rolname,pg_get_userbyid(m.grantor),
                      m.admin_option,m.inherit_option,m.set_option) ORDER BY parent.rolname,child.rolname,pg_get_userbyid(m.grantor))
        FROM pg_auth_members m JOIN app_roles parent ON parent.oid=m.roleid JOIN pg_roles child ON child.oid=m.member),
    'defaults',(SELECT jsonb_agg(jsonb_build_array(r.rolname,coalesce(n.nspname,''),d.defaclobjtype,
        ARRAY(SELECT acl::text FROM unnest(d.defaclacl) acl ORDER BY acl::text))
                   ORDER BY r.rolname,n.nspname,d.defaclobjtype)
        FROM pg_default_acl d JOIN app_roles r ON r.oid=d.defaclrole LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace),
    'policyDefinitions',(SELECT jsonb_agg(to_jsonb(p) ORDER BY schemaname,tablename,policyname)
        FROM pg_policies p WHERE schemaname IN ('cms','private','api')),
    'constraintDefinitions',(SELECT jsonb_agg(jsonb_build_array(t.nspname,t.relname,c.conname,
        CASE WHEN t.nspname='cms' AND t.relname='media_asset' AND c.conname='media_asset_original_filename_check'
        -- pg_dump can retain the BETWEEN expansion as a nested AND after replay.
        -- Normalize only the observed grouping of these two unchanged predicates.
        THEN replace(pg_get_constraintdef(c.oid),
            '((char_length(original_filename) >= 1) AND (char_length(original_filename) <= 255))',
            '(char_length(original_filename) >= 1) AND (char_length(original_filename) <= 255)')
        ELSE pg_get_constraintdef(c.oid) END)
                                 ORDER BY t.nspname,t.relname,c.conname)
        FROM pg_constraint c JOIN relations t ON t.oid=c.conrelid),
    'indexDefinitions',(SELECT jsonb_agg(to_jsonb(i) ORDER BY schemaname,tablename,indexname)
        FROM pg_indexes i WHERE schemaname IN ('cms','private','api')),
    'routineDefinitions',(SELECT jsonb_agg(pg_get_functiondef(p.oid) ORDER BY s.nspname,p.proname)
        FROM pg_proc p JOIN app_schema s ON s.oid=p.pronamespace)
)
'@)
}
function Test-Manifest([object[]]$Manifest, [string]$Root) {
    $keys = @{}
    foreach($entry in $Manifest) {
        if ($keys.ContainsKey($entry.Key)) { throw 'Duplicate object key' }
        $keys[$entry.Key] = $true
        $path = Join-Path $Root $entry.File
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Missing object file' }
        if ((Get-Item -LiteralPath $path).Length -ne $entry.Bytes -or
            (Get-FileHash -LiteralPath $path).Hash -cne $entry.SHA256) { throw 'Object checksum or size mismatch' }
    }
}

function Assert-ManifestDenial([object[]]$Manifest, [string]$Root, [string]$ExpectedText) {
    try { Test-Manifest $Manifest $Root } catch {
        if ($_.Exception.Message -like "*$ExpectedText*") { return }
        throw
    }
    throw 'Manifest accepted invalid fixture.'
}

function Invoke-IndependentRecovery([string]$Source, [string]$SourceNonce, [string]$SourceRoot,
    [string]$Catalog, [string]$Definitions, [switch]$WithCms) {
    Assert-Isolated $Source $SourceNonce $SourceRoot
    $sourceConnection = "host=127.0.0.1 port=$port dbname=$Source user=portfolio_test connect_timeout=10 sslmode=disable"
    $expectedDigest = Get-ExactDigest $Source
    $backup = Join-Path $SourceRoot 'synthetic.dump'
    $sourcePassfile = $env:PGPASSFILE
    $port = 56486
    $nonce = [guid]::NewGuid().ToString()
    $root = Join-Path $tempRoot "portfolio-048-recovery-$nonce"
    $bootstrapDb = 'portfolio_048_bootstrap'
    $restore = 'portfolio_048_recovery'
    New-Item -ItemType Directory -Path $root | Out-Null
    try {
        Initialize-GuardedCluster $root
        Write-Host 'PASS recovery cluster startup'
        Initialize-SyntheticRoles
        Invoke-Sql postgres @('-c',"CREATE DATABASE $bootstrapDb OWNER portfolio_migrator") | Out-Null
        Invoke-Sql postgres @('-c',"COMMENT ON DATABASE $bootstrapDb IS '$nonce'") | Out-Null
        Assert-Isolated $bootstrapDb $nonce $root
        Initialize-SyntheticAuth $bootstrapDb
        # Reconstruct globals via allowlisted migrations. Never import cluster-wide role SQL.
        foreach ($migration in @($expected.Keys)[0..1]) {
            Invoke-Sql $bootstrapDb @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$migration") | Out-Null
        }
        Invoke-Sql postgres @('-c','SET ROLE portfolio_migrator; GRANT portfolio_auth_owner,portfolio_cms_owner,portfolio_projection_owner TO portfolio_migrator WITH INHERIT FALSE, SET FALSE;') | Out-Null
        Invoke-Sql $bootstrapDb @('-f','supabase/tests/verify_database_security.sql') | Out-Null
        # Migration 011 closes the temporary projection owner SET edge.
        # Reconstruct only the allowlisted Auth fixture edge left by historical 008.
        if ($WithCms -and $plan.Migrations[7].SHA256 -ceq 'E4C65F02726C88530F41C3CF4176965705417A2842E9AD35371C9909D1078C34') {
            Invoke-Sql postgres @('-c','GRANT portfolio_auth_owner TO portfolio_test WITH INHERIT FALSE, SET FALSE, ADMIN FALSE;') | Out-Null
        }
        Write-Host 'PASS recovery globals and bootstrap'
        Invoke-Sql postgres @('-c',"CREATE DATABASE $restore OWNER portfolio_migrator TEMPLATE template0") | Out-Null
        Invoke-Sql postgres @('-c',"COMMENT ON DATABASE $restore IS '$nonce'") | Out-Null
        Write-Host 'PASS recovery destination creation'
        Assert-Isolated $restore $nonce $root
        if ((Invoke-Sql $restore @('-At','-c',"SELECT count(*) FROM pg_namespace WHERE nspname IN ('auth','cms','private','api','fixture_control')")) -ne '0') {
            throw 'Recovery destination is not empty.'
        }

        # Both isolated clusters are running and positively identified before the archive is made.
        $sourcePort = 56485
        $recoveryPassfile = $env:PGPASSFILE
        try {
            $env:PGPASSFILE = $sourcePassfile
            $port = $sourcePort
            Assert-Isolated $Source $SourceNonce $SourceRoot
            Invoke-PgTool pg_dump @('-w','-Fc','-f',$backup,'-d',$sourceConnection)
        } finally {
            $port = 56486
            $env:PGPASSFILE = $recoveryPassfile
        }
        Assert-Isolated $restore $nonce $root
        $destConnection = "host=127.0.0.1 port=$port dbname=$restore user=portfolio_test connect_timeout=10 sslmode=disable"
        $timer = [Diagnostics.Stopwatch]::StartNew()
        Invoke-PgTool pg_restore @('-w','--exit-on-error','--single-transaction','-d',$destConnection,$backup) | Out-Null
        $timer.Stop()
        if ((Get-ExactDigest $restore) -cne $expectedDigest) { throw 'Independent recovery data digest differs.' }
        if ((Get-SecurityCatalog $restore) -cne $Catalog) { throw 'Independent recovery catalog differs.' }
        $restoredDefinitions = Get-SecurityDefinitions $restore
        if ($restoredDefinitions -cne $Definitions) {
            $before = $Definitions | ConvertFrom-Json
            $after = $restoredDefinitions | ConvertFrom-Json
            $different = foreach ($name in $before.PSObject.Properties.Name) {
                if ((ConvertTo-Json -InputObject $before.$name -Depth 15 -Compress) -cne
                    (ConvertTo-Json -InputObject $after.$name -Depth 15 -Compress)) { $name }
            }
            if ($different -contains 'constraintDefinitions') {
                $sourceConstraints = $before.constraintDefinitions | ForEach-Object { $_ -join ' / ' }
                $restoredConstraints = $after.constraintDefinitions | ForEach-Object { $_ -join ' / ' }
                Compare-Object $sourceConstraints $restoredConstraints | Format-Table -Wrap | Out-Host
            }
            if ($different -contains 'memberships') {
                Write-Host 'Source memberships:' ($before.memberships | ForEach-Object { $_ -join '|' })
                Write-Host 'Recovery memberships:' ($after.memberships | ForEach-Object { $_ -join '|' })
            }
            throw "Independent recovery security definitions differ: $($different -join ', ')."
        }
        Invoke-Sql $restore @('-f','supabase/tests/verify_storage_foundation.sql') | Out-Null
        if ($WithCms) {
            Invoke-Sql $restore @('-f','supabase/tests/verify_cms_content_operations.sql') | Out-Null
        }
        Invoke-Sql $restore @('-c',@'
DO $check$
DECLARE
    entity_id_value uuid;
BEGIN
    SELECT id INTO STRICT entity_id_value FROM cms.entity WHERE kind='profile';
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.published_profile('en')#>>'{data,headline}' IS DISTINCT FROM 'Revised Stargazer' THEN
        RAISE EXCEPTION 'Restored authorized projection mismatch';
    END IF;
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    IF api.profile_admin_read('87000000-0000-4000-8000-000000000003',
            sha256('fixture-private-session'::bytea),entity_id_value,false)
            #>>'{payload,en,headline}' IS DISTINCT FROM 'fixture-private-draft' THEN
        RAISE EXCEPTION 'Restored authorized draft read mismatch';
    END IF;
    RESET SESSION AUTHORIZATION;
    BEGIN
        SET LOCAL SESSION AUTHORIZATION anon;
        PERFORM api.published_profile('en');
        RAISE EXCEPTION 'Restored anonymous grant unexpectedly allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO cms.media_asset(kind,original_filename,declared_mime_type,declared_byte_size,
            created_by,updated_by,intent_expires_at)
        VALUES ('image','invalid/path','image/png',1,
            '87000000-0000-4000-8000-000000000002','87000000-0000-4000-8000-000000000002',now()+interval '1 hour');
        RAISE EXCEPTION 'Restored filename constraint accepted traversal syntax';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RAISE NOTICE 'PASS restored projection and AAL2 draft read; anonymous execution denied';
END
$check$;
'@) | Out-Null
        Write-Host 'PASS independent restore, data digest, security definitions and application authorization'
        return [pscustomobject]@{backupBytes=(Get-Item -LiteralPath $backup).Length; restoreMs=$timer.ElapsedMilliseconds}
    } finally {
        $env:PGPASSFILE = $sourcePassfile
        Remove-DisposableCluster $root
    }
}

function Invoke-FoundationRun([int]$RunNumber) {
    $nonce = [guid]::NewGuid().ToString()
    $root = Join-Path $tempRoot "portfolio-047-$nonce"
    $source = 'portfolio_05r_test'
    $summary = [ordered]@{run=$RunNumber; logical=$null; catalog=$null; backupBytes=$null; restoreMs=$null}
    New-Item -ItemType Directory -Path $root | Out-Null
    $previousPassfile = $env:PGPASSFILE
    try {
        Initialize-GuardedCluster $root
        Initialize-SyntheticRoles
        Invoke-Sql postgres @('-c',"CREATE DATABASE $source OWNER portfolio_migrator") | Out-Null
        Invoke-Sql postgres @('-c',"COMMENT ON DATABASE $source IS '$nonce'") | Out-Null
        Assert-Isolated $source $nonce $root
        Invoke-Sql $source @('-c',"CREATE SCHEMA fixture_control; CREATE TABLE fixture_control.marker(nonce uuid PRIMARY KEY); INSERT INTO fixture_control.marker VALUES ('$nonce');") | Out-Null
        Initialize-SyntheticAuth $source

        $migrations = @($expected.Keys)
        for ($stage=0; $stage -lt 4; $stage++) {
            Invoke-Sql $source @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$($migrations[$stage])") | Out-Null
            switch ($stage) {
                0 { Invoke-Sql $source @('-f','supabase/tests/verify_core_schema.sql') | Out-Null }
                1 {
                    Invoke-Sql $source @('-f','supabase/tests/verify_database_security.sql') | Out-Null
                    if ($RunNumber -eq 1) {
                        Invoke-Sql postgres @('-c',"ALTER DATABASE $source RENAME TO portfolio_04b4_test") | Out-Null
                        Invoke-Sql portfolio_04b4_test @('-f','supabase/tests/test_database_authorization.sql') | Out-Null
                        Invoke-Sql postgres @('-c',"ALTER DATABASE portfolio_04b4_test RENAME TO $source") | Out-Null
                    }
                }
                2 { Invoke-Sql $source @('-f','supabase/tests/verify_profile_publication.sql') | Out-Null }
                3 { Invoke-Sql $source @('-f','supabase/tests/verify_storage_foundation.sql') | Out-Null }
            }
            Write-Host "PASS run $RunNumber migration/verifier stage $($stage+1)"
        }

        Assert-Isolated $source $nonce $root
        if ($WithOwnerLocator) {
            $locatorDatabase = 'portfolio_locator_' + ([guid]$nonce).ToString('N')
            Invoke-Sql postgres @('-c',"ALTER DATABASE $source RENAME TO $locatorDatabase") | Out-Null
            Assert-Isolated $locatorDatabase $nonce $root
            Invoke-Sql $locatorDatabase @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$locatorMigration") | Out-Null
            Invoke-Sql $locatorDatabase @('-f','supabase/tests/verify_owner_identity_locator.sql','-f','supabase/tests/test_owner_identity_locator.sql') | Out-Host
            Invoke-Sql $locatorDatabase @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$cmsMigration") | Out-Null
            Invoke-Sql $locatorDatabase @('-f','supabase/tests/verify_cms_content_operations.sql') | Out-Host
            Invoke-Sql $locatorDatabase @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$authMigration") | Out-Null
            Invoke-Sql $locatorDatabase @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$profileAdminMigration") | Out-Null
            Invoke-Sql $locatorDatabase @('-f','supabase/tests/verify_auth_session_runtime.sql','-f','supabase/tests/test_auth_session_runtime.sql') | Out-Host
            Invoke-Sql $locatorDatabase @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$contentCreateMigration") | Out-Null
            Invoke-Sql $locatorDatabase @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$importMigration") | Out-Null
            Invoke-Sql $locatorDatabase @('-1','-c','SET ROLE portfolio_migrator','-f',"supabase/migrations/$mediaMigration") | Out-Null
            Invoke-Sql $locatorDatabase @('-f','supabase/tests/test_media_runtime.sql') | Out-Host
            Invoke-Sql postgres @('-c',"ALTER DATABASE $locatorDatabase RENAME TO $source") | Out-Null
            Assert-Isolated $source $nonce $root
        }
        if ($RunNumber -eq 1) {
            Invoke-Sql $source @('-f','supabase/tests/test_profile_publication.sql','-f','supabase/tests/test_storage_foundation.sql') | Out-Null
            if ($WithOwnerLocator) {
                Invoke-Sql $source @('-f','supabase/tests/test_cms_content_operations.sql') | Out-Host
                Assert-Isolated $source $nonce $root
                & node --experimental-strip-types 'supabase/tests/test_hosted_runtime_roles.mjs' $nonce
                if ($LASTEXITCODE -ne 0) { throw 'Hosted runtime role regression failed.' }
            }
            foreach ($suite in 'test_profile_concurrency.mjs','test_storage_concurrency.mjs') {
                Assert-Isolated $source $nonce $root
                & node "supabase/tests/$suite"
                if ($LASTEXITCODE -ne 0) { throw "Concurrency suite failed: $suite" }
                Invoke-Sql $source @('-c',"TRUNCATE cms.revision_media,cms.cv_activation,cms.cv_version,cms.media_asset,private.audit_event,private.content_operation,cms.publication_state,cms.revision,cms.entity,private.admin_session,private.admin_account,auth.users; INSERT INTO cms.cv_activation(locale) VALUES ('en'),('id'); UPDATE private.publication_control SET generation=0;") | Out-Null
            }
            Invoke-Sql $source @('-c','DROP OWNED BY portfolio_storage_fixture; DROP ROLE portfolio_storage_fixture') | Out-Null
        }

        Assert-Isolated $source $nonce $root
        Invoke-ExpectedSeedDenial ([guid]::NewGuid().ToString()) 'Disposable fixture guard failed'
        Invoke-Sql $source @('-v',"fixture_nonce=$nonce",'-f','supabase/tests/test_foundation_integration.sql') | Out-Null
        Invoke-ExpectedSeedDenial $nonce 'Disposable fixture guard failed or seed already applied'
        $summary.logical = Invoke-Sql $source @('-At','-c',@'
SELECT jsonb_build_object(
    'owner',(SELECT id FROM private.admin_account),
    'assets',(SELECT jsonb_agg(jsonb_build_array(id,state,permission_state) ORDER BY id) FROM cms.media_asset),
    'slots',(SELECT jsonb_agg(jsonb_build_array(locale,cv_version_id,lock_version) ORDER BY locale) FROM cms.cv_activation),
    'revisions',(SELECT jsonb_agg(jsonb_build_array(version,state,edit_version) ORDER BY version) FROM cms.revision),
    'proofs',(SELECT jsonb_agg(id ORDER BY id) FROM private.admin_session WHERE consumed_at IS NOT NULL),
    'operations',(SELECT jsonb_agg(operation_id ORDER BY operation_id) FROM private.content_operation),
    'audit',(SELECT count(*) FROM private.audit_event),
    'generation',(SELECT generation FROM private.publication_control)
)
'@)
        Invoke-Sql $source @('-f','supabase/tests/verify_storage_foundation.sql') | Out-Null
        if ($WithOwnerLocator) {
            Invoke-Sql $source @('-f','supabase/tests/verify_cms_content_operations.sql') | Out-Null
        }
        $summary.catalog = Get-SecurityCatalog $source
        Write-Host "PASS run $RunNumber wrong nonce, repeat seed denial, integrated profile/CV and final-state verifier"

        if ($RunNumber -eq 1) {
            $recovery = Invoke-IndependentRecovery $source $nonce $root $summary.catalog `
                (Get-SecurityDefinitions $source) -WithCms:$WithOwnerLocator
            $summary.backupBytes = $recovery.backupBytes
            $summary.restoreMs = $recovery.restoreMs

            $manifest = (Invoke-Sql $source @('-At','-c',@'
SELECT jsonb_agg(jsonb_build_object('SchemaVersion',1,'Asset',a.id,'Key',a.bucket_id||'/'||a.object_key,
    'File',a.id||'.bin','Bytes',a.byte_size,'SHA256',upper(encode(a.sha256,'hex')),
    'RevisionRefs',ARRAY(SELECT revision_id FROM cms.revision_media WHERE asset_id=a.id),
    'CvRefs',ARRAY(SELECT id FROM cms.cv_version WHERE asset_id=a.id)) ORDER BY a.id)
FROM cms.media_asset a WHERE right(a.id::text,3) IN ('104','111')
'@)) | ConvertFrom-Json
            if ($manifest.Count -ne 2 -or $manifest[0].RevisionRefs.Count -ne 1 -or $manifest[1].CvRefs.Count -ne 1) {
                throw 'Synthetic manifest references are missing.'
            }
            foreach($entry in $manifest) {
                [IO.File]::WriteAllBytes((Join-Path $root $entry.File),[Text.Encoding]::ASCII.GetBytes($entry.Asset))
            }
            Test-Manifest $manifest $root
            $entry = @{Key=$manifest[0].Key; File=$manifest[0].File; Bytes=$manifest[0].Bytes; SHA256=$manifest[0].SHA256}
            Assert-ManifestDenial @($entry,$entry) $root 'Duplicate'
            $missing=$entry.Clone(); $missing.File='missing.bin'
            Assert-ManifestDenial @($missing) $root 'Missing'
            $wrong=$entry.Clone(); $wrong.SHA256='0'*64
            Assert-ManifestDenial @($wrong) $root 'checksum'
            Write-Host 'PASS synthetic object manifest, missing file, duplicate key and checksum mismatch'
        }
        return [pscustomobject]$summary
    } finally {
        $env:PGPASSFILE = $previousPassfile
        Remove-DisposableCluster $root
    }
}

Push-Location -LiteralPath $repo
try {
    $first = Invoke-FoundationRun 1
    $second = Invoke-FoundationRun 2
    if ($first.logical -cne $second.logical) { throw 'Logical fixture output differs between fresh clusters.' }
    if ($first.catalog -cne $second.catalog) { throw 'Security catalog differs between fresh clusters.' }
    [pscustomobject]@{status='PASS'; freshSeedClusters=2; independentRecoveryClusters=1; reproducible=$true
        backupBytes=$first.backupBytes; restoreMilliseconds=$first.restoreMs
        logical=($first.logical | ConvertFrom-Json); catalog=($first.catalog | ConvertFrom-Json)
    } | ConvertTo-Json -Depth 12
} finally { Pop-Location }
