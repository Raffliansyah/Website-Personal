BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

DO $verify$
DECLARE
    expected record;
    f record;
    actor text;
    relation record;
    app_roles text[] := ARRAY['projection_login','cms_operation_login','auth_session_login',
        'portfolio_projection_owner','portfolio_cms_owner','portfolio_auth_owner'];
    callers text[] := ARRAY['anon','authenticated','service_role','projection_login',
        'cms_operation_login','auth_session_login'];
BEGIN
    IF (SELECT count(*) FROM pg_roles WHERE rolname = ANY(app_roles)
        AND NOT (rolcanlogin OR rolinherit OR rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication)) <> 6
        OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname=ANY(app_roles))
        OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
            WHERE r.rolname=ANY(app_roles) AND (m.set_option OR m.inherit_option OR
                m.member <> (SELECT nspowner FROM pg_namespace WHERE nspname='cms'))) THEN
        RAISE EXCEPTION 'Unexpected runtime role attributes or membership';
    END IF;

    FOR expected IN SELECT * FROM (VALUES
        ('api.profile_fingerprint(text,uuid,uuid,bigint,bigint,integer,jsonb)',false,'portfolio_cms_owner','cms_operation_login'),
        ('private.profile_payload_valid(jsonb,boolean)',false,'portfolio_cms_owner',NULL),
        ('private.profile_actor(uuid,bytea)',false,'portfolio_cms_owner',NULL),
        ('private.guard_profile_revision()',true,'portfolio_cms_owner',NULL),
        ('private.check_profile_state()',true,'portfolio_cms_owner',NULL),
        ('api.profile_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,uuid,uuid,bigint,bigint,integer,jsonb)',true,'portfolio_cms_owner','cms_operation_login'),
        ('api.profile_admin_read(uuid,bytea,uuid,boolean)',true,'portfolio_cms_owner','cms_operation_login'),
        ('api.published_profile(text)',true,'portfolio_projection_owner','projection_login')
    ) AS e(signature,definer,owner_name,caller) LOOP
        SELECT p.oid, p.prosecdef, p.proconfig, p.proacl, p.proowner, r.rolname INTO STRICT f
        FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid=to_regprocedure(expected.signature);
        IF f.rolname <> expected.owner_name OR f.prosecdef <> expected.definer
            OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
            OR EXISTS (SELECT FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
                       WHERE a.grantee<>f.proowner AND (a.grantee IS DISTINCT FROM to_regrole(expected.caller)::oid OR a.is_grantable)) THEN
            RAISE EXCEPTION 'Unexpected routine configuration: %', expected.signature;
        END IF;
        FOREACH actor IN ARRAY callers LOOP
            IF has_function_privilege(actor,f.oid,'EXECUTE') <> coalesce(actor=expected.caller,false) THEN
                RAISE EXCEPTION 'Unexpected routine access: % on %', actor, expected.signature;
            END IF;
        END LOOP;
    END LOOP;

    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname IN ('api','cms','private')) <> 8 THEN RAISE EXCEPTION 'Unexpected routine count'; END IF;
    FOR relation IN SELECT c.oid,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('api','cms','private') AND c.relkind='r'
    LOOP
        IF NOT (relation.relrowsecurity AND relation.relforcerowsecurity) THEN
            RAISE EXCEPTION 'RLS changed: %', relation.oid::regclass;
        END IF;
        FOREACH actor IN ARRAY callers LOOP
            IF has_table_privilege(actor,relation.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                OR has_any_column_privilege(actor,relation.oid,'SELECT,INSERT,UPDATE,REFERENCES') THEN
                RAISE EXCEPTION 'Direct ACL present for % on %', actor, relation.oid::regclass;
            END IF;
        END LOOP;
    END LOOP;
    IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname IN ('api','cms','private') AND c.relkind='r') <> 9
        OR (SELECT count(*) FROM pg_trigger WHERE tgname IN ('profile_revision_guard','profile_entity_state',
            'profile_revision_state','profile_publication_state') AND tgenabled='O' AND NOT tgisinternal) <> 4
        OR (SELECT count(*) FROM pg_constraint WHERE conname IN ('admin_session_step_up_shape',
            'receipt_profile_proof_binding') AND convalidated) <> 2
        OR has_column_privilege('portfolio_cms_owner','private.admin_session','encrypted_tokens','SELECT')
        OR has_column_privilege('portfolio_cms_owner','private.admin_session','proof_verified_at','UPDATE')
        OR has_table_privilege('portfolio_cms_owner','private.audit_event','UPDATE,DELETE,TRUNCATE')
        OR (SELECT count(*) FROM pg_policies WHERE schemaname IN ('api','cms','private')) <> 22
        OR EXISTS (SELECT FROM pg_policies WHERE schemaname IN ('api','cms','private')
            AND (roles NOT IN (ARRAY['portfolio_cms_owner'::name], ARRAY['portfolio_projection_owner'::name])
                OR cmd NOT IN ('SELECT','INSERT','UPDATE')
                OR (cmd IN ('SELECT','UPDATE') AND qual IS NULL)
                OR (cmd IN ('INSERT','UPDATE') AND with_check IS NULL)))
        THEN RAISE EXCEPTION 'Unexpected publication security boundary'; END IF;

    RAISE NOTICE 'PASS stage-specific publication security catalog';
END
$verify$;

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check FROM pg_policies
WHERE schemaname IN ('api','cms','private') ORDER BY schemaname,tablename,policyname;
ROLLBACK;
