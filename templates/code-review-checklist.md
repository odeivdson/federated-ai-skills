# Code Review Checklist

- **PR / Branch:** `<branch-name>`
- **Jira Story:** `<PROJ-123>`

## 1. Story & Scope Alignment
- [ ] Every acceptance criterion in `<PROJ-123>` is implemented.
- [ ] No unrelated changes or silent scope drift.

## 2. Architecture & Contracts
- [ ] Respects service boundaries and Clean Architecture / DDD layering.
- [ ] Contract changes are additive or versioned (`v2` / expand-contract).

## 3. Security & Reliability
- [ ] No hardcoded secrets, tokens, or wildcard IAM (`*`).
- [ ] Input validation and explicit named domain errors enforced.
- [ ] State mutations are atomic and idempotent; errors are never swallowed silently.

## 4. Observability & Tests
- [ ] Structured logs include `correlationId` and `errorCode` without PII.
- [ ] Edge cases (null/zero, duplicates, timeouts, poison pills) have automated tests.
