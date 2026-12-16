---
name: finops-cost-guardrail
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Language, cloud/container platform, and database/observability stack
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: POL_OBSERVABILITY
      default: "Avoid high-cardinality metric labels and verbose debug logs in prod"
---

# FinOps Cost Guardrail

Detect cloud, database, and observability cost anti-patterns in code, queries, and infrastructure manifests before they reach production.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect modified code, queries, and infra manifests (`{{PROJECT_STACK}}`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved.
4. **Never** invent cloud pricing figures or unverified traffic volumes; flag concrete structural cost drivers observed in code/config.

## Execution Steps

1. **Database & Storage Efficiency:**
   - Flag full-collection/table scans without indexes, missing TTLs on ephemeral/audit collections, and unbounded `SELECT *` / unpaginated queries.
2. **Compute & Network Waste:**
   - Flag chatty N+1 external API/DB calls, missing caching for hot read-mostly data, and oversized container CPU/memory requests without justification.
3. **Observability Cost (`{{POL_OBSERVABILITY}}`):**
   - Flag high-cardinality metric tags (e.g., `userId`, `orderId`, raw URLs in Prometheus/Dynatrace labels) and verbose per-item INFO/DEBUG logging in hot loops.
4. **Recommendation:**
   - Output prioritized findings (`Impact: HIGH | MEDIUM | LOW`, `Location`, `Cost Driver`, `Optimization`) and record significant architectural trade-offs in `{{CTX_ADR_DIR}}`.
