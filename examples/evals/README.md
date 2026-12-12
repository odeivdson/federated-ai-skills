# Behavioral Golden Evals (`examples/evals`)

Golden input/expectation scenarios for regression-testing `pr-reviewer` and core skills whenever prompts or rubrics evolve:

- [`pr-reviewer-security-eval.md`](pr-reviewer-security-eval.md) — Verifies `CRITICAL` detection for wildcard IAM and missing idempotency.
- [`dlq-triage-eval.md`](dlq-triage-eval.md) — Verifies `dlq-incident-triage` blocks unsafe redrive until consumer idempotency is confirmed.
- [`change-request-prep-eval.md`](change-request-prep-eval.md) — Verifies `change-request-prep` leads with a concise Executive Summary, extracts manifest versions, and enforces `dryRun` before writes.
