---
name: api-client-resilience
version: 1.1.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, HTTP/gRPC client library, and runtime
    - key: CMD_TEST
      description: Command to execute automated tests
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: POL_OBSERVABILITY
      default: "Log downstream timeouts/retries with correlationId and zero PII"
---

# API Client Resilience

Harden outbound HTTP/gRPC/SDK integrations against cascading failures, hung sockets, duplicate side effects, and retry storms.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and outbound client configurations in `{{PROJECT_STACK}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** invent undocumented downstream SLAs, endpoints, or retry limits outside inspected code and `{{CTX_CONTRACTS_DIR}}`.

## Execution Steps

1. **Timeout & Pool Hygiene:**
   - Verify explicit connect, read, and overall request timeouts (never infinite/default-unbounded).
   - Check connection pool limits and proper response body/stream disposal.
2. **Retry & Circuit Breaker Safety:**
   - Allow automatic retries **only** on idempotent operations (`GET`, `PUT`, `DELETE`, or `POST` with an explicit idempotency key).
   - Require bounded retry counts, exponential backoff with jitter, and circuit-breaker/bulkhead isolation for critical dependencies.
3. **Error Mapping & Observability (`{{POL_OBSERVABILITY}}`):**
   - Map downstream `4xx`/`5xx`/timeout errors into explicit domain errors without swallowing context or leaking raw secrets/PII.
4. **Verification:**
   - Add or verify timeout, 5xx-retry, and non-retryable-4xx tests, then run `{{CMD_TEST}}`.
   - Load `references/timeout-retry-circuit-matrix.md` for timeout budgets, idempotent retry eligibility, jitter/backoff, and circuit-breaker rules.
