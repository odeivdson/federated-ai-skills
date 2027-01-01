# Skills Catalog (`skills/`)

46 domain-agnostic, lazy-loaded engineering skills (`skills/*/SKILL.md`). Each skill follows `schemas/context-contract.schema.json` and separates reusable mechanics from local repository policy via the `{{NAMESPACE_KEY}}` placeholder taxonomy (`PROJECT_*`, `CMD_*`, `CTX_*`, `POL_*`).

```mermaid
flowchart LR
  K["Kickoff & Discovery"] --> P["Plan & Design"]
  P --> B["Build & Contracts"]
  B --> V["Verify & Review"]
  V --> O["Operate & Release"]
```

## Kickoff, Discovery & Planning

| Skill | Purpose | Status |
| :--- | :--- | :--- |
| [`feature-kickoff`](feature-kickoff/SKILL.md) | Reads Jira Epic/Story and drafts technical notes, subtasks, and Xray test cases (`jira-sync.mjs`) | `stable` |
| [`spec-to-plan`](spec-to-plan/SKILL.md) | Transforms requirements and contracts into an incremental, verifiable engineering plan (with premise attack) | `stable` |
| [`rfc-design-doc-writer`](rfc-design-doc-writer/SKILL.md) | Authors RFCs / Technical Design Docs with non-goals, premise attack, contracts, security, and rollback | `stable` |
| [`adr-writer`](adr-writer/SKILL.md) | Authors concise ADRs with Context, Decision, Alternatives Considered, Consequences, and FinOps | `stable` |
| [`design-pattern-guide`](design-pattern-guide/SKILL.md) | Guides pragmatic GoF pattern selection pre-code and blocks over-engineering or wrong assumptions in PRs | `stable` |
| [`storage-engine-diff`](storage-engine-diff/SKILL.md) | Compares OLTP/OLAP, B-Tree vs. LSM-Tree, compaction, and schema strategies from observed workloads | `stable` |
| [`security-threat-model`](security-threat-model/SKILL.md) | Performs shift-left STRIDE/OWASP threat modeling across trust boundaries before coding | `stable` |
| [`repo-bootstrap`](repo-bootstrap/SKILL.md) | Inspects repositories to generate `.ai/context.yaml` and `AGENTS.md` from observed files | `stable` |
| [`service-onboarding-guide`](service-onboarding-guide/SKILL.md) | Generates an evidence-based onboarding guide with entry points, pitfalls, and setup | `stable` |
| [`skill-scaffolder`](skill-scaffolder/SKILL.md) | Scaffolds new skills and agents compliant with `context-contract.schema.json` | `stable` |

## Implementation, Contracts & Worktrees

| Skill | Purpose | Status |
| :--- | :--- | :--- |
| [`contract-driven-implementation`](contract-driven-implementation/SKILL.md) | Implements changes strictly guided by input/output contracts, real-path smoke check, and automated verification | `stable` |
| [`contract-evolution-check`](contract-evolution-check/SKILL.md) | Detects breaking vs. additive API/event schema changes before merge (`diff-contracts.mjs`) | `stable` |
| [`api-client-resilience`](api-client-resilience/SKILL.md) | Hardens outbound HTTP/gRPC clients with timeouts, idempotent retries, and circuit breakers | `stable` |
| [`observability-instrumentation`](observability-instrumentation/SKILL.md) | Adds structured logs, `correlationId` propagation, and metrics without PII leaks | `stable` |
| [`db-migration-safety`](db-migration-safety/SKILL.md) | Validates database migrations for lock safety, expand-contract compatibility, and rollback (`check-db-migration.mjs`) | `stable` |
| [`atomic-commit-hygiene`](atomic-commit-hygiene/SKILL.md) | Splits mixed-responsibility changes into cohesive, single-responsibility commits | `stable` |
| [`orca-worktree-orchestration`](orca-worktree-orchestration/SKILL.md) | Optional Orca (`orca.dev`) integration to isolate parallel write tasks in Git worktrees with graceful fallback | `stable` |

## Testing, Evidence & Code Quality

| Skill | Purpose | Status |
| :--- | :--- | :--- |
| [`test-edge-cases`](test-edge-cases/SKILL.md) | Generates unit and integration tests targeting failures, concurrency, idempotency, and boundaries | `stable` |
| [`local-evidence-pack`](local-evidence-pack/SKILL.md) | Collects local verification evidence out-of-repo with real-path smoke check, Xray mapping, and gated Jira updates | `stable` |
| [`jira-story-alignment`](jira-story-alignment/SKILL.md) | Validates branch/PR alignment against Jira Story criteria and Xray test coverage (`jira-sync.mjs`) | `stable` |
| [`critical-evidence-gate`](critical-evidence-gate/SKILL.md) | Enforces blind context isolation, competing hypotheses, falsification checks, and epistemic status | `stable` |
| [`ci-pipeline-failure-triage`](ci-pipeline-failure-triage/SKILL.md) | Diagnoses failed CI/CD pipeline steps from observed logs (`log-digest.mjs`) and enforces regression tests | `stable` |
| [`dependency-upgrade-triage`](dependency-upgrade-triage/SKILL.md) | Evaluates dependency updates for breaking changes, drift (`check-deps.mjs`), call-site impact, and tests | `stable` |
| [`frontend-a11y-perf-audit`](frontend-a11y-perf-audit/SKILL.md) | Audits frontend apps for WCAG accessibility, web performance, and UI contracts | `stable` |

## Legacy, Architecture, Audits & Compliance

| Skill | Purpose | Status |
| :--- | :--- | :--- |
| [`legacy-impact-map`](legacy-impact-map/SKILL.md) | Maps dependencies, couplings, side effects, and regression risks before refactoring | `stable` |
| [`god-class-decomposition`](god-class-decomposition/SKILL.md) | Incrementally decomposes 2k+ line God Classes and patchwork services (`scan-god-classes.mjs`) | `stable` |
| [`camunda-bpmn-authority`](camunda-bpmn-authority/SKILL.md) | Audits, hardens, refactors, and BPMNDI-aligns Camunda 7/8 BPMN, DMN, and Form workflows | `stable` |
| [`proactive-app-audit`](proactive-app-audit/SKILL.md) | Performs exploratory, evidence-based health audits across architecture, resilience, and security | `stable` |
| [`concurrency-race-audit`](concurrency-race-audit/SKILL.md) | Audits concurrent handlers and persistence layers for race conditions and deadlocks | `stable` |
| [`performance-profiling-opt`](performance-profiling-opt/SKILL.md) | Identifies and fixes N+1 queries, missing indexes, and runtime bottlenecks | `stable` |
| [`overload-resilience-check`](overload-resilience-check/SKILL.md) | Audits `p50/p95/p99` tail amplification, backpressure, load shedding, and SPOFs | `stable` |
| [`immutable-data-compliance`](immutable-data-compliance/SKILL.md) | Separates systems of record from derived data; checks deletion and reversibility on immutable logs | `stable` |
| [`iac-terraform-helm-review`](iac-terraform-helm-review/SKILL.md) | Reviews Dockerfiles, Kubernetes, Helm, and Terraform/Bicep (`check-iac.mjs`) | `stable` |
| [`finops-cost-guardrail`](finops-cost-guardrail/SKILL.md) | Detects cloud, database, and observability cost anti-patterns in code and manifests | `stable` |

## Operations, Incidents, Release & Leadership

| Skill | Purpose | Status |
| :--- | :--- | :--- |
| [`incident-root-cause`](incident-root-cause/SKILL.md) | Correlates Grafana, Dynatrace, Kibana, and read-only DB state for root-cause analysis | `stable` |
| [`dlq-incident-triage`](dlq-incident-triage/SKILL.md) | Diagnoses Dead-Letter Queue incidents, isolates poison pills, and checks idempotency before redrive | `stable` |
| [`kafka-broker-lag-triage`](kafka-broker-lag-triage/SKILL.md) | Diagnoses consumer lag, rebalance storms, partition skew, and downstream backpressure | `stable` |
| [`rollback-playbook-exec`](rollback-playbook-exec/SKILL.md) | Guides safe, schema-checked rollback execution and post-rollback verification | `stable` |
| [`postmortem-blameless-writer`](postmortem-blameless-writer/SKILL.md) | Drafts blameless postmortems from incident evidence into `postmortem-template.md` | `stable` |
| [`oncall-shift-handoff`](oncall-shift-handoff/SKILL.md) | Generates an evidence-based on-call shift handoff for alerts, deploys, and DLQs | `stable` |
| [`change-request-prep`](change-request-prep/SKILL.md) | Prepares concise Freshservice Change Requests (Executive Summary, versions, tasks, rollback) | `stable` |
| [`release-status-briefing`](release-status-briefing/SKILL.md) | Consolidates PRs, Jira, Xray, alerts, and GMUDs into an executive release briefing | `stable` |
| [`cross-team-dependency-map`](cross-team-dependency-map/SKILL.md) | Maps cross-squad dependencies, shared contracts, and safe multi-team deploy sequences | `stable` |
| [`tech-debt-business-case`](tech-debt-business-case/SKILL.md) | Translates technical debt into impact-ranked business cases and sprint-ready proposals | `stable` |
| [`executive-bluf-star`](executive-bluf-star/SKILL.md) | Drafts evidence-based BLUF executive updates and STAR impact narratives | `stable` |
| [`tl-mentoring-feedback`](tl-mentoring-feedback/SKILL.md) | Turns recurring PR patterns into constructive SBI mentoring feedback and growth plans | `stable` |

## Skill → Deterministic Script Quick Matrix

| Skill(s) | Primary Script(s) |
| :--- | :--- |
| `feature-kickoff`, `jira-story-alignment` | [`jira-sync.mjs`](../scripts/jira-sync.mjs) (`meta`, `get`, `validate`, `sync`) |
| `contract-evolution-check` | [`diff-contracts.mjs`](../scripts/diff-contracts.mjs) |
| `db-migration-safety` | [`check-db-migration.mjs`](../scripts/check-db-migration.mjs) |
| `iac-terraform-helm-review` | [`check-iac.mjs`](../scripts/check-iac.mjs) |
| `god-class-decomposition` | [`scan-god-classes.mjs`](../scripts/scan-god-classes.mjs) |
| `dependency-upgrade-triage` | [`check-deps.mjs`](../scripts/check-deps.mjs) |
| `ci-pipeline-failure-triage` | [`log-digest.mjs`](../scripts/log-digest.mjs) |
| `camunda-bpmn-authority` | [`check-bpmn.mjs`](../scripts/check-bpmn.mjs), [`diff-bpmn-summary.mjs`](../scripts/diff-bpmn-summary.mjs) |
| `legacy-impact-map` | [`analyze-sql-proc.mjs`](../scripts/analyze-sql-proc.mjs), [`trace-service-flow.mjs`](../scripts/trace-service-flow.mjs) |
| `local-evidence-pack`, `critical-evidence-gate` | [`verify-evidence.mjs`](../scripts/verify-evidence.mjs), [`artifact-path.mjs`](../scripts/artifact-path.mjs), [`parse-test-results-xray.mjs`](../scripts/parse-test-results-xray.mjs) |
| `change-request-prep`, `release-status-briefing` | [`extract-versions.mjs`](../scripts/extract-versions.mjs) |
| `repo-bootstrap` | [`repo-snapshot.mjs`](../scripts/repo-snapshot.mjs), [`check-context.mjs`](../scripts/check-context.mjs) |
| `spec-to-plan` | [`spec-context.mjs`](../scripts/spec-context.mjs) (`P`/`M`/`G` tiers + gaps/tech debt), [`spec-drift.mjs`](../scripts/spec-drift.mjs) (drift check), [`spec-followup.mjs`](../scripts/spec-followup.mjs) (Jira/GitHub drafts + `.ai/deferred-debt.md`), [`run-log.mjs`](../scripts/run-log.mjs) (`--spec-outcome`) |
| Code review / PR triage | [`pr-triage.mjs`](../scripts/pr-triage.mjs), [`prove-change.mjs`](../scripts/prove-change.mjs), [`check-repo-hygiene.mjs`](../scripts/check-repo-hygiene.mjs) |

