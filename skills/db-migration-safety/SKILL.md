---
name: db-migration-safety
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, database engine(s), and migration tool
    - key: CMD_TEST
      description: Command to run automated tests or migration dry-runs
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_DOMAIN_RULES
      default: "Verify data integrity invariants and backward compatibility"
---

# DB Migration Safety

Ensure database schema migrations and DDL/DML scripts are zero-downtime, backward-compatible with running application instances, and safely reversible.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect existing migration files and `{{CTX_CONTRACTS_DIR}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** invent undocumented database tables, columns, or retention rules outside inspected code and `{{CTX_DOMAIN_RULES}}`.

## Execution Steps

1. **Lock & Availability Audit:**
   - Run `node ~/.agents/scripts/check-db-migration.mjs <file-or-dir> --summary` (preferring repo `scripts/check-db-migration.mjs`) first to deterministically catch destructive DDL (`DROP TABLE/COLUMN`, `TRUNCATE`), blocking locks, missing `CONCURRENTLY`, missing `WHERE`, and missing `Down()`/`down()` rollbacks.
   - Flag operations that acquire long-lived table/metadata locks (e.g., `ALTER TABLE ... ADD COLUMN ... NOT NULL` without default, unindexed `UPDATE`/`DELETE` batches, blocking `CREATE INDEX` without `CONCURRENTLY` / online DDL where supported).
   - Check large-table backfills for batching and throttling.
2. **Expand-Contract Compatibility:**
   - Reject destructive changes in a single release (`DROP COLUMN`, `DROP TABLE`, `RENAME COLUMN`, narrowing types) when older app instances may still read/write the old schema.
   - Enforce expand-contract: (1) add nullable/new column or dual-write, (2) backfill + deploy readers, (3) drop legacy column in a follow-up migration.
3. **Data Integrity & Rollback Plan:**
   - Verify constraints, foreign keys, and indexes match query patterns in the codebase (`file:line` evidence).
   - Require an explicit down/rollback strategy or compensating script before approving.
4. **Verification:**
   - Run `{{CMD_TEST}}` (or migration dry-run/lint) and report observed results.
   - Load `references/engine-lock-and-expand-contract.md` for PostgreSQL/SQL Server/Sybase/MongoDB lock pitfalls and expand-contract phases.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
