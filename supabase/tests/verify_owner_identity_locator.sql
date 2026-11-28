BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
DO $verify$
DECLARE
    fn oid := 'api.lookup_owner_identity(text)'::regprocedure;
    rel oid := 'private.admin_account'::regclass;
    role_name text;
    roles text[] := ARRAY['auth_session_login','cms_operation_login','projection_login',
        'portfolio_auth_owner','portfolio_cms_owner','portfolio_projection_owner'];
BEGIN
    IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=fn AND prosecdef AND provolatile='s'
        AND proowner='portfolio_auth_owner'::regrole AND proconfig=ARRAY['search_path=pg_catalog, pg_temp']
        AND proargnames=ARRAY['normalized_username','owner_id','auth_user_id','owner_epoch','locator_envelope','locator_key_id']
        AND pg_get_function_result(oid)='TABLE(owner_id uuid, auth_user_id uuid, owner_epoch bigint, locator_envelope bytea, locator_key_id text)')
        OR EXISTS (SELECT FROM pg_proc p, LATERAL aclexplode(p.proacl) a WHERE oid=fn AND
            (a.grantee NOT IN ('auth_session_login'::regrole,'portfolio_auth_owner'::regrole) OR
             (a.grantee='auth_session_login'::regrole AND a.is_grantable)))
        OR NOT has_function_privilege('auth_session_login',fn,'EXECUTE') THEN
        RAISE EXCEPTION 'Unexpected lookup metadata or ACL';
    END IF;
    IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(roles) AND NOT
        (rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))<>6
        OR EXISTS (SELECT FROM pg_auth_members WHERE member='auth_session_login'::regrole)
        OR NOT EXISTS (SELECT FROM pg_class WHERE oid=rel AND relrowsecurity AND relforcerowsecurity)
        OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=rel AND polname='auth_owner_locator_read'
            AND polcmd='r' AND polroles=ARRAY['portfolio_auth_owner'::regrole::oid]
            AND pg_get_expr(polqual,polrelid)='enabled' AND polwithcheck IS NULL)
        OR (SELECT count(*) FROM pg_policy WHERE polrelid=rel AND 'portfolio_auth_owner'::regrole::oid=ANY(polroles))<>1
        OR NOT has_schema_privilege('auth_session_login','api','USAGE')
        OR has_schema_privilege('auth_session_login','private','USAGE')
        OR has_schema_privilege('portfolio_auth_owner','api','CREATE')
        OR has_schema_privilege('portfolio_auth_owner','private','CREATE')
        OR has_table_privilege('portfolio_auth_owner',rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege('portfolio_auth_owner',rel,'UPDATE,INSERT,REFERENCES')
        OR (SELECT array_agg(attname::text ORDER BY attnum) FROM pg_attribute
            WHERE attrelid=rel AND attnum>0 AND NOT attisdropped AND has_column_privilege('portfolio_auth_owner',rel,attnum,'SELECT'))
            IS DISTINCT FROM ARRAY['id','auth_user_id','username_norm','enabled','session_epoch','locator_envelope','locator_key_id'] THEN
        RAISE EXCEPTION 'Unexpected Auth role, RLS, schema, or column privileges';
    END IF;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','cms_operation_login','projection_login',
        'portfolio_cms_owner','portfolio_projection_owner'] LOOP
        IF has_function_privilege(role_name,fn,'EXECUTE') THEN RAISE EXCEPTION 'Lookup executable by %',role_name; END IF;
    END LOOP;
    IF has_table_privilege('auth_session_login',rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege('auth_session_login',rel,'SELECT,INSERT,UPDATE,REFERENCES')
        OR (SELECT string_agg(attname||':'||atttypid::regtype::text,',' ORDER BY attnum)
            FROM pg_attribute WHERE attrelid=rel AND attname LIKE 'locator_%' AND NOT attnotnull AND NOT attisdropped)
            IS DISTINCT FROM 'locator_envelope:bytea,locator_key_id:text'
        OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid=rel AND conname='admin_account_locator_shape'
            AND contype='c' AND convalidated)
        OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid=rel AND contype='f'
            AND confrelid='auth.users'::regclass AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (auth_user_id)%')
        OR (SELECT count(*) FROM pg_constraint WHERE conrelid=rel AND contype='u'
            AND pg_get_constraintdef(oid) IN ('UNIQUE (singleton)','UNIQUE (username_norm)'))<>2 THEN
        RAISE EXCEPTION 'Unexpected owner schema or caller privileges';
    END IF;
    RAISE NOTICE 'PASS locator schema, function ACL, NOLOGIN roles, column grants and FORCE RLS';
END
$verify$;
ROLLBACK;
