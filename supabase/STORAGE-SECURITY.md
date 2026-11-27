# Phase 04B.6 storage foundation

The fourth migration adds four private application tables. It never modifies
provider schemas, creates buckets, or grants Storage access. The profile
publication API and DTO are unchanged. Neither a draft nor a sealed attachment
currently has an image delivery path. Media-aware profile publication must
revalidate the exact revision and asset before allowing delivery, including
legacy sealed links. Only profile_photo at position zero is accepted locally.
Dependencies, project media and CV mutation endpoints remain deferred.

## Buckets and upload trust boundary

| Proposed private bucket | Purpose and access |
| --- | --- |
| portfolio-quarantine | One fresh key per intent. Scoped no-upsert upload only. No browser reads, lists, overwrite or deletes. Trusted validation and cleanup can read/delete that exact key. |
| portfolio-media | Validated JPEG/PNG/WebP originals or sanitized replacements and future immutable derivatives. Only trusted finalizer creates keys. Broker reads eligible assets only. |
| portfolio-cv | Validated PDF versions. Trusted finalizer creates keys. Broker checks the active locale slot independently on every request. |

Asset UUIDs default to cryptographically generated UUIDs. Keys are generated
from the ID at v1/<uuid>/upload and v1/<uuid>/original in separate buckets.
Original filenames are private metadata and never path components. The asset
identity and verified bytes metadata cannot change. Keep a deleted tombstone
to reject reuse. An image derivative must have a separate immutable delivery
identity and checksum when its contract is implemented.

The future BFF validates owner, opaque AAL2 session, Origin/CSRF, upload
purpose, exact asset/bucket/key, category, byte limit, intent expiry and
operation identity. A provider grant may outlive an application intent.
Confirm provider TTL and enforce both lifetimes in finalization/reconciliation.
Document and test token scope, exact key, no upsert, CORS, resumable offsets,
late upload and cancellation; SQL metadata does not enforce provider tokens.
If using a provider credential with RLS bypass, isolate it in a single-purpose
server helper and verify the grant independently. Never send that credential
to the browser. Future provider policies deny raw browser access to all
three buckets except the narrowly scoped upload mechanism. Rehearse negative
read/list/write/delete, cross-bucket and key traversal checks in an isolated
Supabase Storage runtime before enabling it. See official [Storage access
control](https://supabase.com/docs/guides/storage/security/access-control)
and [resumable uploads](https://supabase.com/docs/guides/storage/uploads/resumable-uploads).

## Lifecycle and failure recovery

1. Reserve pending before granting upload. Bind grant to quarantine only.
2. Observe actual upload using a trusted path. Move to verifying with the
   upload timestamp and a bounded lease/epoch. Do not rely on browser status.
3. Verify incoming size and declaration, inspect signature, decode or parse,
   enforce category and checksum, and generate safe output when required.
4. Write the immutable final object without overwrite. Confirm exact key
   and final bytes, then commit ready metadata using lease/epoch CAS.
5. Permission and publication eligibility are separate. Ready is private by
   default. Existing approved objects stay valid if a replacement fails.
6. Reconcile failed/expired uploads and final objects without ready rows.
   Reuse an already confirmed final object only when checksum and intent
   match; otherwise quarantine for review. If a ready object is missing,
   fail closed and withdraw eligibility, then reconcile without reconstructing
   bytes from a stale CDN or changing an immutable key in place.

Pending can move to verifying, failed or deleting. Verifying can move to
ready, failed or deleting. Ready and failed may enter deleting, then deleted.
Ready requires received, verified and final-confirmed timestamps plus actual
MIME, size, 32-byte SHA-256 and dimensions for images. Verified fields stay
immutable. Declared and final image metadata can differ after trusted
re-encoding. The verifier records the checksum of the exact bytes delivered.
Limits are decimal: 5,000,000 image bytes and 10,000,000 PDF bytes. Local
defense-in-depth defaults cap dimensions at 8,192 per axis and 25,000,000
pixels; validate before allocating decode buffers. Inspect EXIF and strip
private metadata from delivered images. Validate PDF structure, reject
encrypted/unsupported active content under the eventual policy, and handle
corrupt/spoofed/oversized files. SVG, HTML, scripts and executables are
excluded. Decode, re-encode, PDF parsing and malware scanning are not
implemented here.

## Eligibility, withdrawal and CV slots

Only the internal invoker predicate eligible_cv_asset(locale) exists. It has
no application EXECUTE grant and returns no path or other private metadata.
It requires an active exact-locale slot, compatible unarchived version, and
a ready, approved, eligible PDF asset. No historical or cross-language
fallback exists. A new shared assignment must bind both slots in one
transaction. Withdrawal can clear one slot without substituting the other.
FKs keep active versions from being archived and protect ready assets
referenced by draft, sealed history, or CV versions from state deletion.

No CV runtime mutation is authorized by this migration. The existing step-up
allowlist is profile-only. Before exposing activation/withdrawal, agree on
exact CV action identifiers, canonical fingerprint inputs (ordered locale
set, target version and expected slot versions), operation/target scope,
proof issuance and audit action/subject allowlists. Extend them in a reviewed
migration and test collision/replay denials. The future operation must
consume proof, move slots, advance generation, and write audit and receipt
atomically. Direct SQL in disposable tests checks table invariants only.

For future delivery, prefer a status-checked no-store broker per image/CV
request. Authorize against current DB state before streaming. Project
unpublish/archive, asset permission withdrawal and locale withdrawal must
remove future eligibility after commit. Replace by a new asset/version,
never overwrite. Restores stay private or draft and never reactivate slots.
A signed redirect is optional only with owner approval and a proven cache
and expiry bound. Proposed maximum URL TTL is 60 seconds, with effective
residual time subject to provider/CDN proof and explicit approval. Already
downloaded copies and in-flight responses cannot be revoked. Emergency
withdrawal changes DB eligibility first and queues object cleanup separately.

## Runtime feasibility, concurrency and audit

Vercel documents a 4.5 MB standard request/response limit. Upload directly
to Storage. Use scoped standard upload for images and evaluate signed TUS
for 10 MB PDFs. Node finalizer needs bounded byte reads, CPU, timeout and
memory proof. Prove streaming 10 MB and Range GET/HEAD/206/416, cancellation,
response cache and checksums in Preview before choosing CV proxy. If that
fails, keep CV private until an approved smaller limit or approved signed
redirect passes proof. See [Vercel Function limits](https://vercel.com/docs/functions/limitations)
and [streaming](https://vercel.com/docs/functions/streaming-functions).

Keep 04B.5R order: owner, parent session, proof, receipt, publication gate,
entity/state, revision, assets sorted by UUID, CV versions sorted by UUID,
then slots en/id. Future writers must prelock these rows before child/slot
DML, since SQL row triggers run after the statement has targeted its row.
The current revision media trigger locks source/destination revisions in UUID
order and checks mutable profile state. The asset-state FK serializes attach
versus deletion. Future finalizers must claim a short lease, perform object
I/O outside a long transaction, then recheck lease epoch when finalizing.
Cleanup must not lock an asset and then request an earlier publication lock.
Linearize permission/activation at DB commit, and confirm byte existence
independently. No distributed transaction with Storage is assumed.

Recommended cleanup grace (not approved): wait at least provider grant expiry
plus a 24-hour reconciliation buffer for late quarantine uploads or unmatched
final objects. Recheck object identity, current lifecycle and references under
lock before marking deleting. Delete idempotently through the provider,
confirm absence, then record deleted. Keep referenced history unless a
separately authorized purge proves it safe. Reclaim expired leases without
reusing keys. Do not treat a provider timeout as confirmed deletion.

Future audit records cover grant, validation/failure, readiness, approval/
withdrawal, CV activate/withdraw, deletion and cleanup. Store redacted
correlation/operation IDs, outcome and asset/version ID, never URLs, tokens
or bytes. Follow receipt and proof rules for sensitive local writes. Provider
failures and retries need separate lifecycle evidence, not a synthetic joint
success. The current migration adds no audit action or writer grant.

## Backup, capacity and verification

Export schema version, publication generation, metadata, links, CV history
and slots plus a manifest of object bytes, keys, MIME, size and SHA-256.
Supply actual bytes in protected storage, separately from DB backup. Exclude
credentials and signed URLs. Dry-run validates hashes, missing files,
references and key conflicts. Restore verified objects with new keys where
needed, reconcile mappings, and restore to private/draft with inactive slots.
Candidate RPO 24 hours/RTO 4 hours require a drill.

Illustration: 1 profile image at 0.5 MB, 12 thumbnails at 0.15 MB,
30 gallery images at 0.4 MB, 10 certificates at 0.3 MB, five CVs at 3 MB,
30 retained historical versions at 0.5 MB, and 30 MB transient quarantine
sum to about 77 MB, before additional derivatives and backup copies.
Supabase documents 1 GB Storage and 5 GB each cached/uncached egress on Free.
A broker can meter bytes at both providers; example 30 GB of monthly
downloads already exceeds the documented Supabase Free egress buckets.
Measure quotas for the actual account, use responsive image variants and
reserve cleanup headroom. Do not use artificial keepalives. See [Supabase
pricing](https://supabase.com/pricing).

Run previous verifiers at their own stages. Run verify_storage_foundation.sql
and test_storage_foundation.sql after migration four on the existing 05R
disposable fixture target. The concurrency runner requires an empty fixture
and proves actual lock waits with separate loopback psql connections. Its
NOLOGIN fixture role and grants exist only in the disposable cluster.
SQL fixtures do not verify Supabase Storage, signed uploads, byte parsing,
signed delivery, CDN or BFF/Auth integration.
