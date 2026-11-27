# Portfolio Studio — development database tooling

Phase 04B.2 tooling is read-only. Run from the repository root in Windows PowerShell.

```powershell
& .\supabase\scripts\Test-DatabaseConnection.ps1 -ValidateOnly
& .\supabase\scripts\Test-DatabaseConnection.ps1
& .\supabase\scripts\Get-MigrationPlan.ps1 | ConvertTo-Json -Depth 4
```

The allowlist is development / portfolio-v2-dev / fmlbqctyuzasfrnvnmgr /
aws-1-ap-southeast-2.pooler.supabase.com / 5432 / postgres /
postgres.fmlbqctyuzasfrnvnmgr. The network probe checks DNS and TCP only.
The owner performs authenticated TLS checks in a private interactive terminal.
Use the Dashboard-confirmed trust chain for this **shared pooler hostname**,
an approved PEM file outside Git, and libpq `sslmode=verify-full` with explicit
`sslrootcert`. Do not downgrade TLS. Use `psql -X -W -v ON_ERROR_STOP=1`,
interactive password entry, and a bounded connection timeout. Check both
`\conninfo` and the current backend row of `pg_stat_ssl`. Hosted apply is blocked
until both transport segments meet the acceptance criteria and the owner authorizes apply.

## Migration workflow

The planner inventories local top-level SQL files named
`YYYYMMDDHHMMSS_lowercase_name.sql` and reports original-byte SHA-256.
Use nonempty UTF-8 without BOM and consistent LF on future migration authoring.
An empty result means there are no local candidates. It does not establish hosted history.
Future migrations and tests belong under `migrations/` and `tests/`.

Proposed authority: an application-owned migration ledger distinct from
`supabase_migrations`, with version, name, SHA-256 and applied timestamp.
Before an authorized apply, establish repository integrity, exact dev target and
verified TLS; reconcile authoritative ledger and local inventory. Skip matching
applied entries. Stop on hash drift, duplicate versions, missing historical
files, unexpected applied versions, or new versions below the applied high-water
mark. Never edit an applied file. Show the proposed plan for explicit approval.

A future applier must take a migration advisory lock on a single pinned session
and recheck history after acquiring it. Apply each transactional migration and
its ledger entry together; a failed transaction records no success. Treat
nontransactional statements as individually reviewed exceptions with explicit
postconditions and recovery, never as automatic replay after ambiguity.
Verify schema and deny-by-default security afterward. Prefer forward fixes for
committed changes; rehearse restore separately. Back up the ledger with schema.
If adopting Supabase CLI later, reconcile history first and transfer authority
explicitly. Keep production outside these tools and approvals.
