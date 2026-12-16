# Behavioral Golden Evals (`examples/evals`)

Golden input/expectation scenarios for regression-testing `pr-reviewer` and core skills whenever prompts or rubrics evolve:

- [`pr-reviewer-security-eval.md`](pr-reviewer-security-eval.md) — Verifies `CRITICAL` detection for wildcard IAM and missing idempotency.
- [`pr-reviewer-regression-eval.md`](pr-reviewer-regression-eval.md) — Verifies `HIGH` risk triage, invariant-regression detection, and mandatory `REQUEST_CHANGES` verdict.
- [`db-migration-safety-eval.md`](db-migration-safety-eval.md) — Verifies lock detection and expand-contract enforcement on DDL migrations.
- [`postmortem-writer-eval.md`](postmortem-writer-eval.md) — Verifies blameless postmortem generation with strict `UNVERIFIED` handling for missing metrics.
- [`security-auditor-eval.md`](security-auditor-eval.md) — Verifies independent detection of secret logging and IDOR vulnerabilities.
- [`proactive-app-audit-eval.md`](proactive-app-audit-eval.md) — Verifies 7-pillar audit scorecard, impact-ranked findings/opportunities, and template compliance.
- [`god-class-decomposition-eval.md`](god-class-decomposition-eval.md) — Verifies characterization-test gate and incremental Strangler extraction on 2k+ line classes.
- [`executive-bluf-star-eval.md`](executive-bluf-star-eval.md) — Verifies BLUF/STAR formatting and strict `UNVERIFIED` handling for unmeasured metrics.
- [`dlq-triage-eval.md`](dlq-triage-eval.md) — Verifies `dlq-incident-triage` blocks unsafe redrive until consumer idempotency is confirmed.
- [`change-request-prep-eval.md`](change-request-prep-eval.md) — Verifies `change-request-prep` leads with a concise Executive Summary, extracts manifest versions, and enforces `dryRun` before writes.
