-- Apply inside an owner-approved transaction. The migration runner owns BEGIN/COMMIT.
CREATE SCHEMA private;
CREATE SCHEMA cms;
CREATE SCHEMA api;

REVOKE ALL ON SCHEMA private, cms, api FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE private.admin_account (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    auth_user_id uuid NOT NULL UNIQUE REFERENCES auth.users (id) ON DELETE RESTRICT,
    singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton),
    username_norm text COLLATE "C" NOT NULL UNIQUE
        CHECK (username_norm ~ '^[a-z0-9][a-z0-9_.-]{2,63}$'),
    enabled boolean NOT NULL DEFAULT false,
    session_epoch bigint NOT NULL DEFAULT 0 CHECK (session_epoch >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    disabled_at timestamptz DEFAULT now(),
    CHECK (updated_at >= created_at),
    CHECK (enabled = (disabled_at IS NULL)),
    CHECK (disabled_at >= created_at)
);

CREATE TABLE private.admin_session (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES private.admin_account (id) ON DELETE RESTRICT,
    kind text NOT NULL CHECK (kind IN ('session', 'login', 'enrollment', 'recovery', 'step_up')),
    cookie_digest bytea NOT NULL UNIQUE CHECK (octet_length(cookie_digest) = 32),
    owner_epoch bigint NOT NULL CHECK (owner_epoch >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    idle_until timestamptz,
    aal smallint,
    recent_at timestamptz,
    consumed_at timestamptz,
    revoked_at timestamptz,
    encrypted_tokens bytea,
    key_id text,
    flow_state jsonb,
    refresh_epoch bigint NOT NULL DEFAULT 0 CHECK (refresh_epoch >= 0),
    lease_until timestamptz,
    CHECK (expires_at > created_at),
    CHECK (idle_until BETWEEN created_at AND expires_at),
    CHECK (recent_at BETWEEN created_at AND expires_at),
    CHECK (consumed_at BETWEEN created_at AND expires_at),
    CHECK (revoked_at >= created_at),
    CHECK (lease_until BETWEEN created_at AND expires_at),
    CHECK ((encrypted_tokens IS NULL) = (key_id IS NULL)),
    CHECK (key_id IS NULL OR char_length(key_id) BETWEEN 1 AND 64),
    CHECK (flow_state IS NULL OR (jsonb_typeof(flow_state) = 'object' AND octet_length(flow_state::text) <= 4096)),
    CHECK (
        (kind = 'session' AND aal IS NOT DISTINCT FROM 2 AND idle_until IS NOT NULL
            AND consumed_at IS NULL AND flow_state IS NULL
            AND (encrypted_tokens IS NOT NULL OR revoked_at IS NOT NULL))
        OR
        (kind <> 'session' AND aal IS NULL AND idle_until IS NULL AND recent_at IS NULL
            AND refresh_epoch = 0 AND lease_until IS NULL)
    )
);
CREATE INDEX admin_session_owner_epoch_idx ON private.admin_session (owner_id, owner_epoch);
CREATE INDEX admin_session_expiry_idx ON private.admin_session (expires_at);
CREATE INDEX admin_session_lease_idx ON private.admin_session (lease_until) WHERE lease_until IS NOT NULL;

CREATE TABLE private.rate_limit_bucket (
    scope text NOT NULL CHECK (char_length(scope) BETWEEN 1 AND 64),
    key_digest bytea NOT NULL CHECK (octet_length(key_digest) = 32),
    window_start timestamptz NOT NULL,
    count bigint NOT NULL DEFAULT 0 CHECK (count >= 0),
    expires_at timestamptz NOT NULL CHECK (expires_at > window_start),
    PRIMARY KEY (scope, key_digest, window_start)
);
CREATE INDEX rate_limit_expiry_idx ON private.rate_limit_bucket (expires_at);

CREATE TABLE cms.entity (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('profile', 'about', 'experience', 'education', 'project',
        'skill', 'skill_category', 'certification', 'organization', 'contact', 'site')),
    slug text COLLATE "C" UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    retired_at timestamptz,
    purged_at timestamptz,
    CHECK ((kind = 'project') = (slug IS NOT NULL)),
    CHECK (slug IS NULL OR (char_length(slug) <= 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')),
    CHECK (updated_at >= created_at),
    CHECK (retired_at >= created_at),
    CHECK (purged_at IS NULL OR (retired_at IS NOT NULL AND purged_at >= retired_at))
);
CREATE UNIQUE INDEX entity_singleton_kind_uidx ON cms.entity (kind)
    WHERE kind IN ('profile', 'about', 'contact', 'site');
CREATE INDEX entity_kind_active_idx ON cms.entity (kind, id) WHERE retired_at IS NULL;

CREATE TABLE cms.revision (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    entity_id uuid NOT NULL REFERENCES cms.entity (id) ON DELETE RESTRICT,
    base_revision_id uuid,
    version bigint NOT NULL CHECK (version > 0),
    state text NOT NULL CHECK (state IN ('draft', 'checkpoint', 'published')),
    schema_version integer NOT NULL CHECK (schema_version > 0),
    payload jsonb NOT NULL,
    sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
    edit_version bigint NOT NULL DEFAULT 0 CHECK (edit_version >= 0),
    actor_id uuid NOT NULL REFERENCES private.admin_account (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    sealed_at timestamptz,
    first_published_at timestamptz,
    UNIQUE (entity_id, id),
    UNIQUE (entity_id, version),
    FOREIGN KEY (entity_id, base_revision_id) REFERENCES cms.revision (entity_id, id) ON DELETE RESTRICT,
    CHECK (base_revision_id IS DISTINCT FROM id),
    CHECK (jsonb_typeof(payload) = 'object' AND payload ?& ARRAY['shared', 'en', 'id']
        AND jsonb_typeof(payload -> 'shared') = 'object'
        AND jsonb_typeof(payload -> 'en') = 'object'
        AND jsonb_typeof(payload -> 'id') = 'object'
        AND octet_length(payload::text) <= 262144),
    CHECK (updated_at >= created_at),
    CHECK ((state = 'draft') = (sealed_at IS NULL)),
    CHECK ((state = 'published') = (first_published_at IS NOT NULL)),
    CHECK (sealed_at >= created_at),
    CHECK (first_published_at >= sealed_at)
);
CREATE UNIQUE INDEX revision_one_draft_uidx ON cms.revision (entity_id) WHERE state = 'draft';
CREATE INDEX revision_base_idx ON cms.revision (entity_id, base_revision_id) WHERE base_revision_id IS NOT NULL;
CREATE INDEX revision_actor_idx ON cms.revision (actor_id);

CREATE TABLE cms.publication_state (
    entity_id uuid PRIMARY KEY REFERENCES cms.entity (id) ON DELETE RESTRICT,
    draft_revision_id uuid,
    published_revision_id uuid,
    lock_version bigint NOT NULL DEFAULT 0 CHECK (lock_version >= 0),
    published_at timestamptz,
    archived_at timestamptz,
    withdrawn_at timestamptz,
    FOREIGN KEY (entity_id, draft_revision_id) REFERENCES cms.revision (entity_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (entity_id, published_revision_id) REFERENCES cms.revision (entity_id, id) ON DELETE RESTRICT,
    CHECK (draft_revision_id IS NULL OR draft_revision_id IS DISTINCT FROM published_revision_id),
    CHECK ((published_revision_id IS NULL) = (published_at IS NULL)),
    CHECK (published_revision_id IS NULL OR (archived_at IS NULL AND withdrawn_at IS NULL))
);

CREATE TABLE private.publication_control (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    generation bigint NOT NULL DEFAULT 0 CHECK (generation >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO private.publication_control (id) VALUES (true);

CREATE TABLE private.content_operation (
    owner_id uuid NOT NULL REFERENCES private.admin_account (id) ON DELETE RESTRICT,
    action text NOT NULL CHECK (action ~ '^[a-z][a-z0-9_.]{0,63}$'),
    target_scope text NOT NULL CHECK (char_length(target_scope) BETWEEN 1 AND 128),
    operation_id uuid NOT NULL,
    fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
    issued_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    committed_at timestamptz NOT NULL DEFAULT now(),
    result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object' AND octet_length(result::text) <= 4096),
    PRIMARY KEY (owner_id, action, target_scope, operation_id),
    CHECK (expires_at > issued_at),
    CHECK (committed_at >= issued_at AND committed_at < expires_at)
);
CREATE INDEX content_operation_expiry_idx ON private.content_operation (expires_at);

CREATE TABLE private.audit_event (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    actor_id uuid REFERENCES private.admin_account (id) ON DELETE RESTRICT,
    action text NOT NULL CHECK (action IN ('entity.created', 'draft.started', 'draft.saved',
        'draft.discarded', 'revision.checkpointed', 'entity.published', 'publication.batch',
        'entity.unpublished', 'entity.archived', 'archive.restored_to_draft',
        'revision.restored_to_draft', 'order.changed', 'entity.purged', 'privacy.withdrawn',
        'auth.login', 'auth.logout', 'auth.logout_all', 'auth.recovery', 'auth.reset',
        'auth.mfa', 'auth.owner_disabled', 'auth.session_revoked')),
    outcome text NOT NULL CHECK (outcome IN ('succeeded', 'denied', 'failed')),
    subject_kind text NOT NULL CHECK (subject_kind IN ('entity', 'revision', 'publication', 'account', 'session')),
    subject_id uuid,
    correlation_id uuid NOT NULL,
    operation_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    CHECK (jsonb_typeof(details) = 'object' AND octet_length(details::text) <= 1024
        AND (details - ARRAY['generation', 'affectedCount', 'lockVersion']) = '{}'::jsonb
        AND (NOT (details ? 'generation') OR jsonb_typeof(details -> 'generation') = 'number')
        AND (NOT (details ? 'affectedCount') OR jsonb_typeof(details -> 'affectedCount') = 'number')
        AND (NOT (details ? 'lockVersion') OR jsonb_typeof(details -> 'lockVersion') = 'number'))
);
CREATE INDEX audit_event_created_idx ON private.audit_event (created_at);
CREATE INDEX audit_event_actor_idx ON private.audit_event (actor_id, created_at);
CREATE INDEX audit_event_subject_idx ON private.audit_event (subject_kind, subject_id, created_at);
CREATE INDEX audit_event_correlation_idx ON private.audit_event (correlation_id);

ALTER TABLE private.admin_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.admin_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rate_limit_bucket ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms.entity ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms.revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms.publication_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.publication_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.content_operation ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.audit_event ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA private, cms, api FROM PUBLIC, anon, authenticated, service_role;
