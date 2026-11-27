# Phase 04 foundation readiness

This is a local checkpoint proposal. Hosted apply, runtime activation and
deployment require separate owner authorization. The Phase 04B.8A audit
does not stage files, create a commit or tag, or change Git configuration.

## Traceability

| Approved boundary | Implemented objects / local evidence | Remaining dependency |
| --- | --- | --- |
| Single owner, opaque AAL2 session and exact step-up | private.admin_account, admin_session, profile_actor, profile_mutate and replay fixtures | Provider verification, proof issuance, username login, CSRF, recovery, rotation and rate-limit runtime |
| Manual draft/published separation and no fallback | cms.entity, revision, publication_state, deferred integrity triggers, profile DTO; publish/withdraw and concurrent suites | BFF ticket verification, SSR/cache revalidation, additional content kinds and revision_link |
| Private media and CV | media_asset, revision_media, cv_version, cv_activation; sealed child, FK, shared slot and locale tests | Storage provider grants, validation, finalizer, broker, audit/CV mutation APIs |
| Least privilege | Six NOLOGIN roles, 13 FORCE RLS tables, four narrowly granted API signatures, explicit function ACL/default checks | Hosted pooler roles, Data API exposure and provider semantics |
| Recovery and content review | Integrated seed, isolated restore and synthetic manifest; field inventory | Provider-object backup, draft-only real import, rights review, production RPO/RTO and rollback drill |

The earlier core/security documents describe their original migration stages.
Use their verifiers before later migration stages and the current integration
runner for the cumulative state. The prior same-cluster restore was useful as
database rehearsal. The current runner additionally reconstructs global
roles in a separate cluster. Application import and object restoration remain
different workflows.

## Migration inventory

| File | SHA-256 |
| --- | --- |
| 20261127000100_core_schema.sql | 7099BF99FE4FA5B04FB04A26CC039BB8C464382DA657C3F8C148641862911B22 |
| 20261127000200_database_security.sql | 2C1A2BAA2F0E762598D19DD7DE3EE7B8C6FB61452C398B04E70BCE549BCF57AB |
| 20261127000300_profile_publication.sql | 1756EBAD50A8C3FFE3D67F3FEB540CE4BE7C86BA7BF1A02DA79427117A52222C |
| 20261127000400_storage_foundation.sql | 6D65298DD0308547005AE40447F2D3A04F7361F263BA6CD37F06849272D04A60 |

Expected catalog: 13 tables, 13 RLS/FORCE RLS, six NOLOGIN roles, 15
routines, nine triggers, 139 constraints, 47 indexes and 22 policies.
The recovery comparator normalizes ACL ordering and equivalent implicit owner
ACLs. PostgreSQL dump/restore also regroups the two AND predicates of the
media filename length check. The comparator recognizes only that exact
grouping, and the restored database is tested for filename rejection.
Review exact ACLs, owners, definitions and memberships with the recovery
comparison as well as the stage verifiers. Synthetic provider roles and
fixtures do not prove the managed Supabase catalog or runtime behavior.

## Local audit evidence

The final PostgreSQL 17.5 run exited zero with two fresh seed clusters and
one independent recovery cluster. Stage verifiers, profile and Storage
lifecycle, authorization and replay, manifest validation and observed-lock
concurrency tests passed. The archive was 125,942 bytes and restore took
783 ms on this workstation. Restored data digest and canonical security
definitions matched. Restored projection and AAL2 draft reads passed, and
anonymous invocation and unsafe filename input were rejected. No production
RPO/RTO, provider Auth, signed URL or object IO was verified.

Frontend lint and build exited zero. The build emitted a plugin timing
notice. The local candidate-file pattern scan and review found no real
credentials or private fixture data. This is limited to the checkpoint
allowlist and relevant local ignored paths, with no history scan.

## Deferred CV proof target

The current proof target is UUID. Preserve cv.activate and cv.withdraw and
scope strings cv:en, cv:id, cv:en,id as candidates for the future contract.
Options for separate approval include an explicitly typed target discriminator
and validated canonical scope, or a typed registry binding three reserved
UUIDs to ordered locale sets. The first option changes proof storage and
validation; the second needs a stable namespace, registry ownership, and a
cross-type rejection check. Neither may accept profile UUIDs as CV scope.
Version the fingerprint, bind the exact ordered slots, expected versions and
CV version where applicable, and retain receipt/replay compatibility for
existing profile actions. Scope and audit action migrations remain deferred.

## Future hosted apply and Phase 05

Confirm owner approval, exact dev target and read-only inventory. Verify
PostgreSQL version, identity via verify-full and trusted CA, backend TLS,
schema/owner/default ACL state, Data API scope and non-superuser feasibility.
Reconcile authoritative ledger and immutable hashes under a pinned-session
advisory lock. Prepare backup/restore, transactional apply, failure handling
and post-apply authorization/role routing proofs. Do not expose api, private
or cms through Data API without a separate gate.

Phase 05 depends on approved same-origin BFF and secure environment setup.
Implement username-to-Auth mapping, single-owner provisioning, no signup,
opaque host-only cookies, CSRF/Origin, MFA/AAL2 and recent auth, verified
proof issuance, signed ticket signing/verification, refresh CAS and revoke,
owner disable/epoch, durable rate limits and recovery. Real provider and
hosted access require separate authorization.

## Explicit local checkpoint manifest

Proposed message: `feat(cms): establish secure Supabase database foundation`.
Expected files: 25. Review effective author/committer and select a
public-suitable repository-local identity before staging. The previous
checkpoint metadata should be reviewed before any public push. Do not stage
credentials, env files, certificates, dumps, logs, temp cluster/passfiles,
dist, node_modules or unrelated machine configuration.

| Classification | Exact path |
| --- | --- |
| Migration | `supabase/migrations/20261127000100_core_schema.sql` |
| Migration | `supabase/migrations/20261127000200_database_security.sql` |
| Migration | `supabase/migrations/20261127000300_profile_publication.sql` |
| Migration | `supabase/migrations/20261127000400_storage_foundation.sql` |
| Architecture | `supabase/CONTENT-MIGRATION.md` |
| Architecture | `supabase/CORE-SCHEMA.md` |
| Architecture | `supabase/FOUNDATION-TESTING.md` |
| Security | `supabase/DATABASE-SECURITY.md` |
| Security | `supabase/PUBLICATION-SECURITY.md` |
| Security | `supabase/STORAGE-SECURITY.md` |
| Migration tooling | `supabase/README.md` |
| Migration tooling | `supabase/scripts/Get-MigrationPlan.ps1` |
| Migration tooling | `supabase/scripts/Test-DatabaseConnection.ps1` |
| Verifier | `supabase/tests/verify_core_schema.sql` |
| Verifier | `supabase/tests/verify_database_security.sql` |
| Verifier | `supabase/tests/verify_profile_publication.sql` |
| Verifier | `supabase/tests/verify_storage_foundation.sql` |
| Fixture and SQL tests | `supabase/tests/test_database_authorization.sql` |
| Fixture and SQL tests | `supabase/tests/test_foundation_integration.sql` |
| Fixture and SQL tests | `supabase/tests/test_profile_publication.sql` |
| Fixture and SQL tests | `supabase/tests/test_storage_foundation.sql` |
| Test runners | `supabase/tests/Test-FoundationIntegration.ps1` |
| Test runners | `supabase/tests/test_profile_concurrency.mjs` |
| Test runners | `supabase/tests/test_storage_concurrency.mjs` |
| Release audit | `supabase/FOUNDATION-READINESS.md` |

Before 04B.8B: confirm owner approval and Git identity, recheck branch/HEAD,
all migration hashes, test results and exact manifest. Stage only explicitly
approved paths and inspect staged names, index diff, whitespace and secrets.
After a later authorized commit: verify message, exact changed paths, parent,
identity, hashes, status, upstream absence and unchanged local main refs.
Do not push, tag, merge or deploy from the checkpoint step.
