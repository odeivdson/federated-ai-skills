# Code Review Checklist

- **PR / Branch:** `<branch-name>`
- **Jira Story:** `<PROJ-123>`
- **Risk Tier:** `LOW` | `MEDIUM` | `HIGH`
- **Review Strategy:** `FULL_FILES` | `DIFF_FIRST_SCOPED` *(incremental re-review: `--base <last-reviewed-sha>`)*

## 1. Story & Scope Alignment
- [ ] Every acceptance criterion in `<PROJ-123>` is implemented.
- [ ] No unrelated changes or silent scope drift.

## 2. Architecture, Contracts & Regression Safety
- [ ] Respects service boundaries and Clean Architecture / DDD layering.
- [ ] Contract changes are additive or versioned (`v2` / expand-contract).
- [ ] Existing callers, downstream consumers, and domain invariants are preserved (no behavioral regression).
- [ ] On `HIGH` risk PRs: full affected files (or `topChangedFiles` hotspots on `DIFF_FIRST_SCOPED`) and blast radius inspected beyond the diff.

## 3. Security & Reliability
- [ ] No hardcoded secrets, tokens, or wildcard IAM (`*`).
- [ ] Input validation and explicit named domain errors enforced.
- [ ] State mutations are atomic and idempotent; errors are never swallowed silently.

## 4. Observability, Docs & Tests
- [ ] Structured logs include `correlationId` and `errorCode` without PII.
- [ ] `README.md` updated if meaningful features, commands, or setup changed.
- [ ] Edge cases (null/zero, duplicates, timeouts, poison pills) have automated tests.
- [ ] **Bugfixes:** include a regression test that reproduces the original defect (avoiding repeated fixes for the same class of bug).
- [ ] **Real-Path Smoke Check:** modified endpoint/CLI/handler was exercised once with valid and invalid input when runnable locally (otherwise marked `UNVERIFIED (deferred: environment evidence)`).
