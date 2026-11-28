\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='10s';

DO $guard$
BEGIN
    IF current_database()<>'portfolio_05r_test' OR session_user<>'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM cms.entity) THEN
        RAISE EXCEPTION 'Expected fresh disposable CMS fixture';
    END IF;
END
$guard$;

INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-000000000101');
INSERT INTO private.admin_account(id,auth_user_id,username_norm,enabled,disabled_at,locator_envelope,locator_key_id)
VALUES ('00000000-0000-0000-0000-000000000111','00000000-0000-0000-0000-000000000101',
    'cms_fixture',true,NULL,decode('01'||repeat('00',32),'hex'),'fixture');
INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,idle_until,aal,
    encrypted_tokens,key_id)
VALUES ('00000000-0000-0000-0000-000000000121','00000000-0000-0000-0000-000000000111',
    'session',decode(repeat('ab',32),'hex'),0,now()+interval '40 minutes',
    now()+interval '20 minutes',2,decode('00','hex'),'fixture');

DO $suite$
DECLARE
    parent constant uuid:='00000000-0000-0000-0000-000000000121';
    digest constant bytea:=decode(repeat('ab',32),'hex');
    issued timestamptz:=clock_timestamp();
    expires timestamptz;
    corr uuid:=gen_random_uuid();
    op uuid:=gen_random_uuid();
    proof uuid;
    fingerprint bytea;
    project_payload jsonb:='{"shared":{"category":"personal","technologies":["React","TypeScript"],"featured":true,"displayOrder":1},"en":{"title":"Fixture project","summary":"English summary","features":["Feature one"]},"id":{"title":"Proyek fixture","summary":"Ringkasan Indonesia","features":["Fitur satu"]}}';
    unsafe_payload jsonb;
    result jsonb;
    entity_id uuid;
    revision_id uuid;
    generation bigint;
    content jsonb;
    dashboard jsonb;
    listing jsonb;
    history jsonb;
BEGIN
    expires:=issued+interval '4 minutes';
    fingerprint:=api.content_fingerprint('create','project',NULL,'fixture-project',NULL,NULL,NULL,1,1,project_payload);
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result:=api.content_mutate('create',parent,digest,NULL,op,fingerprint,issued,expires,corr,
        'project',NULL,'fixture-project',NULL,NULL,NULL,1,1,project_payload);
    RESET SESSION AUTHORIZATION;
    entity_id:=(result->>'entityId')::uuid;
    revision_id:=(result->>'draftRevisionId')::uuid;
    IF entity_id IS NULL OR revision_id IS NULL OR result->>'kind'<>'project' THEN
        RAISE EXCEPTION 'CMS create returned an invalid receipt';
    END IF;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    content:=api.published_content('en');
    RESET SESSION AUTHORIZATION;
    IF jsonb_array_length(content->'data')<>0 THEN
        RAISE EXCEPTION 'Draft content became publicly visible';
    END IF;
    RAISE NOTICE 'PASS generic entity creation remains draft-only';

    unsafe_payload:=jsonb_set(project_payload,'{en,title}','"<script>bad</script>"'::jsonb);
    fingerprint:=api.content_fingerprint('edit','project',entity_id,NULL,revision_id,0,0,1,1,unsafe_payload);
    BEGIN
        SET LOCAL SESSION AUTHORIZATION cms_operation_login;
        PERFORM api.content_mutate('edit',parent,digest,NULL,gen_random_uuid(),fingerprint,issued,expires,
            gen_random_uuid(),'project',entity_id,NULL,revision_id,0,0,1,1,unsafe_payload);
        RAISE EXCEPTION 'Unsafe markup was accepted';
    EXCEPTION WHEN invalid_parameter_value THEN
        RESET SESSION AUTHORIZATION;
        RAISE NOTICE 'PASS markup-like content rejected by database validation';
    END;

    project_payload:=jsonb_set(project_payload,'{en,summary}','"Updated English summary"'::jsonb);
    op:=gen_random_uuid();
    corr:=gen_random_uuid();
    fingerprint:=api.content_fingerprint('edit','project',entity_id,NULL,revision_id,0,0,1,1,project_payload);
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result:=api.content_mutate('edit',parent,digest,NULL,op,fingerprint,issued,expires,corr,
        'project',entity_id,NULL,revision_id,0,0,1,1,project_payload);
    RESET SESSION AUTHORIZATION;
    IF (result->>'lockVersion')::bigint<>1 OR (result->>'editVersion')::bigint<>1 THEN
        RAISE EXCEPTION 'Draft optimistic concurrency versions did not advance';
    END IF;

    op:=gen_random_uuid();
    corr:=gen_random_uuid();
    fingerprint:=api.content_fingerprint('publish','project',entity_id,NULL,revision_id,1,1,NULL,NULL,NULL);
    proof:=gen_random_uuid();
    issued:=clock_timestamp();
    expires:=issued+interval '4 minutes';
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
    VALUES(proof,'00000000-0000-0000-0000-000000000111','step_up',
        sha256(uuid_send(proof)),0,expires,parent,'publish',entity_id,op,fingerprint,issued);
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result:=api.content_mutate('publish',parent,digest,proof,op,fingerprint,issued,expires,corr,
        'project',entity_id,NULL,revision_id,1,1,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    generation:=(result->>'publicationGeneration')::bigint;
    IF generation<>1 OR result->>'publishedRevisionId'<>revision_id::text THEN
        RAISE EXCEPTION 'Publish receipt or generation is incorrect';
    END IF;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    content:=api.published_content('en');
    RESET SESSION AUTHORIZATION;
    IF jsonb_array_length(content->'data')<>1 OR content #>> '{data,0,data,en,title}'<>'Fixture project' THEN
        RAISE EXCEPTION 'Published content projection is missing or malformed';
    END IF;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    IF api.content_mutate('publish',parent,digest,proof,op,fingerprint,issued,expires,corr,
        'project',entity_id,NULL,revision_id,1,1,NULL,NULL,NULL) IS DISTINCT FROM result THEN
        RAISE EXCEPTION 'Exact publication retry was not idempotent';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS proof-bound publication, generation advance, projection, and exact replay';

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    content:=api.content_admin_read(parent,digest,entity_id,false);
    dashboard:=api.cms_admin_dashboard(parent,digest);
    RESET SESSION AUTHORIZATION;
    IF content->>'kind'<>'project' OR dashboard #>> '{counts,projects}'<>'1'
        OR (dashboard #>> '{counts,published}')::integer<>1 THEN
        RAISE EXCEPTION 'Admin read or dashboard summary is incorrect';
    END IF;
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    listing:=api.content_admin_list(parent,digest,'project','Fixture project',20,0);
    history:=api.content_admin_read(parent,digest,entity_id,true);
    RESET SESSION AUTHORIZATION;
    IF (listing->>'total')::integer<>1 OR jsonb_array_length(history)<>1 THEN
        RAISE EXCEPTION 'Admin list or revision history is incorrect';
    END IF;
    RAISE NOTICE 'PASS owner-scoped admin read, list, revision history, and live dashboard counts';

    op:=gen_random_uuid();
    corr:=gen_random_uuid();
    issued:=clock_timestamp();
    expires:=issued+interval '4 minutes';
    fingerprint:=api.content_fingerprint('unpublish','project',entity_id,NULL,NULL,NULL,2,NULL,NULL,NULL);
    proof:=gen_random_uuid();
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
    VALUES(proof,'00000000-0000-0000-0000-000000000111','step_up',
        sha256(uuid_send(proof)),0,expires,parent,'unpublish',entity_id,op,fingerprint,issued);
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result:=api.content_mutate('unpublish',parent,digest,proof,op,fingerprint,issued,expires,corr,
        'project',entity_id,NULL,NULL,NULL,2,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    content:=api.published_content('en');
    RESET SESSION AUTHORIZATION;
    IF (result->>'publicationGeneration')::bigint<>2 OR jsonb_array_length(content->'data')<>0 THEN
        RAISE EXCEPTION 'Unpublish did not withdraw public content';
    END IF;

    op:=gen_random_uuid();
    corr:=gen_random_uuid();
    issued:=clock_timestamp();
    expires:=issued+interval '4 minutes';
    fingerprint:=api.content_fingerprint('archive','project',entity_id,NULL,NULL,NULL,3,NULL,NULL,NULL);
    proof:=gen_random_uuid();
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
    VALUES(proof,'00000000-0000-0000-0000-000000000111','step_up',
        sha256(uuid_send(proof)),0,expires,parent,'archive',entity_id,op,fingerprint,issued);
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result:=api.content_mutate('archive',parent,digest,proof,op,fingerprint,issued,expires,corr,
        'project',entity_id,NULL,NULL,NULL,3,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    IF (result->>'lockVersion')::bigint<>4 THEN
        RAISE EXCEPTION 'Archive did not advance publication lock';
    END IF;

    op:=gen_random_uuid();
    corr:=gen_random_uuid();
    issued:=clock_timestamp();
    expires:=issued+interval '4 minutes';
    fingerprint:=api.content_fingerprint('restore_archive','project',entity_id,NULL,NULL,NULL,4,NULL,NULL,NULL);
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result:=api.content_mutate('restore_archive',parent,digest,NULL,op,fingerprint,issued,expires,corr,
        'project',entity_id,NULL,NULL,NULL,4,NULL,NULL,NULL);
    RESET SESSION AUTHORIZATION;
    revision_id:=(result->>'draftRevisionId')::uuid;
    IF (result->>'lockVersion')::bigint<>5 OR revision_id IS NULL THEN
        RAISE EXCEPTION 'Archive restore did not create an isolated draft';
    END IF;

    op:=gen_random_uuid();
    corr:=gen_random_uuid();
    issued:=clock_timestamp();
    expires:=issued+interval '4 minutes';
    fingerprint:=api.content_fingerprint('reorder','project',entity_id,NULL,revision_id,NULL,5,NULL,9,NULL);
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result:=api.content_mutate('reorder',parent,digest,NULL,op,fingerprint,issued,expires,corr,
        'project',entity_id,NULL,revision_id,NULL,5,NULL,9,NULL);
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    content:=api.published_content('en');
    RESET SESSION AUTHORIZATION;
    IF (result->>'lockVersion')::bigint<>6 OR jsonb_array_length(content->'data')<>0 THEN
        RAISE EXCEPTION 'Restore or reorder republished withdrawn content';
    END IF;
    RAISE NOTICE 'PASS unpublish, proof-bound archive, restore-to-draft, reorder, and withdrawn projection';

    unsafe_payload := '{"shared":{},"en":{"title":"About","body":"English"},"id":{"title":"Tentang","body":"Indonesia"}}';
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    fingerprint := api.content_fingerprint('create','about',NULL,NULL,NULL,NULL,NULL,1,0,unsafe_payload);
    result := api.content_mutate('create',parent,digest,NULL,gen_random_uuid(),fingerprint,issued,expires,
        gen_random_uuid(),'about',NULL,NULL,NULL,NULL,NULL,1,0,unsafe_payload);
    IF result->>'kind' IS DISTINCT FROM 'about' OR result->>'draftRevisionId' IS NULL THEN
        RAISE EXCEPTION 'Non-project draft creation without slug failed';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS non-project content can be drafted without a slug';

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    IF api.cms_asset_admin_list(parent,digest,'media')->>'total' IS DISTINCT FROM '0'
        OR api.cms_asset_admin_list(parent,digest,'cv')->>'total' IS DISTINCT FROM '0' THEN
        RAISE EXCEPTION 'Expected an empty owner-scoped asset catalog';
    END IF;
    RESET SESSION AUTHORIZATION;
    IF has_function_privilege('projection_login','api.cms_asset_admin_list(uuid,bytea,text)','EXECUTE')
        OR has_function_privilege('anon','api.cms_asset_admin_list(uuid,bytea,text)','EXECUTE') THEN
        RAISE EXCEPTION 'Private asset catalog granted to public roles';
    END IF;
    RAISE NOTICE 'PASS owner-scoped Media/CV metadata and public denial';

    unsafe_payload := '{"shared":{"category":"frontend"},"en":{"name":"Fixture skill"},"id":{"name":"Keahlian fixture"}}';
    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    result := api.import_portfolio_draft(parent,digest,'portfolio-v2:skill:fixture','skill',NULL,0,unsafe_payload);
    IF result->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'Import did not create a draft'; END IF;
    result := api.import_portfolio_draft(parent,digest,'portfolio-v2:skill:fixture','skill',NULL,0,unsafe_payload);
    IF result->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Import retry created another entry'; END IF;
    RESET SESSION AUTHORIZATION;
    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF jsonb_array_length(api.published_content('en')->'data') <> 0 THEN
        RAISE EXCEPTION 'Imported drafts were publicly visible';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS import is draft-only and retry is idempotent';
END
$suite$;

ROLLBACK;
