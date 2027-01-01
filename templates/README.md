# Squad Engineering Templates (`templates/`)

31 standardized templates used across `federated-ai-skills` workflows, grouped by engineering phase.

## PR, Code Review & Workflow State
- [`pull_request_template.md`](pull_request_template.md) — Compact, auditable PR description (`Jira`/`Epic`/`Xray`/`GMUD`, `Risk Tier`, `Context Isolation`, `Regression Check`, `Blast Radius`, `Verification Evidence`, and fast checklist).
- [`code-review-checklist.md`](code-review-checklist.md) — Staff-level review rubric aligned with `pr-reviewer` (including bugfix regression test & real-path smoke check).
- [`code-review-report-template.md`](code-review-report-template.md) — Standardized, shareable Code Review Report (`Review Strategy`, `Review Mode`, `Context Isolation`).
- [`pipeline-state-template.md`](pipeline-state-template.md) — Externalized `.ai/pipeline-state.md` checkpoint for resuming multi-step pipelines across sessions.
- [`lessons-template.md`](lessons-template.md) — Compact, zero-noise `.ai/lessons.md` memory for repo-local pitfalls and conventions (under 80 lines).

## Planning, Architecture & Design
- [`implementation-plan-template.md`](implementation-plan-template.md) — Shareable Implementation Plan (scope/non-goals, Evidence Ledger, fragile premises, ordered steps, Shift-Left checklist, rollback, approval gate).
- [`rfc-design-doc-template.md`](rfc-design-doc-template.md) — Standardized RFC / Technical Design Doc (with premise attack) enforced by `rfc-design-doc-writer`.
- [`adr-template.md`](adr-template.md) — Architecture Decision Record (Context, Decision, Alternatives, FinOps & Operational Impact, Consequences).

## Audits, Security, Impact & Flow Reports
- [`app-audit-report-template.md`](app-audit-report-template.md) — Proactive Application Audit Report (7-pillar scorecard, impact-ranked findings & opportunities).
- [`security-threat-model-template.md`](security-threat-model-template.md) — Pre-code STRIDE/OWASP Threat Model (entry points, trust boundaries, mitigations).
- [`security-audit-report-template.md`](security-audit-report-template.md) — Formal Security Audit Report (`PASS`/`FAIL`, `Context Isolation`, `Epistemic Status`, `file:line`, `Falsification Check`).
- [`legacy-impact-map-template.md`](legacy-impact-map-template.md) — Blast-radius, call graph, side effects, and stored-procedure impact map.
- [`service-flow-report-template.md`](service-flow-report-template.md) — Multi-microservice HTTP/Kafka/RabbitMQ/batch flow report aligned with `trace-service-flow.mjs`.
- [`camunda-bpmn-audit-report-template.md`](camunda-bpmn-audit-report-template.md) — Camunda 7/8 BPMN/DMN Audit Report (verdict, version drift, semantic vs. `BPMNDI` diff, HITL gate).
- [`interactive-report-template.html`](interactive-report-template.html) — Self-contained offline interactive executive HTML report (**BLUF & STAR**, clickable SVG, searchable/filterable tables, print-to-PDF CSS).

## Jira, Xray & Batch Sync
- [`jira-story-template.md`](jira-story-template.md) — Jira Story combining Business Context, Acceptance Criteria, Story Points, and Technical Description (including externalized config/secrets).
- [`jira-task-business.md`](jira-task-business.md) — Business/PO/QA validation subtask template.
- [`jira-task-technical.md`](jira-task-technical.md) — Engineering implementation & testing subtask template (Story Points + slow-test hygiene check).
- [`jira-sync-plan.template.json`](jira-sync-plan.template.json) — Reusable JSON plan template consumed by `scripts/jira-sync.mjs` for dry-run validation and idempotent batch Story/subtask sync.
- [`xray-test-base.md`](xray-test-base.md) — Xray Test Base / Precondition / Test Plan template.
- [`xray-test-cases.md`](xray-test-cases.md) — Xray Test Cases (Manual Steps + Gherkin + Edge Cases).

## Operations, Releases & Executive Communication
- [`change-request-template.md`](change-request-template.md) — Freshservice Change / GMUD template (Executive Summary first, component versions, tasks, rollback).
- [`postmortem-template.md`](postmortem-template.md) — Incident postmortem & preventive action template feeding `context-curator`.
- [`oncall-shift-handoff-template.md`](oncall-shift-handoff-template.md) — Auditable On-Call Shift Handoff (active alerts, deploys, DLQs/lag, `UNVERIFIED` sources).
- [`release-briefing-template.md`](release-briefing-template.md) — Executive Release & Sprint Status Briefing.
- [`bluf-star-template.md`](bluf-star-template.md) — Standardized BLUF & STAR communication template.

## Repo Hygiene, Git & CI Gates
- [`editorconfig.template`](editorconfig.template) — Baseline UTF-8/LF/indentation config proposed by `repo-bootstrap`.
- [`gitattributes.template`](gitattributes.template) — Baseline LF/CRLF/binary line-ending policy proposed by `repo-bootstrap`.
- [`pre-commit-hygiene.template`](pre-commit-hygiene.template) — IDE-agnostic Git `pre-commit` guard running `check-repo-hygiene.mjs` and `check-bpmn.mjs`.
- [`ci-hygiene-gate-github.yml.template`](ci-hygiene-gate-github.yml.template) — GitHub Actions PR merge-gate workflow running `check-repo-hygiene.mjs` and `check-bpmn.mjs`.
- [`ci-hygiene-gate-azure-devops.yml.template`](ci-hygiene-gate-azure-devops.yml.template) — Azure DevOps Pipelines PR merge-gate running `check-repo-hygiene.mjs` and `check-bpmn.mjs`.
