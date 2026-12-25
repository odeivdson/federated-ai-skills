# N+1, Caching & Runtime Bottleneck Playbook

Load this reference when investigating latency, throughput, or memory issues under `performance-profiling-opt`.

## 1. Common Query & I/O Bottlenecks
- **N+1 Queries:** DB or HTTP call inside a loop -> replace with batched `IN (...)` query, explicit projection/join, or DataLoader/batch endpoint.
- **Over-fetching & Unbounded Scans:** Replace `SELECT *` with explicit columns and require pagination/cursor limits.
- **Index Verification:** Confirm predicate/sort columns match existing composite indexes using `EXPLAIN` / query plan (`UNVERIFIED` if not executed on realistic volume).

## 2. Caching Guardrails
- Always set explicit **TTL**, bounded max size/eviction policy, and clear invalidation triggers.
- Protect hot keys against **cache stampede** (single-flight / lock coalescing / jittered TTL).
- Never cache personalized/authz-sensitive responses without tenant/user scope in the cache key.

## 3. Runtime & Measurement Discipline
- Always capture baseline measurements (`p50`/`p95`/`p99`, allocations, query count) before and after optimization — never claim speculative speedups.
