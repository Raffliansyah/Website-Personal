\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='15s';
DO $guard$
BEGIN
    IF session_user <> 'portfolio_test' OR host(inet_server_addr()) <> '127.0.0.1'
       OR to_regclass('fixture_control.marker') IS NULL OR EXISTS (SELECT FROM private.admin_account) THEN
        RAISE EXCEPTION 'Expected isolated media fixture';
    END IF;
END;
$guard$;
INSERT INTO auth.users(id) VALUES ('00000000-0000-4000-8000-000000000901');
INSERT INTO private.admin_account(id,auth_user_id,username_norm,enabled,disabled_at,locator_envelope,locator_key_id)
VALUES ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000901',
    'media_fixture',true,NULL,decode('01'||repeat('0a',32),'hex'),'fixture');
INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,idle_until,aal,recent_at,encrypted_tokens,key_id)
VALUES ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000000902',
    'session',decode(repeat('9a',32),'hex'),0,now()+interval '40 minutes',now()+interval '20 minutes',2,now(),decode('00','hex'),'fixture');

DO $suite$
DECLARE
    parent constant uuid := '00000000-0000-4000-8000-000000000903';
    digest constant bytea := decode(repeat('9a',32),'hex');
    image uuid;
    pdf uuid;
    project uuid;
    draft uuid;
    cv uuid;
    result jsonb;
    claim jsonb;
    proof uuid;
    proof_digest bytea := sha256(convert_to('test-proof','UTF8'));
    op uuid;
    hash bytea;
    now_at timestamptz;
    fixture_payload constant jsonb := '{"shared":{},"en":{"title":"Project","summary":"English"},"id":{"title":"Proyek","summary":"Indonesia"}}';
BEGIN
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    image := (api.asset_upload_begin(parent,digest,'image','photo.png','image/png',150)->>'id')::uuid;
    claim := api.asset_upload_claim(parent,digest,image);
    IF (claim->>'size')::bigint <> 150 OR NOT api.asset_upload_complete(parent,digest,image,(claim->>'epoch')::bigint,
        sha256(convert_to('image','UTF8')),10,10) THEN RAISE EXCEPTION 'Image upload lifecycle failed'; END IF;
    IF api.asset_upload_claim(parent,digest,image)->>'ready' IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'Upload completion was not idempotent';
    END IF;
    IF NOT api.asset_admin_change(parent,digest,image,'{"en":"Photo","id":"Foto"}','{}',false)
        OR api.asset_admin_list(parent,digest,0,'photo','image')->>'total' IS DISTINCT FROM '1'
        OR api.asset_admin_file(parent,digest,image)->>'mime' IS DISTINCT FROM 'image/png' THEN
        RAISE EXCEPTION 'Owner media catalog or preview failed';
    END IF;

    now_at := clock_timestamp();
    result := api.content_mutate('create',parent,digest,NULL,gen_random_uuid(),
        api.content_fingerprint('create','project',NULL,'media-fixture',NULL,NULL,NULL,1,0,fixture_payload),
        now_at,now_at+interval '1 minute',gen_random_uuid(),'project',NULL,'media-fixture',NULL,NULL,NULL,1,0,fixture_payload);
    project := (result->>'entityId')::uuid;
    draft := (result->>'draftRevisionId')::uuid;
    IF NOT api.asset_attach(parent,digest,project,0,image,'project_thumbnail',0)
        OR api.asset_attach(parent,digest,project,0,image,'project_gallery',1) THEN
        RAISE EXCEPTION 'Association or optimistic lock failed';
    END IF;
    BEGIN
        PERFORM api.asset_admin_change(parent,digest,image,'{}','{}',true);
        RAISE EXCEPTION 'Referenced media was archived';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.public_asset_file(image,NULL) IS NOT NULL THEN RAISE EXCEPTION 'Draft media leaked'; END IF;
    RESET SESSION AUTHORIZATION;

    op := gen_random_uuid(); proof := gen_random_uuid();
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    hash := api.content_fingerprint('publish','project',project,NULL,draft,0,1,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    PERFORM api.auth_step_up_create(proof,proof_digest,digest,'publish',project,op,hash);
    PERFORM api.auth_step_up_verify(proof,proof_digest,digest);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    now_at := clock_timestamp();
    PERFORM api.content_mutate('publish',parent,digest,proof,op,hash,now_at,now_at+interval '1 minute',
        gen_random_uuid(),'project',project,NULL,draft,0,1,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.public_asset_index('id')#>>'{images,0,alt}' IS DISTINCT FROM 'Foto'
      OR api.public_asset_file(image,NULL)->>'id' IS DISTINCT FROM image::text THEN
        RAISE EXCEPTION 'Published image was not accessible';
    END IF;
    RESET SESSION AUTHORIZATION;

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    pdf := (api.asset_upload_begin(parent,digest,'cv','cv.pdf','application/pdf',100)->>'id')::uuid;
    claim := api.asset_upload_claim(parent,digest,pdf);
    IF NOT api.asset_upload_complete(parent,digest,pdf,(claim->>'epoch')::bigint,sha256(convert_to('pdf','UTF8')),NULL,NULL) THEN
        RAISE EXCEPTION 'PDF finalization failed';
    END IF;
    cv := api.cv_admin_create(parent,digest,pdf,'shared','Fixture');
    hash := api.cv_fingerprint('publish',cv,'shared',0,0);
    RESET SESSION AUTHORIZATION;
    op := gen_random_uuid(); proof := gen_random_uuid(); proof_digest := sha256(uuid_send(proof));
    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    PERFORM api.auth_step_up_create(proof,proof_digest,digest,'publish',cv,op,hash);
    PERFORM api.auth_step_up_verify(proof,proof_digest,digest);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    IF NOT api.cv_admin_publish(parent,digest,'publish',cv,'shared',0,0,op,proof)
      OR jsonb_array_length(api.cv_admin_history(parent,digest)->'versions') <> 1 THEN
        RAISE EXCEPTION 'Shared CV activation or history failed';
    END IF;
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.public_asset_index('en')->>'cv' IS DISTINCT FROM pdf::text OR api.public_asset_file(pdf,'id') IS NULL
       OR api.public_asset_file(pdf,NULL) IS NOT NULL THEN RAISE EXCEPTION 'CV public access scope failed'; END IF;
    RESET SESSION AUTHORIZATION;

    op := gen_random_uuid(); proof := gen_random_uuid(); proof_digest := sha256(uuid_send(proof));
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    hash := api.cv_fingerprint('unpublish',cv,'shared',1,1);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    PERFORM api.auth_step_up_create(proof,proof_digest,digest,'unpublish',cv,op,hash);
    PERFORM api.auth_step_up_verify(proof,proof_digest,digest);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    IF NOT api.cv_admin_publish(parent,digest,'unpublish',cv,'shared',1,1,op,proof) THEN
        RAISE EXCEPTION 'Shared CV withdrawal failed';
    END IF;
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.public_asset_file(pdf,'id') IS NOT NULL THEN RAISE EXCEPTION 'Withdrawn CV leaked'; END IF;
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    now_at := clock_timestamp();
    result := api.content_mutate('start',parent,digest,NULL,gen_random_uuid(),
        api.content_fingerprint('start','project',project,NULL,NULL,NULL,2,NULL,NULL,NULL),
        now_at,now_at+interval '1 minute',gen_random_uuid(),'project',project,NULL,NULL,NULL,2,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    IF NOT EXISTS (SELECT FROM cms.revision_media WHERE revision_id=(result->>'draftRevisionId')::uuid AND asset_id=image) THEN
        RAISE EXCEPTION 'Starting a draft lost the published association';
    END IF;

    op := gen_random_uuid(); proof := gen_random_uuid(); proof_digest := sha256(uuid_send(proof));
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    hash := api.content_fingerprint('unpublish','project',project,NULL,NULL,NULL,3,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    PERFORM api.auth_step_up_create(proof,proof_digest,digest,'unpublish',project,op,hash);
    PERFORM api.auth_step_up_verify(proof,proof_digest,digest);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    now_at := clock_timestamp();
    PERFORM api.content_mutate('unpublish',parent,digest,proof,op,hash,now_at,now_at+interval '1 minute',
        gen_random_uuid(),'project',project,NULL,NULL,NULL,3,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.public_asset_file(image,NULL) IS NOT NULL THEN RAISE EXCEPTION 'Withdrawn image leaked'; END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS media claim, metadata, reference protection, draft copy, media publication/withdrawal, and shared CV activation/withdrawal';
END;
$suite$;
ROLLBACK;
