BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

DO $verify$
DECLARE
    item text;
    relation oid;
    runtime text;
    roles text[] := ARRAY['projection_login','cms_operation_login','auth_session_login',
        'portfolio_cms_owner','portfolio_projection_owner','portfolio_auth_owner'];
BEGIN
    IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(roles) AND NOT
            (rolcanlogin OR rolinherit OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls))<>6
        OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname=ANY(roles))
        OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname IN ('private','cms','api') AND relkind='r' AND relrowsecurity AND relforcerowsecurity)<>13
        OR to_regclass('cms.revision_link') IS NOT NULL THEN
        RAISE EXCEPTION 'Unexpected core privileges or table scope';
    END IF;

    FOREACH item IN ARRAY ARRAY['cms.media_asset','cms.revision_media','cms.cv_version','cms.cv_activation'] LOOP
        relation := to_regclass(item);
        IF relation IS NULL OR EXISTS (SELECT FROM pg_policy WHERE polrelid=relation)
            OR EXISTS (SELECT FROM pg_class c, LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
                        WHERE c.oid=relation AND a.grantee<>c.relowner)
            OR NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                           WHERE c.oid=relation AND c.relowner=n.nspowner) THEN
            RAISE EXCEPTION 'Unexpected storage table policy, owner, or ACL: %',item;
        END IF;
        FOREACH runtime IN ARRAY roles || ARRAY['anon','authenticated','service_role'] LOOP
            IF has_table_privilege(runtime,relation,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                OR has_any_column_privilege(runtime,relation,'SELECT,INSERT,UPDATE,REFERENCES') THEN
                RAISE EXCEPTION 'Unexpected storage table access: % on %',runtime,item;
            END IF;
        END LOOP;
    END LOOP;

    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='cms' AND p.proname IN ('storage_bilingual_text','guard_media_asset','guard_revision_media',
            'guard_cv_version','guard_cv_slot','check_shared_cv_activation','eligible_cv_asset')
            AND NOT p.prosecdef AND p.proowner=n.nspowner
            AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
            AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
                WHERE a.grantee<>p.proowner))<>7
        OR (SELECT count(*) FROM pg_trigger WHERE tgname IN ('guard_media_asset','guard_revision_media',
            'guard_cv_version','guard_cv_slot','check_shared_cv_activation') AND tgenabled='O' AND NOT tgisinternal)<>5 THEN
        RAISE EXCEPTION 'Unexpected storage routine privileges or triggers';
    END IF;
    RAISE NOTICE 'PASS 35-36 all six roles NOLOGIN, all 13 tables FORCE RLS, Storage routines closed';
END
$verify$;

ROLLBACK;
