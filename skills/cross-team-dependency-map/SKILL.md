---
name: cross-team-dependency-map
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target service, epic, or multi-team initiative
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_DOMAIN_RULES
      default: "Verify producer/consumer contracts and integration boundaries"
---

# Cross-Team Dependency & Delivery Alignment

Map upstream/downstream dependencies, shared contracts, blocking chains, and safe deploy ordering across squads so cross-team deliveries do not stall or break in production.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, `{{CTX_CONTRACTS_DIR}}`, and relevant Jira Epics/Stories (via `mcp-jira` if active) or repo integration clients.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` cannot be resolved.
4. **Evidence-Only Rule:** Only list service integrations, topics, or endpoints observed in code, `{{CTX_CONTRACTS_DIR}}`, or Jira tickets; mark external team owners/dates not present as `UNVERIFIED (confirm owner/ETA)`.

## Execution Steps

1. **Dependency & Contract Inventory:**
   - List every upstream/downstream dependency (HTTP, gRPC, queues/topics, shared DBs) with `Contract/Interface`, `Direction (Producer | Consumer)`, and `Breaking Risk`.
2. **Critical Path & Safe Deploy Order:**
   - Sequence the rollout order across teams (e.g., expand schema/contract -> deploy consumers -> deploy producer -> contract cleanup) to avoid breaking live traffic.
3. **Blocker & Handoff Matrix:**
   - Output a clear Cross-Team Matrix (`Dependency` | `Owning Team` | `Blocker / Risk` | `Required Contract / Gate` | `Target Sequence`) ready to share in squad syncs.
