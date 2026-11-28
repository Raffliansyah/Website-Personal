BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

DO $verify$
DECLARE
    item text;
    relation oid;
    runtime text;
    allowed_columns text[];
    expected_policy text;
    cms_installed boolean := to_regprocedure('api.content_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamp with time zone,timestamp with time zone,uuid,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)') IS NOT NULL;
    import_ledger oid := to_regclass('private.portfolio_import');
    runtime_installed boolean := to_regprocedure('api.asset_upload_begin(uuid,bytea,text,text,text,bigint)') IS NOT NULL;
    roles text[] := ARRAY['projection_login','cms_operation_login','auth_session_login',
        'portfolio_cms_owner','portfolio_projection_owner','portfolio_auth_owner'];
BEGIN
    IF (SELECT count(*) FROM pg_roles WHERE rolname=ANY(roles) AND NOT
            (rolcanlogin OR rolinherit OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls))<>6
        OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname=ANY(roles))
        OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname IN ('private','cms','api') AND relkind='r' AND relrowsecurity AND relforcerowsecurity) <> (CASE WHEN import_ledger IS NULL THEN 13 ELSE 14 END)
        OR (import_ledger IS NOT NULL AND EXISTS (SELECT FROM unnest(roles) AS r(name)
            WHERE r.name <> 'portfolio_cms_owner' AND has_table_privilege(r.name, import_ledger, 'SELECT,INSERT,UPDATE,DELETE')))
        OR to_regclass('cms.revision_link') IS NOT NULL THEN
        RAISE EXCEPTION 'Unexpected core privileges or table scope';
    END IF;

    IF runtime_installed THEN
        FOREACH item IN ARRAY ARRAY['cms.media_asset','cms.revision_media','cms.cv_version','cms.cv_activation'] LOOP
            FOREACH runtime IN ARRAY ARRAY['projection_login','cms_operation_login','auth_session_login','anon','authenticated','service_role'] LOOP
                IF has_table_privilege(runtime,item,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                  OR has_any_column_privilege(runtime,item,'SELECT,INSERT,UPDATE,REFERENCES') THEN
                    RAISE EXCEPTION 'Raw runtime asset access: % on %',runtime,item;
                END IF;
            END LOOP;
        END LOOP;
        IF has_function_privilege('projection_login','api.asset_admin_file(uuid,bytea,uuid)','EXECUTE')
           OR has_function_privilege('anon','api.public_asset_index(text)','EXECUTE')
           OR NOT has_function_privilege('cms_operation_login','api.asset_admin_file(uuid,bytea,uuid)','EXECUTE')
           OR NOT has_function_privilege('projection_login','api.public_asset_index(text)','EXECUTE') THEN
            RAISE EXCEPTION 'Unexpected media function privileges';
        END IF;
        RAISE NOTICE 'PASS media runtime role and raw storage boundaries';
        RETURN;
    END IF;

    FOREACH item IN ARRAY ARRAY['cms.media_asset','cms.revision_media','cms.cv_version','cms.cv_activation'] LOOP
        relation := to_regclass(item);
        expected_policy := CASE item
            WHEN 'cms.media_asset' THEN 'cms_media_read'
            WHEN 'cms.cv_version' THEN 'cms_cv_version_read'
            WHEN 'cms.cv_activation' THEN 'cms_cv_activation_read'
            ELSE NULL END;
        IF relation IS NULL
            OR (NOT cms_installed AND EXISTS (SELECT FROM pg_policy WHERE polrelid=relation))
            OR (cms_installed AND (
                (expected_policy IS NULL AND EXISTS (SELECT FROM pg_policy WHERE polrelid=relation))
                OR (expected_policy IS NOT NULL AND (
                    (SELECT count(*) FROM pg_policy WHERE polrelid=relation)<>1
                    OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=relation AND polname=expected_policy
                        AND polcmd='r' AND pg_get_expr(polqual,polrelid)='true'
                        AND to_regrole('portfolio_cms_owner')::oid=ANY(polroles))))))
            OR EXISTS (SELECT FROM pg_class c, LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
                        WHERE c.oid=relation AND a.grantee<>c.relowner)
            OR NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                           WHERE c.oid=relation AND c.relowner=n.nspowner) THEN
            RAISE EXCEPTION 'Unexpected storage table policy, owner, or ACL: %',item;
        END IF;
        FOREACH runtime IN ARRAY roles || ARRAY['anon','authenticated','service_role'] LOOP
            IF has_table_privilege(runtime,relation,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
                RAISE EXCEPTION 'Unexpected storage table access: % on %',runtime,item;
            END IF;
            IF cms_installed AND runtime='portfolio_cms_owner' AND item IN
                ('cms.media_asset','cms.cv_version','cms.cv_activation') THEN
                allowed_columns := CASE item
                    WHEN 'cms.media_asset' THEN ARRAY['id','kind','state','permission_state','publication_eligible','mime_type','byte_size','created_at']
                    WHEN 'cms.cv_version' THEN ARRAY['id','asset_id','locale_scope','version_label','created_at','archived_at']
                    ELSE ARRAY['locale','cv_version_id','lock_version','activated_at','withdrawn_at'] END;
                IF has_any_column_privilege(runtime,relation,'INSERT,UPDATE,REFERENCES')
                    OR EXISTS (SELECT FROM information_schema.columns c
                        WHERE c.table_schema=split_part(item,'.',1) AND c.table_name=split_part(item,'.',2)
                            AND has_column_privilege(runtime,relation,c.column_name,'SELECT')
                                IS DISTINCT FROM (c.column_name=ANY(allowed_columns))) THEN
                    RAISE EXCEPTION 'Unexpected CMS storage column access: % on %',runtime,item;
                END IF;
            ELSIF has_any_column_privilege(runtime,relation,'SELECT,INSERT,UPDATE,REFERENCES') THEN
                RAISE EXCEPTION 'Unexpected storage column access: % on %',runtime,item;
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
