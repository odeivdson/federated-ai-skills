# Seven-Pillar Deep Checks & Priority Criteria

Load this reference when conducting an exploratory service audit under `proactive-app-audit`.

## 1. Priority Severity Calibration (`P0` – `P3`)
- **`P0 Critical`:** Active/likely data loss, security/authz bypass, hardcoded prod secret, unmitigated race causing financial/state corruption, or proven regression on a core path.
- **`P1 High`:** Missing timeouts/bounded retries on critical dependency, blocking DDL/migration risk, unindexed hot query/N+1 on high-traffic path, resource/socket leak, missing startup config validation, or major contract drift.
- **`P2 Medium`:** God Class/high coupling slowing delivery, coverage <90% or theater tests/suppressions hiding business logic, inconsistent UTC/culture/encoding, missing correlation propagation or readiness probe nuances.
- **`P3 Low`:** Minor style drift, dead code, stale docs, or non-blocking DX improvements.

## 2. Concrete Evidence Signals per Pillar
1. **Architecture & Coupling:** files >500–1,000+ lines, domain importing ORM/HTTP SDK directly, circular imports, duplicated helpers across modules.
2. **Resilience & Concurrency:** `new HttpClient()` per call, missing timeouts, non-idempotent retries, `SELECT -> UPDATE` without atomic guard, silent `catch`, undisposed streams/connections, config keys missing between dev/prod manifests.
3. **Security & Data Protection:** wildcard IAM (`*`), missing authz/IDOR checks, unvalidated input/SQL string concatenation, secrets in source/configs, PII in logs/error payloads.
4. **Data, Performance & FinOps:** queries inside loops (N+1), missing `LIMIT`/pagination, missing TTL/retention, `SELECT *` on wide tables, unbounded metric label cardinality.
5. **Observability & Operability:** missing `correlationId` across async/HTTP hops, unstructured string logs, missing `/health`/`/ready`, no graceful shutdown handler.
6. **Tests & Quality Gates:** `[ExcludeFromCodeCoverage]` / `NOSONAR` / `istanbul ignore` / skipped tests in business logic, assertionless/mock-only theater tests, real-clock/fixed-port flakiness, missing serialization/DB boundary checks.
7. **Regression & Contract Drift:** mismatched API/event schemas vs. `contracts/`, removed validation/idempotency guards in recent git churn, broken or unexecuted test suite.

## 3. Anti-Bias Reminder
- Never mark `UNVERIFIED` items as `P0`/`P1` proven defects; record `Epistemic Status` and `Falsification Check` for every finding.
