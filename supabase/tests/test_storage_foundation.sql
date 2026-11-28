-- Synthetic only. Run with psql ON_ERROR_STOP against the disposable 05R cluster.
BEGIN;
SET LOCAL statement_timeout='10s';
DO $fixture$
DECLARE
    actor uuid := gen_random_uuid();
    auth_id uuid := gen_random_uuid();
    entity uuid := gen_random_uuid();
    sealed uuid := gen_random_uuid();
    editable uuid := gen_random_uuid();
    image uuid := gen_random_uuid();
    second_image uuid := gen_random_uuid();
    pdf uuid := gen_random_uuid();
    deleting uuid := gen_random_uuid();
    pending uuid := gen_random_uuid();
    failed_pdf uuid := gen_random_uuid();
    deleted_pdf uuid := gen_random_uuid();
    shared uuid := gen_random_uuid();
    english uuid := gen_random_uuid();
    parent uuid := gen_random_uuid();
    proof uuid := gen_random_uuid();
    cv_proof uuid := gen_random_uuid();
    project uuid := gen_random_uuid();
    project_revision uuid := gen_random_uuid();
    operation uuid := gen_random_uuid();
    fp bytea;
    draft jsonb := '{"shared":{},"en":{},"id":{}}';
    test record;
BEGIN
    IF current_database()<>'portfolio_05r_test' OR session_user<>'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR EXISTS (SELECT FROM auth.users) THEN RAISE EXCEPTION 'Expected empty disposable database'; END IF;
    INSERT INTO auth.users VALUES (auth_id);
    INSERT INTO private.admin_account(id,auth_user_id,username_norm)
        VALUES (actor,auth_id,'storagefixture');
    IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema='private'
        AND table_name='admin_account' AND column_name='locator_envelope') THEN
        UPDATE private.admin_account SET locator_envelope=decode('01'||repeat('00',32),'hex'),locator_key_id='fixture';
    END IF;
    UPDATE private.admin_account SET enabled=true,disabled_at=NULL;
    INSERT INTO cms.entity(id,kind) VALUES (entity,'profile');
    INSERT INTO cms.revision(id,entity_id,version,state,schema_version,payload,actor_id)
        VALUES (sealed,entity,1,'draft',1,draft,actor);
    INSERT INTO cms.publication_state(entity_id,draft_revision_id) VALUES (entity,sealed);

    INSERT INTO cms.media_asset(id,kind,original_filename,declared_mime_type,declared_byte_size,
        created_by,updated_by,intent_expires_at)
    SELECT id,kind,'fixture',mime,1,actor,actor,now()+interval '1 hour'
    FROM (VALUES (image,'image','image/png'),(second_image,'image','image/png'),
        (pdf,'cv','application/pdf'),(deleting,'image','image/png'),(pending,'image','image/png')) v(id,kind,mime);
    UPDATE cms.media_asset SET state='verifying',upload_received_at=now() WHERE id<>deleting;
    UPDATE cms.media_asset SET state='ready',mime_type=declared_mime_type,byte_size=1,
        sha256=sha256('fixture'::bytea),width=CASE WHEN kind='image' THEN 1 END,
        height=CASE WHEN kind='image' THEN 1 END,verified_at=now(),final_object_confirmed_at=now(),
        permission_state='approved',publication_eligible=true
    WHERE id IN (image,second_image,pdf);
    UPDATE cms.media_asset SET state='deleting' WHERE id=deleting;
    IF NOT EXISTS (SELECT FROM cms.media_asset WHERE id=image AND state='ready'
        AND bucket_id='portfolio-media' AND object_key='v1/'||image::text||'/original') THEN
        RAISE EXCEPTION 'Asset finalization fixture did not reach ready';
    END IF;
    RAISE NOTICE 'PASS 01 metadata lifecycle and generated immutable key';

    INSERT INTO cms.revision_media(revision_id,asset_id,media_role) VALUES (sealed,image,'profile_photo');
    UPDATE cms.revision SET state='checkpoint',sealed_at=now() WHERE id=sealed;
    INSERT INTO cms.revision(id,entity_id,base_revision_id,version,state,schema_version,payload,actor_id)
        VALUES (editable,entity,sealed,2,'draft',1,draft,actor);
    UPDATE cms.publication_state SET draft_revision_id=editable WHERE entity_id=entity;
    INSERT INTO cms.revision_media(revision_id,asset_id,media_role) VALUES (editable,second_image,'profile_photo');

    INSERT INTO cms.cv_version(id,asset_id,locale_scope,version_label,created_by)
        VALUES (shared,pdf,'shared','shared fixture',actor),(english,pdf,'en','english fixture',actor);
    IF cms.eligible_cv_asset('en') IS NOT NULL THEN RAISE EXCEPTION 'Historical CV exposed'; END IF;
    RAISE NOTICE 'PASS 28 historical CV not eligible';

    INSERT INTO cms.media_asset(id,kind,original_filename,declared_mime_type,declared_byte_size,
        created_by,updated_by,intent_expires_at)
    SELECT id,'cv','invalid-fixture.pdf','application/pdf',1,actor,actor,now()+interval '1 hour'
    FROM (VALUES (failed_pdf),(deleted_pdf)) v(id);
    UPDATE cms.media_asset SET state='failed' WHERE id=failed_pdf;
    UPDATE cms.media_asset SET state='deleting' WHERE id=deleted_pdf;
    UPDATE cms.media_asset SET state='deleted',deleted_at=now() WHERE id=deleted_pdf;
    FOR test IN SELECT * FROM (VALUES (failed_pdf),(deleted_pdf)) v(asset) LOOP
        BEGIN
            INSERT INTO cms.cv_version(asset_id,locale_scope,version_label,created_by)
                VALUES(test.asset,'en','invalid fixture',actor);
            RAISE EXCEPTION 'Invalid PDF entered CV history';
        EXCEPTION WHEN foreign_key_violation THEN NULL;
        END;
    END LOOP;
    RAISE NOTICE 'PASS 16 failed and deleted PDFs cannot enter the active delivery chain';

    FOR test IN SELECT * FROM (VALUES
        ('02a', $stmt$INSERT INTO cms.media_asset(id,kind,object_key,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at) VALUES (gen_random_uuid(),'image','../bad','x','image/png',1,$1,$1,now()+interval '1 hour')$stmt$, '428C9'),
        ('02b', $stmt$INSERT INTO cms.media_asset(kind,bucket_id,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at) VALUES ('image','bad','x','image/png',1,$1,$1,now()+interval '1 hour')$stmt$, '428C9'),
        ('02c', $stmt$INSERT INTO cms.media_asset(kind,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at) VALUES ('image','../name','image/png',1,$1,$1,now()+interval '1 hour')$stmt$, '23514'),
        ('03', $stmt$INSERT INTO cms.media_asset(id,kind,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at) VALUES ($2,'image','other','image/png',1,$1,$1,now()+interval '1 hour')$stmt$, '23505'),
        ('04', $stmt$INSERT INTO cms.media_asset(kind,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at) VALUES ('image','vector.svg','image/svg+xml',1,$1,$1,now()+interval '1 hour')$stmt$, '23514'),
        ('05', $stmt$INSERT INTO cms.media_asset(kind,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at) VALUES ('cv','large.pdf','application/pdf',10000001,$1,$1,now()+interval '1 hour')$stmt$, '23514'),
        ('06', $stmt$UPDATE cms.media_asset SET state='ready',verified_at=now(),final_object_confirmed_at=now(),mime_type='image/png',byte_size=1,width=1,height=1,sha256=decode('ab','hex') WHERE id=$3$stmt$, '23514'),
        ('07', $stmt$UPDATE cms.media_asset SET state='pending' WHERE id=$2$stmt$, '23514'),
        ('08', $stmt$UPDATE cms.media_asset SET state='ready' WHERE id=$3$stmt$, '23514'),
        ('10', $stmt$UPDATE cms.media_asset SET sha256=sha256('replacement'::bytea) WHERE id=$2$stmt$, '23514'),
        ('18', $stmt$INSERT INTO cms.revision_media(revision_id,asset_id,media_role) VALUES (gen_random_uuid(),$2,'profile_photo')$stmt$, '23503'),
        ('19', $stmt$INSERT INTO cms.revision_media(revision_id,asset_id,media_role) VALUES ($4,$2,'profile_photo')$stmt$, '23514'),
        ('20', $stmt$UPDATE cms.revision_media SET alt='{}' WHERE revision_id=$4$stmt$, '23514'),
        ('21', $stmt$DELETE FROM cms.revision_media WHERE revision_id=$4$stmt$, '23514'),
        ('22a', $stmt$UPDATE cms.revision_media SET revision_id=$5 WHERE revision_id=$4$stmt$, '23514'),
        ('22b', $stmt$UPDATE cms.revision_media SET revision_id=$4 WHERE revision_id=$5$stmt$, '23514'),
        ('23', $stmt$INSERT INTO cms.cv_version(asset_id,locale_scope,version_label,created_by) VALUES ($2,'en','wrong',$1)$stmt$, '23503'),
        ('24', $stmt$UPDATE cms.cv_activation SET cv_version_id=$7,activated_at=now(),lock_version=lock_version+1 WHERE locale='id'$stmt$, '23514'),
        ('25a', $stmt$UPDATE cms.cv_activation SET cv_version_id=$8,activated_at=now(),lock_version=lock_version+1 WHERE locale='en'; SET CONSTRAINTS ALL IMMEDIATE$stmt$, '23514'),
        ('29a', $stmt$UPDATE cms.media_asset SET state='deleting',publication_eligible=false WHERE id=$2$stmt$, '23503'),
        ('29b', $stmt$DELETE FROM cms.media_asset WHERE id=$2$stmt$, '23514'),
        ('30', $stmt$UPDATE cms.revision_media SET asset_id=$6 WHERE revision_id=$5$stmt$, '23503'),
        ('gap sealed to draft', $stmt$UPDATE cms.revision SET state='draft',sealed_at=NULL WHERE id=$4$stmt$, '23514'),
        ('gap cyclic lineage', $stmt$UPDATE cms.revision SET base_revision_id=$5 WHERE id=$4$stmt$, '23514')
    ) c(label,statement,expected) LOOP
        BEGIN
            EXECUTE test.statement USING actor,image,pending,sealed,editable,deleting,english,shared;
            RAISE EXCEPTION 'Expected failure: %',test.label;
        EXCEPTION WHEN OTHERS THEN
            IF SQLSTATE<>test.expected THEN RAISE; END IF;
            RAISE NOTICE 'PASS % (%)',test.label,SQLSTATE;
        END;
    END LOOP;

    UPDATE cms.cv_activation SET cv_version_id=shared,activated_at=now(),lock_version=lock_version+1;
    SET CONSTRAINTS ALL IMMEDIATE;
    IF cms.eligible_cv_asset('en') IS DISTINCT FROM pdf OR cms.eligible_cv_asset('id') IS DISTINCT FROM pdf THEN
        RAISE EXCEPTION 'Shared slots inconsistent';
    END IF;
    RAISE NOTICE 'PASS 25 shared activation and eligible active delivery';
    BEGIN
        UPDATE cms.cv_version SET archived_at=now() WHERE id=shared;
        RAISE EXCEPTION 'Active CV archived';
    EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS 26 active archive denied';
    END;
    BEGIN
        UPDATE cms.media_asset SET permission_state='rejected',publication_eligible=false WHERE id=pdf;
        IF cms.eligible_cv_asset('en') IS NOT NULL OR cms.eligible_cv_asset('id') IS NOT NULL THEN
            RAISE EXCEPTION 'Rejected permission exposed PDF';
        END IF;
        RAISE EXCEPTION USING ERRCODE='P0009',MESSAGE='Rollback test permission';
    EXCEPTION WHEN SQLSTATE 'P0009' THEN RAISE NOTICE 'PASS 15 permission rejection fails closed';
    END;
    UPDATE cms.cv_activation SET cv_version_id=NULL,activated_at=NULL,withdrawn_at=now(),
        lock_version=lock_version+1 WHERE locale='id';
    IF cms.eligible_cv_asset('id') IS NOT NULL OR cms.eligible_cv_asset('en') IS DISTINCT FROM pdf THEN
        RAISE EXCEPTION 'Withdrawal leaked fallback or removed other locale';
    END IF;
    RAISE NOTICE 'PASS 27 per-locale withdrawal with no fallback';

    FOR test IN SELECT * FROM (VALUES
        ('09','cms_operation_login','UPDATE cms.media_asset SET state=''ready'''),
        ('11','projection_login','SELECT sha256 FROM cms.media_asset'),
        ('11b','authenticated','SELECT * FROM cms.cv_activation'),
        ('12','cms_operation_login','SET ROLE portfolio_projection_owner'),
        ('13-14','projection_login','SELECT * FROM cms.revision_media')
    ) c(label,actor_name,statement) LOOP
        BEGIN
            EXECUTE format('SET LOCAL SESSION AUTHORIZATION %I',test.actor_name);
            EXECUTE test.statement;
            RAISE EXCEPTION 'Expected storage privilege denial: %',test.label;
        EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS % ACL denial',test.label;
        END;
    END LOOP;

    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,idle_until,aal,
        encrypted_tokens,key_id)
        VALUES(parent,actor,'session',sha256(uuid_send(parent)),0,now()+interval '1 hour',
            now()+interval '30 minutes',2,decode('00','hex'),'fixture');
    fp := api.profile_fingerprint('publish',entity,editable,0,0,NULL,NULL);
    INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
        proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
    VALUES(cv_proof,actor,'step_up',sha256(uuid_send(cv_proof)),0,now()+interval '4 minutes',
        parent,'publish',entity,operation,fp,now());
    BEGIN
        UPDATE private.admin_session SET proof_action='cv_activate' WHERE id=cv_proof;
        RAISE EXCEPTION 'Profile proof repurposed for CV action';
    EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS 32 CV action rejected by proof scope';
    END;

    IF to_regprocedure('private.guard_content_revision()') IS NOT NULL THEN
        SET CONSTRAINTS ALL DEFERRED;
        INSERT INTO cms.entity(id,kind,slug) VALUES (project,'project','unpublished-fixture');
        INSERT INTO cms.revision(id,entity_id,version,state,schema_version,payload,actor_id)
            VALUES(project_revision,project,1,'draft',1,
                '{"shared":{},"en":{"title":"Fixture","summary":"Fixture"},"id":{"title":"Fixture","summary":"Fixture"}}',
                actor);
        INSERT INTO cms.publication_state(entity_id,draft_revision_id) VALUES (project,project_revision);
        SET CONSTRAINTS ALL IMMEDIATE;
        fp := api.profile_fingerprint('publish',project,editable,0,0,NULL,NULL);
        INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
            proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
        VALUES(proof,actor,'step_up',sha256(uuid_send(proof)),0,now()+interval '4 minutes',
            parent,'publish',project,operation,fp,now());
        BEGIN
            SET LOCAL SESSION AUTHORIZATION cms_operation_login;
            PERFORM api.profile_mutate('publish',parent,sha256(uuid_send(parent)),proof,operation,fp,
                now(),now()+interval '4 minutes',gen_random_uuid(),project,editable,0,0,NULL,NULL);
            RAISE EXCEPTION 'Non-profile publish succeeded';
        EXCEPTION WHEN no_data_found THEN RAISE NOTICE 'PASS gap non-profile publication rejected';
        END;
    END IF;
END
$fixture$;
ROLLBACK;
