-- Apply transactionally as the trusted migration owner.
SET LOCAL search_path = pg_catalog;

ALTER TABLE private.admin_account
    ADD COLUMN locator_envelope bytea,
    ADD COLUMN locator_key_id text COLLATE "C",
    ADD CONSTRAINT admin_account_locator_shape CHECK (
        CASE WHEN locator_envelope IS NULL THEN locator_key_id IS NULL AND NOT enabled
             WHEN octet_length(locator_envelope) BETWEEN 32 AND 283 THEN
                 locator_key_id IS NOT NULL AND locator_key_id ~ '^[a-z0-9][a-z0-9_-]{0,31}$'
                     AND get_byte(locator_envelope, 0) = 1
             ELSE false END
    );

GRANT portfolio_auth_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE, CREATE ON SCHEMA api TO portfolio_auth_owner;
GRANT USAGE ON SCHEMA private TO portfolio_auth_owner;
GRANT SELECT (id, auth_user_id, username_norm, enabled, session_epoch, locator_envelope, locator_key_id)
    ON private.admin_account TO portfolio_auth_owner;

CREATE POLICY auth_owner_locator_read ON private.admin_account FOR SELECT TO portfolio_auth_owner
    USING (enabled);

CREATE FUNCTION api.lookup_owner_identity(normalized_username text)
RETURNS TABLE (owner_id uuid, auth_user_id uuid, owner_epoch bigint, locator_envelope bytea, locator_key_id text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $lookup$
    SELECT a.id, a.auth_user_id, a.session_epoch, a.locator_envelope, a.locator_key_id
    FROM private.admin_account AS a
    WHERE normalized_username COLLATE pg_catalog."C" ~ '^[a-z0-9][a-z0-9_.-]{2,63}$'
      AND a.username_norm = normalized_username COLLATE pg_catalog."C"
      AND a.enabled AND a.locator_envelope IS NOT NULL
$lookup$;

REVOKE ALL ON FUNCTION api.lookup_owner_identity(text)
    FROM PUBLIC, anon, authenticated, service_role, projection_login, cms_operation_login;
GRANT EXECUTE ON FUNCTION api.lookup_owner_identity(text) TO auth_session_login;
GRANT USAGE ON SCHEMA api TO auth_session_login;
ALTER FUNCTION api.lookup_owner_identity(text) OWNER TO portfolio_auth_owner;
REVOKE CREATE ON SCHEMA api FROM portfolio_auth_owner;
REVOKE SET OPTION FOR portfolio_auth_owner FROM CURRENT_USER;
