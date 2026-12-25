# Timeout, Retry & Circuit-Breaker Matrix

Load this reference when auditing or hardening outbound HTTP/gRPC/SDK calls under `api-client-resilience`.

## 1. Timeout Budget & Pool Rules
- **Always set explicit connect, read/response, and overall deadline timeouts** — never rely on infinite or multi-minute framework defaults.
- **Deadline Propagation:** Downstream timeout must be strictly shorter than the caller's remaining budget/SLA (`sum(retries + backoff) <= caller timeout`).
- **Pooled Clients:** Reuse pooled clients (`IHttpClientFactory`, shared `HttpClient`/`undici`/`http.Client` with keep-alive and max-connections caps) and always drain/dispose response bodies to avoid socket exhaustion (`TIME_WAIT` / FD leaks).

## 2. Retry Eligibility Matrix
| Operation / Failure | Auto-Retry Allowed? | Guidance |
| :--- | :--- | :--- |
| `GET`, `HEAD`, `PUT`, `DELETE` | Yes (bounded) | Retry on transient network errors, `408`, `429` (honor `Retry-After`), `502`/`503`/`504`. |
| `POST` / `PATCH` **with** `Idempotency-Key` | Yes (bounded) | Only after confirming downstream enforces idempotency (`UNVERIFIED` if unconfirmed). |
| `POST` / `PATCH` **without** idempotency key | **No** | Never auto-retry on read timeout — risk of duplicate side effects. |
| `400`, `401`, `403`, `404`, `409`, `422` | **No** | Map immediately to explicit domain/auth error. |

## 3. Backoff, Jitter, Circuit Breaker & Bulkhead
- **Exponential Backoff + Full Jitter:** Prevent synchronized retry storms across replicas; cap maximum retries (typically 2–3 for sync paths).
- **No Nested Retry Amplification:** Avoid multiplying retries across client + service mesh + gateway + queue consumer simultaneously.
- **Circuit Breaker & Bulkhead:** Open circuit on sustained failure ratio with half-open probe; isolate slow dependencies into bounded concurrency pools/semaphores so critical paths stay responsive.
- **Observability:** Emit structured logs/metrics for `timeout`, `retry_attempt`, `circuit_state`, and normalized status code with `correlationId` — zero tokens/PII.
