# Runtime Semantics, Concurrency & Safety Reference

Load this reference when auditing **execution paths**, **event handling**, **concurrency**, **multi-instance loops**, **timers**, **workers**, or **human tasks**. Covers gaps #3, #4, #6, #7, #8, #9, #15, #16, #17, #18, and #20.

## 1. Event Sub-Processes & Compensation (Saga)
- **Event Sub-Process:** Explicitly check `triggeredByEvent="true"` and `isInterrupting`. An interrupting error/timer/message event sub-process aborts the entire enclosing scope; a non-interrupting one runs concurrently and must not collide on process variables.
- **Compensation (`Boundary Compensation` + `Compensation Throw`):** Verify transaction scope boundaries, deterministic rollback order, idempotency of every compensation handler, and define what happens if **compensation itself fails** (manual reconciliation / incident / alert).

## 2. Poison Pills & Retry Classification (External Tasks / Job Workers)
- Distinguish **retryable technical errors** (HTTP `408`/`429`/`5xx`, transient network) from **fatal/non-retryable errors** (schema violation, invalid state, permanent `4xx`).
- Require explicit fatal handling (`handleBpmnError` for business errors; `retries = 0` / incident for unrecoverable technical errors) to prevent retry storms.

## 3. Multi-Instance Loops (`multiInstanceLoopCharacteristics`)
- Verify behavior on an **empty collection** (must skip or handle explicitly, never hang or throw silently).
- For parallel multi-instance (`isSequential="false"`), verify **local variable scoping** so sibling executions never overwrite shared process variables, and confirm an explicit `completionCondition` when partial completion is allowed.

## 4. Timers, Timezones & Catch-Up Storms
- Require explicit UTC (`Z`) or unambiguous ISO-8601 durations for `timeDate` / `timeCycle` / `timeDuration`.
- Flag local-timezone or DST-sensitive cron expressions and verify restart behavior (`catch-up` storm risk on missed intervals).

## 5. Multi-Tenancy (`tenantId`) Isolation
- In multi-tenant engines, verify `correlateMessage`, `startProcessInstance`, and `Call Activity` propagate the exact `tenantId` to prevent cross-tenant correlation or execution leaks.

## 6. Worker Backpressure & Lock Expiration
- Verify `maxJobsActive` / worker concurrency (C8) or `Job Executor` thread pool & `maxTasks` (C7).
- Compare worst-case handler duration against `lockDuration` / job `timeout`: an expiring lock before task completion triggers **duplicate execution**, so both timeout headroom and idempotency are required.

## 7. `Call Activity`, Variable Mapping & `Signal` vs. `Message`
- **`Call Activity` Binding:** Flag `latest` binding when the called process lacks backward-compatible variable contracts; prefer explicit `versionTag` or `deployment` binding when coordinating in-flight instances.
- **Variable Scoping:** Flag `camunda:in variables="all"` / implicit full-scope mappings in sub-processes and call activities — pass only explicitly required variables.
- **`Signal` Broadcast Risk:** Flag global `Signal` events used where a single-instance `Message` with a unique `correlationKey` is intended (`Signal` broadcasts to all matching instances/tenants as configured).

## 8. `User Task` Operational Governance
- Verify every `User Task` defines valid `candidateGroups` / dynamic assignment (no hardcoded individual user IDs) and has a **boundary timer/escalation path** to prevent orphaned queues.

## 9. Platform-Specific Transactions, DMN, FinOps & Script Safeguards
- **Camunda 7 Transactions & Concurrency:** verify `asyncBefore`/`asyncAfter` around external calls, `exclusive="true"` on parallel joins/multi-instance steps (`OptimisticLockingException` mitigation), and `failedJobRetryTimeCycle`.
- **DMN Audit:** flag overlapping/shadowed rules, missing fallback/default rule, `FIRST` masking conflicts where `UNIQUE` is safer, and `FEEL` null-safety / `BigDecimal` precision.
- **History, TTL & FinOps:** C7 requires `historyTimeToLive` and avoid `historyLevel=FULL` on loops/large payloads; C8 flags unbounded payload retention (`UNVERIFIED` if exporter config not observed).
- **Scripts / Expressions / API Returns:** before editing `scriptTask`, listeners, `ioMapping`, `FEEL`, or `JUEL`, inventory variables read/written/scope and classify `[PRESERVE]`, `[ENCAPSULATE]`, or `[MIGRATE WITH CONTRACT]`. Separate transport failures (`408`/`429`/`5xx`/timeout) from domain failures (`200 OK` business error / `4xx`). Flag raw PII/tokens, script injection risks, and missing timeouts/auth.
