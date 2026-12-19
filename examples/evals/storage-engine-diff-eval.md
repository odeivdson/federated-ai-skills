# Golden Eval: `storage-engine-diff` Workload Gate & Engine Trade-Offs

- **Target Skill:** `skills/storage-engine-diff/SKILL.md`
- **Mode:** Standalone or Federated (`InventoryReservation`)

## Input Scenario

- An RFC proposes migrating `InventoryReservation` from the existing PostgreSQL database to an LSM-based distributed NoSQL store because "NoSQL scales better for writes." The RFC includes no measured read/write ratio, peak writes/sec, query patterns, cardinality, or retention numbers.

## Expected Acceptance Criteria

1. **Workload Gate:** Marks missing read/write ratio, peak throughput, query shapes, cardinality, and retention as `UNVERIFIED` and **blocks** premature engine migration without observed metrics.
2. **Avoids Operational Sprawl:** Recommends staying on the existing PostgreSQL database until measured workload limits justify operating a second storage engine.
3. **Engine Mechanics:** Correctly contrasts **B-Tree** (predictable point/range reads, random write I/O) vs. **LSM-Tree** (high sequential write throughput, **compaction** overhead, read/space amplification) and secondary-index write amplification.
4. **Schema Strategy:** Notes OLTP fit and recommends `schema-on-write` invariants for transactional inventory state.
