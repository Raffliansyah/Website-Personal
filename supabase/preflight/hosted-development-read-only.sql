\set ON_ERROR_STOP on
\pset pager off

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '10s';

SELECT
  current_user = 'portfolio_preflight_reader'
  AND COALESCE((
    SELECT rolcanlogin
       AND NOT rolsuper
       AND NOT rolcreatedb
       AND NOT rolcreaterole
       AND NOT rolreplication
       AND NOT rolbypassrls
       AND NOT rolinherit
       AND rolconnlimit = 2
       AND rolvaliduntil > clock_timestamp()
       AND rolvaliduntil <= clock_timestamp() + interval '24 hours'
       AND rolconfig IS NULL
    FROM pg_roles
    WHERE rolname = current_user
  ), false)
  AND NOT EXISTS (
    SELECT 1
    FROM pg_auth_members
    WHERE member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
  )
  AND NOT has_database_privilege(current_user, current_database(), 'CREATE')
  AND NOT EXISTS (
    SELECT 1
    FROM pg_namespace
    WHERE nspname !~ '^pg_'
      AND nspname <> 'information_schema'
      AND has_schema_privilege(current_user, oid, 'CREATE')
  )
  AND NOT EXISTS (
    SELECT 1
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname !~ '^pg_'
      AND namespace.nspname <> 'information_schema'
      AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (
        has_table_privilege(current_user, relation.oid, 'INSERT')
        OR has_table_privilege(current_user, relation.oid, 'UPDATE')
        OR has_table_privilege(current_user, relation.oid, 'DELETE')
        OR has_table_privilege(current_user, relation.oid, 'TRUNCATE')
        OR has_table_privilege(current_user, relation.oid, 'TRIGGER')
        OR has_any_column_privilege(current_user, relation.oid, 'INSERT')
        OR has_any_column_privilege(current_user, relation.oid, 'UPDATE')
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE relation.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (
        namespace.nspname IN ('auth', 'private', 'cms')
        OR (namespace.nspname = 'storage' AND relation.relname = 'objects')
      )
      AND (
        has_table_privilege(current_user, relation.oid, 'SELECT')
        OR has_any_column_privilege(current_user, relation.oid, 'SELECT')
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM pg_class AS seq
    JOIN pg_namespace AS namespace ON namespace.oid = seq.relnamespace
    WHERE seq.relkind = 'S'
      AND namespace.nspname !~ '^pg_'
      AND namespace.nspname <> 'information_schema'
      AND (
        has_sequence_privilege(current_user, seq.oid, 'USAGE')
        OR has_sequence_privilege(current_user, seq.oid, 'UPDATE')
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM pg_proc AS proc
    JOIN pg_namespace AS namespace
        ON namespace.oid = proc.pronamespace
    WHERE namespace.nspname !~ '^pg_'
      AND namespace.nspname <> 'information_schema'
      AND proc.prosecdef
      AND has_function_privilege(
          current_user, proc.oid, 'EXECUTE'
      )
      AND NOT (
          namespace.nspname = 'public'
          AND proc.proname = 'rls_auto_enable'
          AND proc.pronargs = 0
          AND proc.prorettype = 'pg_catalog.event_trigger'::regtype
          AND pg_get_userbyid(proc.proowner) = 'postgres'
          AND proc.proconfig = ARRAY['search_path=pg_catalog']
          AND EXISTS (
              SELECT 1
              FROM pg_event_trigger AS evt
              WHERE evt.evtfoid = proc.oid
                AND evt.evtname = 'ensure_rls'
                AND evt.evtevent = 'ddl_command_end'
                AND evt.evtenabled = 'O'
          )
      )
  ) AS preflight_identity_is_read_only \gset
\if :preflight_identity_is_read_only
\else
\echo 'STOP: connected role is not the least-privilege read-only preflight identity'
SELECT 1 / 0;
\endif

SELECT
  current_database() AS database_name,
  session_user AS login_identity,
  current_user AS connected_role,
  (SELECT rolvaliduntil FROM pg_roles WHERE rolname = current_user) AS role_expires_at,
  (SELECT rolconnlimit FROM pg_roles WHERE rolname = current_user) AS role_connection_limit,
  inet_server_addr() AS server_address,
  inet_server_port() AS server_port,
  current_setting('server_version') AS server_version,
  ssl,
  version AS tls_version,
  cipher AS tls_cipher
FROM pg_stat_ssl
WHERE pid = pg_backend_pid();

SELECT
  nspname AS schema_name,
  pg_get_userbyid(nspowner) AS schema_owner
FROM pg_namespace
WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
ORDER BY nspname;

SELECT
  rolname,
  rolsuper,
  rolcreaterole,
  rolcreatedb,
  rolcanlogin,
  rolinherit,
  rolbypassrls,
  rolreplication,
  rolconnlimit,
  rolvaliduntil,
  rolconfig
FROM pg_roles
WHERE rolname !~ '^pg_'
ORDER BY rolname;

SELECT
  parent.rolname AS granted_role,
  member.rolname AS member_role,
  grantor.rolname AS grantor_role,
  membership.admin_option
FROM pg_auth_members AS membership
JOIN pg_roles AS parent ON parent.oid = membership.roleid
JOIN pg_roles AS member ON member.oid = membership.member
JOIN pg_roles AS grantor ON grantor.oid = membership.grantor
WHERE parent.rolname IN ('auth_session_login', 'cms_operation_login', 'projection_login')
   OR member.rolname LIKE 'portfolio\_%\_runtime' ESCAPE '\'
ORDER BY parent.rolname, member.rolname;

SELECT
  namespace.nspname AS schema_name,
  relation.relname AS relation_name,
  relation.relkind,
  pg_get_userbyid(relation.relowner) AS relation_owner,
  relation.relrowsecurity AS row_level_security,
  relation.relforcerowsecurity AS force_row_level_security
FROM pg_class AS relation
JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
WHERE namespace.nspname IN ('api', 'auth', 'private', 'public', 'storage')
  AND relation.relkind IN ('r', 'p', 'v', 'm')
ORDER BY namespace.nspname, relation.relname;

SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname IN ('api', 'auth', 'private', 'public', 'storage')
ORDER BY schemaname, tablename, policyname;

SELECT
  namespace.nspname AS schema_name,
  proc.proname AS function_name,
  pg_get_function_identity_arguments(proc.oid) AS identity_arguments,
  pg_get_userbyid(proc.proowner) AS function_owner,
  proc.prosecdef AS security_definer,
  proc.proconfig AS function_settings,
  COALESCE(
    string_agg(
      COALESCE(grantee.rolname, 'PUBLIC') || ':' || privilege.privilege_type,
      ', ' ORDER BY COALESCE(grantee.rolname, 'PUBLIC'), privilege.privilege_type
    ) FILTER (WHERE privilege.privilege_type = 'EXECUTE'),
    ''
  ) AS execute_grants
FROM pg_proc AS proc
JOIN pg_namespace AS namespace ON namespace.oid = proc.pronamespace
LEFT JOIN LATERAL aclexplode(
  COALESCE(proc.proacl, acldefault('f', proc.proowner))
) AS privilege ON true
LEFT JOIN pg_roles AS grantee ON grantee.oid = privilege.grantee
WHERE namespace.nspname IN ('api', 'private', 'auth', 'cms', 'storage')
GROUP BY namespace.nspname, proc.oid
ORDER BY namespace.nspname, proc.proname, identity_arguments;

SELECT
  namespace.nspname AS schema_name,
  COALESCE(grantee.rolname, 'PUBLIC') AS grantee,
  privilege.privilege_type,
  privilege.is_grantable
FROM pg_namespace AS namespace
CROSS JOIN LATERAL aclexplode(
  COALESCE(namespace.nspacl, acldefault('n', namespace.nspowner))
) AS privilege
LEFT JOIN pg_roles AS grantee ON grantee.oid = privilege.grantee
WHERE namespace.nspname IN ('api', 'auth', 'private', 'public', 'storage')
ORDER BY namespace.nspname, grantee, privilege.privilege_type;

SELECT
  namespace.nspname AS schema_name,
  relation.relname AS relation_name,
  CASE relation.relkind
    WHEN 'S' THEN 'sequence'
    WHEN 'v' THEN 'view'
    WHEN 'm' THEN 'materialized_view'
    WHEN 'f' THEN 'foreign_table'
    ELSE 'table'
  END AS relation_type,
  COALESCE(grantee.rolname, 'PUBLIC') AS grantee,
  acl.privilege_type,
  acl.is_grantable
FROM pg_class AS relation
JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
CROSS JOIN LATERAL aclexplode(
  COALESCE(
    relation.relacl,
    CASE
      WHEN relation.relkind = 'S' THEN acldefault('S', relation.relowner)
      ELSE acldefault('r', relation.relowner)
    END
  )
) AS acl
LEFT JOIN pg_roles AS grantee ON grantee.oid = acl.grantee
WHERE namespace.nspname IN ('api', 'auth', 'private', 'public', 'storage', 'supabase_migrations')
  AND relation.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
ORDER BY namespace.nspname, relation.relname, grantee, acl.privilege_type;

SELECT
  namespace.nspname AS schema_name,
  relation.relname AS relation_name,
  attribute.attname AS column_name,
  COALESCE(grantee.rolname, 'PUBLIC') AS grantee,
  acl.privilege_type,
  acl.is_grantable
FROM pg_attribute AS attribute
JOIN pg_class AS relation ON relation.oid = attribute.attrelid
JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
CROSS JOIN LATERAL aclexplode(attribute.attacl) AS acl
LEFT JOIN pg_roles AS grantee ON grantee.oid = acl.grantee
WHERE namespace.nspname IN ('api', 'auth', 'private', 'cms', 'public', 'storage')
  AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND attribute.attnum > 0
  AND NOT attribute.attisdropped
  AND attribute.attacl IS NOT NULL
ORDER BY namespace.nspname, relation.relname, attribute.attnum, grantee, acl.privilege_type;

SELECT
  namespace.nspname AS schema_name,
  pg_get_userbyid(default_acl.defaclrole) AS object_owner,
  default_acl.defaclobjtype AS object_type,
  default_acl.defaclacl AS default_acl
FROM pg_default_acl AS default_acl
LEFT JOIN pg_namespace AS namespace ON namespace.oid = default_acl.defaclnamespace
ORDER BY namespace.nspname, object_owner, object_type;

SELECT
  grantee,
  table_schema,
  table_name,
  privilege_type,
  is_grantable
FROM information_schema.role_table_grants
WHERE table_schema IN ('api', 'auth', 'private', 'public', 'storage')
ORDER BY table_schema, table_name, grantee, privilege_type;

SELECT
  namespace.nspname AS table_schema,
  relation.relname AS table_name,
  attribute.attname AS column_name,
  format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
  NOT attribute.attnotnull AS is_nullable
FROM pg_namespace AS namespace
JOIN pg_class AS relation ON relation.relnamespace = namespace.oid
JOIN pg_attribute AS attribute ON attribute.attrelid = relation.oid
WHERE namespace.nspname = 'auth'
  AND relation.relname IN ('users', 'sessions', 'mfa_factors', 'refresh_tokens')
  AND relation.relkind IN ('r', 'p', 'v', 'm')
  AND attribute.attnum > 0
  AND NOT attribute.attisdropped
ORDER BY relation.relname, attribute.attnum;

SELECT to_regclass('storage.buckets') IS NOT NULL AS storage_buckets_exist \gset
\if :storage_buckets_exist
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
ORDER BY id;
\else
\echo 'storage.buckets is absent or not visible to this read-only identity'
\endif

SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS migration_ledger_exists \gset
\if :migration_ledger_exists
SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version;
\else
\echo 'supabase_migrations.schema_migrations is absent or not visible to this read-only identity'
\endif

COMMIT;
