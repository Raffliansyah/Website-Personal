-- Apply transactionally as the trusted migration owner.
SET LOCAL search_path = pg_catalog;

ALTER TABLE private.admin_session
    ADD COLUMN flow_epoch bigint NOT NULL DEFAULT 0 CHECK (flow_epoch >= 0),
    ADD COLUMN flow_lease_until timestamptz;

CREATE INDEX admin_session_flow_lease_idx
    ON private.admin_session (flow_lease_until)
    WHERE flow_lease_until IS NOT NULL;

GRANT portfolio_auth_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE, CREATE ON SCHEMA api TO portfolio_auth_owner;
GRANT USAGE ON SCHEMA private TO portfolio_auth_owner;
GRANT SELECT, INSERT, UPDATE ON private.admin_session TO portfolio_auth_owner;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.rate_limit_bucket TO portfolio_auth_owner;

CREATE POLICY auth_owner_session_access ON private.admin_session
    FOR ALL TO portfolio_auth_owner USING (true) WITH CHECK (true);
CREATE POLICY auth_owner_rate_limit_access ON private.rate_limit_bucket
    FOR ALL TO portfolio_auth_owner USING (true) WITH CHECK (true);

CREATE FUNCTION api.auth_rate_limit(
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
    v_now timestamptz := clock_timestamp();
    v_window interval := interval '15 minutes';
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
    v_limits integer[];
    v_index integer;
BEGIN
    IF p_scope IS NULL OR p_key_digest IS NULL OR octet_length(p_key_digest) <> 32
        OR p_global_digest IS NULL OR octet_length(p_global_digest) <> 32 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid rate limit key';
    END IF;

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
        ELSE
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid rate limit scope';
    END CASE;

    PERFORM pg_advisory_xact_lock(773241557101::bigint);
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
    FOR v_index IN 1..array_length(v_scopes, 1) LOOP
        v_window_start := date_bin(v_windows[v_index], v_now, timestamptz '2000-01-01 00:00:00+00');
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

    FOR v_index IN 1..array_length(v_scopes, 1) LOOP
        v_window_start := date_bin(v_windows[v_index], v_now, timestamptz '2000-01-01 00:00:00+00');
        INSERT INTO private.rate_limit_bucket(scope, key_digest, window_start, count, expires_at)
        VALUES (v_scopes[v_index], v_digests[v_index], v_window_start, 1,
            v_window_start + v_windows[v_index])
        ON CONFLICT (scope, key_digest, window_start)
        DO UPDATE SET count = private.rate_limit_bucket.count + 1
        RETURNING count INTO v_count;
        IF v_count > v_limits[v_index] THEN
            v_retry := greatest(1, ceil(extract(epoch FROM
                (v_window_start + v_windows[v_index] - v_now)))::integer);
            RETURN QUERY SELECT false, v_retry;
            RETURN;
        END IF;
    END LOOP;

    RETURN QUERY SELECT true, 0;
END;
$$;
ALTER FUNCTION api.auth_rate_limit(text, bytea, bytea, bytea) OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_flow_create(
    p_flow_id uuid,
    p_owner_id uuid,
    p_owner_epoch bigint,
    p_cookie_digest bytea,
    p_expires_at timestamptz,
    p_encrypted_tokens bytea,
    p_key_id text,
    p_flow_state jsonb
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
BEGIN
    IF p_flow_id IS NULL OR p_owner_id IS NULL OR p_owner_epoch < 0
        OR p_cookie_digest IS NULL OR octet_length(p_cookie_digest) <> 32
        OR p_expires_at <= v_now OR p_expires_at > v_now + interval '10 minutes'
        OR p_encrypted_tokens IS NULL OR octet_length(p_encrypted_tokens) NOT BETWEEN 29 AND 16384
        OR p_key_id !~ '^[a-z0-9][a-z0-9_-]{0,31}$'
        OR p_flow_state IS NULL OR jsonb_typeof(p_flow_state) <> 'object'
        OR octet_length(p_flow_state::text) > 4096 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid authentication flow';
    END IF;
    PERFORM 1 FROM private.admin_account AS account
    WHERE account.id = p_owner_id AND account.enabled AND account.session_epoch = p_owner_epoch;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication unavailable'; END IF;

    INSERT INTO private.admin_session(
        id, owner_id, kind, cookie_digest, owner_epoch, expires_at, encrypted_tokens, key_id, flow_state
    ) VALUES (
        p_flow_id, p_owner_id, 'login', p_cookie_digest, p_owner_epoch, p_expires_at,
        p_encrypted_tokens, p_key_id, p_flow_state
    );
    RETURN p_flow_id;
END;
$$;
ALTER FUNCTION api.auth_flow_create(uuid, uuid, bigint, bytea, timestamptz, bytea, text, jsonb)
    OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_flow_claim(p_cookie_digest bytea)
RETURNS TABLE (
    flow_id uuid,
    owner_id uuid,
    auth_user_id uuid,
    owner_epoch bigint,
    flow_kind text,
    flow_expires_at timestamptz,
    encrypted_tokens bytea,
    token_key_id text,
    flow_state jsonb,
    claim_epoch bigint
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_owner_id uuid;
    v_flow private.admin_session%ROWTYPE;
    v_auth_user uuid;
    v_owner_epoch bigint;
BEGIN
    IF p_cookie_digest IS NULL OR octet_length(p_cookie_digest) <> 32 THEN RETURN; END IF;
    SELECT session.owner_id INTO v_owner_id
    FROM private.admin_session AS session
    WHERE session.cookie_digest = p_cookie_digest AND session.kind IN ('login', 'enrollment')
        AND session.revoked_at IS NULL AND session.consumed_at IS NULL AND session.expires_at > v_now;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT account.auth_user_id, account.session_epoch INTO v_auth_user, v_owner_epoch
    FROM private.admin_account AS account
    WHERE account.id = v_owner_id AND account.enabled
    FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;

    SELECT session.* INTO v_flow
    FROM private.admin_session AS session
    WHERE session.cookie_digest = p_cookie_digest AND session.owner_id = v_owner_id
        AND session.owner_epoch = v_owner_epoch AND session.kind IN ('login', 'enrollment')
        AND session.revoked_at IS NULL AND session.consumed_at IS NULL
        AND session.expires_at > v_now
        AND (session.flow_lease_until IS NULL OR session.flow_lease_until <= v_now)
    FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;

    UPDATE private.admin_session AS session
    SET flow_epoch = session.flow_epoch + 1, flow_lease_until = least(session.expires_at, v_now + interval '15 seconds')
    WHERE session.id = v_flow.id
    RETURNING session.* INTO v_flow;

    RETURN QUERY SELECT v_flow.id, v_flow.owner_id, v_auth_user, v_flow.owner_epoch,
        v_flow.kind, v_flow.expires_at, v_flow.encrypted_tokens, v_flow.key_id,
        v_flow.flow_state, v_flow.flow_epoch;
END;
$$;
ALTER FUNCTION api.auth_flow_claim(bytea) OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_flow_update(
    p_flow_id uuid,
    p_cookie_digest bytea,
    p_claim_epoch bigint,
    p_encrypted_tokens bytea,
    p_key_id text,
    p_flow_state jsonb
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
BEGIN
    IF p_encrypted_tokens IS NULL OR octet_length(p_encrypted_tokens) NOT BETWEEN 29 AND 16384
        OR p_key_id !~ '^[a-z0-9][a-z0-9_-]{0,31}$'
        OR p_flow_state IS NULL OR jsonb_typeof(p_flow_state) <> 'object'
        OR octet_length(p_flow_state::text) > 4096 THEN RETURN false; END IF;
    UPDATE private.admin_session AS session
    SET encrypted_tokens = p_encrypted_tokens, key_id = p_key_id, flow_state = p_flow_state,
        flow_lease_until = NULL
    FROM private.admin_account AS account
    WHERE session.id = p_flow_id AND session.cookie_digest = p_cookie_digest
        AND session.flow_epoch = p_claim_epoch AND session.flow_lease_until > v_now
        AND session.kind IN ('login', 'enrollment') AND session.revoked_at IS NULL
        AND session.consumed_at IS NULL AND session.expires_at > v_now
        AND account.id = session.owner_id AND account.enabled AND account.session_epoch = session.owner_epoch;
    RETURN FOUND;
END;
$$;
ALTER FUNCTION api.auth_flow_update(uuid, bytea, bigint, bytea, text, jsonb)
    OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_flow_release(
    p_flow_id uuid,
    p_cookie_digest bytea,
    p_claim_epoch bigint,
    p_flow_state jsonb,
    p_revoke boolean
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
BEGIN
    IF p_flow_state IS NULL OR jsonb_typeof(p_flow_state) <> 'object'
        OR octet_length(p_flow_state::text) > 4096 THEN RETURN false; END IF;
    UPDATE private.admin_session AS session
    SET flow_state = p_flow_state, flow_lease_until = NULL,
        revoked_at = CASE WHEN p_revoke THEN v_now ELSE session.revoked_at END
    FROM private.admin_account AS account
    WHERE session.id = p_flow_id AND session.cookie_digest = p_cookie_digest
        AND session.flow_epoch = p_claim_epoch AND session.flow_lease_until > v_now
        AND session.kind IN ('login', 'enrollment') AND session.revoked_at IS NULL
        AND session.consumed_at IS NULL AND session.expires_at > v_now
        AND account.id = session.owner_id AND account.enabled AND account.session_epoch = session.owner_epoch;
    RETURN FOUND;
END;
$$;
ALTER FUNCTION api.auth_flow_release(uuid, bytea, bigint, jsonb, boolean)
    OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_session_issue(
    p_flow_id uuid,
    p_flow_digest bytea,
    p_claim_epoch bigint,
    p_session_id uuid,
    p_session_digest bytea,
    p_encrypted_tokens bytea,
    p_key_id text
)
RETURNS TABLE (session_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_owner_id uuid;
    v_owner_epoch bigint;
    v_owner_enabled boolean;
    v_flow private.admin_session%ROWTYPE;
BEGIN
    IF p_session_id IS NULL OR p_session_digest IS NULL OR octet_length(p_session_digest) <> 32
        OR p_encrypted_tokens IS NULL OR octet_length(p_encrypted_tokens) NOT BETWEEN 29 AND 16384
        OR p_key_id !~ '^[a-z0-9][a-z0-9_-]{0,31}$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid authentication session';
    END IF;
    SELECT flow.owner_id INTO v_owner_id FROM private.admin_session AS flow
    WHERE flow.id = p_flow_id AND flow.cookie_digest = p_flow_digest
        AND flow.flow_epoch = p_claim_epoch AND flow.flow_lease_until > v_now
        AND flow.kind IN ('login', 'enrollment') AND flow.revoked_at IS NULL
        AND flow.consumed_at IS NULL AND flow.expires_at > v_now;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication flow expired'; END IF;
    SELECT account.session_epoch, account.enabled INTO v_owner_epoch, v_owner_enabled
    FROM private.admin_account AS account WHERE account.id = v_owner_id FOR UPDATE;
    IF NOT FOUND OR NOT v_owner_enabled THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication flow expired';
    END IF;
    SELECT flow.* INTO v_flow FROM private.admin_session AS flow
    WHERE flow.id = p_flow_id AND flow.owner_id = v_owner_id AND flow.owner_epoch = v_owner_epoch
        AND flow.cookie_digest = p_flow_digest AND flow.flow_epoch = p_claim_epoch
        AND flow.flow_lease_until > v_now AND flow.kind IN ('login', 'enrollment')
        AND flow.revoked_at IS NULL AND flow.consumed_at IS NULL AND flow.expires_at > v_now
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication flow expired'; END IF;

    UPDATE private.admin_session SET consumed_at = v_now, flow_lease_until = NULL WHERE id = v_flow.id;
    INSERT INTO private.admin_session(
        id, owner_id, kind, cookie_digest, owner_epoch, expires_at, idle_until, aal,
        recent_at, encrypted_tokens, key_id
    ) VALUES (
        p_session_id, v_flow.owner_id, 'session', p_session_digest, v_flow.owner_epoch,
        v_now + interval '8 hours', v_now + interval '30 minutes', 2, v_now,
        p_encrypted_tokens, p_key_id
    );
    RETURN QUERY SELECT p_session_id, v_now + interval '8 hours';
END;
$$;
ALTER FUNCTION api.auth_session_issue(uuid, bytea, bigint, uuid, bytea, bytea, text)
    OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_session_read(p_cookie_digest bytea, p_touch boolean)
RETURNS TABLE (
    session_id uuid,
    owner_id uuid,
    auth_user_id uuid,
    owner_epoch bigint,
    expires_at timestamptz,
    idle_until timestamptz,
    recent_at timestamptz,
    encrypted_tokens bytea,
    token_key_id text
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_owner_id uuid;
    v_owner_epoch bigint;
    v_owner_enabled boolean;
    v_session private.admin_session%ROWTYPE;
    v_auth_user uuid;
BEGIN
    IF p_cookie_digest IS NULL OR octet_length(p_cookie_digest) <> 32 THEN RETURN; END IF;
    SELECT session.owner_id INTO v_owner_id FROM private.admin_session AS session
    WHERE session.cookie_digest = p_cookie_digest AND session.kind = 'session';
    IF NOT FOUND THEN RETURN; END IF;
    SELECT account.auth_user_id, account.session_epoch, account.enabled
        INTO v_auth_user, v_owner_epoch, v_owner_enabled
    FROM private.admin_account AS account WHERE account.id = v_owner_id FOR UPDATE;
    IF NOT FOUND OR NOT v_owner_enabled THEN RETURN; END IF;
    SELECT session.* INTO v_session FROM private.admin_session AS session
    WHERE session.cookie_digest = p_cookie_digest AND session.owner_id = v_owner_id
        AND session.owner_epoch = v_owner_epoch AND session.kind = 'session'
        AND session.aal = 2 AND session.revoked_at IS NULL
        AND session.expires_at > v_now AND session.idle_until > v_now
    FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;

    IF p_touch THEN
        UPDATE private.admin_session AS session
        SET idle_until = least(session.expires_at, v_now + interval '30 minutes')
        WHERE session.id = v_session.id AND session.idle_until > v_now;
        IF NOT FOUND THEN RETURN; END IF;
        v_session.idle_until := least(v_session.expires_at, v_now + interval '30 minutes');
    END IF;

    RETURN QUERY SELECT v_session.id, v_session.owner_id, v_auth_user, v_session.owner_epoch,
        v_session.expires_at, v_session.idle_until, v_session.recent_at,
        v_session.encrypted_tokens, v_session.key_id;
END;
$$;
ALTER FUNCTION api.auth_session_read(bytea, boolean) OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_session_refresh_claim(p_cookie_digest bytea)
RETURNS TABLE (
    session_id uuid,
    owner_id uuid,
    auth_user_id uuid,
    owner_epoch bigint,
    refresh_epoch bigint,
    encrypted_tokens bytea,
    token_key_id text,
    lease_until timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_owner_id uuid;
    v_owner_epoch bigint;
    v_owner_enabled boolean;
    v_session private.admin_session%ROWTYPE;
    v_auth_user uuid;
BEGIN
    IF p_cookie_digest IS NULL OR octet_length(p_cookie_digest) <> 32 THEN RETURN; END IF;
    SELECT session.owner_id INTO v_owner_id FROM private.admin_session AS session
    WHERE session.cookie_digest = p_cookie_digest AND session.kind = 'session';
    IF NOT FOUND THEN RETURN; END IF;
    SELECT account.auth_user_id, account.session_epoch, account.enabled
        INTO v_auth_user, v_owner_epoch, v_owner_enabled
    FROM private.admin_account AS account WHERE account.id = v_owner_id FOR UPDATE;
    IF NOT FOUND OR NOT v_owner_enabled THEN RETURN; END IF;
    SELECT session.* INTO v_session FROM private.admin_session AS session
    WHERE session.cookie_digest = p_cookie_digest AND session.owner_id = v_owner_id
        AND session.owner_epoch = v_owner_epoch AND session.kind = 'session'
        AND session.aal = 2 AND session.revoked_at IS NULL
        AND session.expires_at > v_now AND session.idle_until > v_now
        AND (session.lease_until IS NULL OR session.lease_until <= v_now)
    FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;

    UPDATE private.admin_session AS session
    SET refresh_epoch = session.refresh_epoch + 1,
        lease_until = least(session.expires_at, v_now + interval '15 seconds')
    WHERE session.id = v_session.id
    RETURNING session.* INTO v_session;
    RETURN QUERY SELECT v_session.id, v_session.owner_id, v_auth_user, v_session.owner_epoch,
        v_session.refresh_epoch, v_session.encrypted_tokens, v_session.key_id, v_session.lease_until;
END;
$$;
ALTER FUNCTION api.auth_session_refresh_claim(bytea) OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_session_refresh_complete(
    p_session_id uuid,
    p_cookie_digest bytea,
    p_refresh_epoch bigint,
    p_encrypted_tokens bytea,
    p_key_id text
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
BEGIN
    IF p_encrypted_tokens IS NULL OR octet_length(p_encrypted_tokens) NOT BETWEEN 29 AND 16384
        OR p_key_id !~ '^[a-z0-9][a-z0-9_-]{0,31}$' THEN RETURN false; END IF;
    UPDATE private.admin_session AS session
    SET encrypted_tokens = p_encrypted_tokens, key_id = p_key_id, lease_until = NULL
    FROM private.admin_account AS account
    WHERE session.id = p_session_id AND session.cookie_digest = p_cookie_digest
        AND session.refresh_epoch = p_refresh_epoch AND session.lease_until > v_now
        AND session.kind = 'session' AND session.aal = 2
        AND session.expires_at > v_now AND session.idle_until > v_now AND session.revoked_at IS NULL
        AND account.id = session.owner_id AND account.enabled AND account.session_epoch = session.owner_epoch;
    RETURN FOUND;
END;
$$;
ALTER FUNCTION api.auth_session_refresh_complete(uuid, bytea, bigint, bytea, text)
    OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_session_revoke(p_cookie_digest bytea)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF p_cookie_digest IS NULL OR octet_length(p_cookie_digest) <> 32 THEN RETURN false; END IF;
    UPDATE private.admin_session
    SET revoked_at = clock_timestamp(), encrypted_tokens = NULL, key_id = NULL, lease_until = NULL
    WHERE cookie_digest = p_cookie_digest AND kind = 'session' AND revoked_at IS NULL;
    RETURN FOUND;
END;
$$;
ALTER FUNCTION api.auth_session_revoke(bytea) OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_step_up_create(
    p_proof_id uuid,
    p_proof_digest bytea,
    p_parent_digest bytea,
    p_action text,
    p_target uuid,
    p_operation uuid,
    p_fingerprint bytea
)
RETURNS TABLE (proof_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_owner_id uuid;
    v_owner_epoch bigint;
    v_owner_enabled boolean;
    v_parent private.admin_session%ROWTYPE;
BEGIN
    IF p_proof_id IS NULL OR p_proof_digest IS NULL OR octet_length(p_proof_digest) <> 32
        OR p_parent_digest IS NULL OR octet_length(p_parent_digest) <> 32
        OR p_action NOT IN ('publish', 'unpublish', 'archive') OR p_target IS NULL OR p_operation IS NULL
        OR p_fingerprint IS NULL OR octet_length(p_fingerprint) <> 32 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid step-up request';
    END IF;

    SELECT session.owner_id INTO v_owner_id FROM private.admin_session AS session
    WHERE session.cookie_digest = p_parent_digest AND session.kind = 'session';
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required'; END IF;
    SELECT account.session_epoch, account.enabled INTO v_owner_epoch, v_owner_enabled
    FROM private.admin_account AS account WHERE account.id = v_owner_id FOR UPDATE;
    IF NOT FOUND OR NOT v_owner_enabled THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required';
    END IF;
    SELECT session.* INTO v_parent FROM private.admin_session AS session
    WHERE session.cookie_digest = p_parent_digest AND session.owner_id = v_owner_id
        AND session.owner_epoch = v_owner_epoch AND session.kind = 'session'
        AND session.aal = 2 AND session.revoked_at IS NULL AND session.expires_at > v_now
        AND session.idle_until > v_now AND session.recent_at >= v_now - interval '10 minutes'
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required'; END IF;

    INSERT INTO private.admin_session(
        id, owner_id, kind, cookie_digest, owner_epoch, expires_at,
        proof_parent_id, proof_action, proof_target, proof_operation, proof_fingerprint
    ) VALUES (
        p_proof_id, v_parent.owner_id, 'step_up', p_proof_digest, v_parent.owner_epoch,
        least(v_parent.expires_at, v_now + interval '5 minutes'),
        v_parent.id, p_action, p_target, p_operation, p_fingerprint
    );
    RETURN QUERY SELECT p_proof_id, least(v_parent.expires_at, v_now + interval '5 minutes');
END;
$$;
ALTER FUNCTION api.auth_step_up_create(uuid, bytea, bytea, text, uuid, uuid, bytea)
    OWNER TO portfolio_auth_owner;

CREATE FUNCTION api.auth_step_up_verify(
    p_proof_id uuid,
    p_proof_digest bytea,
    p_parent_digest bytea
)
RETURNS TABLE (proof_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_owner_id uuid;
    v_owner_epoch bigint;
    v_owner_enabled boolean;
    v_parent private.admin_session%ROWTYPE;
    v_proof private.admin_session%ROWTYPE;
BEGIN
    SELECT session.owner_id INTO v_owner_id FROM private.admin_session AS session
    WHERE session.cookie_digest = p_parent_digest AND session.kind = 'session';
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required'; END IF;
    SELECT account.session_epoch, account.enabled INTO v_owner_epoch, v_owner_enabled
    FROM private.admin_account AS account WHERE account.id = v_owner_id FOR UPDATE;
    IF NOT FOUND OR NOT v_owner_enabled THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required';
    END IF;
    SELECT session.* INTO v_parent FROM private.admin_session AS session
    WHERE session.cookie_digest = p_parent_digest AND session.owner_id = v_owner_id
        AND session.owner_epoch = v_owner_epoch AND session.kind = 'session'
        AND session.aal = 2 AND session.revoked_at IS NULL AND session.expires_at > v_now
        AND session.idle_until > v_now AND session.recent_at >= v_now - interval '10 minutes'
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up required'; END IF;

    SELECT proof.* INTO v_proof
    FROM private.admin_session AS proof
    WHERE proof.id = p_proof_id AND proof.cookie_digest = p_proof_digest
        AND proof.kind = 'step_up' AND proof.owner_id = v_parent.owner_id
        AND proof.owner_epoch = v_parent.owner_epoch AND proof.proof_parent_id = v_parent.id
        AND proof.proof_verified_at IS NULL AND proof.consumed_at IS NULL
        AND proof.revoked_at IS NULL AND proof.expires_at > v_now
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up expired'; END IF;

    UPDATE private.admin_session
    SET proof_verified_at = v_now
    WHERE id = v_proof.id AND proof_verified_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Step-up replayed'; END IF;
    RETURN QUERY SELECT v_proof.id, v_proof.expires_at;
END;
$$;
ALTER FUNCTION api.auth_step_up_verify(uuid, bytea, bytea)
    OWNER TO portfolio_auth_owner;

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
GRANT USAGE ON SCHEMA api TO auth_session_login;

REVOKE CREATE ON SCHEMA api FROM portfolio_auth_owner;
REVOKE SET OPTION FOR portfolio_auth_owner FROM CURRENT_USER;
