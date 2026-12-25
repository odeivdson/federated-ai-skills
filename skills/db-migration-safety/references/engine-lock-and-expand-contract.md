# Engine Lock Matrix & Expand-Contract Reference

Load this reference when reviewing DDL, indexes, backfills, or schema evolutions under `db-migration-safety`.

## 1. Common Locking Pitfalls by Engine
| Engine | High-Risk Operation | Safer Zero-Downtime Alternative |
| :--- | :--- | :--- |
| **PostgreSQL** | `CREATE INDEX` (locks writes), `ADD COLUMN ... NOT NULL` (if non-constant default on older PG), `VALIDATE`/adding `FK` or `CHECK` directly, `ALTER COLUMN TYPE` rewrite | `CREATE INDEX CONCURRENTLY` (outside transaction), add nullable -> backfill -> `CHECK (...) NOT VALID` -> `VALIDATE CONSTRAINT`, `lock_timeout` + `statement_timeout` |
| **SQL Server / Sybase** | Adding `NOT NULL` without default, rebuilding large clustered indexes offline, wide `UPDATE`/`DELETE` transactions filling transaction log / escalating to table lock | Batched `TOP (N)` loops with short commits, online index options where supported, nullable expand first, verify lock escalation & log growth |
| **MongoDB** | Adding strict schema validation before old writers stop, unindexed backfill/aggregation scans, renaming heavily read fields in one deploy | Dual-write new field, create index in background/rolling mode per Mongo version, read fallback (`new ?? old`), enforce `$jsonSchema` after cutover |

## 2. Expand-Contract Migration Phases
1. **Expand:** Add new nullable column/field/table/index alongside the legacy one (backward-compatible with currently deployed instances).
2. **Dual-Write & Backfill:** Deploy writers populating both old and new fields; backfill historical rows in throttled, resumable batches with progress metrics.
3. **Switch Readers:** Deploy readers preferring the new schema (with temporary fallback only during rollout) and verify error/latency parity.
4. **Contract (Separate Release):** Remove legacy writes, wait past rollback window, then drop old column/table/index in a dedicated follow-up migration.

## 3. Mandatory Pre-Merge Safety Checks
- Explicit `down` / compensating rollback script (and confirmation whether data loss occurs on rollback).
- Tested against realistic row volume / query plan (`EXPLAIN`) — mark `UNVERIFIED` if not executed on representative scale.
- Never bundle destructive DDL (`DROP`, `RENAME`, narrowing types) in the same release that removes application references.
