-- Disposable test only. Requires psql with ON_ERROR_STOP and a synthetic superuser.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';
DO $guard$
BEGIN
    IF current_database() <> 'portfolio_04b4_test' OR session_user <> 'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = current_user AND rolsuper)
        OR EXISTS (SELECT FROM auth.users) THEN
        RAISE EXCEPTION 'Expected a fresh isolated synthetic fixture database';
    END IF;
END
$guard$;

INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-000000000001'),
    ('00000000-0000-0000-0000-000000000002');
INSERT INTO private.admin_account (id, auth_user_id, username_norm)
VALUES ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'owner');
INSERT INTO private.admin_session (owner_id, kind, cookie_digest, owner_epoch, expires_at,
    idle_until, aal, encrypted_tokens, key_id)
VALUES ('00000000-0000-0000-0000-000000000011', 'session', decode(repeat('aa', 32), 'hex'), 0, now() + interval '1 hour',
    now() + interval '30 minutes', 2, decode('00', 'hex'), 'fixture');
INSERT INTO private.rate_limit_bucket (scope, key_digest, window_start, count, expires_at)
VALUES ('fixture', decode(repeat('bb', 32), 'hex'), now(), 1, now() + interval '1 hour');
INSERT INTO private.content_operation (owner_id, action, target_scope, operation_id,
    fingerprint, issued_at, expires_at, result)
VALUES ('00000000-0000-0000-0000-000000000011', 'draft.saved', 'fixture', gen_random_uuid(), decode(repeat('cc', 32), 'hex'),
    now(), now() + interval '1 hour', '{}');
INSERT INTO private.audit_event (actor_id, action, outcome, subject_kind, correlation_id)
VALUES ('00000000-0000-0000-0000-000000000011', 'draft.saved', 'succeeded', 'entity', gen_random_uuid());
INSERT INTO cms.entity (id, kind, slug) VALUES ('00000000-0000-0000-0000-000000000021', 'profile', NULL), ('00000000-0000-0000-0000-000000000022', 'project', 'fixture');
INSERT INTO cms.revision (id, entity_id, version, state, schema_version, payload, actor_id, sealed_at)
VALUES ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000021', 1, 'draft', 1, '{"shared":{},"en":{},"id":{}}', '00000000-0000-0000-0000-000000000011', NULL),
    (gen_random_uuid(), '00000000-0000-0000-0000-000000000021', 2, 'checkpoint', 1, '{"shared":{},"en":{},"id":{}}', '00000000-0000-0000-0000-000000000011', now());
INSERT INTO cms.publication_state (entity_id, draft_revision_id) VALUES ('00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000031');

DO $tests$
DECLARE
    test record;
BEGIN
    IF has_schema_privilege('anon', 'private', 'USAGE') OR has_schema_privilege('anon', 'cms', 'USAGE') THEN
        RAISE EXCEPTION 'Tests 01-02: anonymous schema access';
    END IF;
    RAISE NOTICE 'PASS 01-02 anonymous schema USAGE denied by catalog';

    FOR test IN SELECT * FROM (VALUES
        (3, 'anon', $stmt$SELECT username_norm FROM private.admin_account$stmt$),
        (4, 'anon', $stmt$SELECT cookie_digest, encrypted_tokens FROM private.admin_session$stmt$),
        (5, 'anon', $stmt$SELECT payload FROM cms.revision WHERE state = 'draft'$stmt$),
        (6, 'anon', $stmt$SELECT payload FROM cms.revision WHERE state = 'checkpoint'$stmt$),
        (7, 'anon', $stmt$UPDATE cms.publication_state SET lock_version = 1$stmt$),
        (8, 'authenticated', $stmt$SELECT payload FROM cms.revision WHERE state = 'draft'$stmt$),
        (9, 'authenticated', $stmt$INSERT INTO cms.entity (kind) VALUES ('about')$stmt$),
        (10, 'authenticated', $stmt$UPDATE cms.entity SET slug = 'other'$stmt$),
        (11, 'authenticated', $stmt$DELETE FROM cms.entity$stmt$),
        (12, 'authenticated', $stmt$UPDATE private.admin_account SET enabled = false$stmt$),
        (13, 'authenticated', $stmt$INSERT INTO private.admin_session SELECT * FROM private.admin_session$stmt$),
        (14, 'authenticated', $stmt$UPDATE private.admin_session SET expires_at = expires_at + interval '1 hour'$stmt$),
        (15, 'authenticated', $stmt$UPDATE private.admin_session SET owner_epoch = 1$stmt$),
        (16, 'authenticated', $stmt$UPDATE private.admin_session SET aal = 2$stmt$),
        (17, 'authenticated', $stmt$UPDATE private.rate_limit_bucket SET count = 0$stmt$),
        (18, 'authenticated', $stmt$UPDATE private.publication_control SET generation = 42$stmt$),
        (19, 'authenticated', $stmt$INSERT INTO private.content_operation SELECT * FROM private.content_operation$stmt$),
        (20, 'authenticated', $stmt$UPDATE private.content_operation SET result = '{}'$stmt$),
        (21, 'authenticated', $stmt$INSERT INTO private.audit_event SELECT * FROM private.audit_event$stmt$),
        (22, 'authenticated', $stmt$UPDATE private.audit_event SET details = '{}'$stmt$),
        (23, 'authenticated', $stmt$DELETE FROM private.audit_event$stmt$),
        (24, 'authenticated', $stmt$TRUNCATE cms.entity, cms.revision, cms.publication_state$stmt$),
        (25, 'authenticated', $stmt$SET ROLE portfolio_cms_owner$stmt$),
        (26, 'authenticated', $stmt$CREATE TABLE api.denied_test (id integer)$stmt$)
    ) AS tests(id, actor, statement) LOOP
        BEGIN
            EXECUTE format('SET LOCAL SESSION AUTHORIZATION %I', test.actor);
            EXECUTE test.statement;
            RAISE EXCEPTION 'Test % unexpectedly succeeded', test.id;
        EXCEPTION WHEN insufficient_privilege THEN
            RAISE NOTICE 'PASS % denied with 42501', test.id;
        END;
    END LOOP;

    FOR test IN SELECT * FROM (VALUES
        ('owner', $stmt$INSERT INTO private.admin_account(auth_user_id, username_norm) VALUES ('00000000-0000-0000-0000-000000000002', 'second')$stmt$, '23505'),
        ('username', $stmt$UPDATE private.admin_account SET username_norm = 'OWNER'$stmt$, '23514'),
        ('singleton', $stmt$INSERT INTO cms.entity(kind) VALUES ('profile')$stmt$, '23505'),
        ('slug', $stmt$INSERT INTO cms.entity(kind,slug) VALUES ('project','fixture')$stmt$, '23505'),
        ('revision version', $stmt$INSERT INTO cms.revision(entity_id,version,state,schema_version,payload,actor_id,sealed_at) VALUES ('00000000-0000-0000-0000-000000000021',1,'checkpoint',1,'{"shared":{},"en":{},"id":{}}','00000000-0000-0000-0000-000000000011',now())$stmt$, '23505'),
        ('lineage', $stmt$INSERT INTO cms.revision(entity_id,base_revision_id,version,state,schema_version,payload,actor_id) VALUES ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000031',1,'draft',1,'{"shared":{},"en":{},"id":{}}','00000000-0000-0000-0000-000000000011')$stmt$, '23503'),
        ('pointer', $stmt$INSERT INTO cms.publication_state(entity_id,draft_revision_id) VALUES ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000031')$stmt$, '23503'),
        ('published pointer', $stmt$INSERT INTO cms.publication_state(entity_id,published_revision_id,published_at) VALUES ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000031',now())$stmt$, '23503'),
        ('distinct pointers', $stmt$UPDATE cms.publication_state SET published_revision_id='00000000-0000-0000-0000-000000000031',published_at=now() WHERE entity_id='00000000-0000-0000-0000-000000000021'$stmt$, '23514'),
        ('shape', $stmt$INSERT INTO cms.revision(entity_id,version,state,schema_version,payload,actor_id) VALUES ('00000000-0000-0000-0000-000000000022',1,'draft',1,'{}','00000000-0000-0000-0000-000000000011')$stmt$, '23514'),
        ('size', $stmt$INSERT INTO cms.revision(entity_id,version,state,schema_version,payload,actor_id) VALUES ('00000000-0000-0000-0000-000000000022',1,'draft',1,jsonb_build_object('shared',jsonb_build_object('x',repeat('a',262144)),'en','{}'::jsonb,'id','{}'::jsonb),'00000000-0000-0000-0000-000000000011')$stmt$, '23514'),
        ('audit context', $stmt$UPDATE private.audit_event SET details='{"password":"synthetic"}'$stmt$, '23514')
    ) AS tests(name, statement, expected_state) LOOP
        BEGIN
            EXECUTE test.statement;
            RAISE EXCEPTION 'Constraint regression unexpectedly succeeded: %', test.name;
        EXCEPTION WHEN OTHERS THEN
            IF SQLSTATE <> test.expected_state THEN RAISE; END IF;
            RAISE NOTICE 'PASS constraint % (%)', test.name, SQLSTATE;
        END;
    END LOOP;
END
$tests$;

-- Isolate username uniqueness from the owner singleton inside the rollback-only fixture.
ALTER TABLE private.admin_account DROP CONSTRAINT admin_account_singleton_key;
DO $username$
DECLARE
    failed_constraint text;
BEGIN
    BEGIN
        INSERT INTO private.admin_account (auth_user_id, username_norm)
        VALUES ('00000000-0000-0000-0000-000000000002', 'owner');
        RAISE EXCEPTION 'Duplicate normalized username accepted';
    EXCEPTION WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME;
        IF failed_constraint <> 'admin_account_username_norm_key' THEN RAISE; END IF;
        RAISE NOTICE 'PASS constraint duplicate normalized username (23505)';
    END;
END
$username$;

-- Synthetic grants isolate RLS and function defaults from normal ACL denial.
GRANT USAGE ON SCHEMA cms TO anon, service_role;
GRANT SELECT ON cms.entity TO anon, service_role;
DO $rls$
BEGIN
    SET LOCAL ROLE anon;
    IF (SELECT count(*) FROM cms.entity) <> 0 THEN RAISE EXCEPTION 'Default-deny RLS returned rows'; END IF;
    SET LOCAL ROLE portfolio_migrator;
    IF (SELECT count(*) FROM cms.entity) <> 0 THEN RAISE EXCEPTION 'FORCE did not restrict table owner'; END IF;
    RESET ROLE;
    RAISE NOTICE 'PASS 29 default-deny RLS and FORCE for ordinary table owner';

    SET LOCAL ROLE service_role;
    IF (SELECT count(*) FROM cms.entity) <> 2 THEN RAISE EXCEPTION 'Synthetic BYPASSRLS did not bypass'; END IF;
    RESET ROLE;
    RAISE NOTICE 'PASS 30 BYPASSRLS with ACL allowed, independent of ordinary RLS';
END
$rls$;

GRANT USAGE, CREATE ON SCHEMA api TO portfolio_projection_owner, portfolio_cms_owner, portfolio_auth_owner;
GRANT USAGE ON SCHEMA api TO anon;
SET LOCAL ROLE portfolio_projection_owner;
CREATE FUNCTION api.acl_probe_1() RETURNS integer LANGUAGE sql AS 'SELECT 1';
RESET ROLE;
SET LOCAL ROLE portfolio_cms_owner;
CREATE FUNCTION api.acl_probe_2() RETURNS integer LANGUAGE sql AS 'SELECT 1';
RESET ROLE;
SET LOCAL ROLE portfolio_auth_owner;
CREATE FUNCTION api.acl_probe_3() RETURNS integer LANGUAGE sql AS 'SELECT 1';
RESET ROLE;
DO $defaults$
DECLARE
    probe regprocedure;
BEGIN
    FOREACH probe IN ARRAY ARRAY['api.acl_probe_1()'::regprocedure,
            'api.acl_probe_2()'::regprocedure, 'api.acl_probe_3()'::regprocedure] LOOP
        IF has_function_privilege('anon', probe, 'EXECUTE')
            OR EXISTS (SELECT FROM pg_proc p, LATERAL aclexplode(p.proacl) a
                       WHERE p.oid = probe AND a.grantee = 0) THEN
            RAISE EXCEPTION 'Unexpected EXECUTE on %', probe;
        END IF;
        BEGIN
            SET LOCAL ROLE anon;
            EXECUTE format('SELECT %s', probe);
            RAISE EXCEPTION 'Unexpected probe execution';
        EXCEPTION WHEN insufficient_privilege THEN
            NULL;
        END;
    END LOOP;
    RAISE NOTICE 'PASS 28 and 31 creator defaults and synthetic unauthorized function execution';
END
$defaults$;

ROLLBACK;
