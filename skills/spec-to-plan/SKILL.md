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
      description: Target service/module name
    - key: PROJECT_STACK
      description: Language, framework, runtime
    - key: CTX_INSTRUCTIONS_FILE
      description: Local rules file (AGENTS.md)
  optional:
    - key: PROJECT_ARCH_PATTERN
      default: "Infer architectural boundaries from existing folders and modules"
    - key: CTX_DOMAIN_RULES
      default: "Infer invariants from entities/tests"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: CMD_TEST
      default: "Run repo test suite"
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

## Tier P / M / G Routing (Zero Approval Fatigue)

Run `node scripts/spec-context.mjs --repo <dir> [--files a,b] [--business-rule] [--timeout-ms 1500] --json` (or `~/.agents/scripts/spec-context.mjs`) first to classify the task deterministically and collect real repo gaps/tech debt in a single bounded call:

- **Tier `P` (Fast Track):** single small file / doc / typo, no business rule change → execute directly, no Spec file or pause required.
- **Tier `M` (Mini-Spec):** 2–3 files or 1 hotspot file (`>= 400` lines), no contract/DB/auth/IaC change → present a **5-line Mini-Spec in chat** and confirm before editing.
- **Tier `G` (Full Spec):** `>= 4` files, new/changed business rule, or contract/DB/auth/BPMN/IaC/legacy path → save full plan via `templates/implementation-plan-template.md` and wait for explicit approval.

## Output Format

- **Standardized Output (`templates/implementation-plan-template.md`):** Format Tier `G` plans using `templates/implementation-plan-template.md` (or `~/.agents/templates/implementation-plan-template.md`), including **Identified Gaps & Technical Debt** (default every debt item to `[ ] Follow-up`; pre-check `[x] Fix Now` *only* when directly in the changed path or high bug/security risk). For backlog hygiene, only recommend creating a Jira/GitHub card for `Follow-up` items with `severity >= MEDIUM` grouped by module—never spam micro-cards.
- **Saving the Full Plan File:** Generate the path via `node scripts/artifact-path.mjs <slug>-implementation-plan.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`) so the plan stays outside target Git repos and IDE-internal artifact/brain directories.
- **Dev-Friendly Chat Approval Block (Zero AI Jargon):** Keep internal terms (e.g., `epistemic status`, `SINGLE_WORKSPACE_FALLBACK`) inside the saved `.md` file. In chat, return a plain-language summary:
  - **Context found:** 1–2 bullets from real repo evidence (`spec-context.mjs`)
  - **Planned changes:** target files + practical effect
  - **Gaps & tech debt discovered:** `[x] Fix now` vs `[ ] Follow-up (out of scope)`
  - **Business questions (max 1–2):** only unconfirmed assumptions the developer should double-check
  - **Full plan link:** clickable `file://` path (Tier `G`)
  - **Single approval prompt:** use `ask_question` when available (*"Approve & implement"*, *"Adjust scope/debt"*, *"Cancel"*), or a short plain-text confirmation request.

## Post-Approval Drift Check & Follow-up Bridge (Zero LLM Tokens)

- **Spec Drift Check:** Before concluding Tier `M`/`G` work, run `node scripts/spec-drift.mjs --spec <plan.md> --repo <dir> --json` (or `~/.agents/scripts/spec-drift.mjs` outside this repo) to compare approved `In Scope` files against `git diff --name-only`. Flag any extra files before finalizing.
- **Optional `[ ] Follow-up` Bridge (only `severity >= MEDIUM`, grouped by module; use `~/.agents/scripts/` outside this repo):**
  - Jira dry-run plan: `node scripts/spec-followup.mjs jira-plan --spec <plan.md> --parent <PROJ-123>`
  - Multi-provider dry-run preview: `node scripts/spec-followup.mjs issue-preview --spec <plan.md> --provider github|gitlab|ado`
  - GitHub Issue draft: `node scripts/spec-followup.mjs github-draft --spec <plan.md>`
  - Local project debt memory: `node scripts/spec-followup.mjs defer --spec <plan.md> --repo <dir>` (writes `<repo>/.ai/deferred-debt.md`; never copy into global catalogs)
- **Spec Accuracy Metric (optional):** Record outcome in `_runs.jsonl` via `node scripts/run-log.mjs record --pipeline spec-to-plan --verdict APPROVE --spec-outcome approved_first_try|adjusted|expanded` (or `~/.agents/scripts/run-log.mjs` outside this repo).

## Common Rationalizations

| Excuse | Rebuttal |
| :--- | :--- |
| "It's just one small change, no plan needed." | If it touches `>= 2` files or a business rule, Tier `M`/`G` applies — a 5-line Mini-Spec takes seconds and prevents rework. |
| "I'll update the spec after coding." | Update the approved spec first so `spec-drift.mjs` and reviewers measure against the real contract. |

## Red Flags
- Editing source files before receiving explicit approval on a Tier `M`/`G` spec.
- Pre-checking `[x] Fix Now` for unrelated tech debt outside the changed path.


