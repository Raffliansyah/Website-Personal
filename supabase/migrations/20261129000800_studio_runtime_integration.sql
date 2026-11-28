SET LOCAL search_path = pg_catalog;

GRANT portfolio_cms_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA api TO portfolio_cms_owner;

CREATE FUNCTION api.profile_admin_current(p_parent uuid, p_digest bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_result jsonb;
BEGIN
    PERFORM private.profile_actor(p_parent, p_digest);
    SELECT jsonb_build_object(
        'id', e.id, 'kind', 'profile',
        'status', CASE WHEN s.draft_revision_id IS NOT NULL THEN 'draft' ELSE 'published' END,
        'draftRevisionId', s.draft_revision_id, 'editVersion', r.edit_version,
        'lockVersion', s.lock_version, 'payload', r.payload)
    INTO v_result
    FROM cms.entity e JOIN cms.publication_state s ON s.entity_id = e.id
    LEFT JOIN cms.revision r ON r.entity_id = e.id
        AND r.id = coalesce(s.draft_revision_id, s.published_revision_id)
    WHERE e.kind = 'profile' AND e.purged_at IS NULL AND e.retired_at IS NULL
        AND s.archived_at IS NULL;
    RETURN v_result;
END;
$$;

ALTER FUNCTION api.profile_admin_current(uuid, bytea) OWNER TO portfolio_cms_owner;
SET LOCAL ROLE portfolio_cms_owner;
REVOKE ALL ON FUNCTION api.profile_admin_current(uuid, bytea)
    FROM PUBLIC, anon, authenticated, service_role, auth_session_login, projection_login;
GRANT EXECUTE ON FUNCTION api.profile_admin_current(uuid, bytea) TO cms_operation_login;
RESET ROLE;
REVOKE CREATE ON SCHEMA api FROM portfolio_cms_owner;
REVOKE SET OPTION FOR portfolio_cms_owner FROM CURRENT_USER;

-- The migrator cannot issue ACL changes after transferring function ownership.
GRANT portfolio_auth_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA api TO portfolio_auth_owner;
-- PostgreSQL requires an UPDATE column privilege and policy for SELECT FOR UPDATE.
GRANT UPDATE (id) ON private.admin_account TO portfolio_auth_owner;
CREATE POLICY auth_owner_account_lock ON private.admin_account FOR UPDATE TO portfolio_auth_owner
    USING (enabled) WITH CHECK (false);
SET LOCAL ROLE portfolio_auth_owner;

CREATE OR REPLACE FUNCTION api.auth_rate_limit(
    p_scope text,
    p_key_digest bytea,
    p_secondary_digest bytea,
    p_global_digest bytea
)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz;
    v_global_start timestamptz;
    v_window_start timestamptz;
    v_limit integer;
    v_count bigint;
    v_retry integer;
    v_active bigint;
    v_needed integer := 0;
    v_scopes text[];
    v_digests bytea[];
    v_windows interval[];
    v_window_starts timestamptz[] := ARRAY[]::timestamptz[];
    v_limits integer[];
    v_index integer;
BEGIN
    IF p_scope IS NULL OR p_key_digest IS NULL OR octet_length(p_key_digest) <> 32
        OR p_global_digest IS NULL OR octet_length(p_global_digest) <> 32 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid rate limit key';
    END IF;

    PERFORM pg_advisory_xact_lock(773241557101::bigint);
    v_now := clock_timestamp();

    CASE p_scope
        WHEN 'login_pair' THEN
            IF p_secondary_digest IS NULL OR octet_length(p_secondary_digest) <> 32 THEN
                RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid rate limit key';
            END IF;
            v_scopes := ARRAY['login_pair', 'login_source'];
            v_digests := ARRAY[p_key_digest, p_secondary_digest];
            v_windows := ARRAY[interval '15 minutes', interval '15 minutes'];
            v_limits := ARRAY[5, 20];
        WHEN 'mfa_flow' THEN
            v_scopes := ARRAY['mfa_flow'];
            v_digests := ARRAY[p_key_digest];
            v_windows := ARRAY[interval '10 minutes'];
            v_limits := ARRAY[5];
        WHEN 'step_up_flow' THEN
            v_scopes := ARRAY['step_up_flow'];
            v_digests := ARRAY[p_key_digest];
            v_windows := ARRAY[interval '10 minutes'];
            v_limits := ARRAY[5];
        WHEN 'recovery_source' THEN
            IF p_secondary_digest IS NULL OR octet_length(p_secondary_digest) <> 32 THEN
                RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid rate limit key';
            END IF;
            v_scopes := ARRAY['recovery_source', 'recovery_identity'];
            v_digests := ARRAY[p_key_digest, p_secondary_digest];
            v_windows := ARRAY[interval '1 hour', interval '1 hour'];
            v_limits := ARRAY[3, 3];
        WHEN 'global' THEN
            v_scopes := ARRAY[]::text[];
        ELSE
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid rate limit scope';
    END CASE;

    WITH expired AS (
        SELECT bucket.ctid
        FROM private.rate_limit_bucket AS bucket
        WHERE bucket.expires_at <= v_now
        ORDER BY bucket.expires_at
        LIMIT 500
        FOR UPDATE SKIP LOCKED
    )
    DELETE FROM private.rate_limit_bucket AS bucket
    USING expired
    WHERE bucket.ctid = expired.ctid;

    v_global_start := date_bin(interval '1 minute', v_now, timestamptz '2000-01-01 00:00:00+00');
    SELECT count(*) INTO v_active
    FROM private.rate_limit_bucket
    WHERE expires_at > v_now;

    IF NOT EXISTS (
        SELECT 1 FROM private.rate_limit_bucket
        WHERE scope = 'auth_global' AND key_digest = p_global_digest AND window_start = v_global_start
    ) THEN
        v_needed := v_needed + 1;
    END IF;
    FOR v_index IN 1..cardinality(v_scopes) LOOP
        IF p_scope IN ('mfa_flow', 'step_up_flow') THEN
            SELECT max(window_start) INTO v_window_start
            FROM private.rate_limit_bucket
            WHERE scope = v_scopes[v_index] AND key_digest = v_digests[v_index]
                AND expires_at > v_now;
            v_window_start := coalesce(v_window_start, v_now);
        ELSE
            v_window_start := date_bin(v_windows[v_index], v_now, timestamptz '2000-01-01 00:00:00+00');
        END IF;
        v_window_starts[v_index] := v_window_start;
        IF NOT EXISTS (
            SELECT 1 FROM private.rate_limit_bucket
            WHERE scope = v_scopes[v_index] AND key_digest = v_digests[v_index]
                AND window_start = v_window_start
        ) THEN
            v_needed := v_needed + 1;
        END IF;
    END LOOP;

    IF v_active + v_needed > 10000 THEN
        RETURN QUERY SELECT false, 60;
        RETURN;
    END IF;

    INSERT INTO private.rate_limit_bucket(scope, key_digest, window_start, count, expires_at)
    VALUES ('auth_global', p_global_digest, v_global_start, 1, v_global_start + interval '1 minute')
    ON CONFLICT (scope, key_digest, window_start)
    DO UPDATE SET count = private.rate_limit_bucket.count + 1
    RETURNING count INTO v_count;
    IF v_count > 120 THEN
        v_retry := greatest(1, ceil(extract(epoch FROM (v_global_start + interval '1 minute' - v_now)))::integer);
        RETURN QUERY SELECT false, v_retry;
        RETURN;
    END IF;

    FOR v_index IN 1..cardinality(v_scopes) LOOP
        v_window_start := v_window_starts[v_index];
        INSERT INTO private.rate_limit_bucket(scope, key_digest, window_start, count, expires_at)
        VALUES (v_scopes[v_index], v_digests[v_index], v_window_start, 1,
            v_window_start + v_windows[v_index])
        ON CONFLICT (scope, key_digest, window_start)
        DO UPDATE SET count = private.rate_limit_bucket.count + 1
        RETURNING count INTO v_count;
        IF v_count > v_limits[v_index] THEN
            v_retry := greatest(coalesce(v_retry, 0), 1, ceil(extract(epoch FROM
                (v_window_start + v_windows[v_index] - v_now)))::integer);
        END IF;
    END LOOP;

    RETURN QUERY SELECT v_retry IS NULL, coalesce(v_retry, 0);
END;
$$;

REVOKE ALL ON FUNCTION api.auth_rate_limit(text, bytea, bytea, bytea)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_flow_create(uuid, uuid, bigint, bytea, timestamptz, bytea, text, jsonb)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_flow_claim(bytea)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_flow_update(uuid, bytea, bigint, bytea, text, jsonb)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_flow_release(uuid, bytea, bigint, jsonb, boolean)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_session_issue(uuid, bytea, bigint, uuid, bytea, bytea, text)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_session_read(bytea, boolean)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_session_refresh_claim(bytea)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_session_refresh_complete(uuid, bytea, bigint, bytea, text)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_session_revoke(bytea)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_step_up_create(uuid, bytea, bytea, text, uuid, uuid, bytea)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
REVOKE ALL ON FUNCTION api.auth_step_up_verify(uuid, bytea, bytea)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;

GRANT EXECUTE ON FUNCTION api.auth_rate_limit(text, bytea, bytea, bytea),
    api.auth_flow_create(uuid, uuid, bigint, bytea, timestamptz, bytea, text, jsonb),
    api.auth_flow_claim(bytea), api.auth_flow_update(uuid, bytea, bigint, bytea, text, jsonb),
    api.auth_flow_release(uuid, bytea, bigint, jsonb, boolean),
    api.auth_session_issue(uuid, bytea, bigint, uuid, bytea, bytea, text),
    api.auth_session_read(bytea, boolean), api.auth_session_refresh_claim(bytea),
    api.auth_session_refresh_complete(uuid, bytea, bigint, bytea, text),
    api.auth_session_revoke(bytea), api.auth_step_up_create(uuid, bytea, bytea, text, uuid, uuid, bytea),
    api.auth_step_up_verify(uuid, bytea, bytea)
    TO auth_session_login;
RESET ROLE;
REVOKE CREATE ON SCHEMA api FROM portfolio_auth_owner;
REVOKE SET OPTION FOR portfolio_auth_owner FROM CURRENT_USER;
