BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

DO $verify$
DECLARE
    item text;
    routine oid;
BEGIN
    IF to_regprocedure('api.content_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamp with time zone,timestamp with time zone,uuid,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)') IS NULL
        OR to_regprocedure('api.content_admin_read(uuid,bytea,uuid,boolean)') IS NULL
        OR to_regprocedure('api.content_admin_list(uuid,bytea,text,text,integer,integer)') IS NULL
        OR to_regprocedure('api.cms_admin_dashboard(uuid,bytea)') IS NULL
        OR to_regprocedure('api.published_content(text)') IS NULL THEN
        RAISE EXCEPTION 'CMS routine inventory is incomplete';
    END IF;
    IF (SELECT count(*) FROM pg_trigger WHERE tgname IN
        ('profile_revision_guard','content_entity_state','content_revision_state','content_publication_state')
        AND tgenabled='O' AND NOT tgisinternal)<>4 THEN
        RAISE EXCEPTION 'CMS revision or state guards are missing';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_policy WHERE polname='cms_content_entity_read' AND polrelid='cms.entity'::regclass)
        OR NOT EXISTS (SELECT FROM pg_policy WHERE polname='projection_content_entity' AND polrelid='cms.entity'::regclass)
        OR NOT EXISTS (SELECT FROM pg_policy WHERE polname='cms_audit_read' AND polrelid='private.audit_event'::regclass) THEN
        RAISE EXCEPTION 'CMS RLS policies are incomplete';
    END IF;
    FOREACH item IN ARRAY ARRAY[
        'api.content_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamp with time zone,timestamp with time zone,uuid,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)',
        'api.content_admin_read(uuid,bytea,uuid,boolean)',
        'api.content_admin_list(uuid,bytea,text,text,integer,integer)',
        'api.cms_admin_dashboard(uuid,bytea)'
    ] LOOP
        routine:=to_regprocedure(item);
        IF NOT (SELECT prosecdef AND pg_get_userbyid(proowner)='portfolio_cms_owner'
            AND proconfig=ARRAY['search_path=pg_catalog, pg_temp']
            FROM pg_proc WHERE oid=routine)
            OR has_function_privilege('anon',routine,'EXECUTE')
            OR has_function_privilege('authenticated',routine,'EXECUTE')
            OR has_function_privilege('service_role',routine,'EXECUTE')
            OR NOT has_function_privilege('cms_operation_login',routine,'EXECUTE') THEN
            RAISE EXCEPTION 'CMS function ACL or owner mismatch: %, definer %, owner %, config %, anon %, authenticated %, service_role %, cms_login %',
                item,
                (SELECT prosecdef FROM pg_proc WHERE oid=routine),
                (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid=routine),
                (SELECT proconfig FROM pg_proc WHERE oid=routine),
                has_function_privilege('anon',routine,'EXECUTE'),
                has_function_privilege('authenticated',routine,'EXECUTE'),
                has_function_privilege('service_role',routine,'EXECUTE'),
                has_function_privilege('cms_operation_login',routine,'EXECUTE');
        END IF;
    END LOOP;
    routine:=to_regprocedure('api.published_content(text)');
    IF NOT (SELECT prosecdef AND pg_get_userbyid(proowner)='portfolio_projection_owner'
        AND proconfig=ARRAY['search_path=pg_catalog, pg_temp'] FROM pg_proc WHERE oid=routine)
        OR has_function_privilege('anon',routine,'EXECUTE')
        OR has_function_privilege('authenticated',routine,'EXECUTE')
        OR has_function_privilege('service_role',routine,'EXECUTE')
        OR NOT has_function_privilege('projection_login',routine,'EXECUTE')
        OR has_function_privilege('cms_operation_login',routine,'EXECUTE') THEN
        RAISE EXCEPTION 'Published content projection ACL or owner mismatch';
    END IF;
    IF has_schema_privilege('anon','api','USAGE')
        OR has_schema_privilege('authenticated','api','USAGE')
        OR has_schema_privilege('service_role','api','USAGE') THEN
        RAISE EXCEPTION 'Browser or service role can access the reserved API schema';
    END IF;
    IF NOT has_schema_privilege('portfolio_projection_owner','private','USAGE')
        OR NOT has_column_privilege('portfolio_projection_owner','private.publication_control','generation','SELECT') THEN
        RAISE EXCEPTION 'Publication generation projection grants are missing';
    END IF;
    SET LOCAL SESSION AUTHORIZATION portfolio_projection_owner;
    PERFORM generation FROM private.publication_control;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS scoped CMS functions, forced private API boundary, and content RLS';
END
$verify$;

ROLLBACK;
