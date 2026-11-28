SET LOCAL search_path = pg_catalog;

GRANT portfolio_cms_owner, portfolio_projection_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA private, api TO portfolio_cms_owner;
GRANT CREATE ON SCHEMA api TO portfolio_projection_owner;

GRANT SELECT (slug) ON cms.entity TO portfolio_cms_owner;
GRANT SELECT (slug) ON cms.entity TO portfolio_projection_owner;
GRANT UPDATE (sort_order) ON cms.revision TO portfolio_cms_owner;
GRANT SELECT (sort_order) ON cms.revision TO portfolio_projection_owner;
GRANT SELECT (actor_id, action, outcome, subject_kind, subject_id, created_at)
    ON private.audit_event TO portfolio_cms_owner;
GRANT SELECT (id, kind, state, permission_state, publication_eligible, mime_type, byte_size, created_at)
    ON cms.media_asset TO portfolio_cms_owner;
GRANT SELECT (id, asset_id, locale_scope, version_label, created_at, archived_at)
    ON cms.cv_version TO portfolio_cms_owner;
GRANT SELECT (locale, cv_version_id, lock_version, activated_at, withdrawn_at)
    ON cms.cv_activation TO portfolio_cms_owner;

CREATE POLICY cms_content_entity_read ON cms.entity FOR SELECT TO portfolio_cms_owner
    USING (kind <> 'profile');
CREATE POLICY cms_content_entity_insert ON cms.entity FOR INSERT TO portfolio_cms_owner
    WITH CHECK (kind <> 'profile');
CREATE POLICY cms_content_entity_update ON cms.entity FOR UPDATE TO portfolio_cms_owner
    USING (kind <> 'profile') WITH CHECK (kind <> 'profile');
CREATE POLICY projection_content_entity ON cms.entity FOR SELECT TO portfolio_projection_owner
    USING (kind <> 'profile' AND retired_at IS NULL AND purged_at IS NULL);
CREATE POLICY cms_media_read ON cms.media_asset FOR SELECT TO portfolio_cms_owner USING (true);
CREATE POLICY cms_cv_version_read ON cms.cv_version FOR SELECT TO portfolio_cms_owner USING (true);
CREATE POLICY cms_cv_activation_read ON cms.cv_activation FOR SELECT TO portfolio_cms_owner USING (true);
CREATE POLICY cms_audit_read ON private.audit_event FOR SELECT TO portfolio_cms_owner
    USING (actor_id IS NOT NULL);

CREATE POLICY cms_order_receipt_read ON private.content_operation FOR SELECT TO portfolio_cms_owner
    USING (action = 'reorder');
CREATE POLICY cms_order_receipt_insert ON private.content_operation FOR INSERT TO portfolio_cms_owner
    WITH CHECK (action = 'reorder');
CREATE POLICY cms_order_audit_insert ON private.audit_event FOR INSERT TO portfolio_cms_owner
    WITH CHECK (outcome = 'succeeded' AND actor_id IS NOT NULL AND subject_kind = 'entity'
        AND action = 'order.changed');
CREATE INDEX cms_revision_display_order_idx ON cms.revision(entity_id, sort_order, version DESC);

DROP TRIGGER profile_revision_guard ON cms.revision;
CREATE FUNCTION private.guard_content_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_kind text;
BEGIN
    SELECT e.kind INTO v_kind
    FROM cms.entity e
    WHERE e.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.entity_id ELSE NEW.entity_id END;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Unsupported revision entity';
    END IF;
    IF v_kind = 'profile' THEN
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
    ELSE
        IF TG_OP = 'DELETE' THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Revision deletion is unavailable';
        END IF;
        IF TG_OP = 'UPDATE' AND (OLD.sealed_at IS NOT NULL OR
            (NEW.id, NEW.entity_id, NEW.version, NEW.base_revision_id, NEW.actor_id, NEW.schema_version,
                NEW.created_at) IS DISTINCT FROM
            (OLD.id, OLD.entity_id, OLD.version, OLD.base_revision_id, OLD.actor_id, OLD.schema_version,
                OLD.created_at)
            OR (NEW.sealed_at IS NOT NULL AND NEW.payload IS DISTINCT FROM OLD.payload)
            OR OLD.state <> 'draft'
            OR NEW.state NOT IN ('draft', 'checkpoint', 'published')) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Immutable revision';
        END IF;
        IF NEW.schema_version <> 1 OR NOT private.cms_payload_valid(v_kind, NEW.payload, NEW.state = 'published') THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid content revision';
        END IF;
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
ALTER FUNCTION private.guard_content_revision() OWNER TO portfolio_cms_owner;

CREATE FUNCTION private.cms_payload_valid(p_kind text, p_payload jsonb, p_complete boolean)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_section text;
    v_fields text[];
    v_field text;
    v_value jsonb;
    v_item jsonb;
BEGIN
    IF p_kind IS NULL OR p_kind NOT IN ('about','experience','education','project','skill',
        'skill_category','certification','organization','contact','site')
        OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
        OR (p_payload - ARRAY['shared','en','id']) <> '{}'::jsonb
        OR NOT (p_payload ?& ARRAY['shared','en','id']) THEN
        RETURN false;
    END IF;

    FOREACH v_section IN ARRAY ARRAY['shared','en','id'] LOOP
        IF jsonb_typeof(p_payload -> v_section) <> 'object' THEN
            RETURN false;
        END IF;
        v_fields := CASE
            WHEN v_section = 'shared' THEN CASE p_kind
                WHEN 'about' THEN ARRAY[]::text[]
                WHEN 'experience' THEN ARRAY['company','client','relationship','periodStart','periodEnd','technologies','relatedProjects','displayOrder']
                WHEN 'education' THEN ARRAY['institution','degree','major','periodStart','periodEnd','academicInfo','displayOrder']
                WHEN 'project' THEN ARRAY['category','technologies','featured','displayOrder','demoUrl','repositoryUrl']
                WHEN 'skill' THEN ARRAY['category','icon','displayOrder','relatedProjects']
                WHEN 'skill_category' THEN ARRAY['displayOrder']
                WHEN 'certification' THEN ARRAY['issuer','issueDate','expirationDate','credentialId','verificationUrl','downloadAvailable']
                WHEN 'organization' THEN ARRAY['name','periodStart','periodEnd','displayOrder']
                WHEN 'contact' THEN ARRAY['email','phone','location','linkedin','github','showEmail','showPhone','showLocation','showLinkedIn','showGithub']
                WHEN 'site' THEN ARRAY['defaultLanguage','defaultTheme','hiddenSections','displayOrder']
                ELSE ARRAY[]::text[] END
            ELSE CASE p_kind
                WHEN 'about' THEN ARRAY['title','body','technicalFocus','professionalBackground','educationSummary']
                WHEN 'experience' THEN ARRAY['role','summary','responsibilities','achievements']
                WHEN 'education' THEN ARRAY['title','summary','description','academicInfo']
                WHEN 'project' THEN ARRAY['title','summary','description','features','role','caseStudy']
                WHEN 'skill' THEN ARRAY['name','description']
                WHEN 'skill_category' THEN ARRAY['name','description']
                WHEN 'certification' THEN ARRAY['name','description']
                WHEN 'organization' THEN ARRAY['role','summary','responsibilities','contributions']
                WHEN 'contact' THEN ARRAY['title','body','emailLabel','phoneLabel','locationLabel']
                WHEN 'site' THEN ARRAY['title','description','seoTitle','seoDescription','navigation','footer']
                ELSE ARRAY[]::text[] END
        END;
        IF (p_payload -> v_section) - v_fields <> '{}'::jsonb THEN
            RETURN false;
        END IF;
        FOR v_field, v_value IN SELECT key, value FROM jsonb_each(p_payload -> v_section) LOOP
            IF jsonb_typeof(v_value) = 'string' THEN
                IF (v_field IN ('body','caseStudy','description') AND char_length(v_value #>> '{}') > 8000)
                    OR (v_field NOT IN ('body','caseStudy','description') AND char_length(v_value #>> '{}') > 4000)
                    OR (v_value #>> '{}') ~ '[[:cntrl:]<>]' THEN
                    RETURN false;
                END IF;
                IF v_field IN ('demoUrl','repositoryUrl','verificationUrl','linkedin','github') AND
                    (v_value #>> '{}') !~ '^https://[^[:space:]<>]+$' THEN
                    RETURN false;
                END IF;
                IF v_field = 'email' AND (v_value #>> '{}') !~ '^[^[:space:]<>@]+@[^[:space:]<>@]+\.[^[:space:]<>@]+$' THEN
                    RETURN false;
                END IF;
                IF v_field IN ('periodStart','periodEnd','issueDate','expirationDate') AND
                    (v_value #>> '{}') !~ '^(Present|[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?)$' THEN
                    RETURN false;
                END IF;
                IF v_field = 'defaultLanguage' AND v_value #>> '{}' NOT IN ('en','id') THEN
                    RETURN false;
                END IF;
                IF v_field = 'defaultTheme' AND v_value #>> '{}' NOT IN ('dark','light','system') THEN
                    RETURN false;
                END IF;
            ELSIF jsonb_typeof(v_value) = 'array' THEN
                IF jsonb_array_length(v_value) > 100 OR EXISTS (
                    SELECT FROM jsonb_array_elements(v_value) AS item(value)
                    WHERE jsonb_typeof(item.value) <> 'string'
                        OR char_length(item.value #>> '{}') > 240
                        OR (item.value #>> '{}') ~ '[[:cntrl:]<>]') THEN
                    RETURN false;
                END IF;
            ELSIF jsonb_typeof(v_value) = 'boolean' AND
                v_field IN ('featured','downloadAvailable','showEmail','showPhone','showLocation','showLinkedIn','showGithub') THEN
                NULL;
            ELSIF jsonb_typeof(v_value) = 'number' AND v_field = 'displayOrder' THEN
                IF (v_value #>> '{}') !~ '^[0-9]{1,9}$' THEN
                    RETURN false;
                END IF;
            ELSE
                RETURN false;
            END IF;
        END LOOP;
    END LOOP;

    IF p_complete THEN
        CASE p_kind
        WHEN 'about' THEN
            IF NOT ((p_payload->'en') ?& ARRAY['title','body'] AND (p_payload->'id') ?& ARRAY['title','body']) THEN RETURN false; END IF;
        WHEN 'experience' THEN
            IF NOT ((p_payload->'shared') ? 'company' AND
                (p_payload->'en') ?& ARRAY['role','summary'] AND (p_payload->'id') ?& ARRAY['role','summary']) THEN RETURN false; END IF;
        WHEN 'education' THEN
            IF NOT ((p_payload->'shared') ?& ARRAY['institution','degree'] AND
                (p_payload->'en') ? 'summary' AND (p_payload->'id') ? 'summary') THEN RETURN false; END IF;
        WHEN 'project' THEN
            IF NOT ((p_payload->'en') ?& ARRAY['title','summary'] AND (p_payload->'id') ?& ARRAY['title','summary']) THEN RETURN false; END IF;
        WHEN 'skill' THEN
            IF NOT ((p_payload->'shared') ? 'category' AND (p_payload->'en') ? 'name' AND (p_payload->'id') ? 'name') THEN RETURN false; END IF;
        WHEN 'skill_category' THEN
            IF NOT ((p_payload->'en') ? 'name' AND (p_payload->'id') ? 'name') THEN RETURN false; END IF;
        WHEN 'certification' THEN
            IF NOT ((p_payload->'shared') ? 'issuer' AND (p_payload->'en') ? 'name' AND (p_payload->'id') ? 'name') THEN RETURN false; END IF;
        WHEN 'organization' THEN
            IF NOT ((p_payload->'shared') ? 'name' AND (p_payload->'en') ? 'role' AND (p_payload->'id') ? 'role') THEN RETURN false; END IF;
        WHEN 'contact' THEN
            IF NOT ((p_payload->'en') ? 'title' AND (p_payload->'id') ? 'title') THEN RETURN false; END IF;
        WHEN 'site' THEN
            IF NOT ((p_payload->'shared') ?& ARRAY['defaultLanguage','defaultTheme'] AND
                (p_payload->'en') ?& ARRAY['title','description'] AND (p_payload->'id') ?& ARRAY['title','description']) THEN RETURN false; END IF;
        ELSE
            RETURN false;
        END CASE;
    END IF;
    RETURN octet_length(p_payload::text) <= 262144;
END;
$$;
ALTER FUNCTION private.cms_payload_valid(text,jsonb,boolean) OWNER TO portfolio_cms_owner;

CREATE FUNCTION private.check_content_state()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_entity uuid;
    v_kind text;
BEGIN
    IF TG_TABLE_NAME = 'entity' THEN
        v_entity := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
        v_entity := OLD.entity_id;
    ELSE
        v_entity := NEW.entity_id;
    END IF;
    SELECT kind INTO v_kind FROM cms.entity WHERE id = v_entity;
    IF NOT FOUND OR v_kind = 'profile' THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (
        SELECT FROM cms.entity e JOIN cms.publication_state s ON s.entity_id = e.id
        WHERE e.id = v_entity
            AND (e.retired_at IS NULL) = (s.archived_at IS NULL)
            AND (s.archived_at IS NULL OR s.draft_revision_id IS NULL)
            AND s.draft_revision_id IS NOT DISTINCT FROM (
                SELECT r.id FROM cms.revision r WHERE r.entity_id = v_entity AND r.state = 'draft')
            AND (s.published_revision_id IS NULL OR EXISTS (
                SELECT FROM cms.revision r WHERE r.entity_id = v_entity AND r.id = s.published_revision_id
                    AND r.state = 'published' AND r.sealed_at IS NOT NULL AND r.schema_version = 1
                    AND private.cms_payload_valid(v_kind, r.payload, true)))
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid content publication state';
    END IF;
    RETURN NULL;
END;
$$;
ALTER FUNCTION private.check_content_state() OWNER TO portfolio_cms_owner;

CREATE FUNCTION api.content_fingerprint(p_action text, p_kind text, p_target uuid, p_slug text,
    p_revision uuid, p_edit bigint, p_lock bigint, p_schema integer, p_sort integer, p_payload jsonb)
RETURNS bytea LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT sha256(convert_to(jsonb_build_array(p_action,p_kind,p_target,p_slug,p_revision,
        p_edit,p_lock,p_schema,p_sort,p_payload)::text,'UTF8'));
$$;
ALTER FUNCTION api.content_fingerprint(text,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)
    OWNER TO portfolio_cms_owner;

CREATE FUNCTION api.content_mutate(p_action text, p_parent uuid, p_digest bytea, p_proof uuid,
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
        OR (p_action = 'create') <> (p_slug IS NOT NULL AND p_kind = 'project')
        OR (p_action <> 'create' AND p_slug IS NOT NULL)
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
ALTER FUNCTION api.content_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)
    OWNER TO portfolio_cms_owner;

CREATE FUNCTION api.content_admin_read(p_parent uuid,p_digest bytea,p_target uuid,p_history boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_result jsonb;
BEGIN
    PERFORM private.profile_actor(p_parent,p_digest);
    IF p_history THEN
        SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.version DESC),'[]'::jsonb) INTO v_result
        FROM (SELECT id,version,state,schema_version,sort_order,edit_version,sealed_at,first_published_at
            FROM cms.revision WHERE entity_id=p_target ORDER BY version DESC LIMIT 50) h;
    ELSE
        SELECT jsonb_build_object('entityId',e.id,'kind',e.kind,'slug',e.slug,
            'retiredAt',e.retired_at,'draftRevisionId',s.draft_revision_id,
            'publishedRevisionId',s.published_revision_id,'lockVersion',s.lock_version,
            'archivedAt',s.archived_at,'withdrawnAt',s.withdrawn_at,
            'draft',CASE WHEN d.id IS NULL THEN NULL ELSE jsonb_build_object(
                'id',d.id,'version',d.version,'schemaVersion',d.schema_version,'editVersion',d.edit_version,
                'sortOrder',d.sort_order,'payload',d.payload,
                'publishable',private.cms_payload_valid(e.kind,d.payload,true)) END)
        INTO v_result
        FROM cms.entity e JOIN cms.publication_state s ON s.entity_id=e.id
        LEFT JOIN cms.revision d ON d.id=s.draft_revision_id
        WHERE e.id=p_target AND e.kind<>'profile';
    END IF;
    RETURN v_result;
END;
$$;
ALTER FUNCTION api.content_admin_read(uuid,bytea,uuid,boolean) OWNER TO portfolio_cms_owner;

CREATE FUNCTION api.content_admin_list(p_parent uuid,p_digest bytea,p_kind text,p_search text,
    p_limit integer,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_items jsonb;
    v_total bigint;
BEGIN
    PERFORM private.profile_actor(p_parent,p_digest);
    IF (p_kind IS NOT NULL AND p_kind NOT IN ('about','experience','education','project','skill',
        'skill_category','certification','organization','contact','site'))
        OR p_search IS NOT NULL AND char_length(p_search)>100
        OR p_limit NOT BETWEEN 1 AND 100 OR p_offset NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid content query';
    END IF;
    WITH matched AS (
        SELECT e.id,e.kind,e.slug,e.created_at,e.updated_at,s.lock_version,s.archived_at,
            s.published_revision_id,s.draft_revision_id,
            coalesce(d.payload->'en'->>'title',d.payload->'en'->>'name',
                d.payload->'id'->>'title',d.payload->'id'->>'name',
                r.payload->'en'->>'title',r.payload->'en'->>'name',
                r.payload->'id'->>'title',r.payload->'id'->>'name','') AS title,
            d.edit_version,d.id AS draft_id
        FROM cms.entity e JOIN cms.publication_state s ON s.entity_id=e.id
        LEFT JOIN cms.revision d ON d.id=s.draft_revision_id
        LEFT JOIN cms.revision r ON r.id=s.published_revision_id
        WHERE e.kind<>'profile' AND e.purged_at IS NULL
            AND (p_kind IS NULL OR e.kind=p_kind)
            AND (p_search IS NULL OR p_search='' OR
                lower(coalesce(e.slug,'')||' '||coalesce(d.payload::text,'')||' '||coalesce(r.payload::text,''))
                    LIKE '%'||lower(p_search)||'%')
    )
    SELECT count(*) INTO v_total FROM matched;
    WITH matched AS (
        SELECT e.id,e.kind,e.slug,e.created_at,e.updated_at,s.lock_version,s.archived_at,
            s.published_revision_id,s.draft_revision_id,
            coalesce(d.payload->'en'->>'title',d.payload->'en'->>'name',
                d.payload->'id'->>'title',d.payload->'id'->>'name',
                r.payload->'en'->>'title',r.payload->'en'->>'name',
                r.payload->'id'->>'title',r.payload->'id'->>'name','') AS title,
            d.edit_version
        FROM cms.entity e JOIN cms.publication_state s ON s.entity_id=e.id
        LEFT JOIN cms.revision d ON d.id=s.draft_revision_id
        LEFT JOIN cms.revision r ON r.id=s.published_revision_id
        WHERE e.kind<>'profile' AND e.purged_at IS NULL
            AND (p_kind IS NULL OR e.kind=p_kind)
            AND (p_search IS NULL OR p_search='' OR
                lower(coalesce(e.slug,'')||' '||coalesce(d.payload::text,'')||' '||coalesce(r.payload::text,''))
                    LIKE '%'||lower(p_search)||'%')
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'slug',slug,'title',title,
        'status',CASE WHEN archived_at IS NOT NULL THEN 'archived'
            WHEN published_revision_id IS NOT NULL AND draft_revision_id IS NOT NULL THEN 'published-with-draft'
            WHEN published_revision_id IS NOT NULL THEN 'published'
            WHEN draft_revision_id IS NOT NULL THEN 'draft' ELSE 'unpublished' END,
        'lockVersion',lock_version,'editVersion',edit_version,'createdAt',created_at,'updatedAt',updated_at)
        ORDER BY kind,title,id),'[]'::jsonb) INTO v_items
    FROM (SELECT * FROM matched ORDER BY kind,title,id LIMIT p_limit OFFSET p_offset) page;
    RETURN jsonb_build_object('items',v_items,'total',v_total,'limit',p_limit,'offset',p_offset);
END;
$$;
ALTER FUNCTION api.content_admin_list(uuid,bytea,text,text,integer,integer) OWNER TO portfolio_cms_owner;

CREATE FUNCTION api.cms_admin_dashboard(p_parent uuid,p_digest bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_result jsonb;
BEGIN
    PERFORM private.profile_actor(p_parent,p_digest);
    SELECT jsonb_build_object(
        'counts',jsonb_build_object(
            'projects',(SELECT count(*) FROM cms.entity WHERE kind='project' AND retired_at IS NULL AND purged_at IS NULL),
            'certifications',(SELECT count(*) FROM cms.entity WHERE kind='certification' AND retired_at IS NULL AND purged_at IS NULL),
            'experience',(SELECT count(*) FROM cms.entity WHERE kind='experience' AND retired_at IS NULL AND purged_at IS NULL),
            'skills',(SELECT count(*) FROM cms.entity WHERE kind='skill' AND retired_at IS NULL AND purged_at IS NULL),
            'media',(SELECT count(*) FROM cms.media_asset WHERE state<>'deleted'),
            'draft',(SELECT count(*) FROM cms.publication_state WHERE draft_revision_id IS NOT NULL),
            'published',(SELECT count(*) FROM cms.publication_state WHERE published_revision_id IS NOT NULL)),
        'mediaBytes',(SELECT coalesce(sum(byte_size),0) FROM cms.media_asset WHERE state='ready'),
        'publicationGeneration',(SELECT generation FROM private.publication_control WHERE id),
        'recentActivity',(SELECT coalesce(jsonb_agg(jsonb_build_object('action',action,'outcome',outcome,
            'subjectKind',subject_kind,'subjectId',subject_id,'createdAt',created_at) ORDER BY created_at DESC),'[]'::jsonb)
            FROM (SELECT action,outcome,subject_kind,subject_id,created_at FROM private.audit_event
                ORDER BY created_at DESC LIMIT 10) activity))
    INTO v_result;
    RETURN v_result;
END;
$$;
ALTER FUNCTION api.cms_admin_dashboard(uuid,bytea) OWNER TO portfolio_cms_owner;

CREATE FUNCTION api.published_content(p_locale text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_result jsonb;
BEGIN
    IF p_locale IS NULL OR p_locale NOT IN ('en','id') THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Unsupported locale';
    END IF;
    SELECT jsonb_build_object('schemaVersion',1,'publicationGeneration',g.generation,
        'locale',p_locale,'data',coalesce(jsonb_agg(jsonb_build_object(
            'id',published.id,'kind',published.kind,'slug',published.slug,
            'sortOrder',published.sort_order,'data',published.data)
            ORDER BY published.kind,published.sort_order,published.slug,published.id)
            FILTER (WHERE published.id IS NOT NULL),'[]'::jsonb))
    INTO STRICT v_result
    FROM private.publication_control g
    LEFT JOIN LATERAL (
        SELECT e.id,e.kind,e.slug,r.sort_order,
            jsonb_build_object(
                'shared',CASE WHEN e.kind='contact' THEN jsonb_strip_nulls(jsonb_build_object(
                    'email',CASE WHEN (r.payload->'shared'->>'showEmail')::boolean IS TRUE
                        THEN r.payload->'shared'->'email' END,
                    'phone',CASE WHEN (r.payload->'shared'->>'showPhone')::boolean IS TRUE
                        THEN r.payload->'shared'->'phone' END,
                    'location',CASE WHEN (r.payload->'shared'->>'showLocation')::boolean IS TRUE
                        THEN r.payload->'shared'->'location' END,
                    'linkedin',CASE WHEN (r.payload->'shared'->>'showLinkedIn')::boolean IS TRUE
                        THEN r.payload->'shared'->'linkedin' END,
                    'github',CASE WHEN (r.payload->'shared'->>'showGithub')::boolean IS TRUE
                        THEN r.payload->'shared'->'github' END))
                    ELSE r.payload->'shared' END,
                p_locale,r.payload->p_locale) AS data
        FROM cms.entity e
        JOIN cms.publication_state s ON s.entity_id=e.id
        JOIN cms.revision r ON r.entity_id=e.id AND r.id=s.published_revision_id
        WHERE e.kind<>'profile' AND e.retired_at IS NULL AND e.purged_at IS NULL
            AND s.archived_at IS NULL AND s.withdrawn_at IS NULL
            AND r.state='published' AND r.schema_version=1
            AND private.cms_payload_valid(e.kind,r.payload,true)
    ) published ON true
    GROUP BY g.generation;
    RETURN v_result;
END;
$$;
ALTER FUNCTION api.published_content(text) OWNER TO portfolio_projection_owner;

CREATE TRIGGER profile_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON cms.revision
    FOR EACH ROW EXECUTE FUNCTION private.guard_content_revision();
CREATE CONSTRAINT TRIGGER content_entity_state AFTER INSERT OR UPDATE ON cms.entity
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_content_state();
CREATE CONSTRAINT TRIGGER content_revision_state AFTER INSERT OR UPDATE OR DELETE ON cms.revision
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_content_state();
CREATE CONSTRAINT TRIGGER content_publication_state AFTER INSERT OR UPDATE OR DELETE ON cms.publication_state
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_content_state();

SET ROLE portfolio_cms_owner;
GRANT EXECUTE ON FUNCTION private.cms_payload_valid(text,jsonb,boolean) TO portfolio_projection_owner;
REVOKE ALL ON FUNCTION private.cms_payload_valid(text,jsonb,boolean)
    FROM PUBLIC,anon,authenticated,service_role,projection_login,cms_operation_login,auth_session_login;
REVOKE ALL ON FUNCTION private.check_content_state()
    FROM PUBLIC,anon,authenticated,service_role,projection_login,cms_operation_login,auth_session_login;
REVOKE ALL ON FUNCTION api.content_fingerprint(text,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)
    FROM PUBLIC,anon,authenticated,service_role,projection_login,auth_session_login;
REVOKE ALL ON FUNCTION api.content_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)
    FROM PUBLIC,anon,authenticated,service_role,projection_login,auth_session_login;
REVOKE ALL ON FUNCTION api.content_admin_read(uuid,bytea,uuid,boolean)
    FROM PUBLIC,anon,authenticated,service_role,projection_login,auth_session_login;
REVOKE ALL ON FUNCTION api.content_admin_list(uuid,bytea,text,text,integer,integer)
    FROM PUBLIC,anon,authenticated,service_role,projection_login,auth_session_login;
REVOKE ALL ON FUNCTION api.cms_admin_dashboard(uuid,bytea)
    FROM PUBLIC,anon,authenticated,service_role,projection_login,auth_session_login;
GRANT EXECUTE ON FUNCTION api.content_fingerprint(text,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)
    TO cms_operation_login;
GRANT EXECUTE ON FUNCTION api.content_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,text,uuid,text,uuid,bigint,bigint,integer,integer,jsonb)
    TO cms_operation_login;
GRANT EXECUTE ON FUNCTION api.content_admin_read(uuid,bytea,uuid,boolean),
    api.content_admin_list(uuid,bytea,text,text,integer,integer),api.cms_admin_dashboard(uuid,bytea)
    TO cms_operation_login;
RESET ROLE;

SET ROLE portfolio_projection_owner;
REVOKE ALL ON FUNCTION api.published_content(text)
    FROM PUBLIC,anon,authenticated,service_role,cms_operation_login,auth_session_login;
GRANT EXECUTE ON FUNCTION api.published_content(text) TO projection_login;
RESET ROLE;

REVOKE CREATE ON SCHEMA api FROM portfolio_cms_owner,portfolio_projection_owner;
REVOKE CREATE ON SCHEMA private FROM portfolio_cms_owner;
RESET ROLE;
REVOKE SET OPTION FOR portfolio_cms_owner,portfolio_projection_owner FROM CURRENT_USER;
RESET ROLE;
