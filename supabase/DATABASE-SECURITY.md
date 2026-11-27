# Phase 04B.4 database authorization

Apply the security migration after the core migration in a transaction as the
trusted identity that owns the core schemas and tables. Role names must be
unused. The migration owner needs appropriate role administration privileges;
verify hosted ownership and role administration before any approved apply.

| Reserved NOLOGIN role | Future purpose |
| --- | --- |
| `projection_login` | Server-only caller of published projection routines |
| `cms_operation_login` | BFF caller of scoped CMS routines |
| `auth_session_login` | BFF caller of scoped session and rate-limit routines |
| `portfolio_projection_owner` | Own published projection routines |
| `portfolio_cms_owner` | Own trusted content and publication routines |
| `portfolio_auth_owner` | Own trusted authorization/session routines |

All six have NOINHERIT, no elevated attributes, no application object grants
and no membership in another role. PostgreSQL 17 may give the trusted role
creator an administrative membership. The verifier allows only a membership
from the trusted schema owner without SET or INHERIT. Runtime cannot assume a
function owner. Future login activation and credential issuance require
separate approval; no password is in the migration.

All nine tables retain RLS and receive FORCE RLS with no policies. All three
schemas have owner-only ACLs and `api` is empty. The migration identity has
DDL ownership and can change this posture. FORCE filters a non-bypass table
owner during ordinary row access; superusers and BYPASSRLS still bypass
policies. ACLs separately deny schema/table/column access and TRUNCATE.

Default PUBLIC EXECUTE is revoked globally only for the three dedicated
function creators. Object-creator defaults are checked under the role that
actually creates the routine. Future functions created by another identity
must explicitly revoke EXECUTE from PUBLIC and provider/browser roles in the
same transaction, even when ownership is later reassigned.

## Later trusted operations

Prefer SECURITY INVOKER where possible. A reviewed SECURITY DEFINER routine
uses a dedicated owner, a fixed `search_path` such as `pg_catalog, pg_temp`,
fully qualified references and an exact signature grant. Give its owner only
the table/column privileges and role-targeted USING/WITH CHECK policies needed
by that operation. Avoid dynamic SQL. Validate input and redact errors.

The BFF validates Origin/CSRF and resolves the opaque cookie server-side.
The database operation verifies the trusted actor, enabled owner, matching
epoch, session lifecycle, AAL2, recent-auth scope and operation authorization
in the transaction. A JWT subject or session UUID alone is insufficient.
The Auth owner will need bounded session and atomic rate-limit operations.
Keep digests, token ciphertext, leases and flow state private. The CMS
operation binds version checks, pointer updates, audit, idempotency receipt
and generation atomically. Projection routines expose only eligible published
DTOs and no raw rows. All those paths remain closed in this phase.

For audit, grant the future writer only the insertion privileges it needs,
with an insert policy and safe context validation. Ordinary runtime gets no
audit UPDATE, DELETE or TRUNCATE. Retention is a separate, reviewed maintenance
operation. Avoid using a provider service role for CMS. If Auth UUID lookup
needs a provider Admin API key, isolate it in the corresponding server helper.

## Verification and hosted HOLD

Use psql with ON_ERROR_STOP against a fresh loopback database named
`portfolio_04b4_test`, with synthetic superuser `portfolio_test`, non-superuser
DDL owner `portfolio_migrator` (CREATEROLE), synthetic anon/authenticated roles,
a synthetic service_role with BYPASSRLS, and minimal `auth.users(id uuid)`.
Grant the migration identity auth schema USAGE and auth.users REFERENCES.
Apply core and then security with `-1`, using the migration identity as the
effective role. Run `tests/verify_database_security.sql`, then
`tests/test_database_authorization.sql` as the synthetic superuser and repeat
the verifier. The write fixture checks target identity and rolls back data,
grant changes and probe functions. The read-only verifier reports data
visibility as NOT VERIFIED if its observer is subject to FORCE RLS.

Keep `private`, `cms` and `api` off Data API exposure. PostgreSQL tests do
not exercise PostgREST, JWT mapping or pooler routing. Before separate hosted
approval, follow CORE-SCHEMA.md for exact target, verify-full/TLS on both legs,
interactive credentials, role/ownership inventory, migration checksums,
ledger, pinned-session lock, backup and forward-fix readiness. Check both
migrations and effective privileges on the target after authorized apply.
