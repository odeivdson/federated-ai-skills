---
name: concurrency-race-audit
version: 1.1.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Language, concurrency model, and data store/lock mechanism
    - key: CMD_TEST
      description: Command to execute unit and concurrency tests
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Enforce atomic state transitions and idempotent side effects"
---

# Concurrency & Race Condition Audit

Detect and remediate race conditions, lost updates, deadlocks, and unsafe shared mutable state across threads, workers, or distributed consumers.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect concurrent handlers, background workers, and persistence layers (`{{PROJECT_STACK}}`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** invent undocumented lock providers or transaction isolation levels not visible in the codebase/config.

## Execution Steps

1. **Identify Shared-State & Check-Then-Act Races:**
   - Flag non-atomic `read -> check -> write` sequences (e.g., balance/inventory updates without optimistic version checks, `SELECT ...` without conditional `UPDATE`/`findOneAndUpdate`).
   - Flag inconsistent lock ordering (deadlock risk) and non-thread-safe singletons/caches.
2. **Enforce Atomic & Idempotent Guards (`{{CTX_DOMAIN_RULES}}`):**
   - Recommend optimistic concurrency (`version`/`ETag`), atomic conditional writes, idempotency keys, or bounded distributed locks with safe TTLs.
3. **Verification:**
   - Add parallel/duplicate-execution tests and run `{{CMD_TEST}}`.
   - Load `references/race-and-locking-patterns.md` for TOCTOU, lost-update, deadlock ordering, fencing tokens, and atomic SQL/outbox fixes.
