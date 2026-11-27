# Phase 04B.3 core schema

The migration contains the nine-table profile slice from 03F and 04B.2.
`api` is reserved and empty. It must remain outside the hosted Data API's
exposed schemas. The sole bootstrap row is the generation-zero control row.
No administrator or content is seeded.

The first slice uses `shared`, `en`, and `id` object fields with a separate
payload schema version. The local draft contract uses an 80-character project
slug cap, 3–64-character normalized ASCII usernames, and a 256 KiB cap on the
UTF-8 serialized JSONB text. Confirm these numeric limits before hosted apply.
Per-kind fields, required translations, optional locale fallback, and safe
rich-text rendering are later trusted validation.

Declarative checks restrict working drafts, foreign-key ownership and pointer
separation. Trusted operations must enforce monotonic revision allocation,
acyclic lineage, state-correct pointers, a state row for every entity, sealed
immutability, slug stability after publish, archive consistency, edit and lock
versions, atomic publication, generation advancement and audit append-only
behavior. Audit details accept only the named numeric metadata fields.
Trusted code must minimize and validate session flow state and receipt results,
encrypt provider tokens before storage, and exclude plaintext secrets.

The five deferred tables are revision_link, media_asset, revision_media,
cv_version and cv_activation. Add pinned links after revision for relationship
and withdrawal support. Add media_asset before revision_media and cv_version,
then add cv_activation after cv_version in the approved media/CV phase.
No relationship, media, CV or cross-locale fallback behavior is active yet.

## Verification and later application

Run the local planner from the repository root, then review the checksum and
order. In an approved disposable PostgreSQL 17 database, provide synthetic
Supabase role names and a minimal auth.users fixture, apply the migration in
one transaction, and run `tests/verify_core_schema.sql` as the migration owner.
The verifier is read-only and expects a fresh foundation without application
data. Its catalog reports cover columns, constraints, indexes and defaults.

Hosted apply is a separate owner decision:

1. Confirm the exact development target in README.md, current schema/history,
   Data API scope and default privileges. Use the official pooler CA outside
   Git, verify-full, a bounded timeout, interactive password entry and
   ON_ERROR_STOP. Recheck client and backend TLS in the same session.
2. Review the local byte checksum, expected preflight state and restore plan.
   Take approved schema/ledger backups where applicable and confirm how to
   restore them separately from Storage objects.
3. Establish and review the authoritative ledger and pinned-session lock
   workflow before apply. The migration deliberately omits transaction
   commands so a later runner can commit DDL and ledger receipt together.
4. After approval, reconcile history under the lock, apply in deterministic
   order, verify the fresh schema and compare actual permissions and metadata
   with the reviewed migration. On failure stop and inspect state. Prefer a
   reviewed forward fix for committed changes and a rehearsed restore for
   data loss. No hosted applier is supplied by this phase.
