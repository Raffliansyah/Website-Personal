-- Local foundation. No provider Storage DDL or application runtime grants.
SET LOCAL search_path = pg_catalog;

CREATE TABLE cms.media_asset (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('image', 'cv')),
    bucket_id text GENERATED ALWAYS AS
        (CASE WHEN kind = 'image' THEN 'portfolio-media' ELSE 'portfolio-cv' END) STORED,
    object_key text GENERATED ALWAYS AS ('v1/' || id::text || '/original') STORED,
    quarantine_key text GENERATED ALWAYS AS ('v1/' || id::text || '/upload') STORED UNIQUE,
    original_filename text NOT NULL CHECK (
        char_length(original_filename) BETWEEN 1 AND 255
        AND original_filename = btrim(original_filename)
        AND original_filename NOT IN ('.', '..')
        AND original_filename !~ '[[:cntrl:]/]' AND position(chr(92) IN original_filename) = 0),
    declared_mime_type text NOT NULL,
    declared_byte_size bigint NOT NULL,
    mime_type text,
    byte_size bigint,
    sha256 bytea,
    width integer,
    height integer,
    state text NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'verifying', 'ready', 'failed', 'deleting', 'deleted')),
    permission_state text NOT NULL DEFAULT 'pending'
        CHECK (permission_state IN ('pending', 'approved', 'rejected', 'withdrawn')),
    publication_eligible boolean NOT NULL DEFAULT false,
    default_alt jsonb NOT NULL DEFAULT '{}'::jsonb,
    default_caption jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by uuid NOT NULL REFERENCES private.admin_account(id) ON DELETE RESTRICT,
    updated_by uuid NOT NULL REFERENCES private.admin_account(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    intent_expires_at timestamptz NOT NULL,
    provider_expires_at timestamptz,
    upload_received_at timestamptz,
    verified_at timestamptz,
    final_object_confirmed_at timestamptz,
    lease_until timestamptz,
    lease_epoch bigint NOT NULL DEFAULT 0 CHECK (lease_epoch >= 0),
    deleted_at timestamptz,
    UNIQUE (bucket_id, object_key),
    UNIQUE (id, kind, state),
    CHECK (declared_byte_size BETWEEN 1 AND CASE WHEN kind='image' THEN 5000000 ELSE 10000000 END),
    CHECK ((kind='image' AND declared_mime_type IN ('image/jpeg','image/png','image/webp'))
        OR (kind='cv' AND declared_mime_type='application/pdf')),
    CHECK (updated_at >= created_at AND intent_expires_at > created_at),
    CHECK (provider_expires_at > created_at),
    CHECK (upload_received_at >= created_at),
    CHECK (lease_until IS NULL OR (lease_until >= created_at AND state IN ('verifying','deleting'))),
    CHECK ((state='deleted') = (deleted_at IS NOT NULL)),
    CHECK (deleted_at >= created_at),
    CHECK (NOT publication_eligible OR (state='ready' AND permission_state='approved')),
    CHECK (state<>'ready' OR verified_at IS NOT NULL),
    CHECK (state NOT IN ('pending','verifying') OR verified_at IS NULL),
    CHECK (state NOT IN ('pending') OR upload_received_at IS NULL),
    CHECK (state NOT IN ('verifying','ready') OR upload_received_at IS NOT NULL),
    CHECK (
        (verified_at IS NULL AND final_object_confirmed_at IS NULL AND mime_type IS NULL
            AND byte_size IS NULL AND sha256 IS NULL AND width IS NULL AND height IS NULL)
        OR
        (verified_at IS NOT NULL AND final_object_confirmed_at IS NOT NULL
            AND upload_received_at IS NOT NULL AND verified_at >= upload_received_at
            AND final_object_confirmed_at >= verified_at
            AND mime_type IS NOT NULL AND
                (kind='image' AND mime_type IN ('image/jpeg','image/png','image/webp')
                 OR kind='cv' AND mime_type='application/pdf')
            AND byte_size IS NOT NULL AND
                byte_size BETWEEN 1 AND CASE WHEN kind='image' THEN 5000000 ELSE 10000000 END
            AND sha256 IS NOT NULL AND octet_length(sha256)=32
            AND ((kind='image' AND width IS NOT NULL AND height IS NOT NULL
                  AND width BETWEEN 1 AND 8192 AND height BETWEEN 1 AND 8192
                  AND width::bigint * height <= 25000000)
                 OR (kind='cv' AND width IS NULL AND height IS NULL))))
);

CREATE FUNCTION cms.storage_bilingual_text(value jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(value) <> 'object' THEN false ELSE
        (value - ARRAY['en','id']) = '{}'::jsonb
        AND NOT EXISTS (SELECT FROM jsonb_each(value) AS item(key,text_value)
            WHERE jsonb_typeof(text_value) <> 'string'
                OR char_length(text_value #>> '{}') > 1000)
    END;
$$;
ALTER TABLE cms.media_asset
    ADD CHECK (cms.storage_bilingual_text(default_alt)),
    ADD CHECK (cms.storage_bilingual_text(default_caption));

CREATE TABLE cms.revision_media (
    revision_id uuid NOT NULL REFERENCES cms.revision(id) ON DELETE RESTRICT,
    asset_id uuid NOT NULL,
    media_role text NOT NULL CHECK (media_role='profile_photo'),
    position integer NOT NULL DEFAULT 0 CHECK (position=0),
    required_kind text GENERATED ALWAYS AS ('image'::text) STORED,
    required_state text GENERATED ALWAYS AS ('ready'::text) STORED,
    alt jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (cms.storage_bilingual_text(alt)),
    caption jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (cms.storage_bilingual_text(caption)),
    PRIMARY KEY (revision_id, media_role, position),
    FOREIGN KEY (asset_id, required_kind, required_state)
        REFERENCES cms.media_asset(id, kind, state) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE cms.cv_version (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id uuid NOT NULL,
    locale_scope text NOT NULL CHECK (locale_scope IN ('shared','en','id')),
    version_label text NOT NULL CHECK (char_length(btrim(version_label)) BETWEEN 1 AND 120),
    created_by uuid NOT NULL REFERENCES private.admin_account(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz CHECK (archived_at >= created_at),
    archived boolean GENERATED ALWAYS AS (archived_at IS NOT NULL) STORED,
    required_kind text GENERATED ALWAYS AS ('cv'::text) STORED,
    required_state text GENERATED ALWAYS AS ('ready'::text) STORED,
    UNIQUE (id, archived),
    FOREIGN KEY (asset_id, required_kind, required_state)
        REFERENCES cms.media_asset(id, kind, state) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE cms.cv_activation (
    locale text PRIMARY KEY CHECK (locale IN ('en','id')),
    cv_version_id uuid,
    required_archived boolean GENERATED ALWAYS AS (false) STORED,
    lock_version bigint NOT NULL DEFAULT 0 CHECK (lock_version >= 0),
    activated_at timestamptz,
    withdrawn_at timestamptz,
    FOREIGN KEY (cv_version_id, required_archived)
        REFERENCES cms.cv_version(id, archived) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CHECK ((cv_version_id IS NULL) = (activated_at IS NULL)),
    CHECK (cv_version_id IS NULL OR withdrawn_at IS NULL)
);
INSERT INTO cms.cv_activation(locale) VALUES ('en'), ('id');

CREATE INDEX media_asset_cleanup_idx ON cms.media_asset(state, intent_expires_at, lease_until);
CREATE INDEX media_asset_created_by_idx ON cms.media_asset(created_by);
CREATE INDEX media_asset_updated_by_idx ON cms.media_asset(updated_by);
CREATE INDEX revision_media_asset_idx ON cms.revision_media(asset_id);
CREATE INDEX cv_version_asset_idx ON cms.cv_version(asset_id);
CREATE INDEX cv_version_created_by_idx ON cms.cv_version(created_by);
CREATE INDEX cv_activation_version_idx ON cms.cv_activation(cv_version_id) WHERE cv_version_id IS NOT NULL;

CREATE FUNCTION cms.guard_media_asset()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Asset identity must be retained'; END IF;
    IF TG_OP='INSERT' THEN
        IF NEW.state<>'pending' THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Asset must start pending'; END IF;
        RETURN NEW;
    END IF;
    IF OLD.state='deleted' OR
        (NEW.id,NEW.kind,NEW.original_filename,NEW.declared_mime_type,NEW.declared_byte_size,
         NEW.created_at,NEW.created_by,NEW.intent_expires_at)
        IS DISTINCT FROM
        (OLD.id,OLD.kind,OLD.original_filename,OLD.declared_mime_type,OLD.declared_byte_size,
         OLD.created_at,OLD.created_by,OLD.intent_expires_at) THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Immutable asset identity';
    END IF;
    IF NEW.state<>OLD.state AND NOT (
        OLD.state='pending' AND NEW.state IN ('verifying','failed','deleting') OR
        OLD.state='verifying' AND NEW.state IN ('ready','failed','deleting') OR
        OLD.state IN ('ready','failed') AND NEW.state='deleting' OR
        OLD.state='deleting' AND NEW.state='deleted') THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Invalid asset transition';
    END IF;
    IF OLD.verified_at IS NOT NULL AND
        (NEW.mime_type,NEW.byte_size,NEW.sha256,NEW.width,NEW.height,
            NEW.upload_received_at,NEW.verified_at,NEW.final_object_confirmed_at)
        IS DISTINCT FROM
        (OLD.mime_type,OLD.byte_size,OLD.sha256,OLD.width,OLD.height,
            OLD.upload_received_at,OLD.verified_at,OLD.final_object_confirmed_at) THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Immutable verified bytes metadata';
    END IF;
    IF NEW.verified_at IS NOT NULL AND OLD.verified_at IS NULL AND
        NOT (OLD.state='verifying' AND NEW.state='ready') THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Unexpected verification metadata';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_media_asset BEFORE INSERT OR UPDATE OR DELETE ON cms.media_asset
    FOR EACH ROW EXECUTE FUNCTION cms.guard_media_asset();

CREATE FUNCTION cms.guard_revision_media()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    source_id uuid;
    destination_id uuid;
    target record;
    found_count integer := 0;
BEGIN
    IF TG_OP<>'INSERT' THEN source_id := OLD.revision_id; END IF;
    IF TG_OP<>'DELETE' THEN destination_id := NEW.revision_id; END IF;
    FOR target IN SELECT r.id,r.state,r.sealed_at,e.kind FROM cms.revision r
        JOIN cms.entity e ON e.id=r.entity_id
        WHERE r.id IN (source_id,destination_id) ORDER BY r.id FOR UPDATE OF r
    LOOP
        found_count := found_count+1;
        IF target.state<>'draft' OR target.sealed_at IS NOT NULL OR target.kind<>'profile' THEN
            RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Only mutable profile drafts can change media';
        END IF;
    END LOOP;
    IF found_count <> (CASE WHEN source_id IS NOT NULL AND destination_id IS NOT NULL
                             AND source_id<>destination_id THEN 2 ELSE 1 END) THEN
        RAISE EXCEPTION USING ERRCODE='23503', MESSAGE='Media revision unavailable';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_revision_media BEFORE INSERT OR UPDATE OR DELETE ON cms.revision_media
    FOR EACH ROW EXECUTE FUNCTION cms.guard_revision_media();

CREATE FUNCTION cms.guard_cv_version()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='CV history must be retained'; END IF;
    IF (NEW.id,NEW.asset_id,NEW.locale_scope,NEW.version_label,NEW.created_by,NEW.created_at)
        IS DISTINCT FROM (OLD.id,OLD.asset_id,OLD.locale_scope,OLD.version_label,OLD.created_by,OLD.created_at) THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Immutable CV version';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_cv_version BEFORE UPDATE OR DELETE ON cms.cv_version
    FOR EACH ROW EXECUTE FUNCTION cms.guard_cv_version();

CREATE FUNCTION cms.guard_cv_slot()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Locale slot must be retained'; END IF;
    IF NEW.locale<>OLD.locale OR NEW.lock_version<>OLD.lock_version+1 THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Invalid CV slot version';
    END IF;
    IF NEW.cv_version_id IS NULL AND OLD.cv_version_id IS NOT NULL AND NEW.withdrawn_at IS NULL THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='CV withdrawal timestamp required';
    END IF;
    IF NEW.cv_version_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM cms.cv_version v JOIN cms.media_asset a ON a.id=v.asset_id
        WHERE v.id=NEW.cv_version_id AND NOT v.archived AND v.locale_scope IN ('shared',NEW.locale)
            AND a.state='ready' AND a.permission_state='approved' AND a.publication_eligible
        FOR SHARE OF a
    ) THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='CV version ineligible for locale';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_cv_slot BEFORE UPDATE OR DELETE ON cms.cv_activation
    FOR EACH ROW EXECUTE FUNCTION cms.guard_cv_slot();

CREATE FUNCTION cms.check_shared_cv_activation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.cv_version_id IS DISTINCT FROM OLD.cv_version_id AND EXISTS (
        SELECT FROM cms.cv_activation s JOIN cms.cv_version v ON v.id=s.cv_version_id
        WHERE s.locale=NEW.locale AND v.id=NEW.cv_version_id AND v.locale_scope='shared'
    ) AND (SELECT count(*) FROM cms.cv_activation s WHERE s.cv_version_id=NEW.cv_version_id)<>2 THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='A new shared assignment requires both locales';
    END IF;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER check_shared_cv_activation AFTER UPDATE ON cms.cv_activation
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cms.check_shared_cv_activation();

-- Internal, invoker-only predicate. No runtime role has EXECUTE or data access.
CREATE FUNCTION cms.eligible_cv_asset(p_locale text)
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.id FROM cms.cv_activation s JOIN cms.cv_version v ON v.id=s.cv_version_id
    JOIN cms.media_asset a ON a.id=v.asset_id
    WHERE s.locale=p_locale AND s.withdrawn_at IS NULL AND NOT v.archived
        AND v.locale_scope IN ('shared',s.locale) AND a.kind='cv' AND a.state='ready'
        AND a.permission_state='approved' AND a.publication_eligible;
$$;

ALTER TABLE cms.media_asset ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms.media_asset FORCE ROW LEVEL SECURITY;
ALTER TABLE cms.revision_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms.revision_media FORCE ROW LEVEL SECURITY;
ALTER TABLE cms.cv_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms.cv_version FORCE ROW LEVEL SECURITY;
ALTER TABLE cms.cv_activation ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms.cv_activation FORCE ROW LEVEL SECURITY;

REVOKE ALL ON cms.media_asset,cms.revision_media,cms.cv_version,cms.cv_activation FROM
    PUBLIC,anon,authenticated,service_role,projection_login,cms_operation_login,auth_session_login,
    portfolio_projection_owner,portfolio_cms_owner,portfolio_auth_owner;
REVOKE ALL ON FUNCTION cms.storage_bilingual_text(jsonb),cms.guard_media_asset(),
    cms.guard_revision_media(),cms.guard_cv_version(),cms.guard_cv_slot(),
    cms.check_shared_cv_activation(),cms.eligible_cv_asset(text) FROM
    PUBLIC,anon,authenticated,service_role,projection_login,cms_operation_login,auth_session_login,
    portfolio_projection_owner,portfolio_cms_owner,portfolio_auth_owner;
