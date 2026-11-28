-- Disposable only. No objects or fixtures survive rollback.
BEGIN;
SET LOCAL statement_timeout = '10s';

DO $guard$
BEGIN
    IF current_database() <> 'portfolio_05r_test' OR session_user <> 'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR EXISTS (SELECT FROM auth.users) THEN
        RAISE EXCEPTION 'Expected fresh loopback fixture';
    END IF;
END
$guard$;

INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-000000000001');
SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='private'
    AND table_name='admin_account' AND column_name='locator_envelope') AS has_locator \gset
\if :has_locator
INSERT INTO private.admin_account(id, auth_user_id, username_norm, enabled, disabled_at, locator_envelope, locator_key_id)
VALUES ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','fixture',true,NULL,
    decode('01'||repeat('00',32),'hex'),'fixture');
\else
INSERT INTO private.admin_account(id, auth_user_id, username_norm, enabled, disabled_at)
VALUES ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','fixture',true,NULL);
\endif
INSERT INTO private.admin_session(id, owner_id, kind, cookie_digest, owner_epoch,
    expires_at,idle_until,aal,encrypted_tokens,key_id)
VALUES ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011',
    'session',decode(repeat('ab',32),'hex'),0,now()+interval '1 hour',now()+interval '30 minutes',2,decode('00','hex'),'fixture');

DO $suite$
DECLARE
    parent constant uuid := '00000000-0000-0000-0000-000000000021';
    owner_id constant uuid := '00000000-0000-0000-0000-000000000011';
    digest constant bytea := decode(repeat('ab',32),'hex');
    issued constant timestamptz := now();
    expiry constant timestamptz := now()+interval '4 minutes';
    payload constant jsonb :=
        '{"shared":{"name":"Fixture Name"},"en":{"headline":"English heading","intro":"English intro"},"id":{"headline":"Judul Indonesia","intro":"Pengantar Indonesia"}}';
    draft constant jsonb := '{"shared":{},"en":{},"id":{}}';
    result jsonb;
    published jsonb;
    replay jsonb;
    entity uuid;
    revision uuid;
    proof uuid := gen_random_uuid();
    operation uuid := gen_random_uuid();
    fp bytea;
    case_name text;
    expected text;
    request_sql text;
    alter_proof text;
    second_parent constant uuid := '00000000-0000-0000-0000-000000000022';
BEGIN
    FOR case_name,alter_proof IN SELECT * FROM (VALUES
        ('expired session','created_at = now()-interval ''2 hours'', expires_at = now()-interval ''1 hour'', idle_until = now()-interval ''1 hour'''),
        ('idle-expired session','created_at = now()-interval ''2 hours'', idle_until = now()-interval ''1 hour'''),
        ('revoked session','revoked_at = now()'),
        ('session epoch mismatch','owner_epoch = 1'),
        ('wrong session kind','kind = ''login'', idle_until = NULL, aal = NULL')
    ) c(name,assignment) LOOP
        BEGIN
            EXECUTE format('UPDATE private.admin_session SET %s WHERE id = %L',alter_proof,parent);
            SET LOCAL SESSION AUTHORIZATION cms_operation_login;
            PERFORM api.profile_admin_read(parent,digest,gen_random_uuid(),false);
            RAISE EXCEPTION 'Invalid session accepted: %',case_name;
        EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS % rejected',case_name;
        END;
    END LOOP;
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        PERFORM api.profile_admin_read(parent,decode(repeat('ff',32),'hex'),gen_random_uuid(),false);
        RAISE EXCEPTION 'Forged digest accepted';
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS forged session digest denied';
    END;
    BEGIN
        UPDATE private.admin_session SET aal=1 WHERE id=parent;
        RAISE EXCEPTION 'AAL1 full session accepted';
    EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS AAL1 full session rejected by schema';
    END;
    FOR case_name,alter_proof IN SELECT * FROM (VALUES
        ('anon','SELECT payload FROM cms.revision'),
        ('authenticated','SELECT api.published_profile(''en'')'),
        ('cms_operation_login','SELECT encrypted_tokens FROM private.admin_session'),
        ('cms_operation_login','UPDATE private.admin_session SET proof_verified_at=now()'),
        ('cms_operation_login','UPDATE private.audit_event SET details=''{}'''),
        ('cms_operation_login','SET ROLE portfolio_cms_owner'),
        ('projection_login','SELECT api.profile_admin_read(NULL,NULL,NULL,false)')
    ) c(actor,statement) LOOP
        BEGIN
            EXECUTE format('SET LOCAL SESSION AUTHORIZATION %I',case_name);
            EXECUTE alter_proof;
            RAISE EXCEPTION 'Forbidden access accepted: %',alter_proof;
        EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS ACL % %',case_name,alter_proof;
        END;
    END LOOP;

    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.published_profile('en')->'data' <> 'null'::jsonb THEN RAISE EXCEPTION 'Draft baseline exposed'; END IF;
    RESET SESSION AUTHORIZATION;

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result := api.profile_mutate('create',parent,digest,NULL,gen_random_uuid(),
        api.profile_fingerprint('create',NULL,NULL,NULL,NULL,1,draft),issued,expiry,
        gen_random_uuid(),NULL,NULL,NULL,NULL,1,draft);
    entity := (result->>'entityId')::uuid;
    revision := (result->>'draftRevisionId')::uuid;
    IF (api.profile_admin_read(parent,digest,entity,false)->>'publishable')::boolean THEN
        RAISE EXCEPTION 'Incomplete draft incorrectly valid';
    END IF;
    RESET SESSION AUTHORIZATION;
    IF NOT EXISTS (SELECT FROM cms.publication_state s WHERE s.entity_id=entity AND s.draft_revision_id=revision) THEN
        RAISE EXCEPTION 'Entity creation omitted initial state';
    END IF;
    SET LOCAL SESSION AUTHORIZATION portfolio_projection_owner;
    IF EXISTS (SELECT r.id FROM cms.revision r WHERE r.id=revision) THEN
        RAISE EXCEPTION 'Projection RLS returned raw draft';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS projection owner RLS denies raw draft with SELECT ACL';
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        PERFORM api.profile_mutate('create',parent,digest,NULL,gen_random_uuid(),
            api.profile_fingerprint('create',NULL,NULL,NULL,NULL,1,draft),issued,expiry,
            gen_random_uuid(),NULL,NULL,NULL,NULL,1,draft);
        RAISE EXCEPTION 'Profile singleton duplicated';
    EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS duplicate profile denied';
    END;
    FOR expected IN SELECT unnest(ARRAY['schema','payload']) LOOP
        BEGIN
            SET LOCAL SESSION AUTHORIZATION cms_operation_login;
            PERFORM api.profile_mutate('edit',parent,digest,NULL,gen_random_uuid(),
                api.profile_fingerprint('edit',entity,revision,0,0,
                    CASE WHEN expected='schema' THEN 2 ELSE 1 END,
                    CASE WHEN expected='payload' THEN '{}'::jsonb ELSE draft END),issued,expiry,
                gen_random_uuid(),entity,revision,0,0,CASE WHEN expected='schema' THEN 2 ELSE 1 END,
                CASE WHEN expected='payload' THEN '{}'::jsonb ELSE draft END);
            RAISE EXCEPTION 'Invalid draft accepted';
        EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS invalid draft % rejected',expected;
        END;
    END LOOP;
    BEGIN
        UPDATE cms.publication_state s SET draft_revision_id=NULL WHERE s.entity_id=entity;
        SET CONSTRAINTS ALL IMMEDIATE;
        RAISE EXCEPTION 'State accepts missing pointer for draft';
    EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS invalid pointer state rejected';
    END;

    fp := api.profile_fingerprint('publish',entity,revision,0,0,NULL,NULL);
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint)
    VALUES(proof,owner_id,'step_up',sha256(uuid_send(proof)),0,expiry,parent,'publish',entity,operation,fp);
    request_sql := format('SELECT api.profile_mutate(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,0,0,NULL,NULL)',
        'publish',parent,digest,proof,operation,fp,issued,expiry,gen_random_uuid(),entity,revision);
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE request_sql;
        RAISE EXCEPTION 'Requested challenge was accepted';
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS requested challenge denied';
    END;
    UPDATE private.admin_session SET proof_verified_at=now() WHERE id=proof;
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE request_sql;
        RAISE EXCEPTION 'Incomplete publication succeeded';
    EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS incomplete bilingual publication rejected';
    END;
    IF (SELECT consumed_at FROM private.admin_session WHERE id=proof) IS NOT NULL THEN
        RAISE EXCEPTION 'Failed publication consumed proof';
    END IF;

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result := api.profile_mutate('edit',parent,digest,NULL,gen_random_uuid(),
        api.profile_fingerprint('edit',entity,revision,0,0,1,payload),issued,expiry,
        gen_random_uuid(),entity,revision,0,0,1,payload);
    RESET SESSION AUTHORIZATION;
    IF (SELECT generation FROM private.publication_control WHERE id) <> 0 THEN
        RAISE EXCEPTION 'Draft-only operation changed generation';
    END IF;

    proof := gen_random_uuid();
    operation := gen_random_uuid();
    fp := api.profile_fingerprint('publish',entity,revision,1,1,NULL,NULL);
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
    VALUES(proof,owner_id,'step_up',sha256(uuid_send(proof)),0,expiry,parent,'publish',entity,operation,fp,now());
    request_sql := format('SELECT api.profile_mutate(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,1,1,NULL,NULL)',
        'publish',parent,digest,proof,operation,fp,issued,expiry,gen_random_uuid(),entity,revision);
    BEGIN
        ALTER TABLE private.admin_account DROP CONSTRAINT admin_account_singleton_key;
        INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-000000000002');
        INSERT INTO private.admin_account(id,auth_user_id,username_norm)
        VALUES ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000002','other');
        UPDATE private.admin_session SET owner_id='00000000-0000-0000-0000-000000000012' WHERE id=proof;
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE request_sql;
        RAISE EXCEPTION 'Foreign owner proof was accepted';
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS foreign owner proof rejected';
    END;

    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,idle_until,aal,
        encrypted_tokens,key_id)
    VALUES(second_parent,owner_id,'session',sha256(uuid_send(second_parent)),0,expiry,expiry,2,decode('00','hex'),'fixture');
    FOR case_name,alter_proof IN SELECT * FROM (VALUES
        ('incorrect parent','proof_parent_id = ' || quote_literal(second_parent)),
        ('epoch mismatch','owner_epoch = 1'),
        ('wrong action','proof_action = ''archive'''),
        ('wrong target','proof_target = gen_random_uuid()'),
        ('wrong operation','proof_operation = gen_random_uuid()'),
        ('wrong fingerprint','proof_fingerprint = sha256(uuid_send(gen_random_uuid()))'),
        ('expired proof','created_at = now()-interval ''2 minutes'', proof_verified_at = now()-interval ''2 minutes'', expires_at = now()-interval ''1 minute'''),
        ('revoked proof','revoked_at = now()'),
        ('consumed without receipt','consumed_at = now()')
    ) c(name,assignment) LOOP
        BEGIN
            EXECUTE format('UPDATE private.admin_session SET %s WHERE id = %L',alter_proof,proof);
            SET LOCAL SESSION AUTHORIZATION cms_operation_login;
            EXECUTE request_sql;
            RAISE EXCEPTION 'Invalid proof accepted: %',case_name;
        EXCEPTION WHEN insufficient_privilege THEN
            RAISE NOTICE 'PASS % rejected',case_name;
        END;
    END LOOP;
    FOR case_name,alter_proof IN SELECT * FROM (VALUES
        ('missing parent','proof_parent_id = NULL'),
        ('malformed verified proof','flow_state = ''{"verified":true}'''),
        ('proof exceeds five minutes','expires_at = now()+interval ''6 minutes''')
    ) c(name,assignment) LOOP
        BEGIN
            EXECUTE format('UPDATE private.admin_session SET %s WHERE id = %L',alter_proof,proof);
            RAISE EXCEPTION 'Invalid proof stored: %',case_name;
        EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS % rejected',case_name;
        END;
    END LOOP;
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE replace(request_sql, ',1,1,NULL,NULL)', ',2,1,NULL,NULL)');
        RAISE EXCEPTION 'Changed mutation arguments accepted';
    EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS changed args rejected';
    END;

    -- Fail the write at each mandatory persistence boundary, inside a subtransaction.
    FOREACH case_name IN ARRAY ARRAY['audit_event','content_operation'] LOOP
        BEGIN
            EXECUTE format('ALTER TABLE private.%I ADD CONSTRAINT fixture_failure CHECK (operation_id <> %L)',case_name,operation);
            SET LOCAL SESSION AUTHORIZATION cms_operation_login;
            EXECUTE request_sql;
            RAISE EXCEPTION 'Failure injection unexpectedly succeeded';
        EXCEPTION WHEN check_violation THEN
            GET STACKED DIAGNOSTICS expected = CONSTRAINT_NAME;
            IF expected <> 'fixture_failure' THEN RAISE; END IF;
        END;
        IF (SELECT consumed_at FROM private.admin_session WHERE id=proof) IS NOT NULL
            OR (SELECT generation FROM private.publication_control WHERE id) <> 0
            OR EXISTS (SELECT FROM private.audit_event a WHERE a.operation_id=operation)
            OR EXISTS (SELECT FROM private.content_operation o WHERE o.operation_id=operation)
            OR EXISTS (SELECT FROM cms.publication_state s WHERE s.entity_id=entity AND s.published_revision_id IS NOT NULL) THEN
            RAISE EXCEPTION 'Failure did not roll back mutation, consumption, generation, audit and receipt';
        END IF;
        RAISE NOTICE 'PASS injected % rollback',case_name;
    END LOOP;

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    EXECUTE request_sql INTO published;
    EXECUTE request_sql INTO replay;
    RESET SESSION AUTHORIZATION;
    IF published IS DISTINCT FROM replay OR (published->>'publicationGeneration')::bigint <> 1
        OR (SELECT consumed_at FROM private.admin_session WHERE id=proof) IS NULL
        OR (SELECT count(*) FROM private.audit_event a WHERE a.operation_id=operation) <> 1
        OR (SELECT count(*) FROM private.content_operation o WHERE o.operation_id=operation) <> 1
        OR (SELECT count(*) FROM cms.revision r WHERE r.entity_id=entity) <> 1 THEN
        RAISE EXCEPTION 'Publication or exact replay mismatch';
    END IF;
    RAISE NOTICE 'PASS atomic publish, proof consumption and exact replay';

    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.published_profile('en')#>>'{data,headline}' IS DISTINCT FROM 'English heading'
        OR api.published_profile('id')#>>'{data,headline}' IS DISTINCT FROM 'Judul Indonesia'
        OR (SELECT count(*) FROM jsonb_object_keys(api.published_profile('en')->'data')) <> 4 THEN
        RAISE EXCEPTION 'Unexpected public DTO';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS EN/ID allowlisted projection';

    BEGIN
        SET LOCAL SESSION AUTHORIZATION projection_login;
        PERFORM api.published_profile('fr');
        RAISE EXCEPTION 'Unsupported locale returned content';
    EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS unsupported locale rejected';
    END;
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE replace(request_sql, quote_literal(fp), quote_literal(sha256(uuid_send(gen_random_uuid()))));
        RAISE EXCEPTION 'Changed fingerprint replay succeeded';
    EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS changed fingerprint replay rejected';
    END;
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        PERFORM api.profile_mutate('archive',parent,digest,proof,operation,
            api.profile_fingerprint('archive',entity,NULL,NULL,2,NULL,NULL),issued,expiry,
            gen_random_uuid(),entity,NULL,NULL,2,NULL,NULL);
        RAISE EXCEPTION 'Different action replay succeeded';
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS different action replay rejected';
    END;
    BEGIN
        UPDATE private.admin_session SET revoked_at=now() WHERE id=parent;
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE request_sql;
        RAISE EXCEPTION 'Revoked parent replay returned a receipt';
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS revoked parent replay rejected';
    END;
    BEGIN
        UPDATE private.admin_account SET enabled=false,disabled_at=now() WHERE id=owner_id;
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE request_sql;
        RAISE EXCEPTION 'Disabled owner replay returned a receipt';
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS disabled owner replay rejected';
    END;
    BEGIN
        DELETE FROM private.content_operation o WHERE o.operation_id=operation;
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        PERFORM api.profile_mutate('publish',parent,digest,proof,operation,fp,
            issued-interval '1 day',issued-interval '1 second',gen_random_uuid(),entity,revision,1,1,NULL,NULL);
        RAISE EXCEPTION 'Expired ticket accepted after receipt removal';
    EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS expired ticket after receipt cleanup rejected';
    END;

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result := api.profile_mutate('start',parent,digest,NULL,gen_random_uuid(),
        api.profile_fingerprint('start',entity,NULL,NULL,2,NULL,NULL),issued,expiry,
        gen_random_uuid(),entity,NULL,NULL,2,NULL,NULL);
    IF result->>'publishedRevisionId' <> revision::text OR result->>'draftRevisionId'=revision::text THEN
        RAISE EXCEPTION 'Starting a draft changed sealed publication';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS working draft and published revision remain separate';

    -- Exercise failure against an existing publication, then roll back the auxiliary draft edit.
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        replay := api.profile_mutate('edit',parent,digest,NULL,gen_random_uuid(),
            api.profile_fingerprint('edit',entity,(result->>'draftRevisionId')::uuid,0,3,1,draft),
            issued,expiry,gen_random_uuid(),entity,(result->>'draftRevisionId')::uuid,0,3,1,draft);
        RESET SESSION AUTHORIZATION;
        proof := gen_random_uuid();
        operation := gen_random_uuid();
        fp := api.profile_fingerprint('publish',entity,(replay->>'draftRevisionId')::uuid,1,4,NULL,NULL);
        INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
            proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
        VALUES(proof,owner_id,'step_up',sha256(uuid_send(proof)),0,expiry,parent,'publish',entity,operation,fp,now());
        BEGIN
            SET LOCAL SESSION AUTHORIZATION cms_operation_login;
            PERFORM api.profile_mutate('publish',parent,digest,proof,operation,fp,issued,expiry,
                gen_random_uuid(),entity,(replay->>'draftRevisionId')::uuid,1,4,NULL,NULL);
            RAISE EXCEPTION 'Incomplete replacement published';
        EXCEPTION WHEN invalid_parameter_value THEN NULL;
        END;
        SET LOCAL SESSION AUTHORIZATION projection_login;
        IF api.published_profile('en')#>>'{data,headline}' IS DISTINCT FROM 'English heading' THEN
            RAISE EXCEPTION 'Failed replacement changed the public projection';
        END IF;
        RESET SESSION AUTHORIZATION;
        RAISE EXCEPTION USING ERRCODE='P0009',MESSAGE='Rollback test fixture';
    EXCEPTION WHEN SQLSTATE 'P0009' THEN RAISE NOTICE 'PASS failed replacement preserves published profile';
    END;

    BEGIN
        UPDATE cms.revision r SET payload=draft WHERE r.id=revision;
        RAISE EXCEPTION 'Sealed payload changed';
    EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS sealed payload immutable';
    END;

    proof := gen_random_uuid();
    operation := gen_random_uuid();
    fp := api.profile_fingerprint('unpublish',entity,NULL,NULL,3,NULL,NULL);
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
    VALUES(proof,owner_id,'step_up',sha256(uuid_send(proof)),0,expiry,parent,'unpublish',entity,operation,fp,now());
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result := api.profile_mutate('unpublish',parent,digest,proof,operation,fp,issued,expiry,
        gen_random_uuid(),entity,NULL,NULL,3,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.published_profile('en')->'data' <> 'null'::jsonb OR (result->>'publicationGeneration')::bigint <> 2 THEN
        RAISE EXCEPTION 'Withdrawal leaked a draft or historical revision';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS unpublish and withdrawal generation';

    proof := gen_random_uuid();
    operation := gen_random_uuid();
    fp := api.profile_fingerprint('archive',entity,NULL,NULL,4,NULL,NULL);
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
    VALUES(proof,owner_id,'step_up',sha256(uuid_send(proof)),0,expiry,parent,'archive',entity,operation,fp,now());
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result := api.profile_mutate('archive',parent,digest,proof,operation,fp,issued,expiry,
        gen_random_uuid(),entity,NULL,NULL,4,NULL,NULL);
    result := api.profile_mutate('restore_archive',parent,digest,NULL,gen_random_uuid(),
        api.profile_fingerprint('restore_archive',entity,NULL,NULL,5,NULL,NULL),issued,expiry,
        gen_random_uuid(),entity,NULL,NULL,5,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    IF result->>'draftRevisionId' IS NULL OR result->>'publishedRevisionId' IS NOT NULL
        OR (SELECT generation FROM private.publication_control WHERE id) <> 2 THEN
        RAISE EXCEPTION 'Archive restore changed public visibility';
    END IF;
    RAISE NOTICE 'PASS archive and restore-to-draft';
END
$suite$;

SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
