# C7 vs. C8 Compatibility, Ops Playbook & Squad Integration Reference

Load this reference when checking **engine minor-version parity**, **rolling deploys**, **incident recovery**, **observability**, **PR handoffs**, or **squad standards**. Covers gaps #5, #12, #13, #14, #19, #21, #23, #26, #28, #29, and #30.

## 1. Version Compatibility & Deploy Skew (Rolling Deploys)
- **Minor/Patch Caution (C7.x / C8.x):** Do not assume features exist across all minors (e.g., `historyTimeToLive` enforcement in newer C7, `formRef` / connector syntax / execution listeners across C8 minors). When the exact production minor version is unconfirmed, mark `[UNCONFIRMED ASSUMPTION]` and verify against official release docs (`UNVERIFIED` if not checked).
- **Worker / Delegate Deploy Skew:** During rolling deploys, old and new process versions coexist. Require backward-compatible `topic` / `taskType` / `JavaDelegate` handlers and additive variable evolution before removing legacy fields.
- **Dark Launch / Feature Flags:** For risky workflow changes, isolate new paths via explicit `versionTag` routing or a controlled process variable gate rather than mutating the live default path directly.

## 2. Versioned Payload Contracts (BPMN ↔ Worker ↔ DMN)
- Require an explicit contract (JSON Schema / DTO / OpenAPI / AsyncAPI in `contracts/` if present) for variables exchanged across BPMN, workers, DMN tables, and `*.form` files.
- Never rename or remove variables read by active wait states, listeners, or forms without an expand-contract migration plan.

## 3. Incident Remediation Playbook (Cockpit / Operate)
For every external integration or critical task, document minimal operator guidance:
- **Safe to retry?** (`YES` only if idempotent)
- **Variables safe to inspect/fix?** (list non-PII fields)
- **Safe to cancel/delete instance?** (note side effects/compensation required)

## 4. End-to-End Observability & Business KPIs
- **Correlation:** Propagate `correlationId` from ingress through BPMN variables into workers/delegates/outbound HTTP calls; use `businessKey` for domain traceability (**zero PII** in either).
- **Business & SLA KPIs:** Define minimum metrics per flow: cycle time (`p50`/`p95`/`p99`), open incident count, overdue timers, and `User Task` queue age.

## 5. Squad Workflow Integration (Templates, Blueprints & Handoffs)
- **PR Summary Block:** When reviewing or updating a PR, emit a ready-to-paste block aligned with `templates/pull_request_template.md` (separating `Execution/rule changes` from `BPMNDI visual-only changes`, and recording `Context Isolation` + `XML validation` status).
- **Cross-Skill Handoff:** Pair with `local-evidence-pack` for local verification artifacts, `oncall-shift-handoff` for open incidents/low-retry jobs/overdue timers/coexisting process versions, and `scripts/run-log.mjs` to track `BLOCKED` / `GATE HOLD` / `VERSION DRIFT` rates for rule calibration.
- **Approved Squad Blueprints:** Recommend cloning standard team blueprints when starting new processes (e.g., *HTTP Call with Retry + Boundary + DLQ*, *Saga with Compensation*, *Human Approval with SLA*) rather than drafting from scratch.
