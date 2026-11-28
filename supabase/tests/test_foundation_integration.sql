-- Synthetic only. The orchestrator creates the nonce marker independently.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('portfolio.fixture_nonce', :'fixture_nonce', true) AS guard_value \gset
DO $guard$
BEGIN
    IF current_database()<>'portfolio_05r_test' OR session_user<>'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR inet_server_port()<>56485
        OR NOT EXISTS (SELECT FROM fixture_control.marker
            WHERE nonce=current_setting('portfolio.fixture_nonce',true)::uuid)
        OR EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM cms.entity)
        OR EXISTS (SELECT FROM cms.media_asset) THEN
        RAISE EXCEPTION 'Disposable fixture guard failed or seed already applied';
    END IF;
END
$guard$;

INSERT INTO auth.users(id) VALUES ('87000000-0000-4000-8000-000000000001');
SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='private'
    AND table_name='admin_account' AND column_name='locator_envelope') AS has_locator \gset
\if :has_locator
INSERT INTO private.admin_account(id,auth_user_id,username_norm,enabled,disabled_at,locator_envelope,locator_key_id)
VALUES ('87000000-0000-4000-8000-000000000002','87000000-0000-4000-8000-000000000001',
    'fixture_private_owner',true,NULL,decode('01'||repeat('00',32),'hex'),'fixture');
\else
INSERT INTO private.admin_account(id,auth_user_id,username_norm,enabled,disabled_at)
VALUES ('87000000-0000-4000-8000-000000000002','87000000-0000-4000-8000-000000000001',
    'fixture_private_owner',true,NULL);
\endif
INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,idle_until,aal,
    encrypted_tokens,key_id)
VALUES ('87000000-0000-4000-8000-000000000003','87000000-0000-4000-8000-000000000002','session',
    sha256('fixture-private-session'::bytea),0,now()+interval '40 minutes',now()+interval '20 minutes',
    2,decode('00','hex'),'fixture-private-session');

-- These are only metadata fixtures. No corresponding provider objects exist.
INSERT INTO cms.media_asset(id,kind,original_filename,declared_mime_type,declared_byte_size,
    created_by,updated_by,intent_expires_at)
SELECT ('87000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
    CASE WHEN n<110 THEN 'image' ELSE 'cv' END,'fixture-private-filename-'||n,
    CASE WHEN n<110 THEN 'image/png' ELSE 'application/pdf' END,1,
    '87000000-0000-4000-8000-000000000002','87000000-0000-4000-8000-000000000002',now()+interval '1 hour'
FROM generate_series(101,113) n;
UPDATE cms.media_asset SET state='verifying',upload_received_at=now()
WHERE right(id::text,3) IN ('102','103','104','105','110','111','112','113');
UPDATE cms.media_asset SET state='ready',mime_type=declared_mime_type,
    byte_size=CASE WHEN right(id::text,3) IN ('104','111') THEN 36 ELSE 1 END,
    sha256=sha256(convert_to(id::text,'UTF8')),width=CASE WHEN kind='image' THEN 1 END,
    height=CASE WHEN kind='image' THEN 1 END,verified_at=now(),final_object_confirmed_at=now()
WHERE right(id::text,3) IN ('103','104','105','110','111','112','113');
UPDATE cms.media_asset SET permission_state='approved',publication_eligible=true
WHERE right(id::text,3) IN ('104','110','111','112');
UPDATE cms.media_asset SET permission_state='rejected' WHERE right(id::text,3) IN ('105','113');
UPDATE cms.media_asset SET state='failed' WHERE right(id::text,3)='106';
UPDATE cms.media_asset SET state='deleting' WHERE right(id::text,3) IN ('107','108');
UPDATE cms.media_asset SET state='deleted',deleted_at=now() WHERE right(id::text,3)='108';

INSERT INTO cms.cv_version(id,asset_id,locale_scope,version_label,created_by,archived_at)
SELECT ('87000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
    ('87000000-0000-4000-8000-'||lpad(asset::text,12,'0'))::uuid,scope,'fixture-private-cv-'||n,
    '87000000-0000-4000-8000-000000000002',CASE WHEN n=124 THEN now() END
FROM (VALUES (121,110,'shared'),(122,111,'en'),(123,112,'id'),(124,110,'shared'),(125,113,'en')) v(n,asset,scope);

DO $cv$
BEGIN
    IF cms.eligible_cv_asset('en') IS NOT NULL OR cms.eligible_cv_asset('id') IS NOT NULL THEN
        RAISE EXCEPTION 'Unassigned CV eligible';
    END IF;
    UPDATE cms.cv_activation SET cv_version_id='87000000-0000-4000-8000-000000000121',
        activated_at=now(),lock_version=lock_version+1;
    SET CONSTRAINTS ALL IMMEDIATE;
    IF cms.eligible_cv_asset('en') IS DISTINCT FROM '87000000-0000-4000-8000-000000000110'::uuid
        OR cms.eligible_cv_asset('id') IS DISTINCT FROM '87000000-0000-4000-8000-000000000110'::uuid THEN
        RAISE EXCEPTION 'Shared assignment mismatch';
    END IF;
    UPDATE cms.cv_activation SET cv_version_id=NULL,activated_at=NULL,withdrawn_at=now(),
        lock_version=lock_version+1 WHERE locale='en';
    IF cms.eligible_cv_asset('en') IS NOT NULL OR cms.eligible_cv_asset('id') IS NULL THEN
        RAISE EXCEPTION 'English withdrawal affected Indonesian slot';
    END IF;
    UPDATE cms.cv_activation SET cv_version_id=CASE locale WHEN 'en'
        THEN '87000000-0000-4000-8000-000000000122'::uuid ELSE '87000000-0000-4000-8000-000000000123'::uuid END,
        activated_at=now(),withdrawn_at=NULL,lock_version=lock_version+1;
    IF cms.eligible_cv_asset('en') IS DISTINCT FROM '87000000-0000-4000-8000-000000000111'::uuid
        OR cms.eligible_cv_asset('id') IS DISTINCT FROM '87000000-0000-4000-8000-000000000112'::uuid THEN
        RAISE EXCEPTION 'Locale-specific assignment mismatch';
    END IF;
    UPDATE cms.cv_activation SET cv_version_id=NULL,activated_at=NULL,withdrawn_at=now(),
        lock_version=lock_version+1 WHERE locale='id';
    IF cms.eligible_cv_asset('id') IS NOT NULL OR cms.eligible_cv_asset('en') IS NULL THEN
        RAISE EXCEPTION 'Indonesian withdrawal affected English slot';
    END IF;
    RAISE NOTICE 'PASS integrated CV assignments and both locale withdrawals';
END
$cv$;
SET CONSTRAINTS ALL DEFERRED;

-- Stable operation IDs plus generated profile/revision IDs from the real API.
DO $profile$
DECLARE
    owner_id constant uuid := '87000000-0000-4000-8000-000000000002';
    parent constant uuid := '87000000-0000-4000-8000-000000000003';
    digest constant bytea := sha256('fixture-private-session'::bytea);
    issued constant timestamptz := now();
    expires constant timestamptz := now()+interval '4 minutes';
    entity uuid;
    revision uuid;
    proof uuid;
    operation uuid;
    result jsonb;
    fingerprint bytea;
    step record;
    request_text text;
    history_result jsonb;
    response_en jsonb;
    response_id jsonb;
    lock_ver bigint;
    input_revision uuid;
    boundary_payload jsonb := jsonb_build_object('shared',jsonb_build_object('name',repeat('n',240)),
        'en',jsonb_build_object('headline',repeat('h',240),'intro',repeat('i',4000)),
        'id',jsonb_build_object('headline','Batas','intro','Contoh'));
BEGIN
    SET LOCAL SESSION AUTHORIZATION portfolio_cms_owner;
    IF NOT private.profile_payload_valid(boundary_payload,true)
        OR private.profile_payload_valid(jsonb_set(boundary_payload,'{en,intro}',to_jsonb(repeat('i',4001))),true)
        OR private.profile_payload_valid(boundary_payload #- '{en,intro}',true)
        OR private.profile_payload_valid(boundary_payload #- '{id,headline}',true)
        OR private.profile_payload_valid(boundary_payload || '{"unknown":true}',false)
        OR private.profile_payload_valid(jsonb_set(boundary_payload,'{en,intro}','"<b>fixture</b>"'),false)
        OR NOT private.profile_payload_valid(boundary_payload #- '{id,headline}',false) THEN
        RAISE EXCEPTION 'Bilingual boundary or draft validation mismatch';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS English/Indonesian completeness, boundaries, markup and unknown fields';
    FOR step IN SELECT * FROM (VALUES
        (1,'create',NULL::bigint,NULL::bigint,'{"shared":{"name":"Example Astronomer"},"en":{},"id":{}}'::jsonb),
        (2,'edit',0,0,'{"shared":{"name":"Example Astronomer"},"en":{"headline":"Stargazer","intro":"Public English fixture"},"id":{"headline":"Pengamat","intro":"Konten publik contoh"}}'),
        (3,'publish',1,1,NULL),
        (4,'start',NULL,2,NULL),
        (5,'edit',0,3,'{"shared":{"name":"Example Astronomer"},"en":{"headline":"Revised Stargazer","intro":"Public replacement"},"id":{"headline":"Pengamat Revisi","intro":"Publik revisi"}}'),
        (6,'publish',1,4,NULL),
        (7,'unpublish',NULL,5,NULL),
        (8,'archive',NULL,6,NULL),
        (9,'restore_archive',NULL,7,NULL),
        (10,'publish',0,8,NULL),
        (11,'start',NULL,9,NULL),
        (12,'edit',0,10,'{"shared":{"name":"Example Astronomer"},"en":{"headline":"fixture-private-draft","intro":"Private preview"},"id":{"headline":"Draf Privat","intro":"Belum publik"}}')
    ) AS plan(n,action,edit,lock,payload) LOOP
        operation := ('87000000-0000-4000-8000-'||lpad((200+step.n)::text,12,'0'))::uuid;
        proof := NULL;
        input_revision := CASE WHEN step.action IN ('edit','publish') THEN revision END;
        fingerprint := api.profile_fingerprint(step.action,entity,input_revision,step.edit,step.lock,
            CASE WHEN step.payload IS NOT NULL THEN 1 END,step.payload);
        IF step.action IN ('publish','unpublish','archive') THEN
            proof := ('87000000-0000-4000-8000-'||lpad((300+step.n)::text,12,'0'))::uuid;
            INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
                proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
            VALUES(proof,owner_id,'step_up',sha256(uuid_send(proof)),0,expires,parent,step.action,entity,operation,fingerprint,now());
        END IF;
        request_text := format('SELECT api.profile_mutate(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',
            step.action,parent,digest,proof,operation,fingerprint,issued,expires,operation,entity,input_revision,
            step.edit,step.lock,CASE WHEN step.payload IS NOT NULL THEN 1 END,step.payload);

        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        EXECUTE request_text INTO result;
        IF step.n=6 THEN
            EXECUTE request_text INTO history_result;
            IF history_result IS DISTINCT FROM result THEN RAISE EXCEPTION 'Replacement replay mismatch'; END IF;
        END IF;
        entity := (result->>'entityId')::uuid;
        revision := (result->>'draftRevisionId')::uuid;
        lock_ver := (result->>'lockVersion')::bigint;
        IF step.n=1 AND api.profile_admin_read(parent,digest,entity,false)->>'draftRevisionId' IS DISTINCT FROM revision::text THEN
            RAISE EXCEPTION 'Authorized initial draft absent';
        END IF;
        RESET SESSION AUTHORIZATION;
        SET LOCAL SESSION AUTHORIZATION projection_login;
        response_en := api.published_profile('en');
        response_id := api.published_profile('id');
        RESET SESSION AUTHORIZATION;
        IF step.n IN (1,2,7,8,9) AND (response_en->'data'<>'null' OR response_id->'data'<>'null') THEN
            RAISE EXCEPTION 'Private or withdrawn state visible, step %',step.n;
        END IF;
        IF step.n IN (3,4,5) AND (response_en#>>'{data,headline}' IS DISTINCT FROM 'Stargazer'
            OR response_id#>>'{data,headline}' IS DISTINCT FROM 'Pengamat') THEN
            RAISE EXCEPTION 'Original publication changed, step %',step.n;
        END IF;
        IF step.n IN (6,10,11,12) AND (response_en#>>'{data,headline}' IS DISTINCT FROM 'Revised Stargazer'
            OR response_id#>>'{data,headline}' IS DISTINCT FROM 'Pengamat Revisi') THEN
            RAISE EXCEPTION 'Replacement or restored publication mismatch, step %',step.n;
        END IF;
        IF response_en::text ~* 'fixture-private|actor_id|cookie_digest|original_filename|operation_id'
            OR response_id::text ~* 'fixture-private|actor_id|cookie_digest|original_filename|operation_id' THEN
            RAISE EXCEPTION 'Public response contains private metadata';
        END IF;
        IF proof IS NOT NULL AND NOT EXISTS (SELECT FROM private.admin_session WHERE id=proof AND consumed_at IS NOT NULL) THEN
            RAISE EXCEPTION 'Proof not consumed';
        END IF;
        IF (SELECT count(*) FROM private.audit_event a WHERE a.operation_id=operation)<>1
            OR (SELECT count(*) FROM private.content_operation o WHERE o.operation_id=operation)<>1 THEN
            RAISE EXCEPTION 'Audit or receipt mismatch, step %',step.n;
        END IF;
    END LOOP;
    IF lock_ver<>11 OR (SELECT generation FROM private.publication_control WHERE id)<>4 THEN
        RAISE EXCEPTION 'Final generation or lock version mismatch';
    END IF;
    INSERT INTO cms.revision_media(revision_id,asset_id,media_role)
    VALUES(revision,'87000000-0000-4000-8000-000000000104','profile_photo');
    RAISE NOTICE 'PASS integrated profile lifecycle and public isolation';
END
$profile$;
SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
