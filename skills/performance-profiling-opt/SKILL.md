---
name: performance-profiling-opt
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, runtime, and database/cache engines
    - key: CMD_TEST
      description: Command to run automated tests/benchmarks
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Preserve functional correctness and consistency guarantees"
---

# Performance Profiling & Optimization

Identify and fix concrete latency, throughput, and query bottlenecks (N+1 queries, missing indexes, hot-path allocations, pool exhaustion) without breaking `{{CTX_DOMAIN_RULES}}`.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and the target hot-path code/queries (`{{PROJECT_STACK}}`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** claim benchmark improvements or production latency numbers without measured execution output.

## Execution Steps

1. **Locate Bottlenecks (Evidence-Based):**
   - Check loops issuing sequential DB/HTTP calls (N+1 pattern).
   - Check query predicates/sorts against existing indexes (or `mcp-data-readonly` explain/schema sampling if active).
   - Check synchronous blocking on async threads, unbounded in-memory buffering, and connection pool starvation.
2. **Targeted Optimization:**
   - Propose the simplest structural fix (batching, projection, index, streaming, bounded concurrency) with `file:line` citations.
3. **Correctness & Regression Verification:**
   - Run `{{CMD_TEST}}` to confirm zero behavioral regressions and report observed results.
   - Load `references/nplusone-cache-gc-playbook.md` for N+1 batching, index verification, cache stampede, and measurement rules.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
