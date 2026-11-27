# Phase 04B.5R publication authorization

The owner approved action-bound step-up and exact replay. A requested challenge
has no verification timestamp. Only the future trusted Auth path may record
provider-verified AAL2 evidence and set that timestamp. There is no issuance
routine in this migration. Expiry and revocation invalidate requested and
verified proofs; a committed sensitive mutation records consumption.

A proof binds parent session, owner and epoch, action, target, operation UUID,
request fingerprint and a database verification timestamp. Verified proofs
have at most five minutes of validity. Publish, unpublish and archive require
proof. Draft creation, editing, starting a draft, historical/archived restore,
history and validation require a live full AAL2 session. Account changes,
backup, purge, batch publication, privacy withdrawal and CV operations are
outside this migration and retain their prior sensitive-operation gates.

The BFF verifies the signed ticket signature, audience/issuer, exact parent
session, action, target, operation UUID, fingerprint and issue/expiry. SQL
independently checks binding to the authoritative session and proof. SQL
canonicalizes the typed arguments and checks the digest against the trusted
ticket claim. The fingerprint uses PostgreSQL 17 UTF-8 JSONB text (object
keys normalized by JSONB) and SHA-256. The BFF must use the read-only
fingerprint routine with the same typed arguments before signing; it must
never accept a browser digest as authoritative.

Lock order: owner row SHARE, session row SHARE, sensitive proof row UPDATE,
transaction receipt advisory lock, generation row UPDATE for sensitive
operations, entity then state, then revision writes. Phase 05 must lock the
owner before the parent session for disable/revoke and before handling proof
rows. The database rechecks lifetimes after blocking locks, before writes.
The locked session is the authorization point; later revocation does not
retroactively cancel a committed operation. Retry deadlock/serialization
failures with the same ticket and request while still authorized.

Proof consumption, mutation, publication generation, audit, and receipt
commit together. An exact retry with the same active parent, ticket, and
consumed proof may return the minimal committed result, within both original
ticket and proof validity. It never repeats domain writes. Ticket lifetime
is independent of the 24-hour receipt retention. Enforce the ticket expiry
before lookup and retain receipts at least until both the ticket deadline
and 24 hours after commit. A later status-recovery API needs separate review.

Runtime roles stay NOLOGIN. Verify hosted role administration, pooler,
trusted Auth issuance, TLS, and Data API isolation before separate apply
approval. Synthetic fixtures are evidence only for local PostgreSQL.

## Local SQL interface

| Routine and signature | Binding and result |
| --- | --- |
| `api.profile_fingerprint(text,uuid,uuid,bigint,bigint,integer,jsonb)` | CMS only, invoker, returns SHA-256 of action, target, revision, edit version, publication lock version, schema version and payload in that order. |
| `api.profile_mutate(text,uuid,bytea,uuid,uuid,bytea,timestamptz,timestamptz,uuid,uuid,uuid,bigint,bigint,integer,jsonb)` | CMS only, definer. Arguments are action, parent, cookie digest, optional proof, operation ID, verified-ticket fingerprint, issued/expires, correlation, target, revision, edit/lock versions, schema version and payload. Returns IDs and versions only. |
| `api.profile_admin_read(uuid,bytea,uuid,boolean)` | CMS only, definer. Arguments are parent, digest, target and history mode. Returns the authorized working draft and validation status, or up to 50 revision summaries. |
| `api.published_profile(text)` | Projection only, definer. Accepts en/id. Returns schema version, generation, locale and nullable allowlisted profile data. |
| `private.profile_actor(uuid,bytea)`, `private.profile_payload_valid(jsonb,boolean)` | CMS owner only, invoker. Resolve the session actor under row locks and validate the shape/required fields. |
| `private.guard_profile_revision()`, `private.check_profile_state()` | CMS-owned definer triggers. Enforce sealed revision integrity, earlier sealed lineage and deferred state checks. |

All routines fix search_path to pg_catalog, pg_temp and use qualified app
objects. CMS functions are owned by portfolio_cms_owner and the public DTO
function by portfolio_projection_owner. The migration temporarily receives
SET membership and the owners receive CREATE for ownership transfer. Those
privileges are removed before commit. Runtime callers have signature EXECUTE
and schema USAGE only. The CMS definer has metadata-only owner/session reads,
lock privileges, consumption-only session updates, profile-only DML, scoped
receipt insert/read and audit insert. Projection RLS limits reading to the
current eligible published revision. The Auth role is unchanged.

Profile v1 accepts plain-text shared.name and en/id headline and intro.
Drafts may omit those keys; publish requires them all. No link or markup
field is supported in this slice. The per-field local guards are 240
characters for name/headline and 4,000 for intro, in addition to the existing
256 KiB database limit. Revisit these technical limits before hosted apply.
Publish binds expected revision, edit and lock versions directly. Archive
and unpublish bind the aggregate lock version; every draft edit increments
that version, so either action conflicts after a competing edit. Archive
seals a working draft as a checkpoint, withdraws published content and
preserves history. Restore leaves it unpublished. Archive without a public
pointer does not increment generation. A repeated unpublish with a new ticket
returns a conflict. The profile-only revision allocator holds the entity row
lock before reading the maximum version; retention and purge must preserve
its high-water mark before they are enabled.

Stable expected denials are 42501 for authorization, 22023 for invalid request
or input, P0001 for conflicts, P0002 for unavailable permitted resources,
23505 for singleton conflicts, and 23514 for direct integrity violations.
The BFF maps SQL errors to safe codes and redacts query parameters and details.
An audit or receipt write failure aborts the domain mutation. Logging failed
attempts in a separate transaction is outside this migration.

## Test order and Storage handoff

Use the original verifier at the core stage, then the 04B.4 verifier and
authorization suite at the security stage. After publication migration, run
verify_profile_publication.sql and test_profile_publication.sql in the
synthetic loopback database portfolio_05r_test. The concurrency runner
test_profile_concurrency.mjs uses separate psql connections on loopback
port 56485 and requires an empty fixture database. It waits for the second
connection to report an actual lock wait. It commits synthetic data, so
dispose of the test cluster afterward.

For the Storage phase, keep quarantine, verified media and CV buckets
private. Scope each direct upload to a unique immutable object key. Validate
bytes, size, checksum, image decode limits and PDF features before eligibility.
Candidate limits remain 5 MB images and 10 MB CV. A later broker rechecks
current eligibility before proxying or signing. Signed URL residual access
needs approval. Reconcile orphans with leases and provider expiry, integrate
pinned dependencies and immutable sealed child rows, and test media/CV
withdrawal, Range, cache behavior and interrupted cleanup in isolation.
