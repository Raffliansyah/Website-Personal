-- Run with ON_ERROR_STOP. Visibility of row data requires a trusted test observer.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

DO $verify$
DECLARE
    app_roles text[] := ARRAY['projection_login', 'cms_operation_login', 'auth_session_login',
        'portfolio_projection_owner', 'portfolio_cms_owner', 'portfolio_auth_owner'];
    denied text[];
    ddl_owner oid;
    subject text;
    object_schema text;
    relation record;
BEGIN
    denied := app_roles || ARRAY['anon', 'authenticated', 'service_role'];
    SELECT nspowner INTO STRICT ddl_owner FROM pg_namespace WHERE nspname = 'cms';

    FOREACH subject IN ARRAY app_roles LOOP
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = subject AND NOT
            (rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
            OR EXISTS (SELECT FROM pg_auth_members m WHERE m.member = to_regrole(subject))
            OR EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid = to_regrole(subject)
                AND (m.member <> ddl_owner OR m.inherit_option OR m.set_option)) THEN
            RAISE EXCEPTION 'Unexpected role attributes or membership: %', subject;
        END IF;
    END LOOP;

    FOREACH subject IN ARRAY app_roles[4:6] LOOP
        IF NOT EXISTS (SELECT FROM pg_default_acl d WHERE d.defaclrole = to_regrole(subject)
                       AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f')
            OR EXISTS (
                SELECT FROM pg_default_acl d, LATERAL aclexplode(d.defaclacl) a
                WHERE d.defaclrole = to_regrole(subject) AND d.defaclobjtype = 'f'
                    AND a.grantee <> d.defaclrole
            ) THEN
            RAISE EXCEPTION 'Unexpected function default privileges for %', subject;
        END IF;
    END LOOP;

    FOREACH object_schema IN ARRAY ARRAY['private', 'cms', 'api'] LOOP
        IF NOT EXISTS (SELECT FROM pg_namespace n WHERE n.nspname = object_schema AND n.nspowner = ddl_owner)
            OR EXISTS (
                SELECT FROM pg_namespace n, LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
                WHERE n.nspname = object_schema AND a.grantee <> ddl_owner
            ) THEN
            RAISE EXCEPTION 'Unexpected schema owner or schema ACL: %', object_schema;
        END IF;
        FOREACH subject IN ARRAY denied LOOP
            IF has_schema_privilege(subject, object_schema, 'USAGE,CREATE') THEN
                RAISE EXCEPTION 'Unexpected schema privilege: % on %', subject, object_schema;
            END IF;
        END LOOP;
    END LOOP;

    FOREACH object_schema IN ARRAY ARRAY[
        'private.admin_account', 'private.admin_session', 'private.rate_limit_bucket',
        'private.publication_control', 'private.content_operation', 'private.audit_event',
        'cms.entity', 'cms.revision', 'cms.publication_state'
    ] LOOP
        IF to_regclass(object_schema) IS NULL THEN
            RAISE EXCEPTION 'Missing expected relation: %', object_schema;
        END IF;
    END LOOP;
    IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('private', 'cms', 'api') AND c.relkind = 'r') <> 9 THEN
        RAISE EXCEPTION 'Unexpected application table count';
    END IF;

    FOR relation IN
        SELECT c.* FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('private', 'cms', 'api') AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    LOOP
        IF relation.relkind <> 'r' OR relation.relowner <> ddl_owner
            OR NOT (relation.relrowsecurity AND relation.relforcerowsecurity)
            OR EXISTS (SELECT FROM pg_policy WHERE polrelid = relation.oid)
            OR EXISTS (
                SELECT FROM aclexplode(coalesce(relation.relacl, acldefault('r', relation.relowner))) a
                WHERE a.grantee <> ddl_owner
            ) OR EXISTS (
                SELECT FROM pg_attribute attr, LATERAL aclexplode(attr.attacl) a
                WHERE attr.attrelid = relation.oid AND a.grantee <> ddl_owner
            ) THEN
            RAISE EXCEPTION 'Unexpected relation security: %', relation.oid::regclass;
        END IF;
        FOREACH subject IN ARRAY denied LOOP
            IF has_table_privilege(subject, relation.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                OR has_any_column_privilege(subject, relation.oid, 'SELECT,INSERT,UPDATE,REFERENCES') THEN
                RAISE EXCEPTION 'Unexpected table privilege: % on %', subject, relation.oid::regclass;
            END IF;
        END LOOP;
    END LOOP;

    IF EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname IN ('private', 'cms', 'api')) THEN
        RAISE EXCEPTION 'Unexpected application routine';
    END IF;

    IF EXISTS (SELECT FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
        IF (SELECT count(*) FROM private.publication_control WHERE id AND generation = 0) <> 1
            OR EXISTS (SELECT FROM private.admin_account) OR EXISTS (SELECT FROM private.admin_session)
            OR EXISTS (SELECT FROM private.rate_limit_bucket) OR EXISTS (SELECT FROM private.content_operation)
            OR EXISTS (SELECT FROM private.audit_event) OR EXISTS (SELECT FROM cms.entity)
            OR EXISTS (SELECT FROM cms.revision) OR EXISTS (SELECT FROM cms.publication_state) THEN
            RAISE EXCEPTION 'Unexpected pre-existing application data';
        END IF;
        RAISE NOTICE 'PASS fresh application data baseline';
    ELSE
        RAISE NOTICE 'NOT VERIFIED data baseline: FORCE RLS can hide rows from this observer';
    END IF;
    RAISE NOTICE 'PASS 27 application security catalog and PUBLIC ACL checks';
END
$verify$;

ROLLBACK;
