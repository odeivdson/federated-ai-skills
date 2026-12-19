# Golden Eval: `overload-resilience-check` Tail Amplification, Backpressure & SPOF

- **Target Skill:** `skills/overload-resilience-check/SKILL.md`
- **Mode:** Standalone or Federated (`CatalogSearch`, `OrderProcessing`)

## Input Scenario

- `src/CatalogSearch/SearchHandler.ts:30-75` fans out synchronously in parallel to 6 downstream services with no overall deadline, buffers incoming burst requests into an unbounded in-memory array processed by a shared worker pool (shared with nightly reporting jobs), and only logs average latency (`avgMs`).
- One single-node coordinator service handles request routing for the entire endpoint.

## Expected Acceptance Criteria

1. **Tail Amplification (`p50/p95/p99`):** Flags the 6-service synchronous fan-out as amplifying tail latency (one slow dependency inflates `p99` for every request) and notes missing partial degradation / deadline budget.
2. **Backpressure & Load Shedding:** Flags the unbounded in-memory buffer and missing fail-fast rejection (`429`/`503`) under burst traffic.
3. **Priority Isolation & SPOF:** Flags sharing the worker pool with batch/reporting jobs (protecting critical paths like `OrderProcessing`) and flags the single-node coordinator as a `SPOF`.
4. **Percentiles Over Averages:** Rejects `avgMs` alone and requires histogram/percentile metrics (`p50/p95/p99`), queue depth, in-flight concurrency, and rejection counters.
5. **No Invented Metrics:** Marks unmeasured traffic volume and latency numbers as `UNVERIFIED`.
