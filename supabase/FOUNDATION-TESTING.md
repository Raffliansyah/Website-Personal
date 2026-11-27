# Phase 04B.7 integrated foundation rehearsal

Run the local suite from Windows PowerShell:

```powershell
& .\supabase\tests\Test-FoundationIntegration.ps1 -RunDisposable
```

Requires the existing PostgreSQL 17 tools and Node. The runner takes no
connection string. It creates two sequential seed clusters on loopback port
56485 and an independent recovery cluster on loopback port 56486 during the
first seed run. Each has its own directory, nonce and temporary SCRAM
credential. The runner checks server address/port,
database, session role, data directory and marker before using fixtures and
before backup/restore. No hosted database is contacted. It verifies the four
approved migration hashes before apply, runs historical verifiers at their
stages, and uses a non-superuser migrator. Test harness privileges and seed
data are not part of the migrations.

The seed is intentionally single-run per fresh cluster. A second attempt
and a wrong nonce must both fail. Owner/session, media, CV, operation and
proof fixtures use stable UUIDs. The actual profile API generates entity,
revision and audit IDs and database time supplies timestamps. The comparison
normalizes those variable fields and checks stable identities, revision states,
consumption, receipts, slot versions, generation and audit counts. AAL1,
disabled/revoked/expired sessions and requested/invalid proofs are covered
by rollback-only suites rather than by creating another active owner.

Disaster recovery restores the exact synthetic DB to a separately marked,
empty database in an independent cluster using pg_dump/pg_restore. The
recovery bootstrap creates an allowlisted set of synthetic provider and
migration roles, then applies core/security migrations to a scratch database
to reconstruct the six dedicated global roles and administrative memberships.
It never imports a cluster-wide roles dump. The target verifier compares data,
ownership, memberships, ACLs, defaults, policies, routine/trigger definitions,
constraints and indexes, then exercises authorized reads and anonymous denial.
The per-cluster passfile and generated archive are removed with the cluster.
Application-level content import is separate: dry-run, validate and restore
to private/draft with inactive CV slots. Do not use infrastructure dump
restore as a production content import. The manifest exercise uses detached
synthetic bytes and checks size, SHA-256, duplicate key and missing files.
Actual Storage objects and production RPO/RTO remain unverified.

## Owner-approved defaults and future CV contract

Retain three private buckets, 5,000,000 image bytes and 10,000,000 PDF bytes,
JPEG/PNG/WebP and PDF only, 8,192 pixels per axis and 25,000,000 decoded pixels.
Use immutable keys plus fresh asset IDs for replacements. Reconcile at least
24 hours after provider token expiry, with state/reference rechecks. Restore
private/draft with inactive slots. Shared activation is atomic across EN/ID.
One-slot withdrawal never falls back to the other.

Propose both operation/proof and audit actions `cv.activate` and `cv.withdraw`.
Canonical target scope is `cv:en`, `cv:id`, or `cv:en,id`, derived from the
explicit sorted locale set, without aliases or duplicates. Fingerprint SHA-256
over a typed canonical record: contract schema version, action, canonical
target, locale array, target CV version (activation only), expected versions
as an array ordered by the same locales, and mutation parameters. Recompute
against actual arguments in the trusted boundary. Do not reuse profile proofs.
The current proof target is a UUID, while this proposal uses a canonical text
scope. A future approved migration must define a collision-free proof target
representation. Do not put a locale string into the existing profile UUID
contract or accept an unbound CV proof.

Require owner active, parent AAL2, epoch, BFF-verified signed ticket, proof
bound to action/target/request fingerprint, and expected slot versions.
Lock owner, parent, proof, receipt, publication gate, affected assets and CV
versions in deterministic UUID order, then slots EN/ID. Bind slot writes,
proof consumption, generation, audit and receipt in one commit. Exact replay
returns the existing minimal receipt after verifying current authorization.
Rollback leaves proof and generation unchanged. Revoke/disable uses the same
owner/session lock order and blocks later authorization. No schema allowlist,
runtime function or grant is extended in this phase.

Prefer status-checked no-store delivery with eligibility rechecked for each
new locale request. Prove proxy GET/HEAD, 10 MB, Range, checksum, cancellation,
cache and cost in Preview. A signed redirect of at most 60 candidate seconds
requires proof of expiry, caching and leakage controls plus owner approval.
Already issued access, in-flight responses and downloaded copies have residual
exposure. No hosted delivery is invoked by the runner.
