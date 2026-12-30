# Squad Engineering Templates (`templates/`)

Standardized templates used across `federated-ai-skills` workflows (PRs, Code Reviews, Audits, RFCs, Jira/Xray, GMUDs, Postmortems, BLUF/STAR, repo hygiene, and Git/CI gates):

- [`pull_request_template.md`](pull_request_template.md) — Compact, auditable PR description (`Jira`/`Epic`/`Xray`/`GMUD`, `Risk Tier`, `Context Isolation`, `Regression Check`, `Blast Radius`, `Verification Evidence`, and fast checklist).
- [`pipeline-state-template.md`](pipeline-state-template.md) — Externalized `.ai/pipeline-state.md` checkpoint for resuming multi-step pipelines across sessions.
- [`lessons-template.md`](lessons-template.md) — Compact, zero-noise `.ai/lessons.md` memory for repo-local pitfalls and conventions (under 80 lines).
- [`code-review-checklist.md`](code-review-checklist.md) — Staff-level review rubric aligned with `pr-reviewer`.
- [`code-review-report-template.md`](code-review-report-template.md) — Standardized, shareable Code Review Report document enforced by `pr-reviewer`.
- [`app-audit-report-template.md`](app-audit-report-template.md) — Standardized Proactive Application Audit Report (scorecard, impact-ranked findings & opportunities) enforced by `proactive-app-audit`.
- [`implementation-plan-template.md`](implementation-plan-template.md) — Standardized, shareable Implementation Plan (scope/non-goals, contract impact, ordered steps, Shift-Left Pre-Review Checklist, rollback, and approval gate) enforced by `spec-to-plan`.
- [`adr-template.md`](adr-template.md) — Standardized Architecture Decision Record (Context, Decision, Alternatives, FinOps & Operational Impact, Consequences) enforced by `adr-writer`.
- [`security-threat-model-template.md`](security-threat-model-template.md) — Pre-code STRIDE/OWASP Threat Model (entry points, trust boundaries, mitigations) enforced by `security-threat-model`.
- [`security-audit-report-template.md`](security-audit-report-template.md) — Formal Security Audit Report (`PASS`/`FAIL`, `Context Isolation`, `Epistemic Status`, `file:line`, `Falsification Check`) compatible with `verify-evidence.mjs`, enforced by `security-auditor`.
- [`legacy-impact-map-template.md`](legacy-impact-map-template.md) — Blast-radius, call graph, side effects, and stored-procedure impact map enforced by `legacy-impact-map`.
- [`service-flow-report-template.md`](service-flow-report-template.md) — Multi-microservice HTTP/Kafka/RabbitMQ/batch flow report (cycles, orphan topics/queues, OpenAPI/DTO parity, externalized configs) aligned with `trace-service-flow.mjs`.
- [`oncall-shift-handoff-template.md`](oncall-shift-handoff-template.md) — Auditable On-Call Shift Handoff (active alerts, deploys, DLQs/lag, `UNVERIFIED` sources) enforced by `oncall-shift-handoff`.
- [`camunda-bpmn-audit-report-template.md`](camunda-bpmn-audit-report-template.md) — Camunda 7/8 BPMN/DMN Audit Report (verdict, version drift, inventories, semantic vs. `BPMNDI` diff, production HITL gate) enforced by `camunda-bpmn-authority`.
- [`rfc-design-doc-template.md`](rfc-design-doc-template.md) — Standardized RFC / Technical Design Doc enforced by `rfc-design-doc-writer`.
- [`release-briefing-template.md`](release-briefing-template.md) — Executive Release & Sprint Status Briefing enforced by `release-status-briefing`.
- [`bluf-star-template.md`](bluf-star-template.md) — Standardized BLUF & STAR communication template enforced by `executive-bluf-star`.
- [`jira-story-template.md`](jira-story-template.md) — Jira Story combining **Business Context & Acceptance Criteria**, **Story Points**, and **Technical Description** (including externalized config/secrets).
- [`jira-task-business.md`](jira-task-business.md) — Business/PO/QA validation subtask template.
- [`jira-task-technical.md`](jira-task-technical.md) — Engineering implementation & testing subtask template (with Story Points and slow-test hygiene check).
- [`jira-sync-plan.template.json`](jira-sync-plan.template.json) — Reusable JSON plan template consumed by `scripts/jira-sync.mjs` for dry-run validation and idempotent batch Story/subtask sync.
- [`xray-test-base.md`](xray-test-base.md) — Xray Test Base / Precondition / Test Plan template.
- [`xray-test-cases.md`](xray-test-cases.md) — Xray Test Cases (Manual Steps + Gherkin + Edge Cases).
- [`change-request-template.md`](change-request-template.md) — Freshservice Change / GMUD template (Executive Summary first, component versions, tasks, and rollback).
- [`postmortem-template.md`](postmortem-template.md) — Incident postmortem & preventive action template feeding `context-curator`.
- [`interactive-report-template.html`](interactive-report-template.html) — Self-contained offline interactive executive HTML report (**BLUF & STAR**, As-Is/To-Be clickable SVG, searchable/filterable Risks & Opportunities, light/dark toggle, print-to-PDF CSS).
- [`editorconfig.template`](editorconfig.template) — Baseline UTF-8/LF/indentation config proposed by `repo-bootstrap`.
- [`gitattributes.template`](gitattributes.template) — Baseline LF/CRLF/binary line-ending policy proposed by `repo-bootstrap`.
- [`pre-commit-hygiene.template`](pre-commit-hygiene.template) — IDE-agnostic Git `pre-commit` guard (works in Visual Studio 2022/2026, Rider, VS Code, and CLI) running `check-repo-hygiene.mjs` and `check-bpmn.mjs` before commits.
- [`ci-hygiene-gate-github.yml.template`](ci-hygiene-gate-github.yml.template) — GitHub Actions PR merge-gate workflow running `check-repo-hygiene.mjs` and `check-bpmn.mjs` (non-bypassable server-side complement to local hooks).
- [`ci-hygiene-gate-azure-devops.yml.template`](ci-hygiene-gate-azure-devops.yml.template) — Azure DevOps Pipelines PR merge-gate running `check-repo-hygiene.mjs` and `check-bpmn.mjs` for .NET/Visual Studio/Rider squads.
