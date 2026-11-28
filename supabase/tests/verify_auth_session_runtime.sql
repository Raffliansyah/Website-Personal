DO $verify$
DECLARE
    expected_functions text[] := ARRAY[
        'auth_rate_limit', 'auth_flow_create', 'auth_flow_claim', 'auth_flow_update', 'auth_flow_release',
        'auth_session_issue', 'auth_session_read', 'auth_session_refresh_claim',
        'auth_session_refresh_complete', 'auth_session_revoke',
        'auth_step_up_create', 'auth_step_up_verify'
    ];
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'auth_session_login' AND NOT rolcanlogin AND NOT rolinherit
            AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
            AND NOT rolreplication AND NOT rolbypassrls
    ) THEN
        RAISE EXCEPTION 'Auth runtime capability role is not least privilege';
    END IF;

    IF NOT (SELECT relrowsecurity AND relforcerowsecurity
        FROM pg_class WHERE oid = 'private.admin_session'::regclass)
        OR NOT (SELECT relrowsecurity AND relforcerowsecurity
            FROM pg_class WHERE oid = 'private.rate_limit_bucket'::regclass) THEN
        RAISE EXCEPTION 'Auth private tables must retain FORCE RLS';
    END IF;

    IF has_table_privilege('auth_session_login', 'private.admin_session', 'SELECT')
        OR has_table_privilege('auth_session_login', 'private.admin_session', 'INSERT')
        OR has_table_privilege('auth_session_login', 'private.rate_limit_bucket', 'SELECT')
        OR has_table_privilege('auth_session_login', 'private.rate_limit_bucket', 'DELETE') THEN
        RAISE EXCEPTION 'Runtime Auth role received raw private-table access';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(expected_functions) AS expected(name)
        WHERE NOT EXISTS (
            SELECT 1 FROM pg_proc AS proc JOIN pg_namespace AS namespace ON namespace.oid = proc.pronamespace
            WHERE namespace.nspname = 'api' AND proc.proname = expected.name
                AND proc.prosecdef AND proc.proconfig @> ARRAY['search_path=pg_catalog, pg_temp']
                AND has_function_privilege('auth_session_login', proc.oid, 'EXECUTE')
                AND NOT EXISTS (
                    SELECT 1
                    FROM aclexplode(COALESCE(proc.proacl, acldefault('f', proc.proowner))) AS acl
                    WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
                )
                AND NOT has_function_privilege('anon', proc.oid, 'EXECUTE')
                AND NOT has_function_privilege('authenticated', proc.oid, 'EXECUTE')
                AND NOT has_function_privilege('service_role', proc.oid, 'EXECUTE')
                AND NOT has_function_privilege('cms_operation_login', proc.oid, 'EXECUTE')
                AND NOT has_function_privilege('projection_login', proc.oid, 'EXECUTE')
        )
    ) THEN
        RAISE EXCEPTION 'Auth function ownership, search path, or EXECUTE boundary is incorrect';
    END IF;

    RAISE NOTICE 'PASS Auth functions are SECURITY DEFINER with fixed search path and exact runtime grants';
END
$verify$;
