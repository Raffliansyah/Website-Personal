-- Draft-only seed operation. Hosted application requires owner review.
SET LOCAL search_path = pg_catalog;
SELECT set_config('portfolio.import_operator', current_user::text, true);
GRANT portfolio_cms_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA private, api TO portfolio_cms_owner;
SET LOCAL ROLE portfolio_cms_owner;

CREATE TABLE private.portfolio_import (
    source_key text PRIMARY KEY CHECK (source_key ~ '^[a-z0-9:_-]{1,100}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.portfolio_import ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.portfolio_import FORCE ROW LEVEL SECURITY;
CREATE POLICY portfolio_import_owner ON private.portfolio_import TO portfolio_cms_owner
    USING (true) WITH CHECK (true);
REVOKE ALL ON private.portfolio_import FROM PUBLIC, anon, authenticated, service_role,
    auth_session_login, cms_operation_login, projection_login;

CREATE FUNCTION api.import_portfolio_draft(p_parent uuid, p_digest bytea, p_source text,
    p_kind text, p_slug text, p_sort integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $import$
DECLARE
    v_issued timestamptz;
    v_fingerprint bytea;
    v_result jsonb;
BEGIN
    PERFORM private.profile_actor(p_parent, p_digest);
    IF p_source IS NULL OR p_source !~ '^[a-z0-9:_-]{1,100}$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid source key';
    END IF;
    INSERT INTO private.portfolio_import(source_key) VALUES (p_source) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'skipped'); END IF;

    IF EXISTS (
        SELECT 1 FROM cms.entity e JOIN cms.publication_state s ON s.entity_id = e.id
        LEFT JOIN cms.revision r ON r.id = coalesce(s.draft_revision_id, s.published_revision_id)
        WHERE e.kind = p_kind AND (
            e.kind IN ('profile', 'about', 'contact', 'site') OR
            (p_slug IS NOT NULL AND e.slug = p_slug) OR r.payload = p_payload
        )
    ) THEN RETURN jsonb_build_object('status', 'skipped'); END IF;

    v_issued := clock_timestamp();
    IF p_kind = 'profile' THEN
        v_fingerprint := api.profile_fingerprint('create', NULL, NULL, NULL, NULL, 1, p_payload);
        v_result := api.profile_mutate('create', p_parent, p_digest, NULL, gen_random_uuid(),
            v_fingerprint, v_issued, v_issued + interval '2 minutes', gen_random_uuid(),
            NULL, NULL, NULL, NULL, 1, p_payload);
    ELSE
        v_fingerprint := api.content_fingerprint('create', p_kind, NULL, p_slug, NULL, NULL, NULL, 1, p_sort, p_payload);
        v_result := api.content_mutate('create', p_parent, p_digest, NULL, gen_random_uuid(),
            v_fingerprint, v_issued, v_issued + interval '2 minutes', gen_random_uuid(),
            p_kind, NULL, p_slug, NULL, NULL, NULL, 1, p_sort, p_payload);
    END IF;
    RETURN jsonb_build_object('status', 'created', 'id', v_result->>'entityId');
END;
$import$;
REVOKE ALL ON FUNCTION api.import_portfolio_draft(uuid,bytea,text,text,text,integer,jsonb)
    FROM PUBLIC, anon, authenticated, service_role, auth_session_login, projection_login;
GRANT EXECUTE ON FUNCTION api.import_portfolio_draft(uuid,bytea,text,text,text,integer,jsonb) TO cms_operation_login;
CREATE OR REPLACE FUNCTION api.profile_admin_current(p_parent uuid, p_digest bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $profile$
DECLARE v_result jsonb;
BEGIN
    PERFORM private.profile_actor(p_parent, p_digest);
    SELECT jsonb_build_object(
        'id', e.id, 'kind', 'profile',
        'status', CASE WHEN s.draft_revision_id IS NOT NULL AND s.published_revision_id IS NOT NULL THEN 'published-with-draft'
            WHEN s.draft_revision_id IS NOT NULL THEN 'draft'
            WHEN s.published_revision_id IS NOT NULL THEN 'published' ELSE 'unpublished' END,
        'draftRevisionId', s.draft_revision_id, 'editVersion', r.edit_version,
        'latestSealedRevisionId', CASE WHEN s.published_revision_id IS NULL THEN sealed.id END,
        'lockVersion', s.lock_version, 'payload', r.payload)
    INTO v_result
    FROM cms.entity e JOIN cms.publication_state s ON s.entity_id = e.id
    LEFT JOIN LATERAL (SELECT id FROM cms.revision WHERE entity_id = e.id
        AND sealed_at IS NOT NULL ORDER BY version DESC LIMIT 1) sealed ON true
    LEFT JOIN cms.revision r ON r.entity_id = e.id
        AND r.id = coalesce(s.draft_revision_id, s.published_revision_id, sealed.id)
    WHERE e.kind = 'profile' AND e.purged_at IS NULL AND e.retired_at IS NULL
        AND s.archived_at IS NULL;
    RETURN v_result;
END;
$profile$;

DO $restore$
BEGIN
    PERFORM set_config('role', current_setting('portfolio.import_operator'), true);
END;
$restore$;
REVOKE CREATE ON SCHEMA private, api FROM portfolio_cms_owner;
REVOKE SET OPTION FOR portfolio_cms_owner FROM CURRENT_USER;
