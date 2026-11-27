SET LOCAL search_path = pg_catalog;

ALTER TABLE private.admin_session
    ADD COLUMN proof_parent_id uuid REFERENCES private.admin_session(id) ON DELETE RESTRICT,
    ADD COLUMN proof_action text,
    ADD COLUMN proof_target uuid,
    ADD COLUMN proof_operation uuid,
    ADD COLUMN proof_fingerprint bytea,
    ADD COLUMN proof_verified_at timestamptz,
    ADD CONSTRAINT admin_session_step_up_shape CHECK (
        (kind = 'step_up' AND proof_parent_id IS NOT NULL AND proof_parent_id <> id
            AND proof_action IS NOT NULL AND proof_action IN ('publish', 'unpublish', 'archive')
            AND proof_target IS NOT NULL AND proof_operation IS NOT NULL
            AND proof_fingerprint IS NOT NULL AND octet_length(proof_fingerprint) = 32
            AND flow_state IS NULL AND encrypted_tokens IS NULL
            AND (proof_verified_at IS NULL AND consumed_at IS NULL OR
                proof_verified_at IS NOT NULL AND proof_verified_at >= created_at
                AND proof_verified_at < expires_at
                AND expires_at <= proof_verified_at + interval '5 minutes'
                AND (consumed_at IS NULL OR consumed_at >= proof_verified_at)))
        OR
        (kind <> 'step_up' AND proof_parent_id IS NULL AND proof_action IS NULL
            AND proof_target IS NULL AND proof_operation IS NULL
            AND proof_fingerprint IS NULL AND proof_verified_at IS NULL));
CREATE INDEX admin_session_proof_parent_idx ON private.admin_session(proof_parent_id)
    WHERE proof_parent_id IS NOT NULL;

ALTER TABLE private.content_operation
    ADD COLUMN parent_session_id uuid NOT NULL,
    ADD COLUMN parent_epoch bigint NOT NULL CHECK (parent_epoch >= 0),
    ADD COLUMN step_up_id uuid,
    ADD CONSTRAINT receipt_profile_proof_binding CHECK (
        action NOT IN ('publish', 'unpublish', 'archive') OR step_up_id IS NOT NULL);

GRANT portfolio_cms_owner, portfolio_projection_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE, CREATE ON SCHEMA api TO portfolio_cms_owner, portfolio_projection_owner;
GRANT USAGE, CREATE ON SCHEMA private TO portfolio_cms_owner;
GRANT USAGE ON SCHEMA cms TO portfolio_cms_owner, portfolio_projection_owner;
GRANT USAGE ON SCHEMA private TO portfolio_projection_owner;

GRANT SELECT (id, enabled, session_epoch), UPDATE (id) ON private.admin_account TO portfolio_cms_owner;
GRANT SELECT (id, owner_id, kind, cookie_digest, owner_epoch, expires_at, idle_until, aal,
    consumed_at, revoked_at, proof_parent_id, proof_action, proof_target, proof_operation,
    proof_fingerprint, proof_verified_at), UPDATE (consumed_at)
    ON private.admin_session TO portfolio_cms_owner;
GRANT SELECT, INSERT ON cms.entity TO portfolio_cms_owner;
GRANT UPDATE (updated_at, retired_at) ON cms.entity TO portfolio_cms_owner;
GRANT SELECT, INSERT, UPDATE ON cms.publication_state TO portfolio_cms_owner;
GRANT SELECT, INSERT ON cms.revision TO portfolio_cms_owner;
GRANT UPDATE (payload, edit_version, updated_at, state, sealed_at, first_published_at)
    ON cms.revision TO portfolio_cms_owner;
GRANT SELECT, UPDATE (generation, updated_at) ON private.publication_control TO portfolio_cms_owner;
GRANT SELECT, INSERT ON private.content_operation TO portfolio_cms_owner;
GRANT INSERT ON private.audit_event TO portfolio_cms_owner;
GRANT SELECT (id, kind, retired_at, purged_at) ON cms.entity TO portfolio_projection_owner;
GRANT SELECT (entity_id, published_revision_id, archived_at, withdrawn_at)
    ON cms.publication_state TO portfolio_projection_owner;
GRANT SELECT (id, entity_id, payload, schema_version, state) ON cms.revision TO portfolio_projection_owner;
GRANT SELECT (generation) ON private.publication_control TO portfolio_projection_owner;

CREATE POLICY cms_owner_read ON private.admin_account FOR SELECT TO portfolio_cms_owner USING (true);
CREATE POLICY cms_owner_lock ON private.admin_account FOR UPDATE TO portfolio_cms_owner USING (true) WITH CHECK (false);
CREATE POLICY cms_session_read ON private.admin_session FOR SELECT TO portfolio_cms_owner
    USING (kind IN ('session', 'step_up'));
CREATE POLICY cms_session_lock_consume ON private.admin_session FOR UPDATE TO portfolio_cms_owner
    USING (kind IN ('session', 'step_up'))
    WITH CHECK (kind = 'step_up' AND proof_verified_at IS NOT NULL AND consumed_at IS NOT NULL);
CREATE POLICY cms_entity_read ON cms.entity FOR SELECT TO portfolio_cms_owner USING (kind = 'profile');
CREATE POLICY cms_entity_insert ON cms.entity FOR INSERT TO portfolio_cms_owner WITH CHECK (kind = 'profile');
CREATE POLICY cms_entity_update ON cms.entity FOR UPDATE TO portfolio_cms_owner
    USING (kind = 'profile') WITH CHECK (kind = 'profile');
CREATE POLICY cms_revision_select ON cms.revision FOR SELECT TO portfolio_cms_owner
    USING (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = revision.entity_id))
    ;
CREATE POLICY cms_revision_insert ON cms.revision FOR INSERT TO portfolio_cms_owner
    WITH CHECK (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = revision.entity_id));
CREATE POLICY cms_revision_update ON cms.revision FOR UPDATE TO portfolio_cms_owner
    USING (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = revision.entity_id))
    WITH CHECK (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = revision.entity_id));
CREATE POLICY cms_publication_state_select ON cms.publication_state FOR SELECT TO portfolio_cms_owner
    USING (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = publication_state.entity_id))
    ;
CREATE POLICY cms_publication_state_insert ON cms.publication_state FOR INSERT TO portfolio_cms_owner
    WITH CHECK (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = publication_state.entity_id));
CREATE POLICY cms_publication_state_update ON cms.publication_state FOR UPDATE TO portfolio_cms_owner
    USING (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = publication_state.entity_id))
    WITH CHECK (EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = publication_state.entity_id));
CREATE POLICY cms_generation_read ON private.publication_control FOR SELECT TO portfolio_cms_owner USING (id);
CREATE POLICY cms_generation_update ON private.publication_control FOR UPDATE TO portfolio_cms_owner USING (id) WITH CHECK (id);
CREATE POLICY cms_receipt_read ON private.content_operation FOR SELECT TO portfolio_cms_owner
    USING (action IN ('create', 'start', 'edit', 'restore_revision', 'publish', 'unpublish', 'archive', 'restore_archive'));
CREATE POLICY cms_receipt_insert ON private.content_operation FOR INSERT TO portfolio_cms_owner
    WITH CHECK (action IN ('create', 'start', 'edit', 'restore_revision', 'publish', 'unpublish', 'archive', 'restore_archive'));
CREATE POLICY cms_audit_insert ON private.audit_event FOR INSERT TO portfolio_cms_owner
    WITH CHECK (outcome = 'succeeded' AND actor_id IS NOT NULL AND subject_kind = 'entity'
        AND action IN ('entity.created', 'draft.started', 'draft.saved', 'revision.restored_to_draft',
                       'entity.published', 'entity.unpublished', 'entity.archived', 'archive.restored_to_draft'));

CREATE POLICY projection_entity ON cms.entity FOR SELECT TO portfolio_projection_owner
    USING (kind = 'profile' AND retired_at IS NULL AND purged_at IS NULL);
CREATE POLICY projection_state ON cms.publication_state FOR SELECT TO portfolio_projection_owner
    USING (published_revision_id IS NOT NULL AND archived_at IS NULL AND withdrawn_at IS NULL
        AND EXISTS (SELECT 1 FROM cms.entity e WHERE e.id = publication_state.entity_id));
CREATE POLICY projection_revision ON cms.revision FOR SELECT TO portfolio_projection_owner
    USING (state = 'published' AND schema_version = 1 AND EXISTS (
        SELECT 1 FROM cms.publication_state s
        WHERE s.entity_id = revision.entity_id AND s.published_revision_id = revision.id));
CREATE POLICY projection_generation ON private.publication_control FOR SELECT TO portfolio_projection_owner USING (id);

CREATE FUNCTION api.profile_fingerprint(p_action text, p_target uuid, p_revision uuid,
    p_edit bigint, p_lock bigint, p_schema integer, p_payload jsonb)
RETURNS bytea LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT sha256(convert_to(jsonb_build_array(p_action, p_target, p_revision, p_edit,
        p_lock, p_schema, p_payload)::text, 'UTF8'));
$$;

CREATE FUNCTION private.profile_payload_valid(p_payload jsonb, p_complete boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT coalesce(jsonb_typeof(p_payload) = 'object'
        AND octet_length(p_payload::text) <= 262144
        AND (p_payload - ARRAY['shared', 'en', 'id']) = '{}'::jsonb
        AND p_payload ?& ARRAY['shared','en','id']
        AND NOT EXISTS (
            SELECT FROM (VALUES ('shared', ARRAY['name']), ('en', ARRAY['headline','intro']),
                               ('id', ARRAY['headline','intro'])) AS sections(key, fields)
            WHERE jsonb_typeof(p_payload -> key) <> 'object'
                OR ((p_payload -> key) - fields) <> '{}'::jsonb
                OR (p_complete AND NOT ((p_payload -> key) ?& fields))
                OR EXISTS (
                    SELECT FROM jsonb_each(CASE WHEN jsonb_typeof(p_payload -> key) = 'object'
                        THEN p_payload -> key ELSE '{}'::jsonb END) AS item(field, value)
                    WHERE jsonb_typeof(value) <> 'string'
                        OR char_length(value #>> '{}') > CASE WHEN field = 'intro' THEN 4000 ELSE 240 END
                        OR (value #>> '{}') ~ '[<>]'
                        OR (p_complete AND (value #>> '{}') !~ '[^[:space:]]')
                )
        ), false);
$$;

-- Resolve only a private digest and validated parent ID. Lock owner before session.
CREATE FUNCTION private.profile_actor(p_parent uuid, p_digest bytea)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_owner uuid;
    v_epoch bigint;
BEGIN
    SELECT s.owner_id INTO v_owner FROM private.admin_session s
        WHERE s.id = p_parent AND s.cookie_digest = p_digest AND s.kind = 'session';
    SELECT a.session_epoch INTO v_epoch FROM private.admin_account a
        WHERE a.id = v_owner AND a.enabled FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authorization required'; END IF;
    PERFORM 1 FROM private.admin_session s WHERE s.id = p_parent AND s.cookie_digest = p_digest
        AND s.owner_id = v_owner AND s.owner_epoch = v_epoch AND s.kind = 'session' AND s.aal = 2
        AND s.revoked_at IS NULL AND s.consumed_at IS NULL
        AND s.expires_at > clock_timestamp() AND s.idle_until > clock_timestamp() FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authorization required'; END IF;
    RETURN v_owner;
END;
$$;

CREATE FUNCTION private.guard_profile_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM cms.entity e WHERE e.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.entity_id ELSE NEW.entity_id END
        AND e.kind = 'profile') THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Unsupported revision entity';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Revision deletion is unavailable';
    END IF;
    IF TG_OP = 'UPDATE' AND (OLD.sealed_at IS NOT NULL OR
        (NEW.id, NEW.entity_id, NEW.version, NEW.base_revision_id, NEW.actor_id, NEW.schema_version,
            NEW.sort_order, NEW.created_at) IS DISTINCT FROM
        (OLD.id, OLD.entity_id, OLD.version, OLD.base_revision_id, OLD.actor_id, OLD.schema_version,
            OLD.sort_order, OLD.created_at)
        OR (NEW.sealed_at IS NOT NULL AND NEW.payload IS DISTINCT FROM OLD.payload)) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Immutable revision';
    END IF;
    IF NEW.base_revision_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM cms.revision b WHERE b.entity_id = NEW.entity_id AND b.id = NEW.base_revision_id
            AND b.version < NEW.version AND b.sealed_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid revision lineage';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION private.check_profile_state()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_entity uuid;
BEGIN
    IF TG_TABLE_NAME = 'entity' THEN v_entity := NEW.id;
    ELSE v_entity := CASE WHEN TG_OP = 'DELETE' THEN OLD.entity_id ELSE NEW.entity_id END;
    END IF;
    IF EXISTS (SELECT FROM cms.entity e WHERE e.id = v_entity AND e.kind = 'profile') AND NOT EXISTS (
        SELECT FROM cms.entity e JOIN cms.publication_state s ON s.entity_id = e.id
        WHERE e.id = v_entity AND (e.retired_at IS NULL) = (s.archived_at IS NULL)
        AND (s.archived_at IS NULL OR s.draft_revision_id IS NULL)
        AND s.draft_revision_id IS NOT DISTINCT FROM (
            SELECT r.id FROM cms.revision r WHERE r.entity_id = v_entity AND r.state = 'draft')
        AND (s.published_revision_id IS NULL OR EXISTS (
            SELECT FROM cms.revision r WHERE r.entity_id = v_entity AND r.id = s.published_revision_id
                AND r.state = 'published' AND r.sealed_at IS NOT NULL AND r.schema_version = 1
                AND private.profile_payload_valid(r.payload, true)))
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid profile publication state';
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER profile_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON cms.revision
    FOR EACH ROW EXECUTE FUNCTION private.guard_profile_revision();
CREATE CONSTRAINT TRIGGER profile_entity_state AFTER INSERT OR UPDATE ON cms.entity
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_profile_state();
CREATE CONSTRAINT TRIGGER profile_revision_state AFTER INSERT OR UPDATE ON cms.revision
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_profile_state();
CREATE CONSTRAINT TRIGGER profile_publication_state AFTER INSERT OR UPDATE OR DELETE ON cms.publication_state
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_profile_state();

CREATE FUNCTION api.profile_mutate(p_action text, p_parent uuid, p_digest bytea, p_proof uuid,
    p_operation uuid, p_fingerprint bytea, p_issued timestamptz, p_expires timestamptz,
    p_correlation uuid, p_target uuid, p_revision uuid, p_edit bigint, p_lock bigint,
    p_schema integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_actor uuid;
    v_epoch bigint;
    v_target uuid := p_target;
    v_scope text := coalesce(p_target::text, 'profile');
    v_sensitive boolean := p_action IN ('publish', 'unpublish', 'archive');
    v_now timestamptz;
    v_proof_expiry timestamptz;
    v_proof_consumed timestamptz;
    v_saved_fingerprint bytea;
    v_result jsonb;
    v_state cms.publication_state%ROWTYPE;
    v_revision cms.revision%ROWTYPE;
    v_source cms.revision%ROWTYPE;
    v_new uuid;
    v_gen bigint;
    v_audit text;
    v_visible_change boolean := false;
BEGIN
    v_actor := private.profile_actor(p_parent, p_digest);
    SELECT session_epoch INTO STRICT v_epoch FROM private.admin_account WHERE id = v_actor;
    IF p_action IS NULL OR p_action NOT IN ('create', 'start', 'edit', 'restore_revision', 'publish',
        'unpublish', 'archive', 'restore_archive') OR p_operation IS NULL OR p_correlation IS NULL
        OR p_issued IS NULL OR p_expires IS NULL OR NOT isfinite(p_issued) OR NOT isfinite(p_expires)
        OR p_expires <= p_issued
        OR p_issued > clock_timestamp() OR p_expires <= clock_timestamp()
        OR (p_action = 'create') <> (p_target IS NULL)
        OR (p_action = 'create') <> (p_lock IS NULL)
        OR (p_action IN ('create', 'edit')) <> (p_payload IS NOT NULL)
        OR (p_action IN ('create', 'edit')) <> (p_schema IS NOT NULL)
        OR (p_action IN ('edit','publish','restore_revision')) <> (p_revision IS NOT NULL)
        OR (p_action IN ('edit','publish')) <> (p_edit IS NOT NULL)
        OR v_sensitive <> (p_proof IS NOT NULL) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid or expired operation';
    END IF;
    IF p_fingerprint IS DISTINCT FROM api.profile_fingerprint(p_action, p_target, p_revision,
        p_edit, p_lock, p_schema, p_payload) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Request fingerprint mismatch';
    END IF;
    IF v_sensitive THEN
        SELECT s.expires_at, s.consumed_at INTO v_proof_expiry, v_proof_consumed
        FROM private.admin_session s JOIN private.admin_account a ON a.id = s.owner_id
        WHERE s.id = p_proof AND s.kind = 'step_up' AND s.owner_id = v_actor
            AND s.owner_epoch = a.session_epoch AND s.proof_parent_id = p_parent
            AND s.proof_action = p_action AND s.proof_target = p_target
            AND s.proof_operation = p_operation AND s.proof_fingerprint = p_fingerprint
            AND s.proof_verified_at <= clock_timestamp() AND s.revoked_at IS NULL
            AND s.expires_at > clock_timestamp() FOR UPDATE OF s;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required'; END IF;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_operation::text, 5371005));
    PERFORM private.profile_actor(p_parent, p_digest);
    IF p_expires <= clock_timestamp() OR (v_sensitive AND v_proof_expiry <= clock_timestamp()) THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authorization expired';
    END IF;
    SELECT o.fingerprint, o.result INTO v_saved_fingerprint, v_result
        FROM private.content_operation o WHERE o.owner_id = v_actor AND o.operation_id = p_operation;
    IF FOUND THEN
        IF v_saved_fingerprint IS DISTINCT FROM p_fingerprint OR
            (v_sensitive AND v_proof_consumed IS NULL) OR NOT EXISTS (
                SELECT FROM private.content_operation o WHERE o.owner_id = v_actor AND o.operation_id = p_operation
                    AND o.action = p_action AND o.target_scope = v_scope
                    AND o.parent_session_id = p_parent AND o.parent_epoch = v_epoch
                    AND o.step_up_id IS NOT DISTINCT FROM p_proof
                    AND o.issued_at = p_issued AND o.expires_at = p_expires) THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Operation conflict';
        END IF;
        RETURN v_result;
    END IF;
    IF v_proof_consumed IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required';
    END IF;
    IF v_sensitive THEN SELECT generation INTO STRICT v_gen FROM private.publication_control WHERE id FOR UPDATE; END IF;
    IF p_action <> 'create' THEN
        PERFORM 1 FROM cms.entity WHERE id = p_target AND kind = 'profile' AND purged_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Profile unavailable'; END IF;
        SELECT * INTO STRICT v_state FROM cms.publication_state WHERE entity_id = p_target FOR UPDATE;
        IF v_state.lock_version <> p_lock OR (v_state.archived_at IS NOT NULL) <> (p_action = 'restore_archive') THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Publication state conflict';
        END IF;
        IF v_state.draft_revision_id IS NOT NULL THEN
            SELECT * INTO STRICT v_revision FROM cms.revision WHERE id = v_state.draft_revision_id FOR UPDATE;
        END IF;
        IF p_action IN ('edit','publish') AND
            (v_revision.id IS DISTINCT FROM p_revision OR v_revision.edit_version IS DISTINCT FROM p_edit) THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Draft conflict';
        END IF;
    END IF;
    PERFORM private.profile_actor(p_parent, p_digest);
    v_now := clock_timestamp();
    IF p_expires <= v_now OR (v_sensitive AND v_proof_expiry <= v_now) THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authorization expired';
    END IF;
    IF p_action IN ('create','edit') AND (p_schema <> 1 OR NOT private.profile_payload_valid(p_payload, false)) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid profile payload';
    END IF;

    CASE p_action
    WHEN 'create' THEN
        INSERT INTO cms.entity(kind) VALUES ('profile') RETURNING id INTO v_target;
        INSERT INTO cms.revision(entity_id, version, state, schema_version, payload, actor_id)
            VALUES (v_target, 1, 'draft', 1, p_payload, v_actor) RETURNING id INTO v_new;
        INSERT INTO cms.publication_state(entity_id, draft_revision_id) VALUES (v_target, v_new);
        v_audit := 'entity.created';
    WHEN 'edit' THEN
        UPDATE cms.revision SET payload = p_payload, edit_version = edit_version + 1, updated_at = v_now
            WHERE id = p_revision;
        v_audit := 'draft.saved';
    WHEN 'publish' THEN
        IF v_revision.schema_version <> 1 OR NOT private.profile_payload_valid(v_revision.payload, true) THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Incomplete bilingual profile';
        END IF;
        UPDATE cms.revision SET state = 'published', sealed_at = v_now, first_published_at = v_now,
            updated_at = v_now WHERE id = p_revision;
        UPDATE cms.publication_state SET published_revision_id = p_revision, published_at = v_now,
            draft_revision_id = NULL, withdrawn_at = NULL WHERE entity_id = v_target;
        v_visible_change := true;
        v_audit := 'entity.published';
    WHEN 'unpublish' THEN
        IF v_state.published_revision_id IS NULL THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Profile already unpublished';
        END IF;
        UPDATE cms.publication_state SET published_revision_id = NULL, published_at = NULL,
            withdrawn_at = v_now WHERE entity_id = v_target;
        v_visible_change := true;
        v_audit := 'entity.unpublished';
    WHEN 'archive' THEN
        UPDATE cms.entity SET retired_at = v_now, updated_at = v_now WHERE id = v_target;
        IF v_revision.id IS NOT NULL THEN
            UPDATE cms.revision SET state = 'checkpoint', sealed_at = v_now, updated_at = v_now
                WHERE id = v_revision.id;
        END IF;
        UPDATE cms.publication_state SET published_revision_id = NULL, published_at = NULL,
            draft_revision_id = NULL, archived_at = v_now, withdrawn_at = v_now WHERE entity_id = v_target;
        v_visible_change := v_state.published_revision_id IS NOT NULL;
        v_audit := 'entity.archived';
    ELSE
        IF v_revision.id IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Working draft already exists';
        END IF;
        SELECT * INTO v_source FROM cms.revision r WHERE r.entity_id = v_target AND r.sealed_at IS NOT NULL
            AND (p_action = 'restore_archive'
                 OR p_action = 'restore_revision' AND r.id = p_revision
                 OR p_action = 'start' AND r.id = v_state.published_revision_id)
            ORDER BY r.version DESC LIMIT 1;
        IF NOT FOUND OR v_source.schema_version <> 1 THEN
            RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Revision unavailable';
        END IF;
        -- Entity lock serializes allocation. Retention/purge is unavailable in this slice.
        INSERT INTO cms.revision(entity_id, base_revision_id, version, state, schema_version, payload, actor_id)
            SELECT v_target, v_source.id, max(version) + 1, 'draft', 1, v_source.payload, v_actor
            FROM cms.revision WHERE entity_id = v_target RETURNING id INTO v_new;
        IF p_action = 'restore_archive' THEN
            UPDATE cms.entity SET retired_at = NULL, updated_at = v_now WHERE id = v_target;
        END IF;
        UPDATE cms.publication_state SET draft_revision_id = v_new, archived_at = NULL WHERE entity_id = v_target;
        v_audit := CASE p_action WHEN 'start' THEN 'draft.started'
            WHEN 'restore_revision' THEN 'revision.restored_to_draft' ELSE 'archive.restored_to_draft' END;
    END CASE;
    IF p_action <> 'create' THEN
        UPDATE cms.publication_state SET lock_version = lock_version + 1 WHERE entity_id = v_target;
    END IF;
    IF v_visible_change THEN
        UPDATE private.publication_control SET generation = generation + 1, updated_at = v_now
        WHERE id RETURNING generation INTO v_gen;
    END IF;
    SELECT * INTO STRICT v_state FROM cms.publication_state WHERE entity_id = v_target;
    SELECT jsonb_build_object('entityId', v_target, 'draftRevisionId', v_state.draft_revision_id,
        'publishedRevisionId', v_state.published_revision_id, 'lockVersion', v_state.lock_version,
        'editVersion', r.edit_version, 'publicationGeneration', v_gen)
        INTO v_result FROM cms.publication_state s LEFT JOIN cms.revision r ON r.id = s.draft_revision_id
        WHERE s.entity_id = v_target;
    IF v_sensitive THEN
        UPDATE private.admin_session SET consumed_at = v_now WHERE id = p_proof AND consumed_at IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required'; END IF;
    END IF;
    INSERT INTO private.audit_event(actor_id, action, outcome, subject_kind, subject_id, correlation_id, operation_id, details)
        VALUES (v_actor, v_audit, 'succeeded', 'entity', v_target, p_correlation, p_operation,
            jsonb_build_object('lockVersion', v_state.lock_version));
    INSERT INTO private.content_operation(owner_id, action, target_scope, operation_id, fingerprint, issued_at,
        expires_at, committed_at, result, parent_session_id, parent_epoch, step_up_id)
        VALUES (v_actor, p_action, v_scope, p_operation, p_fingerprint, p_issued, p_expires, v_now, v_result,
            p_parent, v_epoch, p_proof);
    RETURN v_result;
END;
$$;

CREATE UNIQUE INDEX content_operation_owner_operation_uidx ON private.content_operation(owner_id, operation_id);

CREATE FUNCTION api.profile_admin_read(p_parent uuid, p_digest bytea, p_target uuid, p_history boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_result jsonb;
BEGIN
    PERFORM private.profile_actor(p_parent,p_digest);
    IF p_history THEN
        SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.version DESC), '[]'::jsonb) INTO v_result
        FROM (SELECT id, version, state, sealed_at, first_published_at FROM cms.revision
              WHERE entity_id = p_target ORDER BY version DESC LIMIT 50) h;
    ELSE
        SELECT jsonb_build_object('draftRevisionId', r.id, 'lockVersion', s.lock_version,
            'editVersion', r.edit_version, 'schemaVersion', r.schema_version, 'payload', r.payload,
            'publishable', r.schema_version = 1 AND private.profile_payload_valid(r.payload, true))
        INTO v_result FROM cms.publication_state s JOIN cms.revision r ON r.id = s.draft_revision_id
        WHERE s.entity_id = p_target;
    END IF;
    RETURN v_result;
END;
$$;

CREATE FUNCTION api.published_profile(p_locale text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_result jsonb;
BEGIN
    IF p_locale IS NULL OR p_locale NOT IN ('en','id') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Unsupported locale';
    END IF;
    SELECT jsonb_build_object('schemaVersion', 1, 'publicationGeneration', g.generation, 'locale', p_locale,
        'data', CASE WHEN published.id IS NOT NULL THEN
            jsonb_build_object('id', published.id, 'name', published.payload #>> '{shared,name}',
                'headline', published.payload #>> ARRAY[p_locale, 'headline'],
                'intro', published.payload #>> ARRAY[p_locale, 'intro']) END)
    INTO STRICT v_result FROM private.publication_control g
    LEFT JOIN (
        SELECT e.id, r.payload FROM cms.entity e JOIN cms.publication_state s ON s.entity_id = e.id
        JOIN cms.revision r ON r.entity_id = e.id AND r.id = s.published_revision_id
        WHERE e.kind = 'profile' AND e.retired_at IS NULL AND e.purged_at IS NULL
            AND s.archived_at IS NULL AND s.withdrawn_at IS NULL AND r.state = 'published' AND r.schema_version = 1
    ) published ON true;
    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION api.profile_fingerprint(text,uuid,uuid,bigint,bigint,integer,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION api.profile_fingerprint(text,uuid,uuid,bigint,bigint,integer,jsonb) TO cms_operation_login;
ALTER FUNCTION api.profile_fingerprint(text,uuid,uuid,bigint,bigint,integer,jsonb) OWNER TO portfolio_cms_owner;
REVOKE ALL ON FUNCTION private.profile_payload_valid(jsonb,boolean) FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION private.profile_payload_valid(jsonb,boolean) OWNER TO portfolio_cms_owner;
REVOKE ALL ON FUNCTION private.profile_actor(uuid,bytea) FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION private.profile_actor(uuid,bytea) OWNER TO portfolio_cms_owner;
REVOKE ALL ON FUNCTION private.guard_profile_revision() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION private.guard_profile_revision() OWNER TO portfolio_cms_owner;
REVOKE ALL ON FUNCTION private.check_profile_state() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION private.check_profile_state() OWNER TO portfolio_cms_owner;
REVOKE ALL ON FUNCTION api.profile_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,uuid,uuid,bigint,bigint,integer,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION api.profile_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,uuid,uuid,bigint,bigint,integer,jsonb) TO cms_operation_login;
ALTER FUNCTION api.profile_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,uuid,uuid,bigint,bigint,integer,jsonb) OWNER TO portfolio_cms_owner;
REVOKE ALL ON FUNCTION api.profile_admin_read(uuid,bytea,uuid,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION api.profile_admin_read(uuid,bytea,uuid,boolean) TO cms_operation_login;
ALTER FUNCTION api.profile_admin_read(uuid,bytea,uuid,boolean) OWNER TO portfolio_cms_owner;
REVOKE ALL ON FUNCTION api.published_profile(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION api.published_profile(text) TO projection_login;
ALTER FUNCTION api.published_profile(text) OWNER TO portfolio_projection_owner;
GRANT USAGE ON SCHEMA api TO cms_operation_login, projection_login;

REVOKE CREATE ON SCHEMA api FROM portfolio_cms_owner, portfolio_projection_owner;
REVOKE CREATE ON SCHEMA private FROM portfolio_cms_owner;
REVOKE SET OPTION FOR portfolio_cms_owner, portfolio_projection_owner FROM CURRENT_USER;
