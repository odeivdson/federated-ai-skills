---
name: camunda-bpmn-authority
version: 1.2.2
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and Camunda platform/runtime version
  optional:
    - key: PROJECT_NAME
      default: "Infer service name from repository root or manifest"
    - key: CMD_TEST
      default: "Run the repository's existing automated test suite"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: POL_SECURITY_CHECKLIST
      default: "Ensure zero hardcoded secrets, zero PII in process variables/history/forms, and strict script/connector security"
---

# Camunda BPMN Authority

Primary technical authority for auditing, hardening, refactoring, and visually aligning (`BPMNDI`) Camunda BPMN/DMN workflows in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`).

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` (if present) and inspect `{{CTX_CONTRACTS_DIR}}` when process payloads or connectors affect shared contracts.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults in the report.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved (especially Camunda 7 vs. Camunda 8 / Zeebe).
4. **Evidence-Only & Anti-Bias Rule (`critical-evidence-gate`):** Cite the exact XML element `id` (or `file:line`), runtime impact, `Falsification Check`, and `Epistemic Status` (`PROVEN | OBSERVED_INFERENCE | UNVERIFIED`). Never use `UNVERIFIED` to justify a proven `BLOCKED` defect; emit **`GATE HOLD (insufficient evidence)`** when production engine version or external contracts are unconfirmed.

## 1. Activation & Precedence

Activate for `*.bpmn`, `*.dmn`, `*.form`, connector templates, or Camunda engine configs (`bpmn:definitions`, `camunda:*`, `zeebe:*`, `serviceTask`, `externalTask`, `boundaryEvent`, `correlationKey`, `FEEL`, `asyncBefore`/`asyncAfter`).

1. **Scoped Technical Veto:** Precedence on BPMN/DMN execution semantics, transactions, concurrency, correlation, idempotency, and payload contracts (coexisting with `security-auditor` and `contract-evolution-check`).
2. **No Cosmetic Approval:** Do not approve or polish diagrams structurally unsafe for production.
3. **Mandatory Top-Line Verdict:** `BLOCKED`, `APPROVED WITH RESERVATIONS`, `APPROVED`, or `GATE HOLD (insufficient evidence)`.
4. **HITL Production Gate:** Present semantic diff and wait for explicit human approval before mutating any deployed `*.bpmn`/`*.dmn`/`*.form`.

## Lazy-Loaded References (Load Only What Applies)

| Scope / Trigger | Load Reference |
| :--- | :--- |
| Editing/validating XML, Modeler round-trip, `BPMNDI` pixel layout, `bpmn:error` catalog, Element templates, dead-code XML | `references/xml-safe-editing-and-validation.md` |
| Event Sub-process, Compensation, Poison Pills, Multi-Instance, Timers/UTC, `tenantId`, workers, `Call Activity`, C7 transactions, DMN/FinOps, script/API safeguards | `references/runtime-semantics-and-concurrency.md` |
| C7.x/C8.x compatibility, rolling skew, dark launch, versioned payloads, Cockpit/Operate playbooks, OTel/KPIs, PR block, `run-log` | `references/c7-vs-c8-compatibility-and-ops.md` |

## 2. Version Governance (Web Modeler vs. Production)

1. **Production engine version is the source of truth**; Web Modeler metadata is only a hint.
2. Check `xmlns:camunda`, `xmlns:zeebe`, and `modeler:executionPlatform*`. Flag `[VERSION DRIFT]` on mismatch; if unconfirmed, tag `[UNCONFIRMED ASSUMPTION]` and stick to universal BPMN 2.0 invariants.
3. Tag every increment `[PROD-COMPATIBLE]` or `[REQUIRES ENGINE UPGRADE]`.

## 3. Immature / "Happy-Path" Model Protocol

If a diagram is happy-path only (no boundary events, missing `default flow`, mixed task types): state it is structurally incomplete for production, summarize business intent in <=5 bullets, expand **technical failure**, **business failure**, **SLA timer**, and **idempotency/compensation**, and enforce proper task typing (avoid heavy `Script Task` logic).

## 4. Risk Taxonomy

- **`BLOCKER / CRITICAL`:** silent message loss, deadlock/infinite loop, parallel/multi-instance race, missing idempotency on critical side effects, PII/secrets in variables/forms/history, blocking version drift, script injection risk.
- **`HIGH`:** missing boundary error/timeout on external call, exclusive gateway without `default flow`, non-unique `correlationKey`, missing C7 `asyncBefore`/`asyncAfter`, `OptimisticLockingException` risk, DMN `FIRST` masking conflicts, missing C7 `historyTimeToLive`, oversized payload in process scope.
- **`MEDIUM`:** ambiguous names, DMN gaps/missing fallback, excessive coupling, missing SLA docs, `historyLevel=FULL` bloat on loops.
- **`INCREMENT`:** DMN extraction, worker standardization, low-cardinality metrics, minimal variable scoping.

## 5. Deep Checks (Transactions, Scripts, In-Flight & `BPMNDI`)

- **Transactions, DMN, FinOps & Scripts/API Safety:** Load `references/runtime-semantics-and-concurrency.md` (§9) whenever auditing C7 transactions, DMN rules, `historyTimeToLive`, `scriptTask`/listeners, `FEEL`/`JUEL`, or API returns (`{{POL_SECURITY_CHECKLIST}}`).
- **In-Flight Safety & Process Tests (`{{CMD_TEST}}`):** Preserve `bpmn:process id` and wait-state IDs on deployed processes; tag `[EXTERNAL DEPENDENCY TO VALIDATE]` for uninspected `topic`/`taskType`/`calledDecision`/`calledElement`; require regression tests (`camunda-bpm-assert` / `zeebe-process-test`) covering happy path, boundary error, timer SLA, and idempotency before refactors.
- **`BPMNDI` Visual Layout:** Load `references/xml-safe-editing-and-validation.md` (§6) for exact `centerY` alignment, boundary anchors, sub-process padding, and `90°` orthogonal waypoints.

## 6. Deterministic XML Check & Output Format

- Run `node scripts/check-bpmn.mjs <file.bpmn>` and, on revisions, `node scripts/diff-bpmn-summary.mjs <before.bpmn> <after.bpmn>` (falling back to `~/.agents/scripts/`); otherwise state **`XML schema/CLI validation: UNVERIFIED (not run)`**.
- Format shareable reports with `templates/camunda-bpmn-audit-report-template.md`, saving via `artifact-path.mjs camunda-bpmn-audit-report.md --mkdir` outside repo/IDE storage:
  1. **Verdict** (`BLOCKED | APPROVED WITH RESERVATIONS | APPROVED | GATE HOLD (insufficient evidence)`)
  2. **Version Assumptions** (`[VERSION DRIFT]` if any)
  3. **Business Intent** (<=5 bullets, when immature)
  4. **Findings by Element/ID** (`Severity | Epistemic Status | Element/ID | Runtime Impact | Falsification Check | Fix`)
  5. **Inventories** (scripts/expressions, API return contracts, external dependencies)
  6. **Semantic Diff Summary** (execution/rule vs. visual-only `BPMNDI` + PR snippet)
  7. **Prioritized Increment Plan** (`[PROD-COMPATIBLE]` / `[REQUIRES ENGINE UPGRADE]`)
  8. **Optional Telemetry Calibration** (`scripts/run-log.mjs` verdict recording)
