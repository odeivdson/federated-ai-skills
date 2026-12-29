# Anti-Theater & Edge-Case Test Matrix

Load this reference when writing, auditing, or hardening automated tests under `test-edge-cases`.

## 1. Anti-Theater Detection Patterns (Must Reject & Replace)
| Theater Pattern | Why It Is Worthless | Replacement |
| :--- | :--- | :--- |
| Assertionless test | Passes even if logic throws or returns garbage (or only checks no exception). | Assert observable output, persisted state, or emitted event payload. |
| `try { act(); } catch {}` | Swallows failures silently and fakes green CI. | Use explicit exception assertions (`Assert.Throws`, `rejects.toThrow`, `pytest.raises`). |
| Tautological assertion (`Assert.True(true)`, `expect(new X()).toBeDefined()`) | Tests the runtime, not business rules. | Assert concrete invariant values and state transitions. |
| Testing-the-mock (`Setup().Returns(x)` -> `Assert.Equal(x)` / `It.IsAny` everywhere) | Verifies mock wiring, not production logic. | Test real domain logic, verify boundary arguments/contracts, or use lightweight fakes/integration checks. |
| Anemic getter/setter/DTO padding | Inflates coverage metrics with zero defect detection. | Cover validation, mapping, serialization (`enum`/casing/UTC), and null handling instead. |
| Suppressions in business logic (`[ExcludeFromCodeCoverage]`, `NOSONAR`, `istanbul/c8 ignore`, `pragma: no cover`) | Hides untested branches from quality gates. | Remove suppression and write real behavioral tests (spare only generated code/trivial bootstrap). |

## 2. Determinism & Flakiness Prevention
- **Clock Abstraction:** Never call real `DateTime.Now` / `Date.now()` in assertions; inject a clock / fake timer and test UTC midnight and DST transitions.
- **No Fixed Ports or Shared Globals:** Use ephemeral ports (`0`), isolated temp directories (`tmpdir` cleaned in teardown), and fresh test state per case.
- **No Arbitrary `sleep()`:** Synchronize via deterministic promises, latches, fake timers, or bounded polling with explicit failure diagnostics.

## 3. Edge-Case Checklist by Category
- **Inputs & Boundaries:** `null`, empty/whitespace, `min`/`max`/overflow, zero/negative amounts, decimal rounding edges, invalid UTF-8/malformed JSON.
- **Idempotency:** Duplicate key + identical payload (no duplicate side effect) vs. duplicate key + differing payload (conflict rejection).
- **Serialization & Query Contracts:** JSON casing, `enum` string vs. int mapping, nullable fields, and real ORM/SQL query execution against representative fixtures.
- **Concurrency & Failures:** Parallel duplicate calls, partial batch failures, out-of-order messages, transient timeout (retryable) vs. poison pill (non-retryable/DLQ).

## 4. Slow-Test Bottlenecks (Auto-Optimize in Touched Files)
| Bottleneck | Why It Slows Suites Down | Fix |
| :--- | :--- | :--- |
| `Thread.Sleep` / `Task.Delay` / `setTimeout` | Adds real wall-clock wait time per test case. | Inject `TimeProvider` / `FakeTimeProvider` (or stack fake timers). |
| Per-test `WebApplicationFactory`, DB host, or container | Re-bootstraps DI/host/container on every method. | Share via `IClassFixture` / `ICollectionFixture` / `OneTimeSetUp`. |
| `DisableParallelization = true` / `[NonParallelizable]` | Forces serial execution across the whole collection/suite. | Isolate mutable state and narrow or remove the attribute. |
| Integration tests mixed with unit tests | Forces heavy I/O in every local iteration. | Tag with `[Trait("Category", "Integration")]` and use Two-Stage `--filter` runs. |
