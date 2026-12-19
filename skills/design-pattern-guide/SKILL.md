---
name: design-pattern-guide
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime conventions
  optional:
    - key: CMD_TEST
      default: "Run the repository's existing automated test suite"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
---

# Design Pattern Guide

Guide pragmatic design pattern decisions **before coding** (feature design/RFC) and **after coding** (PR review/refactoring) so teams avoid both rigid coupling and premature abstraction.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and adjacent code conventions in `{{PROJECT_STACK}}`.
2. Load `references/gof-decision-matrix.md` only when comparing candidate patterns or auditing suspicious abstractions.
3. Apply `default` values for missing `optional` placeholders and state assumed defaults at the top of your response.
4. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved.
5. **Never** prescribe a pattern without naming the **observed variation axis** or coupling problem it solves today.

## Inputs, Outputs, Non-Goals & Handoff

- **Inputs:** Feature requirement/RFC **or** existing code/diff in `{{PROJECT_STACK}}`.
- **Outputs:** Concise decision table (recommended pattern **or YAGNI**, rejected assumption, and evolution trigger) plus `file:line` citations when inspecting code.
- **Non-Goals:** Full God-Class decomposition (handoff to `god-class-decomposition`) or big-bang rewrites unrelated to the change.
- **Handoff:** Feed pre-code decisions into `contract-driven-implementation` (or `adr-writer` under `{{CTX_ADR_DIR}}` when cross-cutting); verify refactors with `{{CMD_TEST}}`.

## Execution Steps

### Mode A — Pre-Code (Feature / RFC Decision Gate)

1. **Challenge the Assumption (Evidence First):**
   - Ask what **changes independently today** (not "might change someday"): providers, algorithms, object construction, external contracts, or lifecycles.
   - Count concrete variants currently required (e.g., 1, 2, or 3+ implementations).
2. **Pick the Minimum Viable Design:**
   - Default to a **plain function, module, or direct call** when there are fewer than 3 concrete variants or no real external boundary.
   - Consult `references/gof-decision-matrix.md` to match a real variation axis to the simplest GoF pattern (Creational / Structural / Behavioral).
3. **Record the Evolution Trigger:**
   - State the explicit condition that justifies introducing the pattern later (e.g., *"Keep `switch` until a 3rd shipping carrier is added to `OrderProcessing`"*).

### Mode B — Post-Code (PR Review / Refactoring Guard)

1. **Detect Wrong Assumptions & Over-Engineering:**
   - **Singleton as global state:** Hidden mutable state/cache breaking parallel tests → inject scoped dependency.
   - **Single-use interface / pass-through Adapter/Facade/Repository:** Indirection with zero boundary or test value → inline or simplify.
   - **Deep inheritance hierarchy:** Subclasses overriding/disabling parent behavior → prefer **composition** and narrow interfaces (ISP/DIP).
   - **Implicit Observer/event soup:** In-process events replacing a trivial direct call → prefer explicit orchestration unless decoupling multiple independent subscribers.
   - **Growing conditional chain:** `if/else` or `switch` duplicated across callers for 3+ evolving variants → extract `Strategy` / `State` / `Command`.
2. **Apply Boy-Scout Refactoring Only:**
   - Refactor only the touched seam; if the class exceeds ~1,000 lines, hand off to `god-class-decomposition`.
   - Confirm zero behavioral regressions by running `{{CMD_TEST}}`.

## Required Output Format

| Question | Decision |
| :--- | :--- |
| **Observed Problem / Variation Axis** | Concrete symptom today (or `file:line`) |
| **Recommendation** | Plain code (YAGNI) **or** specific pattern |
| **Rejected Assumption / Anti-Pattern** | Why the heavier/wrong pattern was skipped |
| **Evolution Trigger** | Measurable condition to revisit this decision |
| **Verification** | Observed test result (`{{CMD_TEST}}`) or `N/A (design only)` |
