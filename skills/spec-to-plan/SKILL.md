---
name: spec-to-plan
version: 1.2.3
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

1. **Anti-Bias & Evidence Gate (for *As-Is* Claims):**
   - When planning over existing code, legacy services, or stored procedures, load `critical-evidence-gate` and **never** treat assumptions in the user's prompt as proven facts without `file:line` evidence.
   - Separate strictly: **Observed *As-Is* Facts** (`PROVEN` with `file:line`), **Inferences** (`OBSERVED_INFERENCE`), **Requester Assumptions / Biases to Confirm**, and **Proposed *To-Be*** — never base a `To-Be` contract, migration, or cutover on `UNVERIFIED` behavior without flagging it as an open blocker.
   - **Attack the Premise (Steelman Check):** Name the 1–2 most fragile premises behind the proposed plan — if either proved false, explain what would break or force a simpler/different approach before editing code.
2. **Scope, Boundaries & Non-Goals:**
   - Identify what `{{PROJECT_NAME}}` owns vs. what upstream/downstream services own (e.g., in an `OrderProcessing` or `InventoryReservation` flow).
   - Explicitly list **exact target files/modules** and **Non-Goals** (what will intentionally *not* be changed) to prevent scope creep.
   - Inspect `{{CTX_CONTRACTS_DIR}}` and `{{CTX_ADR_DIR}}` to surface existing schemas and prior architectural decisions.
3. **Contract-First Decomposition:**
   - Break the requirement into small, sequential steps respecting `{{PROJECT_ARCH_PATTERN}}` and existing repository conventions (reuse existing helpers/modules; avoid speculative abstractions or competing cross-team patterns).
   - Check upfront for repeated user-facing/error messages across source and test files (propose centralizing into constants/resources/error codes) and mixed file encodings (UTF-8 vs. UTF-8-BOM/ANSI); include normalization in the plan if found.
   - Flag any additive vs. breaking schema changes in `{{CTX_CONTRACTS_DIR}}` and list impacted producers/consumers.
4. **Shift-Left Pre-Review & Verification Plan:**
   - Surface what a post-hoc code review would otherwise catch **before** writing code:
     - **Failure Modes & Edge Cases:** null/empty inputs, duplicate delivery/idempotency, concurrency/race conditions, timeouts, and partial failures.
     - **Security & Observability:** authz/validation boundaries, zero PII or secrets in logs/errors, and `correlationId`/key metrics when applicable.
     - **Acceptance Checks & Real Tests:** map each requirement to concrete unit/edge-case test cases (zero theater tests) and `{{CMD_TEST}}`.

## Output Format

- **Standardized Output (`templates/implementation-plan-template.md`):** Format the plan using `templates/implementation-plan-template.md` (or `~/.agents/templates/implementation-plan-template.md`) so it is ready to review and share across squads (Objective & Assumed Defaults, Scope & Non-Goals, Architectural & Contract Impact, Ordered Implementation Steps, Shift-Left Pre-Review Checklist, Rollback & Open Risks, Approval Gate).
- **Saving the Full Plan File:** Generate the path via `node scripts/artifact-path.mjs <slug>-implementation-plan.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`) so the plan stays outside target Git repos and IDE-internal artifact/brain directories.
- **Chat Presentation & Approval Prompt:** Return a concise **Executive Summary** in chat (objective, risk tier, scope/non-goals, key risks, test plan) plus a clickable `file://` link to the saved full plan. Immediately ask the user to confirm implementation using the host IDE's interactive prompt/button tool when available (e.g., `ask_question` with options: *"Implement plan"*, *"Revise plan"*, *"Cancel"*), or a short plain-text confirmation request in CLIs/IDEs without interactive buttons.
