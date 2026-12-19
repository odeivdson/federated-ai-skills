# Design Patterns & Data-Intensive Trade-offs Guide

A concise reference connecting the repository's **design, storage, immutability, and overload resilience** skills so developers avoid starting features with wrong assumptions or premature complexity.

## 1. When to Use Which Skill (Zero Overlap)

| Situation | Use This Skill | Instead Of / Complements |
| :--- | :--- | :--- |
| Starting a feature/RFC and unsure which GoF pattern fits (or if YAGNI applies) | [`design-pattern-guide`](../skills/design-pattern-guide/SKILL.md) (Mode A — Pre-Code) | Feeds [`contract-driven-implementation`](../skills/contract-driven-implementation/SKILL.md) |
| Reviewing a PR/refactor for wrong assumptions, `Singleton` globals, pass-through wrappers, or deep inheritance | [`design-pattern-guide`](../skills/design-pattern-guide/SKILL.md) (Mode B — Post-Code) | Use [`god-class-decomposition`](../skills/god-class-decomposition/SKILL.md) when the class exceeds ~1k–2k lines |
| Deciding OLTP vs. OLAP, B-Tree vs. LSM-Tree, compaction/amplification, or schema-on-write/read | [`storage-engine-diff`](../skills/storage-engine-diff/SKILL.md) | Use [`performance-profiling-opt`](../skills/performance-profiling-opt/SKILL.md) for N+1 queries and missing indexes |
| Separating system of record vs. derived views, checking PII deletion/retention on immutable logs, or replay/reversibility | [`immutable-data-compliance`](../skills/immutable-data-compliance/SKILL.md) | Complements [`security-threat-model`](../skills/security-threat-model/SKILL.md) and [`contract-evolution-check`](../skills/contract-evolution-check/SKILL.md) |
| Auditing `p50/p95/p99` tail amplification, fan-out, backpressure, load shedding, or SPOFs | [`overload-resilience-check`](../skills/overload-resilience-check/SKILL.md) | Use [`api-client-resilience`](../skills/api-client-resilience/SKILL.md) for basic timeouts/retries/circuit breakers |

## 2. Recommended End-to-End Workflows

These routes are wired directly into [`engineering-orchestrator`](../agents/engineering-orchestrator.md):

```mermaid
flowchart LR
  Req["Feature / RFC"] --> Plan["spec-to-plan"]
  Plan --> DPG["design-pattern-guide<br/>(Pre-Code Gate)"]
  DPG --> Schema["contract-evolution-check"]
  Schema --> Impl["contract-driven-implementation"]
  Impl --> Tests["test-edge-cases"]
  Tests --> Review["pr-reviewer"]
```

- **FDE Discovery → RFC (`fde-discovery-to-rfc`):** `legacy-impact-map` → `storage-engine-diff` / `design-pattern-guide` (as needed) → `rfc-design-doc-writer`
- **PR Trade-off Audit (`pr-tradeoff-audit`):** `critical-evidence-gate` + `pr-reviewer` + `design-pattern-guide` (when new abstractions are introduced)
- **Postmortem → Guardrail (`postmortem-to-guardrail`):** `postmortem-blameless-writer` → `overload-resilience-check` / `immutable-data-compliance` (as needed) → `context-curator`

## 3. Core Pragmatism Rules

1. **Evidence before abstraction:** Default to plain functions and direct calls when there are fewer than 3 concrete variants today. Record an explicit **evolution trigger** before introducing `Strategy`, `Factory`, or `Observer` (see [`gof-decision-matrix.md`](../skills/design-pattern-guide/references/gof-decision-matrix.md)).
2. **Evidence before new engines:** Stay on the existing database until measured workload metrics (`read/write` ratio, query shapes, cardinality, retention) justify operating a second engine.
3. **Preserve local vs. distributed boundaries:** Never insert network queues/brokers into deterministic low-latency local paths solely for pattern consistency.
4. **Minimize PII in immutable stores:** Prefer opaque IDs and erasable lookup stores over embedding raw PII in append-only logs, streams, or DLQs.
5. **Measure percentiles, never averages:** Track `p50/p95/p99`, queue depth, in-flight concurrency, and load-shedding counters on distributed and high-fan-out paths.

## 4. Related References

- [`docs/adr/0001-unify-tooling-on-nodejs-esm.md`](adr/0001-unify-tooling-on-nodejs-esm.md) — Why all repository validation and automation scripts stay on zero-dependency Node.js ESM.
- [`schemas/context-contract.schema.json`](../schemas/context-contract.schema.json) — Official frontmatter contract and placeholder taxonomy (`PROJECT_*`, `CMD_*`, `CTX_*`, `POL_*`).
- [`CONTRIBUTING.md`](../CONTRIBUTING.md) — Atomic PR rules and local validation commands.
