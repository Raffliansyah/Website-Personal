-- Read-only. Run as the migration owner on a fresh schema with ON_ERROR_STOP.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

DO $verify$
DECLARE
    full_name text;
    relation regclass;
    actor text;
    schema_name text;
    has_rows boolean;
BEGIN
    FOREACH schema_name IN ARRAY ARRAY['private', 'cms', 'api'] LOOP
        IF to_regnamespace(schema_name) IS NULL THEN
            RAISE EXCEPTION 'Missing schema: %', schema_name;
        END IF;
        FOREACH actor IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
            IF has_schema_privilege(actor, schema_name, 'USAGE,CREATE') THEN
                RAISE EXCEPTION 'Unexpected schema privilege: % on %', actor, schema_name;
            END IF;
        END LOOP;
    END LOOP;

    FOREACH full_name IN ARRAY ARRAY[
        'private.admin_account', 'private.admin_session', 'private.rate_limit_bucket',
        'cms.entity', 'cms.revision', 'cms.publication_state',
        'private.publication_control', 'private.content_operation', 'private.audit_event'
    ] LOOP
        relation := to_regclass(full_name);
        IF NOT EXISTS (SELECT FROM pg_class WHERE oid = relation AND relkind = 'r' AND relrowsecurity)
            OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = relation AND contype = 'p')
            OR EXISTS (SELECT FROM pg_policy WHERE polrelid = relation) THEN
            RAISE EXCEPTION 'Missing table, PK, RLS or unexpected policy: %', full_name;
        END IF;
        FOREACH actor IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
            IF has_table_privilege(actor, relation, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                OR has_any_column_privilege(actor, relation, 'SELECT,INSERT,UPDATE,REFERENCES') THEN
                RAISE EXCEPTION 'Unexpected table privilege: % on %', actor, full_name;
            END IF;
        END LOOP;
        IF full_name <> 'private.publication_control' THEN
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s)', relation) INTO STRICT has_rows;
            IF has_rows THEN RAISE EXCEPTION 'Expected empty table: %', full_name; END IF;
        END IF;
    END LOOP;

    IF (SELECT count(*) FROM private.publication_control WHERE id AND generation = 0) <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one initial zero-generation control row';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_namespace n, LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) acl
        WHERE n.nspname IN ('private', 'cms', 'api') AND acl.grantee = 0
    ) OR EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
            LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
        WHERE n.nspname IN ('private', 'cms', 'api') AND c.relkind = 'r' AND acl.grantee = 0
    ) THEN
        RAISE EXCEPTION 'Unexpected PUBLIC privilege';
    END IF;
END
$verify$;

SELECT table_schema, table_name, ordinal_position, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema IN ('private', 'cms', 'api')
ORDER BY table_schema, table_name, ordinal_position;

SELECT n.nspname, t.relname, c.conname, c.contype, c.convalidated, pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('private', 'cms', 'api')
ORDER BY n.nspname, t.relname, c.conname;

SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes WHERE schemaname IN ('private', 'cms', 'api')
ORDER BY schemaname, tablename, indexname;

SELECT rolname, nspname, defaclobjtype, defaclacl
FROM pg_default_acl JOIN pg_roles ON pg_roles.oid = defaclrole
LEFT JOIN pg_namespace ON pg_namespace.oid = defaclnamespace
WHERE defaclnamespace = 0 OR nspname IN ('private', 'cms', 'api')
ORDER BY rolname, nspname, defaclobjtype;

ROLLBACK;
