---
name: test-edge-cases
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the repository
    - key: CMD_TEST
      description: Command to execute unit and integration tests
  optional:
    - key: PROJECT_NAME
      default: "Infer service name from repository root or manifest"
    - key: CMD_LINT
      default: "Run repository formatter/linter if configured"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Infer invariants from domain entities, validators, and existing tests"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
---

# Test Edge Cases

Design and implement high-signal unit and integration tests targeting failure modes, boundary values, concurrency, and idempotency.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and active `federated-ai-workspace` bindings.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Stop and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved or inferred from the repository.
4. **Never** invent domain thresholds, regulatory rules, or broker topologies not present in `{{CTX_DOMAIN_RULES}}` or `{{CTX_CONTRACTS_DIR}}`.

## Execution Steps

1. **Identify High-Risk Paths:**
   - Inspect target handlers in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`) for state mutations, external I/O, parsing, and arithmetic/rounding.
2. **Cover Mandatory Edge-Case Categories:**
   - **Boundary & Input Validation:** Empty/null values, zero/negative/overflow amounts, rounding-to-zero, malformed JSON/headers.
   - **Idempotency & Duplicates:** Same key + same payload (replay without duplicate side effects); same key + different payload (conflict rejection).
   - **Failure & Retry Semantics:** Transient downstream timeouts (retryable, message not acked) vs. poison pills (isolated to DLQ without crashing workers).
   - **Concurrency & Ordering:** Partial batch failures and out-of-order event delivery (e.g., `InventoryReservation` or `NotificationDispatch`).
   - **UTC vs. Non-UTC & Determinism:** Midnight/timezone-boundary dates (UTC `Z` vs. local offset), explicit `InvariantCulture`, and deterministic isolation (clock abstraction, `tmpdir`, no fixed ports or shared mutable state).
   - **Serialization & Query Contracts:** Verify JSON casing, `enum` string/int mapping, and real SQL/ORM query boundaries rather than relying exclusively on in-memory mocks.
3. **Execute & Verify:**
   - Inspect target files for artificial coverage/quality suppressions (`[ExcludeFromCodeCoverage]`, `/* istanbul ignore */`, `/* c8 ignore */`, `# pragma: no cover`, `NOSONAR`) hiding business logic; remove them once real tests cover the paths (sparing only generated or trivial bootstrap code).
   - Detect and replace **useless / theater tests** (assertionless tests, `try/catch` swallowing errors, tautological assertions, testing-the-mock without exercising domain logic, or anemic DTO/getter padding) with real behavioral, invariant, and failure-mode tests.
   - **Slow-Suite Detection & Auto-Optimization (Especially `.NET 8/10`):** When adding or modifying tests (or when suites run >60s), detect and fix slow-test bottlenecks directly in touched test files (Boy-Scout rule, no unrelated rewrites):
     - Replace real `Task.Delay` / `Thread.Sleep` / `setTimeout` waits with `TimeProvider` / `FakeTimeProvider` (or stack clock fake).
     - Replace per-test `WebApplicationFactory`, DB host, or container bootstrapping with shared fixtures (`IClassFixture` / `ICollectionFixture` / `OneTimeSetUp`).
     - Flag or narrow `DisableParallelization = true` / oversized single test collections so independent tests run in parallel.
     - Tag true integration tests (e.g., `[Trait("Category", "Integration")]`) so unit-test loops stay fast.
   - Co-locate unit tests with the service source following repository conventions, targeting **>= 90% real test coverage** on business/application logic.
   - **Two-Stage Execution:** During iteration, run only the impacted test project / filter (e.g., `dotnet test <proj> --no-restore --filter "FullyQualifiedName~<Class>"` or `--no-build` when already built); run the full `{{CMD_TEST}}` suite once at the final gate (and `{{CMD_LINT}}` if configured) confirming all new and existing tests pass.
   - Load `references/anti-theater-and-edge-matrix.md` for theater-test detection/replacement, determinism rules, and edge-case matrices.

## Common Rationalizations

| Excuse | Rebuttal |
| :--- | :--- |
| "Coverage is already 90%+, edge cases can wait." | Line coverage hides missing boundary, duplicate, and failure-path assertions. |
| "Mocking the repository keeps the test simple." | Mocking away the query or state transition turns the test into theater that misses real contract bugs. |

## Red Flags
- Tests with no real behavioral assertion, or `try/catch` blocks that swallow failures.
- Shared mutable temp files or hardcoded ports/timers that flake under parallel test runners.

