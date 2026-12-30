---
name: contract-evolution-check
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: CTX_CONTRACTS_DIR
      description: Directory holding API/event contracts (OpenAPI, AsyncAPI, JSON Schema, Protobuf)
    - key: CMD_TEST
      description: Command to run contract/unit tests
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: PROJECT_NAME
      default: "Infer service name from repository root or manifest"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: POL_PR_CHECKLIST
      default: "Require additive-only changes within a major version or explicit v2 migration"
---

# Contract Evolution Check

Evaluate proposed changes to APIs or event schemas in `{{CTX_CONTRACTS_DIR}}` to catch breaking changes before merge and enforce safe producer/consumer evolution.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect `{{CTX_CONTRACTS_DIR}}` in `{{PROJECT_NAME}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Halt and ask the user **only** if `{{CTX_CONTRACTS_DIR}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** assume undocumented downstream consumers or external integrations not declared in `{{CTX_INSTRUCTIONS_FILE}}` or `{{CTX_CONTRACTS_DIR}}`.

## Breaking-Change Checklist

Inspect diffs in `{{CTX_CONTRACTS_DIR}}` (e.g., `OrderProcessing` or `InventoryReservation` contracts) for:
- **Removed or renamed fields/endpoints** (`BREAKING`).
- **New required fields** added to existing major versions without defaults (`BREAKING`).
- **Narrowed types/enums** or stricter validation regexes (`BREAKING`).
- **Partition key changes** or topic/queue renames (`BREAKING`).

## Execution Steps

1. Run `node ~/.agents/scripts/diff-contracts.mjs` (preferring repo `scripts/diff-contracts.mjs` with `--before <old> --after <new>` or `--file <path> --base <git-ref> --summary`) to deterministically classify OpenAPI/Swagger and JSON Schema changes as **Additive (Safe)** or **Breaking** before reading full specs into context.
2. For any breaking change:
   - Require a new major version (`v2`), dual-publishing/expand-contract plan, and an ADR in `{{CTX_ADR_DIR}}`.
   - Flag all impacted producers and consumers per `{{POL_PR_CHECKLIST}}`.
3. Run `{{CMD_TEST}}` to confirm schema and serialization tests pass.
4. Load `references/schema-evolution-matrix.md` for OpenAPI, AsyncAPI, Avro, and Protobuf compatibility rules.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
