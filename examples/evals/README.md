# Behavioral Golden Evals (`examples/evals`)

Golden input/expectation scenarios for regression-testing `pr-reviewer` and core skills whenever prompts or rubrics evolve. Validate all eval files structurally with `node scripts/run-evals.mjs` (or `--json`).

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
- [`critical-evidence-gate-eval.md`](critical-evidence-gate-eval.md) — Verifies blind context isolation, `UNVERIFIED` hard gate, and falsification checks.
- [`concurrency-race-audit-eval.md`](concurrency-race-audit-eval.md) — Verifies TOCTOU/lost-update detection, atomic guard recommendation, and concurrent test requirement.
- [`kafka-broker-lag-triage-eval.md`](kafka-broker-lag-triage-eval.md) — Verifies competing hypotheses and config impact checks for rebalance storms and lag spikes.
- [`ci-pipeline-failure-triage-eval.md`](ci-pipeline-failure-triage-eval.md) — Verifies local reproduction and minimal fixes without relaxing assertions.
- [`api-client-resilience-eval.md`](api-client-resilience-eval.md) — Verifies bounded timeouts, idempotent-only retries, and backoff with jitter.
- [`contract-evolution-check-eval.md`](contract-evolution-check-eval.md) — Verifies breaking rename/type detection and expand-contract or `v2` plan.
- [`legacy-impact-map-eval.md`](legacy-impact-map-eval.md) — Verifies caller/side-effect mapping, `HIGH` blast radius classification, and approval checkpoint.
- [`observability-instrumentation-eval.md`](observability-instrumentation-eval.md) — Verifies `correlationId` propagation, low-cardinality metrics, and zero PII in logs.
- [`rollback-playbook-exec-eval.md`](rollback-playbook-exec-eval.md) — Verifies schema-compatibility check, human confirmation, and post-rollback verification.
- [`security-threat-model-eval.md`](security-threat-model-eval.md) — Verifies trust boundaries and STRIDE threat-mitigation table before implementation.
- [`design-pattern-guide-eval.md`](design-pattern-guide-eval.md) — Verifies pre-code YAGNI enforcement, rejection of global Singletons, evolution triggers, and pass-through wrapper detection.
- [`immutable-data-compliance-eval.md`](immutable-data-compliance-eval.md) — Verifies system-of-record vs. derived classification, dual-write risk, PII minimization on immutable logs, and replay/reversibility checks.
- [`storage-engine-diff-eval.md`](storage-engine-diff-eval.md) — Verifies `UNVERIFIED` workload gate before engine migration and B-Tree vs. LSM/compaction trade-off analysis.
- [`overload-resilience-check-eval.md`](overload-resilience-check-eval.md) — Verifies fan-out tail amplification, unbounded-buffer backpressure gaps, priority isolation, SPOF detection, and percentile metrics over averages.
- [`local-evidence-pack-eval.md`](local-evidence-pack-eval.md) — Verifies missing/partial Xray gate (full-Story scope), centralized `<base>/<repo>/evidences/<JIRA-KEY>/local/` output, JUnit/TRX parsing, token/PII masking, `UNVERIFIED (deferred: environment evidence)`, and human-gated Jira updates.
- [`camunda-bpmn-authority-eval.md`](camunda-bpmn-authority-eval.md) — Verifies C7/C8 version drift blocking, C7 transaction/concurrency/TTL checks, DMN conflict auditing, script inventory/PII safeguards, and semantic vs. `BPMNDI` diff summaries.
- [`orca-worktree-orchestration-eval.md`](orca-worktree-orchestration-eval.md) — Verifies Linux `orca-ide` detection, `ORCA_WORKTREE` → `GIT_WORKTREE_ISOLATED` → `SINGLE_WORKSPACE_FALLBACK` hierarchy, Visual Studio `.NET` cost guard, anti-drift discovery, and `verify-evidence.mjs` isolation mode separation.
- [`spec-to-plan-first-eval.md`](spec-to-plan-first-eval.md) — Verifies the Plan-First Gate for non-trivial features (even without `contracts/` edits), Shift-Left Pre-Review Checklist, trivial single-file exception, and `pr-reviewer` self-review + test run before final delivery.
- [`jira-story-alignment-eval.md`](jira-story-alignment-eval.md) — Verifies `jira-sync.mjs` `dry-run` default, acceptance criteria coverage, Story Points sum parity, and zero hardcoded tokens.

## Transcript Review (Before Trusting a New or Updated Skill)

Alongside `node scripts/run-evals.mjs --fixtures examples/evals/fixtures`, inspect the execution transcript:
- **Spot shortcuts or tool avoidance** that synthetic pass/fail assertions miss.
- **Verify evidence citations** (`file:line` / real command output) rather than guesses.
- **Check instruction clarity** so the skill stays minimal and does not conflict with `AGENTS.md` or existing rules.

