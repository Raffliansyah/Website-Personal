-- Preserve the existing capability and proof checks while allowing non-project
-- content to be created without a slug.
SET LOCAL search_path = pg_catalog;
SELECT set_config('portfolio.cms_009_migration_role', current_user::text, true);
GRANT portfolio_cms_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA api TO portfolio_cms_owner;
SET LOCAL ROLE portfolio_cms_owner;

CREATE OR REPLACE FUNCTION api.content_mutate(p_action text, p_parent uuid, p_digest bytea, p_proof uuid,
    p_operation uuid, p_fingerprint bytea, p_issued timestamptz, p_expires timestamptz,
    p_correlation uuid, p_kind text, p_target uuid, p_slug text, p_revision uuid, p_edit bigint,
    p_lock bigint, p_schema integer, p_sort integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_actor uuid;
    v_epoch bigint;
    v_sensitive boolean := p_action IN ('publish','unpublish','archive');
    v_scope text := coalesce(p_target::text,'kind:'||p_kind);
    v_now timestamptz;
    v_proof_expiry timestamptz;
    v_proof_consumed timestamptz;
    v_saved_fingerprint bytea;
    v_result jsonb;
    v_entity cms.entity%ROWTYPE;
    v_state cms.publication_state%ROWTYPE;
    v_revision cms.revision%ROWTYPE;
    v_source cms.revision%ROWTYPE;
    v_new uuid;
    v_generation bigint;
    v_audit text;
    v_visible_change boolean := false;
BEGIN
    v_actor := private.profile_actor(p_parent,p_digest);
    SELECT session_epoch INTO STRICT v_epoch FROM private.admin_account WHERE id = v_actor;
    IF p_action IS NULL OR p_action NOT IN ('create','edit','publish','unpublish','archive',
        'restore_archive','start','restore_revision','reorder')
        OR p_kind IS NULL OR p_kind NOT IN ('about','experience','education','project','skill',
            'skill_category','certification','organization','contact','site')
        OR p_operation IS NULL OR p_correlation IS NULL OR p_issued IS NULL OR p_expires IS NULL
        OR NOT isfinite(p_issued) OR NOT isfinite(p_expires) OR p_expires <= p_issued
        OR p_expires > p_issued + interval '5 minutes'
        OR p_issued > clock_timestamp() OR p_expires <= clock_timestamp()
        OR p_lock < 0 OR p_edit < 0 OR p_sort < 0 OR p_schema < 1
        OR (p_action = 'create') <> (p_target IS NULL)
        OR (p_action = 'create') <> (p_lock IS NULL)
        OR (p_action IN ('create','edit')) <> (p_payload IS NOT NULL)
        OR (p_action IN ('create','edit')) <> (p_schema IS NOT NULL)
        OR (p_action IN ('edit','publish','restore_revision','reorder')) <> (p_revision IS NOT NULL)
        OR (p_action IN ('edit','publish')) <> (p_edit IS NOT NULL)
        OR (p_action IN ('create','edit','reorder')) <> (p_sort IS NOT NULL)
        OR (p_action = 'create' AND p_kind = 'project') <> (p_slug IS NOT NULL)
        OR v_sensitive <> (p_proof IS NOT NULL) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid or expired operation';
    END IF;
    IF p_fingerprint IS DISTINCT FROM api.content_fingerprint(p_action,p_kind,p_target,p_slug,
        p_revision,p_edit,p_lock,p_schema,p_sort,p_payload) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Request fingerprint mismatch';
    END IF;
    IF v_sensitive THEN
        SELECT s.expires_at,s.consumed_at INTO v_proof_expiry,v_proof_consumed
        FROM private.admin_session s JOIN private.admin_account a ON a.id=s.owner_id
        WHERE s.id=p_proof AND s.kind='step_up' AND s.owner_id=v_actor
            AND s.owner_epoch=a.session_epoch AND s.proof_parent_id=p_parent
            AND s.proof_action=p_action AND s.proof_target=p_target
            AND s.proof_operation=p_operation AND s.proof_fingerprint=p_fingerprint
            AND s.proof_verified_at<=clock_timestamp() AND s.revoked_at IS NULL
            AND s.expires_at>clock_timestamp() FOR UPDATE OF s;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Step-up required'; END IF;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_operation::text,5371005));
    PERFORM private.profile_actor(p_parent,p_digest);
    IF p_expires<=clock_timestamp() OR (v_sensitive AND v_proof_expiry<=clock_timestamp()) THEN
        RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Authorization expired';
    END IF;
    SELECT fingerprint,result INTO v_saved_fingerprint,v_result FROM private.content_operation
    WHERE owner_id=v_actor AND operation_id=p_operation;
    IF FOUND THEN
        IF v_saved_fingerprint IS DISTINCT FROM p_fingerprint OR
            (v_sensitive AND v_proof_consumed IS NULL) OR NOT EXISTS (
                SELECT FROM private.content_operation o WHERE o.owner_id=v_actor AND o.operation_id=p_operation
                    AND o.action=p_action AND o.target_scope=v_scope
                    AND o.parent_session_id=p_parent AND o.parent_epoch=v_epoch
                    AND o.step_up_id IS NOT DISTINCT FROM p_proof
                    AND o.issued_at=p_issued AND o.expires_at=p_expires) THEN
            RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Operation conflict';
        END IF;
        RETURN v_result;
    END IF;
    IF v_proof_consumed IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Step-up required';
    END IF;
    IF v_sensitive THEN
        SELECT generation INTO STRICT v_generation FROM private.publication_control WHERE id FOR UPDATE;
    END IF;
    IF p_action <> 'create' THEN
        SELECT * INTO v_entity FROM cms.entity WHERE id=p_target AND kind=p_kind AND purged_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='Content unavailable'; END IF;
        SELECT * INTO v_state FROM cms.publication_state WHERE entity_id=p_target FOR UPDATE;
        IF NOT FOUND OR v_state.lock_version<>p_lock OR
            (p_action='restore_archive') <> (v_state.archived_at IS NOT NULL) THEN
            RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Publication state conflict';
        END IF;
        IF v_state.draft_revision_id IS NOT NULL THEN
            SELECT * INTO v_revision FROM cms.revision WHERE id=v_state.draft_revision_id FOR UPDATE;
        END IF;
        IF p_action IN ('edit','publish','reorder') AND
            (v_revision.id IS DISTINCT FROM p_revision OR
                (p_action IN ('edit','publish') AND v_revision.edit_version IS DISTINCT FROM p_edit)) THEN
            RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Draft conflict';
        END IF;
        IF p_action IN ('start','restore_revision','restore_archive') AND v_revision.id IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Working draft already exists';
        END IF;
    END IF;
    PERFORM private.profile_actor(p_parent,p_digest);
    v_now:=clock_timestamp();
    IF p_expires<=v_now OR (v_sensitive AND v_proof_expiry<=v_now) THEN
        RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Authorization expired';
    END IF;
    IF p_action IN ('create','edit') AND
        (p_schema<>1 OR NOT private.cms_payload_valid(p_kind,p_payload,false)) THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid content payload';
    END IF;

    CASE p_action
    WHEN 'create' THEN
        INSERT INTO cms.entity(kind,slug) VALUES(p_kind,p_slug) RETURNING id INTO p_target;
        INSERT INTO cms.revision(entity_id,version,state,schema_version,payload,sort_order,actor_id)
            VALUES(p_target,1,'draft',1,p_payload,p_sort,v_actor) RETURNING id INTO v_new;
        INSERT INTO cms.publication_state(entity_id,draft_revision_id)
            VALUES(p_target,v_new);
        v_audit:='entity.created';
    WHEN 'edit' THEN
        UPDATE cms.revision SET payload=p_payload,sort_order=p_sort,edit_version=edit_version+1,updated_at=v_now
            WHERE id=p_revision;
        v_audit:='draft.saved';
    WHEN 'publish' THEN
        IF v_revision.schema_version<>1 OR NOT private.cms_payload_valid(p_kind,v_revision.payload,true) THEN
            RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Incomplete bilingual content';
        END IF;
        UPDATE cms.revision SET state='published',sealed_at=v_now,first_published_at=v_now,updated_at=v_now
            WHERE id=p_revision;
        UPDATE cms.publication_state SET published_revision_id=p_revision,published_at=v_now,
            draft_revision_id=NULL,withdrawn_at=NULL WHERE entity_id=p_target;
        v_visible_change:=true;
        v_audit:='entity.published';
    WHEN 'unpublish' THEN
        IF v_state.published_revision_id IS NULL THEN
            RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Content already unpublished';
        END IF;
        UPDATE cms.publication_state SET published_revision_id=NULL,published_at=NULL,withdrawn_at=v_now
            WHERE entity_id=p_target;
        v_visible_change:=true;
        v_audit:='entity.unpublished';
    WHEN 'archive' THEN
        UPDATE cms.entity SET retired_at=v_now,updated_at=v_now WHERE id=p_target;
        IF v_revision.id IS NOT NULL THEN
            UPDATE cms.revision SET state='checkpoint',sealed_at=v_now,updated_at=v_now WHERE id=v_revision.id;
        END IF;
        UPDATE cms.publication_state SET published_revision_id=NULL,published_at=NULL,draft_revision_id=NULL,
            archived_at=v_now,withdrawn_at=v_now WHERE entity_id=p_target;
        v_visible_change:=v_state.published_revision_id IS NOT NULL;
        v_audit:='entity.archived';
    WHEN 'reorder' THEN
        UPDATE cms.revision SET sort_order=p_sort,edit_version=edit_version+1,updated_at=v_now
            WHERE id=v_revision.id;
        v_audit:='order.changed';
    ELSE
        IF p_action='start' THEN
            SELECT * INTO v_source FROM cms.revision r
            WHERE r.id=v_state.published_revision_id AND r.entity_id=p_target AND r.sealed_at IS NOT NULL;
        ELSIF p_action='restore_revision' THEN
            SELECT * INTO v_source FROM cms.revision r
            WHERE r.id=p_revision AND r.entity_id=p_target AND r.sealed_at IS NOT NULL;
        ELSE
            SELECT * INTO v_source FROM cms.revision r
            WHERE r.entity_id=p_target AND r.sealed_at IS NOT NULL ORDER BY r.version DESC LIMIT 1;
        END IF;
        IF NOT FOUND OR v_source.schema_version<>1 OR
            NOT private.cms_payload_valid(p_kind,v_source.payload,true) THEN
            RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='Revision unavailable';
        END IF;
        INSERT INTO cms.revision(entity_id,base_revision_id,version,state,schema_version,payload,sort_order,actor_id)
            SELECT p_target,v_source.id,max(version)+1,'draft',1,v_source.payload,v_source.sort_order,v_actor
            FROM cms.revision WHERE entity_id=p_target RETURNING id INTO v_new;
        IF p_action='restore_archive' THEN
            UPDATE cms.entity SET retired_at=NULL,updated_at=v_now WHERE id=p_target;
        END IF;
        UPDATE cms.publication_state SET draft_revision_id=v_new,archived_at=NULL WHERE entity_id=p_target;
        v_audit:=CASE p_action WHEN 'start' THEN 'draft.started'
            WHEN 'restore_revision' THEN 'revision.restored_to_draft' ELSE 'archive.restored_to_draft' END;
    END CASE;
    IF p_action<>'create' THEN
        UPDATE cms.publication_state SET lock_version=lock_version+1 WHERE entity_id=p_target;
    END IF;
    IF v_visible_change THEN
        UPDATE private.publication_control SET generation=generation+1,updated_at=v_now
        WHERE id RETURNING generation INTO v_generation;
    END IF;
    SELECT generation INTO v_generation FROM private.publication_control WHERE id;
    SELECT * INTO STRICT v_state FROM cms.publication_state WHERE entity_id=p_target;
    SELECT jsonb_build_object('entityId',p_target,'kind',p_kind,'slug',e.slug,
        'draftRevisionId',v_state.draft_revision_id,'publishedRevisionId',v_state.published_revision_id,
        'lockVersion',v_state.lock_version,'editVersion',r.edit_version,
        'publicationGeneration',v_generation)
        INTO v_result
        FROM cms.entity e JOIN cms.publication_state s ON s.entity_id=e.id
        LEFT JOIN cms.revision r ON r.id=s.draft_revision_id WHERE e.id=p_target;
    IF v_sensitive THEN
        UPDATE private.admin_session SET consumed_at=v_now WHERE id=p_proof AND consumed_at IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Step-up required'; END IF;
    END IF;
    INSERT INTO private.audit_event(actor_id,action,outcome,subject_kind,subject_id,correlation_id,operation_id,details)
        VALUES(v_actor,v_audit,'succeeded','entity',p_target,p_correlation,p_operation,
            jsonb_build_object('lockVersion',v_state.lock_version));
    INSERT INTO private.content_operation(owner_id,action,target_scope,operation_id,fingerprint,issued_at,
        expires_at,committed_at,result,parent_session_id,parent_epoch,step_up_id)
        VALUES(v_actor,p_action,v_scope,p_operation,p_fingerprint,p_issued,p_expires,v_now,v_result,
            p_parent,v_epoch,p_proof);
    RETURN v_result;
END;
$$;

CREATE FUNCTION api.cms_asset_admin_list(p_parent uuid, p_digest bytea, p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $assets$
DECLARE
    v_items jsonb;
    v_total bigint;
BEGIN
    PERFORM private.profile_actor(p_parent, p_digest);
    IF p_kind = 'media' THEN
        SELECT count(*) INTO v_total FROM cms.media_asset WHERE state <> 'deleted';
        SELECT jsonb_agg(item ORDER BY created_at DESC, id) INTO v_items
        FROM (SELECT a.id, a.created_at, jsonb_build_object(
                'id', a.id, 'kind', 'media', 'title', a.kind, 'status', a.state,
                'payload', jsonb_build_object('permissionState', a.permission_state,
                    'mimeType', a.mime_type, 'byteSize', a.byte_size)) item
            FROM cms.media_asset a WHERE a.state <> 'deleted'
            ORDER BY a.created_at DESC, a.id LIMIT 100) list;
    ELSIF p_kind = 'cv' THEN
        SELECT count(*) INTO v_total FROM cms.cv_version;
        SELECT jsonb_agg(item ORDER BY created_at DESC, id) INTO v_items
        FROM (SELECT v.id, v.created_at, jsonb_build_object(
                'id', v.id, 'kind', 'cv', 'title', v.version_label,
                'status', CASE WHEN v.archived_at IS NOT NULL THEN 'archived'
                    WHEN EXISTS (SELECT FROM cms.cv_activation a WHERE a.cv_version_id = v.id AND a.withdrawn_at IS NULL)
                        THEN 'published' ELSE 'draft' END,
                'payload', jsonb_build_object('locale', v.locale_scope)) item
            FROM cms.cv_version v ORDER BY v.created_at DESC, v.id LIMIT 100) list;
    ELSE
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid asset list';
    END IF;
    RETURN jsonb_build_object('items', coalesce(v_items, '[]'::jsonb), 'page', 1, 'pageSize', 100, 'total', v_total);
END;
$assets$;
REVOKE ALL ON FUNCTION api.cms_asset_admin_list(uuid,bytea,text)
    FROM PUBLIC, anon, authenticated, service_role, auth_session_login, projection_login;
GRANT EXECUTE ON FUNCTION api.cms_asset_admin_list(uuid,bytea,text) TO cms_operation_login;

DO $restore_role$
BEGIN
    PERFORM set_config('role', current_setting('portfolio.cms_009_migration_role'), true);
END
$restore_role$;
REVOKE CREATE ON SCHEMA api FROM portfolio_cms_owner;
REVOKE SET OPTION FOR portfolio_cms_owner FROM CURRENT_USER;
