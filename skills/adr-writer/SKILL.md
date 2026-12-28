---
name: adr-writer
version: 1.0.2
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Logical name of the service or platform
    - key: CTX_ADR_DIR
      description: Directory where ADRs are stored (e.g., docs/adr/)
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Ground architectural constraints in existing repository docs and code"
---

# ADR Writer

Author concise, reviewer-ready Architecture Decision Records (ADRs) in `{{CTX_ADR_DIR}}` with explicit trade-offs and FinOps impact.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect existing files in `{{CTX_ADR_DIR}}` to match numbering and conventions.
2. Apply `default` values for missing `optional` placeholders and state them at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{CTX_ADR_DIR}}` cannot be resolved.
4. **Never** fabricate cloud pricing, SLAs, or domain constraints outside `{{CTX_DOMAIN_RULES}}` and verified documentation.

## Execution Steps

1. **Check Existing Decisions:**
   - Scan `{{CTX_ADR_DIR}}` for overlapping or superseded ADRs in `{{PROJECT_NAME}}`.
2. **Write Complete ADR Structure (`templates/adr-template.md`):**
   - Format using `templates/adr-template.md` (or `~/.agents/templates/adr-template.md`), covering `## Context`, `## Decision`, `## Alternatives Considered`, `## FinOps & Operational Impact`, and `## Consequences`.
   - For cloud or messaging decisions (e.g., `OrderProcessing` or `InventoryReservation` queues), include a concise **FinOps / Cost Trade-off** note or table.
   - Add a small Mermaid diagram when visualizing multi-component flows.
3. **Update Index:**
   - Add the new ADR entry to `{{CTX_ADR_DIR}}/README.md` if an index exists.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
