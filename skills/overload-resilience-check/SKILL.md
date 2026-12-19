---
name: overload-resilience-check
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, runtime, transport, and topology (sync vs. async)
  optional:
    - key: CMD_TEST
      default: "Run the repository's existing automated test suite"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: POL_OBSERVABILITY
      default: "Expose latency percentiles (p50/p95/p99), saturation, and rejection counters without PII"
---

# Overload & Tail-Latency Resilience Check

Audit distributed and high-fan-out paths for **percentile degradation (`p50/p95/p99`), tail amplification, backpressure gaps, load shedding, and single points of failure (SPOF)** — strictly respecting the boundary between distributed/async paths and low-latency local execution.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and service entry points/topology in `{{PROJECT_STACK}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved.
4. **Never** invent traffic volume, `p95`/`p99` targets, or fan-out multipliers; mark unmeasured metrics as `UNVERIFIED`.

## Inputs, Outputs, Non-Goals & Handoff

- **Inputs:** Service architecture/RFC, hot-path handler/worker code, queue/pool configs, or observed latency telemetry.
- **Outputs:** Ranked overload/SPOF risk table with `file:line` citations, epistemic status (`PROVEN` / `OBSERVED_INFERENCE` / `UNVERIFIED`), and minimal protective controls.
- **Non-Goals:** Basic outbound HTTP/gRPC timeout, retry count, and circuit-breaker config (use `api-client-resilience`) or Kafka consumer rebalance debugging (use `kafka-broker-lag-triage`).
- **Handoff:** Wire missing metrics via `observability-instrumentation` (`{{POL_OBSERVABILITY}}`); add stress/boundary tests via `test-edge-cases` and run `{{CMD_TEST}}`.

## Execution Steps

1. **Separate Local Hot Paths from Distributed Paths:**
   - Do **not** introduce network queues/brokers into deterministic low-latency local paths unless async decoupling is strictly required by durability or burst absorption.
   - Map synchronous **fan-out** steps (e.g., `CatalogSearch` calling N downstream services in parallel or sequentially).
2. **Audit Tail Amplification & Percentiles (`p50/p95/p99`):**
   - Identify **head-of-line blocking**, unbounded concurrency, and sequential/parallel fan-out where one slow dependency inflates `p99` for the entire request.
   - Check whether **hedged requests**, partial degradation, or fallback caches are safer than unbounded waiting.
3. **Check Backpressure, Load Shedding & SPOF:**
   - Verify bounded queues/channels/worker pools with explicit rejection policies (fail fast `429`/`503` + retry hints rather than OOMing under burst).
   - Check **priority isolation** (critical path like `OrderProcessing` protected from noisy batch/reporting traffic).
   - Flag **SPOFs**: single-node coordinators, shared global pools, unsharded hot keys, or hard startup dependencies on non-critical services.
4. **Observability Check (`{{POL_OBSERVABILITY}}`):**
   - Verify latency is tracked via **percentiles/histograms** (never averages alone), alongside queue depth, in-flight concurrency, and shed/rejected request counts.

## Required Output Format

| Finding | Category (`Tail Amp` / `Backpressure` / `Load Shedding` / `SPOF`) | Metric / Impact (`UNVERIFIED` if unmeasured) | Evidence (`file:line`) | Minimal Mitigation |
| :--- | :--- | :--- | :--- | :--- |
