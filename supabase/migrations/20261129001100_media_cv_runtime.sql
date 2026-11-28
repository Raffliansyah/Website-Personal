-- Runtime capability entry points for immutable private objects and CV slots.
SET LOCAL search_path = pg_catalog;
SELECT set_config('portfolio.media_operator', current_user::text, true);
GRANT portfolio_cms_owner, portfolio_projection_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA api TO portfolio_cms_owner, portfolio_projection_owner;

ALTER TABLE cms.revision_media DROP CONSTRAINT revision_media_media_role_check;
ALTER TABLE cms.revision_media DROP CONSTRAINT revision_media_position_check;
ALTER TABLE cms.revision_media ADD CHECK (
    (media_role IN ('profile_photo','project_thumbnail','certificate_image') AND position=0)
    OR (media_role='project_gallery' AND position BETWEEN 0 AND 11)
);
CREATE OR REPLACE FUNCTION cms.guard_revision_media()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE
    v_revision uuid;
    v_kind text;
    v_state text;
    v_sealed timestamptz;
BEGIN
    IF TG_OP='UPDATE' AND (NEW.revision_id,NEW.media_role,NEW.position)
        IS DISTINCT FROM (OLD.revision_id,OLD.media_role,OLD.position) THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Immutable media slot';
    END IF;
    v_revision := CASE WHEN TG_OP='DELETE' THEN OLD.revision_id ELSE NEW.revision_id END;
    SELECT e.kind,r.state,r.sealed_at INTO v_kind,v_state,v_sealed FROM cms.revision r JOIN cms.entity e ON e.id=r.entity_id
    WHERE r.id=v_revision FOR UPDATE OF r;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23503', MESSAGE='Media revision unavailable'; END IF;
    IF v_state<>'draft' OR v_sealed IS NOT NULL OR (TG_OP<>'DELETE' AND NOT (
        (v_kind='profile' AND NEW.media_role='profile_photo')
        OR (v_kind='project' AND NEW.media_role IN ('project_thumbnail','project_gallery'))
        OR (v_kind='certification' AND NEW.media_role='certificate_image'))) THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Unsupported media slot or sealed revision';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$guard$;

GRANT SELECT, INSERT, UPDATE ON cms.media_asset TO portfolio_cms_owner;
GRANT INSERT ON cms.cv_version TO portfolio_cms_owner;
GRANT UPDATE (cv_version_id, activated_at, withdrawn_at, lock_version) ON cms.cv_activation TO portfolio_cms_owner;
GRANT SELECT (archived) ON cms.cv_version TO portfolio_cms_owner;
GRANT SELECT, INSERT, UPDATE, DELETE ON cms.revision_media TO portfolio_cms_owner;
GRANT EXECUTE ON FUNCTION cms.storage_bilingual_text(jsonb) TO portfolio_cms_owner;
CREATE FUNCTION cms.copy_draft_media()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $copy$
BEGIN
    IF NEW.state='draft' AND NEW.base_revision_id IS NOT NULL
      AND current_user = 'portfolio_cms_owner' THEN
        INSERT INTO cms.revision_media(revision_id,asset_id,media_role,position,alt,caption)
        SELECT NEW.id,asset_id,media_role,position,alt,caption FROM cms.revision_media
           WHERE revision_id=NEW.base_revision_id;
    END IF;
    RETURN NEW;
END;
$copy$;
REVOKE ALL ON FUNCTION cms.copy_draft_media() FROM PUBLIC,anon,authenticated,service_role,auth_session_login,cms_operation_login,projection_login;
CREATE TRIGGER copy_draft_media AFTER INSERT ON cms.revision FOR EACH ROW EXECUTE FUNCTION cms.copy_draft_media();

CREATE POLICY cms_asset_insert ON cms.media_asset FOR INSERT TO portfolio_cms_owner WITH CHECK (true);
CREATE POLICY cms_asset_update ON cms.media_asset FOR UPDATE TO portfolio_cms_owner USING (true) WITH CHECK (true);
CREATE POLICY cms_asset_attachments ON cms.revision_media TO portfolio_cms_owner USING (true) WITH CHECK (true);
CREATE POLICY cms_cv_create ON cms.cv_version FOR INSERT TO portfolio_cms_owner WITH CHECK (true);
CREATE POLICY cms_cv_slot_change ON cms.cv_activation FOR UPDATE TO portfolio_cms_owner USING (true) WITH CHECK (true);
CREATE POLICY cms_cv_audit ON private.audit_event FOR INSERT TO portfolio_cms_owner
    WITH CHECK (actor_id IS NOT NULL AND outcome='succeeded' AND subject_kind='publication'
        AND action IN ('publication.batch','privacy.withdrawn'));
GRANT SELECT (id, bucket_id, object_key, mime_type, byte_size, kind, state, permission_state, publication_eligible)
    ON cms.media_asset TO portfolio_projection_owner;
GRANT SELECT ON cms.revision_media TO portfolio_projection_owner;
GRANT SELECT (id, asset_id, locale_scope, archived) ON cms.cv_version TO portfolio_projection_owner;
GRANT SELECT (locale, cv_version_id, withdrawn_at) ON cms.cv_activation TO portfolio_projection_owner;
CREATE POLICY public_ready_assets ON cms.media_asset FOR SELECT TO portfolio_projection_owner
    USING (state='ready' AND permission_state='approved' AND publication_eligible);
CREATE POLICY public_media_bindings ON cms.revision_media FOR SELECT TO portfolio_projection_owner
    USING (EXISTS (SELECT FROM cms.publication_state s WHERE s.published_revision_id=revision_id));
CREATE POLICY public_active_cv_slots ON cms.cv_activation FOR SELECT TO portfolio_projection_owner
    USING (withdrawn_at IS NULL AND cv_version_id IS NOT NULL);
CREATE POLICY public_active_cv_versions ON cms.cv_version FOR SELECT TO portfolio_projection_owner
    USING (NOT archived AND EXISTS (SELECT FROM cms.cv_activation a WHERE a.cv_version_id=id));

SET LOCAL ROLE portfolio_cms_owner;

CREATE FUNCTION api.asset_upload_begin(p_parent uuid,p_digest bytea,p_kind text,p_name text,p_mime text,p_size bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE
    actor uuid := private.profile_actor(p_parent,p_digest);
    asset cms.media_asset;
BEGIN
    IF (SELECT count(*) FROM cms.media_asset WHERE created_by=actor AND created_at > clock_timestamp()-interval '1 hour') >= 30 THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Upload limit reached';
    END IF;
    INSERT INTO cms.media_asset(kind,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at)
    VALUES(p_kind,p_name,p_mime,p_size,actor,actor,clock_timestamp()+interval '2 hours')
    RETURNING * INTO asset;
    RETURN jsonb_build_object('id',asset.id);
END;
$f$;

CREATE FUNCTION api.asset_upload_claim(p_parent uuid,p_digest bytea,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE
    actor uuid := private.profile_actor(p_parent,p_digest);
    asset cms.media_asset;
BEGIN
    SELECT * INTO asset FROM cms.media_asset WHERE id=p_id AND created_by=actor FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF asset.state='ready' THEN RETURN jsonb_build_object('ready',true); END IF;
    UPDATE cms.media_asset SET state='verifying', upload_received_at=coalesce(upload_received_at,clock_timestamp()),
        lease_until=clock_timestamp()+interval '1 minute',lease_epoch=lease_epoch+1,updated_at=clock_timestamp()
    WHERE id=p_id AND state IN ('pending','verifying') AND intent_expires_at > clock_timestamp()
        AND (lease_until IS NULL OR lease_until <= clock_timestamp())
    RETURNING * INTO asset;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('kind',asset.kind,'mime',asset.declared_mime_type,'size',asset.declared_byte_size,
        'epoch',asset.lease_epoch,'ready',false);
END;
$f$;

CREATE FUNCTION api.asset_upload_complete(p_parent uuid,p_digest bytea,p_id uuid,p_epoch bigint,p_hash bytea,p_width integer,p_height integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE
    actor uuid := private.profile_actor(p_parent,p_digest);
    completed_at timestamptz := clock_timestamp();
BEGIN
    UPDATE cms.media_asset SET state=CASE WHEN p_hash IS NULL THEN 'failed' ELSE 'ready' END,
        mime_type=CASE WHEN p_hash IS NOT NULL THEN declared_mime_type END,
        byte_size=CASE WHEN p_hash IS NOT NULL THEN declared_byte_size END,
        sha256=p_hash,width=p_width,height=p_height,
        verified_at=CASE WHEN p_hash IS NOT NULL THEN completed_at END,
        final_object_confirmed_at=CASE WHEN p_hash IS NOT NULL THEN completed_at END,
        permission_state=CASE WHEN p_hash IS NULL THEN 'rejected' ELSE 'approved' END,
        publication_eligible=p_hash IS NOT NULL,lease_until=NULL,updated_at=clock_timestamp()
    WHERE id=p_id AND created_by=actor AND state='verifying' AND lease_epoch=p_epoch AND lease_until > clock_timestamp()
        AND upload_received_at <= completed_at;
    RETURN FOUND;
END;
$f$;

CREATE FUNCTION api.asset_admin_file(p_parent uuid,p_digest bytea,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE actor uuid := private.profile_actor(p_parent,p_digest);
BEGIN
    RETURN (SELECT jsonb_build_object('id',id,'kind',kind,'mime',mime_type,'size',byte_size)
        FROM cms.media_asset WHERE id=p_id AND created_by=actor AND state='ready');
END;
$f$;

CREATE FUNCTION api.asset_admin_change(p_parent uuid,p_digest bytea,p_id uuid,p_alt jsonb,p_caption jsonb,p_archive boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE actor uuid := private.profile_actor(p_parent,p_digest);
BEGIN
    PERFORM FROM cms.media_asset WHERE id=p_id AND created_by=actor AND state='ready' FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF p_archive AND (EXISTS (SELECT FROM cms.revision_media WHERE asset_id=p_id)
        OR EXISTS (SELECT FROM cms.cv_version WHERE asset_id=p_id)) THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Asset is referenced';
    END IF;
    UPDATE cms.media_asset SET default_alt=coalesce(p_alt,default_alt),default_caption=coalesce(p_caption,default_caption),
        permission_state=CASE WHEN p_archive THEN 'withdrawn' ELSE permission_state END,
        publication_eligible=NOT p_archive AND publication_eligible,updated_by=actor,updated_at=clock_timestamp()
    WHERE id=p_id;
    RETURN true;
END;
$f$;

CREATE FUNCTION api.asset_admin_list(p_parent uuid,p_digest bytea,p_offset integer,p_search text,p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE
    actor uuid := private.profile_actor(p_parent,p_digest);
    result jsonb;
BEGIN
    IF p_offset NOT BETWEEN 0 AND 10000 OR length(p_search)>100 OR p_kind NOT IN ('all','image','cv') THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid asset filter';
    END IF;
    WITH matches AS (
      SELECT * FROM cms.media_asset WHERE created_by=actor AND state<>'deleted' AND (p_kind='all' OR kind=p_kind)
        AND strpos(lower(original_filename),lower(p_search))>0
    )
    SELECT jsonb_build_object('total',(SELECT count(*) FROM matches),'items',coalesce(jsonb_agg(jsonb_build_object(
        'id',id,'kind',kind,'name',original_filename,'mime',declared_mime_type,'state',state,'permission',permission_state,
        'alt',default_alt,'caption',default_caption) ORDER BY created_at DESC,id),'[]'::jsonb))
      INTO result FROM (SELECT * FROM matches ORDER BY created_at DESC,id LIMIT 20 OFFSET p_offset) page;
    RETURN result;
END;
$f$;

CREATE FUNCTION api.asset_attach(p_parent uuid,p_digest bytea,p_entity uuid,p_lock bigint,p_asset uuid,p_role text,p_position integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE
    actor uuid := private.profile_actor(p_parent,p_digest);
    draft uuid;
    alt_text jsonb;
    captions jsonb;
BEGIN
    SELECT draft_revision_id INTO draft FROM cms.publication_state
      WHERE entity_id=p_entity AND lock_version=p_lock AND archived_at IS NULL FOR UPDATE;
    IF draft IS NULL THEN RETURN false; END IF;
    IF p_asset IS NULL THEN
        DELETE FROM cms.revision_media WHERE revision_id=draft AND media_role=p_role AND position=p_position;
        IF NOT FOUND THEN RETURN false; END IF;
    ELSE
        SELECT default_alt,default_caption INTO alt_text,captions FROM cms.media_asset
          WHERE id=p_asset AND created_by=actor AND kind='image' AND state='ready' AND publication_eligible FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
        INSERT INTO cms.revision_media(revision_id,asset_id,media_role,position,alt,caption)
           VALUES(draft,p_asset,p_role,p_position,alt_text,captions)
        ON CONFLICT(revision_id,media_role,position) DO UPDATE SET asset_id=excluded.asset_id,alt=excluded.alt,caption=excluded.caption;
    END IF;
    UPDATE cms.publication_state SET lock_version=lock_version+1 WHERE entity_id=p_entity;
    INSERT INTO private.audit_event(actor_id,action,outcome,subject_kind,subject_id,correlation_id)
      VALUES(actor,'draft.saved','succeeded','entity',p_entity,gen_random_uuid());
    RETURN true;
END;
$f$;

CREATE FUNCTION api.cv_admin_history(p_parent uuid,p_digest bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
BEGIN
    PERFORM private.profile_actor(p_parent,p_digest);
    RETURN jsonb_build_object('slots',(SELECT jsonb_agg(jsonb_build_object('locale',locale,'version',cv_version_id,'lock',lock_version) ORDER BY locale) FROM cms.cv_activation),
        'versions',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'asset',asset_id,'scope',locale_scope,'label',version_label,'archived',archived_at IS NOT NULL) ORDER BY created_at DESC,id),'[]'::jsonb)
          FROM (SELECT id,asset_id,locale_scope,version_label,created_at,archived_at FROM cms.cv_version
            ORDER BY EXISTS (SELECT FROM cms.cv_activation c WHERE c.cv_version_id=cv_version.id) DESC,created_at DESC,id LIMIT 100) v));
END;
$f$;

CREATE FUNCTION api.cv_admin_create(p_parent uuid,p_digest bytea,p_asset uuid,p_scope text,p_label text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE actor uuid := private.profile_actor(p_parent,p_digest); version_id uuid;
BEGIN
    PERFORM FROM cms.media_asset WHERE id=p_asset AND created_by=actor AND kind='cv' AND state='ready' AND publication_eligible FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='CV asset unavailable'; END IF;
    SELECT id INTO version_id FROM cms.cv_version WHERE asset_id=p_asset AND locale_scope=p_scope AND version_label=p_label ORDER BY created_at LIMIT 1;
    IF version_id IS NOT NULL THEN RETURN version_id; END IF;
    INSERT INTO cms.cv_version(asset_id,locale_scope,version_label,created_by) VALUES(p_asset,p_scope,p_label,actor) RETURNING id INTO version_id;
    RETURN version_id;
END;
$f$;

CREATE FUNCTION api.cv_fingerprint(p_action text,p_version uuid,p_scope text,p_en bigint,p_id bigint)
RETURNS bytea LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp
AS $f$ SELECT sha256(convert_to(jsonb_build_array('cv',p_action,p_version,p_scope,p_en,p_id)::text,'UTF8')); $f$;

CREATE FUNCTION api.cv_admin_publish(p_parent uuid,p_digest bytea,p_action text,p_version uuid,p_scope text,
    p_en bigint,p_id bigint,p_operation uuid,p_proof uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE actor uuid := private.profile_actor(p_parent,p_digest); changed integer; expected integer;
BEGIN
    IF p_action IS NULL OR p_action NOT IN ('publish','unpublish') OR p_scope IS NULL OR p_scope NOT IN ('en','id','shared')
       OR p_en IS NULL OR p_id IS NULL THEN RETURN false; END IF;
    UPDATE private.admin_session SET consumed_at=clock_timestamp()
      WHERE id=p_proof AND owner_id=actor AND kind='step_up' AND proof_parent_id=p_parent
        AND proof_action=p_action AND proof_target=p_version AND proof_operation=p_operation
        AND proof_fingerprint=api.cv_fingerprint(p_action,p_version,p_scope,p_en,p_id)
        AND proof_verified_at <= clock_timestamp() AND expires_at>clock_timestamp()
        AND revoked_at IS NULL AND consumed_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='CV step-up required'; END IF;
    IF NOT EXISTS (SELECT FROM cms.cv_version WHERE id=p_version AND locale_scope=p_scope AND NOT archived) THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid CV version scope';
    END IF;
    PERFORM FROM private.publication_control WHERE id FOR UPDATE;
    IF p_scope <> 'shared' AND EXISTS (
       SELECT FROM cms.cv_activation a JOIN cms.cv_version v ON v.id=a.cv_version_id
       WHERE a.locale=p_scope AND v.locale_scope='shared'
    ) THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Withdraw shared version in both slots first'; END IF;
    expected := CASE WHEN p_scope='shared' THEN 2 ELSE 1 END;
    IF p_scope='shared' AND p_action='unpublish' THEN
        SELECT count(*) INTO expected FROM cms.cv_activation WHERE cv_version_id=p_version;
        IF expected=0 THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='CV slot changed'; END IF;
    END IF;
    UPDATE cms.cv_activation SET cv_version_id=CASE WHEN p_action='publish' THEN p_version END,
        activated_at=CASE WHEN p_action='publish' THEN clock_timestamp() END,
        withdrawn_at=CASE WHEN p_action='unpublish' THEN clock_timestamp() END,lock_version=lock_version+1
      WHERE (p_scope='shared' OR locale=p_scope)
        AND lock_version=CASE locale WHEN 'en' THEN p_en ELSE p_id END
        AND (p_action='publish' OR cv_version_id=p_version);
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed<>expected THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='CV slot changed'; END IF;
    UPDATE private.publication_control SET generation=generation+1,updated_at=clock_timestamp() WHERE id;
    INSERT INTO private.audit_event(actor_id,action,outcome,subject_kind,subject_id,correlation_id,operation_id,details)
       VALUES(actor,CASE WHEN p_action='publish' THEN 'publication.batch' ELSE 'privacy.withdrawn' END,
        'succeeded','publication',p_version,gen_random_uuid(),p_operation,jsonb_build_object('affectedCount',changed));
    RETURN true;
END;
$f$;

DO $acl$
DECLARE fn regprocedure;
BEGIN
    FOR fn IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='api' AND p.proowner=current_user::regrole
          AND p.proname IN ('asset_upload_begin','asset_upload_claim','asset_upload_complete',
             'asset_admin_file','asset_admin_change','asset_admin_list','asset_attach',
             'cv_admin_history','cv_admin_create','cv_fingerprint','cv_admin_publish')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,auth_session_login,projection_login',fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO cms_operation_login',fn);
    END LOOP;
END;
$acl$;
DO $restore$ BEGIN PERFORM set_config('role',current_setting('portfolio.media_operator'),true); END $restore$;

SET LOCAL ROLE portfolio_projection_owner;
CREATE FUNCTION api.public_asset_index(p_locale text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
    SELECT jsonb_build_object(
        'images', coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'entity',s.entity_id,'role',m.media_role,
              'position',m.position,'mime',a.mime_type,'alt',m.alt->>p_locale,'caption',m.caption->>p_locale) ORDER BY s.entity_id,m.position,m.media_role)
            FROM cms.revision_media m JOIN cms.publication_state s ON s.published_revision_id=m.revision_id
            JOIN cms.media_asset a ON a.id=m.asset_id AND a.kind='image'), '[]'::jsonb),
        'cv', (SELECT a.id FROM cms.cv_activation c JOIN cms.cv_version v ON v.id=c.cv_version_id
            JOIN cms.media_asset a ON a.id=v.asset_id AND a.kind='cv'
            WHERE c.locale=p_locale AND v.locale_scope IN ('shared',p_locale)));
$f$;

CREATE FUNCTION api.public_asset_file(p_id uuid,p_locale text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
    SELECT jsonb_build_object('id',a.id,'kind',a.kind,'mime',a.mime_type,'size',a.byte_size)
    FROM cms.media_asset a WHERE a.id=p_id AND (
       (a.kind='image' AND p_locale IS NULL AND EXISTS (
          SELECT FROM cms.revision_media m JOIN cms.publication_state s ON s.published_revision_id=m.revision_id WHERE m.asset_id=a.id))
       OR (a.kind='cv' AND p_locale IN ('en','id') AND EXISTS (
          SELECT FROM cms.cv_activation c JOIN cms.cv_version v ON v.id=c.cv_version_id
          WHERE c.locale=p_locale AND v.locale_scope IN (p_locale,'shared') AND v.asset_id=a.id)));
$f$;
REVOKE ALL ON FUNCTION api.public_asset_index(text),api.public_asset_file(uuid,text)
    FROM PUBLIC,anon,authenticated,service_role,auth_session_login,cms_operation_login;
GRANT EXECUTE ON FUNCTION api.public_asset_index(text),api.public_asset_file(uuid,text) TO projection_login;
DO $restore$ BEGIN PERFORM set_config('role',current_setting('portfolio.media_operator'),true); END $restore$;
REVOKE CREATE ON SCHEMA api FROM portfolio_cms_owner,portfolio_projection_owner;
REVOKE SET OPTION FOR portfolio_cms_owner,portfolio_projection_owner FROM CURRENT_USER;
