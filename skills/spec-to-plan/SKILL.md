---
name: spec-to-plan
version: 1.1.0
status: stable
layer: public-core
compatible_with:
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Logical name of the target service or module
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the repository
    - key: CTX_INSTRUCTIONS_FILE
      description: Root local rules file (e.g., AGENTS.md)
  optional:
    - key: PROJECT_ARCH_PATTERN
      default: "Infer architectural boundaries from existing folders and modules"
    - key: CTX_DOMAIN_RULES
      default: "Infer domain invariants from existing entities, interfaces, and tests"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: CMD_TEST
      default: "Run the repository's existing test suite"
---

# Spec to Plan

Transform a feature specification, RFC, or contract change into an incremental, verifiable engineering plan before writing implementation code.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and any active `federated-ai-workspace` context bindings (`.ai/workspace.context.yaml`).
2. For any absent `optional` placeholder, apply its `default` value and explicitly list the assumed defaults at the top of your response.
3. Halt and ask the user **only** if a `required` placeholder (`{{PROJECT_NAME}}`, `{{PROJECT_STACK}}`, `{{CTX_INSTRUCTIONS_FILE}}`) cannot be resolved or safely inferred from the repository.
4. **Never** invent regulatory rules, queues, topics, or external integrations not declared in `{{CTX_DOMAIN_RULES}}` or `{{CTX_CONTRACTS_DIR}}`.

## Execution Steps

1. **Scope & Boundaries:**
   - Identify what `{{PROJECT_NAME}}` owns vs. what upstream/downstream services own (e.g., in an `OrderProcessing` or `InventoryReservation` flow).
   - Inspect `{{CTX_CONTRACTS_DIR}}` and `{{CTX_ADR_DIR}}` to surface existing schemas and prior architectural decisions.
2. **Contract-First Decomposition:**
   - Break the requirement into small, sequential steps respecting `{{PROJECT_ARCH_PATTERN}}` and existing repository conventions (reuse existing helpers/modules; avoid speculative abstractions or competing cross-team patterns).
   - Check upfront for repeated user-facing/error messages across source and test files (propose centralizing into constants/resources/error codes) and mixed file encodings (UTF-8 vs. UTF-8-BOM/ANSI); include normalization in the plan if found.
   - Flag any additive vs. breaking schema changes in `{{CTX_CONTRACTS_DIR}}` and list impacted producers/consumers.
3. **Verification Plan:**
   - Define concrete acceptance checks per step (unit tests, edge-case tests, and `{{CMD_TEST}}`).
   - Call out failure modes (timeouts, duplicate deliveries, partial failures) before implementation starts.

## Output Format

- **Assumed Defaults:** Bullet list of any `optional` defaults applied.
- **Architectural Impact:** Affected modules, contracts (`{{CTX_CONTRACTS_DIR}}`), and cross-service risks.
- **Ordered Implementation Steps:** Numbered steps with target files and verification criteria (`{{CMD_TEST}}`).
