BEGIN;
SET LOCAL statement_timeout = '10s';

DO $guard$
BEGIN
    IF session_user <> 'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR to_regclass('fixture_control.marker') IS NULL
        OR EXISTS (SELECT FROM auth.users)
        OR EXISTS (SELECT FROM private.admin_account) THEN
        RAISE EXCEPTION 'Expected an empty disposable Auth runtime fixture';
    END IF;
END
$guard$;

INSERT INTO auth.users(id) VALUES ('00000000-0000-4000-8000-000000000701');
INSERT INTO private.admin_account(id, auth_user_id, username_norm, enabled, disabled_at, locator_envelope, locator_key_id)
VALUES ('00000000-0000-4000-8000-000000000711',
    '00000000-0000-4000-8000-000000000701', 'auth_fixture', true, NULL,
    decode('01'||repeat('11',32),'hex'), 'fixture');

DO $suite$
DECLARE
    owner_id constant uuid := '00000000-0000-4000-8000-000000000711';
    auth_user_id constant uuid := '00000000-0000-4000-8000-000000000701';
    owner_epoch constant bigint := 0;
    flow_id uuid := gen_random_uuid();
    flow_cookie constant bytea := decode(repeat('21',32),'hex');
    session_id uuid := gen_random_uuid();
    session_cookie constant bytea := decode(repeat('22',32),'hex');
    step_up_id uuid := gen_random_uuid();
    step_up_cookie constant bytea := decode(repeat('23',32),'hex');
    global_digest constant bytea := decode(repeat('24',32),'hex');
    flow_state jsonb := '{"factorId":"00000000-0000-4000-8000-000000000721","challengeId":"00000000-0000-4000-8000-000000000722"}';
    envelope constant bytea := decode('01'||repeat('44',48),'hex');
    claim record;
    issued record;
    active_session record;
    refresh record;
    proof record;
    count_index integer;
    profile_id uuid;
    revision_id uuid;
    fingerprint bytea;
    operation_id uuid;
    issued_at timestamptz;
    profile jsonb;
    profile_payload constant jsonb := '{"shared":{"name":"Fixture Owner"},"en":{"headline":"Developer","intro":"English intro"},"id":{"headline":"Pengembang","intro":"Perkenalan Indonesia"}}';
    result record;
    expired_digest constant bytea := decode(repeat('25',32),'hex');
BEGIN
    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    FOR count_index IN 1..5 LOOP
        SELECT * INTO STRICT result FROM api.auth_rate_limit(
            'login_pair', decode('31'||lpad(to_hex(1),62,'0'),'hex'),
            decode('32'||lpad(to_hex(1),62,'0'),'hex'), global_digest);
        IF NOT result.allowed THEN RAISE EXCEPTION 'Login limiter rejected an allowed attempt'; END IF;
    END LOOP;
    SELECT * INTO STRICT result FROM api.auth_rate_limit(
        'login_pair', decode('31'||lpad(to_hex(1),62,'0'),'hex'),
        decode('32'||lpad(to_hex(1),62,'0'),'hex'), global_digest);
    IF result.allowed OR result.retry_after_seconds < 1 THEN
        RAISE EXCEPTION 'Login identity/source rate limit was not enforced';
    END IF;
    FOR count_index IN 2..15 LOOP
        SELECT * INTO STRICT result FROM api.auth_rate_limit(
            'login_pair', decode('31'||lpad(to_hex(count_index),62,'0'),'hex'),
            decode('32'||lpad(to_hex(1),62,'0'),'hex'), global_digest);
        IF NOT result.allowed THEN RAISE EXCEPTION 'Login source limit rejected an allowed attempt'; END IF;
    END LOOP;
    SELECT * INTO STRICT result FROM api.auth_rate_limit(
        'login_pair', decode('31'||lpad(to_hex(16),62,'0'),'hex'),
        decode('32'||lpad(to_hex(1),62,'0'),'hex'), global_digest);
    IF result.allowed THEN RAISE EXCEPTION 'Login source limit exceeded 20 attempts'; END IF;

    FOR count_index IN 1..6 LOOP
        SELECT * INTO STRICT result FROM api.auth_rate_limit(
            'step_up_flow', decode(repeat('42',32),'hex'), NULL, global_digest);
        IF result.allowed IS DISTINCT FROM (count_index <= 5) THEN
            RAISE EXCEPTION 'Step-up flow update exceeded its five-attempt limit';
        END IF;
    END LOOP;
    FOR count_index IN 1..4 LOOP
        SELECT * INTO STRICT result FROM api.auth_rate_limit(
            'recovery_source', decode(repeat('43',32),'hex'), decode(repeat('44',32),'hex'), global_digest);
        IF result.allowed IS DISTINCT FROM (count_index <= 3) THEN
            RAISE EXCEPTION 'Recovery limiter exceeded its three-attempt limit';
        END IF;
    END LOOP;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS durable login source and identity, step-up, and recovery limits';

    INSERT INTO private.rate_limit_bucket(scope,key_digest,window_start,count,expires_at)
    VALUES ('expired_probe', expired_digest, clock_timestamp()-interval '2 hours', 1, clock_timestamp()-interval '1 hour');

    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    SELECT * INTO STRICT result FROM api.auth_rate_limit(
        'mfa_flow', decode(repeat('41',32),'hex'), NULL, global_digest);
    RESET SESSION AUTHORIZATION;
    IF EXISTS (SELECT 1 FROM private.rate_limit_bucket WHERE key_digest = expired_digest) THEN
        RAISE EXCEPTION 'Expired limiter bucket was not cleaned';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM private.rate_limit_bucket WHERE scope='auth_global' AND key_digest=global_digest) THEN
        RAISE EXCEPTION 'Global limiter bucket was not persisted';
    END IF;
    RAISE NOTICE 'PASS limiter persists global buckets and cleans expired rows';

    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    PERFORM api.auth_flow_create(flow_id, owner_id, owner_epoch, flow_cookie,
        clock_timestamp()+interval '8 minutes', envelope, 'fixture', flow_state);
    SELECT * INTO STRICT claim FROM api.auth_flow_claim(flow_cookie);
    IF claim.flow_id <> flow_id OR claim.owner_id <> owner_id OR claim.auth_user_id <> auth_user_id
        OR claim.flow_kind <> 'login' OR claim.claim_epoch <> 1 THEN
        RAISE EXCEPTION 'Flow claim returned invalid identity or state';
    END IF;
    IF NOT api.auth_flow_release(flow_id, flow_cookie, claim.claim_epoch, flow_state, false) THEN
        RAISE EXCEPTION 'Flow release failed';
    END IF;
    SELECT * INTO STRICT claim FROM api.auth_flow_claim(flow_cookie);
    IF claim.claim_epoch <> 2 THEN RAISE EXCEPTION 'Expired claim lease did not rotate'; END IF;
    IF NOT api.auth_flow_update(flow_id, flow_cookie, claim.claim_epoch, envelope, 'fixture', flow_state) THEN
        RAISE EXCEPTION 'Flow lease compare-and-swap failed';
    END IF;
    SELECT * INTO STRICT claim FROM api.auth_flow_claim(flow_cookie);
    IF claim.claim_epoch <> 3 THEN RAISE EXCEPTION 'Flow update did not release the lease'; END IF;
    SELECT * INTO STRICT issued FROM api.auth_session_issue(
        flow_id, flow_cookie, claim.claim_epoch, session_id, session_cookie, envelope, 'fixture');
    RESET SESSION AUTHORIZATION;
    IF issued.session_id <> session_id OR issued.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'AAL2 session issue returned an invalid expiry';
    END IF;
    IF EXISTS (SELECT 1 FROM private.admin_session WHERE id=flow_id AND consumed_at IS NULL) THEN
        RAISE EXCEPTION 'Login flow was not consumed on session issue';
    END IF;
    RAISE NOTICE 'PASS flow claims are leased and consumed into an opaque AAL2 session';

    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    SELECT * INTO STRICT active_session FROM api.auth_session_read(session_cookie, false);
    IF active_session.session_id <> session_id OR active_session.owner_id <> owner_id
        OR active_session.owner_epoch <> owner_epoch OR active_session.idle_until <= clock_timestamp() THEN
        RAISE EXCEPTION 'Session validation returned invalid state';
    END IF;
    SELECT * INTO STRICT refresh FROM api.auth_session_refresh_claim(session_cookie);
    IF refresh.session_id <> session_id OR refresh.refresh_epoch <> 1
        OR refresh.lease_until <= clock_timestamp() THEN RAISE EXCEPTION 'Refresh lease not acquired'; END IF;
    IF NOT api.auth_session_refresh_complete(session_id, session_cookie, refresh.refresh_epoch, envelope, 'fixture') THEN
        RAISE EXCEPTION 'Refresh compare-and-swap failed';
    END IF;
    SELECT * INTO STRICT proof FROM api.auth_step_up_create(
        step_up_id, step_up_cookie, session_cookie, 'publish',
        '00000000-0000-4000-8000-000000000731', gen_random_uuid(), decode(repeat('51',32),'hex'));
    IF proof.proof_id <> step_up_id OR proof.expires_at > clock_timestamp()+interval '5 minutes' THEN
        RAISE EXCEPTION 'Step-up proof has an invalid bound expiry';
    END IF;
    SELECT * INTO STRICT proof FROM api.auth_step_up_verify(step_up_id, step_up_cookie, session_cookie);
    RESET SESSION AUTHORIZATION;
    IF NOT EXISTS (SELECT 1 FROM private.admin_session
        WHERE id=step_up_id AND proof_verified_at IS NOT NULL AND proof_parent_id=session_id) THEN
        RAISE EXCEPTION 'Verified step-up proof was not persisted';
    END IF;
    RAISE NOTICE 'PASS session refresh lease, token replacement, and action-bound step-up proof';

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    IF api.profile_admin_current(session_id, session_cookie) IS NOT NULL THEN
        RAISE EXCEPTION 'Expected an empty profile';
    END IF;
    PERFORM api.cms_admin_dashboard(session_id, session_cookie);
    fingerprint := api.profile_fingerprint('create', NULL, NULL, NULL, NULL, 1, profile_payload);
    issued_at := clock_timestamp();
    profile := api.profile_mutate('create', session_id, session_cookie, NULL,
        gen_random_uuid(), fingerprint, issued_at, issued_at+interval '2 minutes',
        gen_random_uuid(), NULL, NULL, NULL, NULL, 1, profile_payload);
    profile_id := (profile->>'entityId')::uuid;
    revision_id := (profile->>'draftRevisionId')::uuid;
    profile := api.profile_admin_current(session_id, session_cookie);
    IF profile->>'id' IS DISTINCT FROM profile_id::text OR profile->>'status' IS DISTINCT FROM 'draft' THEN
        RAISE EXCEPTION 'Saved profile draft missing';
    END IF;
    fingerprint := api.profile_fingerprint('publish', profile_id, revision_id,
        (profile->>'editVersion')::bigint, (profile->>'lockVersion')::bigint, NULL, NULL);
    operation_id := gen_random_uuid();
    RESET SESSION AUTHORIZATION;

    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.published_profile('en')->>'data' IS NOT NULL THEN
        RAISE EXCEPTION 'Draft leaked to public projection';
    END IF;
    RESET SESSION AUTHORIZATION;

    step_up_id := gen_random_uuid();
    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    PERFORM api.auth_step_up_create(step_up_id, decode(repeat('26',32),'hex'),
        session_cookie, 'publish', profile_id, operation_id, fingerprint);
    PERFORM api.auth_step_up_verify(step_up_id, decode(repeat('26',32),'hex'), session_cookie);
    RESET SESSION AUTHORIZATION;

    SET LOCAL SESSION AUTHORIZATION cms_operation_login;
    issued_at := clock_timestamp();
    PERFORM api.profile_mutate('publish', session_id, session_cookie, step_up_id,
        operation_id, fingerprint, issued_at, issued_at+interval '2 minutes',
        gen_random_uuid(), profile_id, revision_id, (profile->>'editVersion')::bigint,
        (profile->>'lockVersion')::bigint, NULL, NULL);
    RESET SESSION AUTHORIZATION;

    SET LOCAL SESSION AUTHORIZATION projection_login;
    IF api.published_profile('en')#>>'{data,headline}' IS DISTINCT FROM 'Developer'
        OR api.published_profile('id')#>>'{data,headline}' IS DISTINCT FROM 'Pengembang' THEN
        RAISE EXCEPTION 'Projected profile failed bilingual publication';
    END IF;
    RESET SESSION AUTHORIZATION;
    RAISE NOTICE 'PASS session authorizes dashboard, draft and bound publication with bilingual public projection';

    SET LOCAL SESSION AUTHORIZATION auth_session_login;
    IF NOT api.auth_session_revoke(session_cookie) THEN RAISE EXCEPTION 'Session revocation failed'; END IF;
    IF EXISTS (SELECT 1 FROM api.auth_session_read(session_cookie, false)) THEN
        RAISE EXCEPTION 'Revoked session remained valid';
    END IF;
    RESET SESSION AUTHORIZATION;
    IF EXISTS (SELECT 1 FROM private.admin_session WHERE id=session_id AND encrypted_tokens IS NOT NULL) THEN
        RAISE EXCEPTION 'Revoked session retained provider tokens';
    END IF;
    RAISE NOTICE 'PASS session revocation invalidates cookie digest and clears provider tokens';
END
$suite$;

ROLLBACK;
