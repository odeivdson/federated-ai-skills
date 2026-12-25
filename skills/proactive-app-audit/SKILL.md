---
name: proactive-app-audit
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target application or service name
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime stack
  optional:
    - key: PROJECT_ARCH_PATTERN
      default: "Verify clean layering, bounded modules, and consistent conventions"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_DOMAIN_RULES
      default: "Verify invariants against existing domain models and tests"
    - key: POL_SECURITY_CHECKLIST
      default: "Enforce authn/authz, input validation, least-privilege IAM, and zero hardcoded secrets"
    - key: POL_OBSERVABILITY
      default: "Require structured logs, correlationId propagation, and zero PII in logs"
    - key: CMD_BUILD
      default: "Run compilation or type-checking command if configured"
    - key: CMD_TEST
      default: "Run the repository's existing automated test suite"
---

# Proactive Application Audit

Conduct a structured, exploratory health audit of `{{PROJECT_NAME}}` when no specific incident, ticket, or PR is guiding the investigation—surfacing concrete, evidence-backed risks across architecture, reliability, security, observability, performance, and testability.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, `{{CTX_CONTRACTS_DIR}}`, and project manifests/CI workflows to understand `{{PROJECT_STACK}}` and entry points.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{PROJECT_STACK}}` cannot be resolved.
4. **Evidence-Only Rule:** Never invent issues, flows, or compliance rules. Every finding must cite directly observed `file:line` evidence (or observed `{{CMD_TEST}}` / telemetry output); mark uninspected areas as `UNVERIFIED (not observed)`.

## Audit Pillars (Systematic Scan)

1. **Architecture, Coupling & Maintainability (`{{PROJECT_ARCH_PATTERN}}`):**
   - Identify oversized God Classes/files (e.g., 500–2,000+ lines), mixed I/O + domain logic, circular dependencies, and cross-team pattern drift.
2. **Resilience & Concurrency:**
   - Check outbound clients for missing timeouts/unbounded retries, non-atomic dual-writes, race conditions, and silent `catch` blocks.
   - Check for resource/socket leaks (`new HttpClient()` per call, undisposed `Stream`/`DbConnection`/`Reader`, unremoved listeners) and config drift / missing fail-fast startup validation across `.env`/appsettings/Helm manifests.
3. **Security & Data Protection (`{{POL_SECURITY_CHECKLIST}}`):**
   - Check authn/authz boundaries (IDOR/missing guards), input validation, hardcoded secrets, wildcard IAM (`*`), and PII exposure.
4. **Data, Performance & FinOps:**
   - Spot N+1 loops, unbounded queries without `LIMIT`/pagination, missing indexes/TTLs, and high-cardinality metric labels.
5. **Observability & Operability (`{{POL_OBSERVABILITY}}`):**
   - Check `correlationId` propagation, structured error codes, health/readiness probes, and rollback/migration safety.
6. **Test Coverage & Verification (`{{CMD_TEST}}`):**
   - Identify critical business paths, error handlers, and consumers lacking automated tests, evaluating real coverage against a **>= 90% minimum threshold**.
   - Flag artificial coverage or quality-gate suppressions (`[ExcludeFromCodeCoverage]`, `istanbul`/`c8 ignore`, `pragma: no cover`, `NOSONAR`, skipped tests) and **useless / theater tests** (assertionless, `try/catch` swallowing, tautological assertions, testing-the-mock, or anemic DTO/getter padding) as hidden quality risk requiring real test replacement.
   - Flag DB/ORM/SQL queries and JSON/`enum` serialization boundaries tested exclusively with mocks without serialization or integration contract verification.
7. **Regression & Contract-Drift Detection:**
   - Compare `{{CTX_CONTRACTS_DIR}}` and `{{CTX_DOMAIN_RULES}}` against current handlers/consumers to detect silent invariant or schema regressions already in the codebase.
   - Inspect recent git history/churn hotspots (if available) for removed validation/idempotency guards, altered defaults, or skipped/weakened tests (`skip`, `ignore`, relaxed assertions).
   - Run `{{CMD_TEST}}` when possible to surface active test failures or broken callers.

## Output Format

**Always** format the audit strictly using `templates/app-audit-report-template.md` so every shared audit report follows the exact same structure:

- Lead with the metadata table and **Executive Summary**.
- List **Assumed Defaults**, **Inspected Scope**, and **`UNVERIFIED (not observed)`** areas.
- Complete the **Health Scorecard** across all 7 pillars (including **Regressions & Contract Drift**).
- Rank **Failures, Regressions, Gaps & Technical Debt** in descending order of impact (`P0 Critical` -> `P3 Low`) with exact `file:line` citations.
- Rank **Mapped Opportunities** in descending order of impact (`HIGH` -> `LOW`) with observed baselines and expected benefits.
- Record only directly observed **Verification & Test Evidence** (`{{CMD_BUILD}}`, `{{CMD_TEST}}`) and **Top 3 Immediate Actions**.
- Load `references/seven-pillar-deep-checks.md` for `P0`–`P3` severity calibration, concrete evidence signals per pillar, and anti-bias reminders.
- **Output Destination (Mandatory — Overrides IDE Defaults):** Always save the audit report (`.md` and/or `.html`) to the timestamped path returned by `node scripts/artifact-path.mjs app-audit-report.md --mkdir` (falling back to `node ~/.agents/scripts/artifact-path.mjs ...` or `node ~/.gemini/config/scripts/artifact-path.mjs ...` → `<SystemDrive>\temp\federated-ai-skills\<repo>\<YYYYMMDD-HHMMSS>-app-audit-report.md` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS; overridable via `FEDERATED_ARTIFACTS_DIR` or explicit user path). **Never** write the audit inside the target Git working tree or inside IDE/agent internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`); write it as a regular file (without IDE `ArtifactMetadata`) and print the exact saved file path at the end of your response.
