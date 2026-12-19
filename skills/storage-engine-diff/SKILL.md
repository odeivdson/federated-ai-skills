---
name: storage-engine-diff
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, database/storage engines, and workload type
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: CTX_DOMAIN_RULES
      default: "Preserve correctness, durability, and cost efficiency"
---

# Storage Engine & Workload Diff

Evaluate storage engine and data-model choices (OLTP vs. OLAP, B-Tree vs. LSM-Tree, schema-on-write vs. schema-on-read) using **observed read/write workloads** instead of hype or guesswork.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and persistence/schema definitions in `{{PROJECT_STACK}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved.
4. **Never** claim throughput, latency, or storage-size savings without measured/observed workload evidence; mark missing metrics `UNVERIFIED`.

## Inputs, Outputs, Non-Goals & Handoff

- **Inputs:** Workload profile (read/write ratio, query shapes, cardinality, retention), proposed/existing storage engine, or RFC/ADR draft.
- **Outputs:** Evidence-based comparison table covering access patterns, write/read/space amplification, schema evolution trade-offs, and a recommendation (including *"stay on the existing database"*).
- **Non-Goals:** Fixing N+1 loops or missing single-table indexes (use `performance-profiling-opt`) or validating DDL lock safety (use `db-migration-safety`).
- **Handoff:** Record engine additions/migrations via `adr-writer` under `{{CTX_ADR_DIR}}`; review DDL safety via `db-migration-safety`.

## Execution Steps

1. **Profile the Workload (Gate Before Changing Engines):**
   - Separate **OLTP** (low-latency point reads/writes, transactions, e.g., `InventoryReservation`) from **OLAP** (wide scans, aggregations, historical analytics).
   - Capture observed read/write ratio, peak writes/sec, cardinality/skew, and retention. If unknown, mark `UNVERIFIED` and block premature engine migration.
2. **Compare Engine Mechanics & Amplification:**
   - **B-Tree (in-place pages):** predictable read latency, strong point-lookup/range behavior, higher random write I/O and page fragmentation.
   - **LSM-Tree (append + compaction):** high sequential write throughput, lower write latency spikes, but **compaction overhead**, read amplification across SSTables, and temporary disk-space spikes.
   - **Secondary indexes:** weigh faster reads against extra write amplification on every insert/update.
3. **Evaluate Schema Flexibility & Operational Cost:**
   - **Schema-on-write:** strict invariants and early error detection at write time (best for core transactional contracts like `OrderProcessing`).
   - **Schema-on-read:** flexible evolving payloads (best for ingestion/analytics staging), with explicit validation at consumption boundaries.
   - Prefer extending the **existing primary database** until measured workload limits justify adding a second engine (avoid operational sprawl).

## Required Output Format

- **Observed Workload:** read/write ratio, query pattern, retention (`UNVERIFIED` if not measured).
- **Engine Comparison:** `Current` vs. `Candidate` across OLTP/OLAP fit, B-Tree/LSM amplification, schema strategy, and ops complexity.
- **Recommendation:** Minimal-complexity choice + objective threshold to revisit.
