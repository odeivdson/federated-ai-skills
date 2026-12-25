# Race Conditions, Locking & Atomic State Patterns

Load this reference when auditing concurrent handlers, workers, or persistence layers under `concurrency-race-audit`.

## 1. Core Race Patterns & Concrete Fixes
| Pattern | Symptom / Failure Mode | Preferred Fix |
| :--- | :--- | :--- |
| **TOCTOU (Check-Then-Act)** | `if (balance >= amount) update(...)` allows double-spend under parallel calls. | Single atomic conditional write (`UPDATE ... SET balance = balance - :amt WHERE id = :id AND balance >= :amt`) or optimistic version check. |
| **Lost Update** | Two readers load `v1`, modify distinct fields, second write overwrites first. | Optimistic concurrency (`version` / `ETag` / `rowversion`) with bounded retry on conflict, or partial atomic field update. |
| **Non-Idempotent Side Effect** | Retry after timeout charges/sends/inserts twice. | Unique constraint on idempotency key + transactional outbox pattern. |
| **Deadlock (Lock Ordering)** | Worker A locks `X -> Y`; Worker B locks `Y -> X`. | Enforce canonical lock acquisition order (e.g., sorted entity IDs) and short transactions (no network I/O while holding locks). |
| **Distributed Lock Expiry** | Lock TTL expires during GC pause/slow I/O; two workers mutate concurrently. | Use monotonic **fencing tokens** checked at the storage layer plus idempotent handlers (never rely on lock TTL alone for correctness). |
| **Mutable Shared State** | Non-thread-safe dictionary/list/date formatter/client state in singleton. | Use immutable data, scoped instances, or thread-safe primitives (`ConcurrentDictionary`, `Mutex`, atomic ops). |

## 2. Concurrency Verification Checklist
- Confirm transaction isolation level actually configured (never assume `SERIALIZABLE` if default is `READ COMMITTED`).
- Check every retry loop for bounded attempts and non-zero failure surfacing.
- Verify at least one deterministic **parallel or duplicate-execution test** exercises the guarded path (marking `UNVERIFIED` if not yet covered).
