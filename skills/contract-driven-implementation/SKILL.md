---
name: contract-driven-implementation
version: 1.2.1
status: stable
layer: public-core
compatible_with:
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the repository
    - key: CMD_BUILD
      description: Command to compile or type-check the project
    - key: CMD_TEST
      description: Command to run automated tests
    - key: CTX_CONTRACTS_DIR
      description: Directory holding API/event contracts (OpenAPI, AsyncAPI, JSON Schema)
  optional:
    - key: PROJECT_ARCH_PATTERN
      default: "Follow existing layering and dependency direction in the repository"
    - key: CMD_LINT
      default: "Skip if no linter is configured; otherwise run repository formatter/linter"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Infer invariants from existing domain models and tests"
    - key: POL_OBSERVABILITY
      default: "Emit structured logs with correlationId and avoid logging PII or secrets"
---

# Contract-Driven Implementation

Implement features or bug fixes strictly guided by input/output contracts, architectural boundaries, and automated verification.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and active `federated-ai-workspace` context bindings (`.ai/workspace.context.yaml`).
2. Apply `default` values for any missing `optional` placeholders and list them explicitly at the start of your response.
3. Stop and ask the user **only** if a `required` placeholder (`{{PROJECT_STACK}}`, `{{CMD_BUILD}}`, `{{CMD_TEST}}`, `{{CTX_CONTRACTS_DIR}}`) cannot be resolved or inferred safely.
4. **Never** assume undocumented queues, topics, regulatory rules, or external APIs outside `{{CTX_DOMAIN_RULES}}` and `{{CTX_CONTRACTS_DIR}}`.

## Execution Steps

1. **Anchor on the Contract:**
   - Inspect the target contract in `{{CTX_CONTRACTS_DIR}}` (e.g., `OrderProcessing` event schema or `CatalogSearch` API spec) before editing code.
   - Verify request/event validation, required fields, and backward compatibility.
2. **Implement Within Boundaries (Real-World Engineering, Not Academic):**
   - **Follow Repo Conventions First:** Inspect neighboring modules before coding; reuse existing helpers, error types, and patterns instead of introducing a competing cross-team style.
   - **Clarity Over Cleverness:** Write small, focused functions with **early returns** and shallow nesting; use explicit data mappings/tables instead of repetitive `if/else` branches.
   - **Pragmatic Abstractions (No Over-Engineering):** Avoid speculative interfaces, factories, or wrapper layers with a single implementation unless required by `{{PROJECT_ARCH_PATTERN}}` or a concrete test seam.
   - **No Duplication & Explicit Side Effects:** Consolidate duplicated logic locally and keep DB/network/state mutations explicit—never hide I/O inside constructors or getters.
   - **Centralized Messages & Consistent Encoding:** Centralize repeated user-facing/error messages (shared constants, resource/i18n catalogs, or error codes) instead of duplicating raw string literals across handlers and tests, and keep all edited files in consistent UTF-8 without BOM.
   - **Stop the Bleeding on Bloated Files (>~500–1,000 lines):** When modifying a God Class or a file mixing domain logic with I/O/infra (`{{PROJECT_ARCH_PATTERN}}`), extract the touched seam into a cohesive unit rather than appending more inline branches, and flag it for `god-class-decomposition` (respecting YAGNI—no big-bang rewrites).
   - Enforce domain invariants from `{{CTX_DOMAIN_RULES}}` using explicit, named error types/exceptions.
   - Apply `{{POL_OBSERVABILITY}}` at service boundaries (structured logs, correlation propagation).
   - Keep state mutations atomic and idempotent (e.g., transactional outbox or conditional updates).
   - **Resource Hygiene & Fail-Fast Config:** Reuse pooled HTTP clients (`IHttpClientFactory`/shared client), always dispose streams/connections/readers (`using`/`await using`/`finally`), validate required configuration fail-fast on startup (keeping `.env.example`/appsettings/Helm `values` in sync), and test serialization/query boundaries rather than mocking everything away.
   - **UTC Dates, Invariant Culture & Zero New Suppressions (Scoped to Diff):** Use UTC (`UtcNow`/`DateTimeOffset`/ISO `Z`) and `InvariantCulture` in new/modified code, and never introduce new `[ExcludeFromCodeCoverage]`, `NOSONAR`, or assertionless theater tests in your diff (leaving broader legacy cleanup to `test-edge-cases`).
3. **Verify Real Execution (Two-Stage) & Update Documentation:**
   - **Fast Iteration, Single Full Gate:** While iterating, run only the affected test project or filter (`--no-restore` / `--no-build` in `.NET` when already restored/built, omitting local coverage collectors until the final gate). Run full `{{CMD_BUILD}}`, `{{CMD_TEST}}`, and `{{CMD_LINT}}` **once** before finishing — reusing a passing full-suite result if no code/test files changed afterward.
   - **Touched-Test Performance Hygiene:** In tests you create or modify, avoid real sleeps (`Task.Delay`/`Thread.Sleep` → `TimeProvider`/fake clock) and per-test host/container recreation (use shared fixtures); flag `DisableParallelization` or slow (>60s) suites so `test-edge-cases` can optimize them.
   - **Real-Path Smoke Check (Use It Like a Real Caller):** When runnable locally, exercise the changed endpoint, CLI, or handler once end-to-end with one valid input and one invalid input before finishing; if external runtime dependencies prevent running it locally, explicitly mark it `UNVERIFIED (deferred: environment evidence)`.
   - If the change introduces new capabilities, commands, config, or behaviors worth documenting, update `README.md` in the same change.
   - Report only observed command outputs and file paths; never claim unexecuted checks passed.
   - Load `references/pragmatic-implementation-checklist.md` for error boundaries, UTC/culture/precision/encoding portability, resource hygiene, and anti-over-engineering checks.
