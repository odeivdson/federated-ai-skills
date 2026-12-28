---
name: kafka-broker-lag-triage
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Language, messaging client library, and broker type
    - key: CMD_TEST
      description: Command to run consumer/integration tests
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: POL_OBSERVABILITY
      default: "Check consumer lag, rebalance, and processing latency metrics"
---

# Kafka & Broker Lag Triage

Diagnose growing consumer lag, rebalance storms, partition skew, and downstream backpressure in event-driven consumers.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, consumer configurations, and `{{CTX_CONTRACTS_DIR}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** invent undocumented topic names, partition counts, or broker configs outside inspected code and observed telemetry.

## Execution Steps

1. **Classify Lag Pattern (Telemetry + Config):**
   - Check `{{POL_OBSERVABILITY}}` metrics (via `mcp-observability` if active) to distinguish:
     - **Rebalance Storm:** Frequent group rebalances (`max.poll.interval.ms` exceeded, `session.timeout.ms` / `heartbeat.interval.ms` misconfigured).
     - **Slow Per-Message Processing:** Synchronous blocking I/O, N+1 DB calls, or unbounded retries inside the poll loop.
     - **Partition Skew / Hot Key:** One partition lagging while others are idle.
2. **Inspect Consumer Code & Concurrency:**
   - Check batch size (`max.poll.records`), commit strategy (auto vs manual/batch), and thread/async pool saturation.
3. **Safe Remediation & Verification:**
   - Propose targeted config/code fixes (e.g., bounded processing timeout, async/batch DB writes, partition key adjustment) and verify with `{{CMD_TEST}}`.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
