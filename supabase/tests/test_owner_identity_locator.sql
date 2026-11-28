BEGIN;
SET LOCAL statement_timeout = '10s';
DO $suite$
DECLARE
    owner uuid := gen_random_uuid();
    identity uuid := gen_random_uuid();
    other uuid := gen_random_uuid();
    envelope bytea := decode('01'||repeat('11',32),'hex');
    item record;
    actual record;
    denied_role text;
    input_name text;
BEGIN
    IF current_database() !~ '^portfolio_locator_[0-9a-f]{32}$' OR session_user<>'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR to_regclass('fixture_control.marker') IS NULL
        OR EXISTS (SELECT FROM auth.users) THEN RAISE EXCEPTION 'Expected fresh disposable database'; END IF;
    INSERT INTO auth.users VALUES (identity),(other);
    INSERT INTO private.admin_account(id,auth_user_id,username_norm) VALUES (owner,identity,'owner-fixture');
    IF (SELECT enabled OR locator_envelope IS NOT NULL FROM private.admin_account WHERE id=owner)
        THEN RAISE EXCEPTION 'Owner default must be disabled'; END IF;
    RAISE NOTICE 'PASS synthetic disabled owner';

    FOR item IN SELECT * FROM (VALUES
        ('duplicate owner', '23505', format('INSERT INTO private.admin_account(auth_user_id,username_norm) VALUES (%L,''second'')',other)),
        ('duplicate username', '23505', format('INSERT INTO private.admin_account(auth_user_id,username_norm) VALUES (%L,''owner-fixture'')',other)),
        ('invalid username', '23514', 'UPDATE private.admin_account SET username_norm=''INVALID'''),
        ('invalid identity FK', '23503', 'UPDATE private.admin_account SET auth_user_id=gen_random_uuid()'),
        ('short locator', '23514', 'UPDATE private.admin_account SET locator_envelope=decode(''01'',''hex''),locator_key_id=''fixture'''),
        ('unknown format version', '23514', 'UPDATE private.admin_account SET locator_envelope=decode(''02''||repeat(''00'',32),''hex''),locator_key_id=''fixture'''),
        ('invalid key ID', '23514', 'UPDATE private.admin_account SET locator_envelope=decode(''01''||repeat(''00'',32),''hex''),locator_key_id=''INVALID'''),
        ('key without envelope', '23514', 'UPDATE private.admin_account SET locator_key_id=''fixture'''),
        ('envelope without key', '23514', 'UPDATE private.admin_account SET locator_envelope=decode(''01''||repeat(''00'',32),''hex'')'),
        ('oversized envelope', '23514', 'UPDATE private.admin_account SET locator_envelope=decode(''01''||repeat(''00'',283),''hex''),locator_key_id=''fixture'''),
        ('activation without locator', '23514', 'UPDATE private.admin_account SET enabled=true,disabled_at=NULL')
    ) AS cases(label,state,stmt) LOOP
        BEGIN
            EXECUTE item.stmt;
            RAISE EXCEPTION 'Unexpected success: %',item.label;
        EXCEPTION WHEN OTHERS THEN
            IF SQLSTATE<>item.state THEN RAISE; END IF;
            RAISE NOTICE 'PASS % SQLSTATE %',item.label,SQLSTATE;
        END;
    END LOOP;

    UPDATE private.admin_account SET locator_envelope=envelope,locator_key_id='fixture';
    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    IF EXISTS (SELECT FROM api.lookup_owner_identity('owner-fixture')) THEN RAISE EXCEPTION 'Disabled owner exposed'; END IF;
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION portfolio_auth_owner;
    IF EXISTS (SELECT id FROM private.admin_account) THEN RAISE EXCEPTION 'RLS exposed disabled owner'; END IF;
    RESET SESSION AUTHORIZATION;
    UPDATE private.admin_account SET enabled=true,disabled_at=NULL,session_epoch=7;

    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    SELECT * INTO STRICT actual FROM api.lookup_owner_identity('owner-fixture');
    IF actual.owner_id<>owner OR actual.auth_user_id<>identity OR actual.owner_epoch<>7
        OR actual.locator_envelope<>envelope OR actual.locator_key_id<>'fixture'
        OR (SELECT count(*) FROM jsonb_object_keys(to_jsonb(actual)))<>5 THEN
        RAISE EXCEPTION 'Unexpected lookup identity or result shape';
    END IF;
    FOREACH input_name IN ARRAY ARRAY['missing','OWNER-FIXTURE',' owner-fixture','owner-fixture ',
        E'owner-fixture\n','ow','a'||repeat('x',64),'owner/fixture','own'||chr(8203),NULL] LOOP
        IF EXISTS (SELECT FROM api.lookup_owner_identity(input_name)) THEN RAISE EXCEPTION 'Invalid username accepted'; END IF;
    END LOOP;
    FOR item IN SELECT * FROM (VALUES
        ('raw owner read','SELECT id FROM private.admin_account'),
        ('locator update','UPDATE private.admin_account SET locator_key_id=''other'''),
        ('owner enablement','UPDATE private.admin_account SET enabled=true'),
        ('role switch','SET ROLE portfolio_auth_owner')
    ) AS cases(label,stmt) LOOP
        BEGIN
            EXECUTE item.stmt;
            RAISE EXCEPTION 'Unexpected success: %',item.label;
        EXCEPTION WHEN insufficient_privilege THEN
            RAISE NOTICE 'PASS % SQLSTATE %',item.label,SQLSTATE;
        END;
    END LOOP;
    RESET SESSION AUTHORIZATION;
    FOREACH denied_role IN ARRAY ARRAY['anon','authenticated','service_role','projection_login','cms_operation_login'] LOOP
        BEGIN
            EXECUTE format('SET LOCAL SESSION AUTHORIZATION %I',denied_role);
            PERFORM api.lookup_owner_identity('owner-fixture');
            RAISE EXCEPTION 'Lookup unexpectedly available: %',denied_role;
        EXCEPTION WHEN insufficient_privilege THEN
            RAISE NOTICE 'PASS denied % SQLSTATE %',denied_role,SQLSTATE;
        END;
    END LOOP;
    -- Use a disposable probe with schema usage and no direct function grant to test PUBLIC separately.
    CREATE ROLE locator_public_probe NOLOGIN;
    GRANT USAGE ON SCHEMA api TO locator_public_probe;
    BEGIN
        SET LOCAL SESSION AUTHORIZATION locator_public_probe;
        PERFORM api.lookup_owner_identity('owner-fixture');
        RAISE EXCEPTION 'PUBLIC lookup unexpectedly available';
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS PUBLIC denied SQLSTATE %',SQLSTATE;
    END;
    RAISE NOTICE 'PASS eligible five-field result, unknown/invalid and disabled lookup, and effective RLS';
END
$suite$;
ROLLBACK;
