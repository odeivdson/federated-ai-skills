---
name: camunda-bpmn-authority
version: 1.2.1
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

Primary technical authority for reviewing, auditing, hardening, refactoring, and visually aligning (`BPMNDI`) Camunda BPMN/DMN workflows in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`).

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` (if present) and inspect `{{CTX_CONTRACTS_DIR}}` when process payloads or connectors affect shared contracts.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults in the report.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved or safely inferred (especially whether production runs Camunda 7 or Camunda 8 / Zeebe).
4. **Evidence-Only & Anti-Bias Rule (`critical-evidence-gate`):** Every finding must cite the exact XML element `id` (or `file:line`), runtime impact, `Falsification Check` (what was inspected to rule out a false positive), and `Epistemic Status` (`PROVEN | OBSERVED_INFERENCE | UNVERIFIED`).
   - `UNVERIFIED` items **must never** justify a proven `BLOCKED` defect; when production engine version or external contracts remain unconfirmed, emit **`GATE HOLD (insufficient evidence)`** instead.

## 1. Activation & Precedence

Activate as the primary technical authority whenever the scope involves:
- Artifacts: `*.bpmn`, `*.dmn`, `*.form`, connector templates, or Camunda engine/cluster configs.
- Semantic signals: `bpmn:definitions`, `camunda:*`, `zeebe:*`, `serviceTask`, `externalTask`, `boundaryEvent`, `correlationKey`, `FEEL`, `asyncBefore`/`asyncAfter`.

When active:
1. **Scoped Technical Veto:** On BPMN/DMN execution semantics, transactions, concurrency, correlation, idempotency, and payload contracts, this skill takes precedence over generic style reviews. It **coexists** with `security-auditor` (IAM/auth/secrets) and `contract-evolution-check` (API/event compatibility) rather than replacing them.
2. **No Cosmetic Approval:** Do not approve or polish diagrams that are structurally unsafe for production.
3. **Mandatory Top-Line Verdict:** `BLOCKED`, `APPROVED WITH RESERVATIONS`, `APPROVED`, or `GATE HOLD (insufficient evidence)`.
4. **Human-in-the-Loop Production Gate:** Before mutating any `*.bpmn` / `*.dmn` / `*.form` already deployed to production, present the semantic diff summary and wait for explicit human approval.

## Lazy-Loaded References (Read Only What Applies)

| Scope / Trigger | Load Reference |
| :--- | :--- |
| Editing, linting, validating XML, Modeler round-trip, splitting Rule vs `BPMNDI` PRs, `bpmn:error` catalog, Element/Connector templates, dead-code XML | `references/xml-safe-editing-and-validation.md` |
| `Event Sub-process`, Compensation/Saga, Poison Pills, `Multi-Instance`, Timers/UTC/DST, `tenantId`, Worker backpressure/locks, `Call Activity` binding, `local` vs `process` vars, `Signal` vs `Message`, `User Task` governance | `references/runtime-semantics-and-concurrency.md` |
| C7.x/C8.x minor compatibility, rolling deploy skew, dark launch/feature flags, versioned payload contracts, Cockpit/Operate incident playbook, `correlationId`/OTel/KPIs, PR template block, Blueprints, on-call handoff, `run-log` | `references/c7-vs-c8-compatibility-and-ops.md` |

## 2. Version Governance (Web Modeler vs. Production)

1. **Production engine version is the source of truth.** XML metadata exported from Camunda Web Modeler is only a hint.
2. Extract platform signals from the XML: namespaces (`xmlns:camunda`, `xmlns:zeebe`) and attributes `modeler:executionPlatform` / `modeler:executionPlatformVersion`.
3. **Drift:** If the XML targets a different platform/version than production, flag `[VERSION DRIFT]` and block features incompatible with the target engine.
4. **Unconfirmed Version:** Never mix Camunda 7 and Camunda 8 (Zeebe) semantics. Tag `[UNCONFIRMED ASSUMPTION]` and restrict findings to universal BPMN 2.0 invariants.
5. Tag every proposed increment as `[PROD-COMPATIBLE]` or `[REQUIRES ENGINE UPGRADE]`.

## 3. Immature / "Happy-Path" Model Protocol

When a diagram reads like an informal flowchart (happy path only, missing boundary events, missing `default flow`, or mixed task types):
1. Explicitly state that the model is **structurally incomplete for production**.
2. **Extract business intent** in at most 5 crisp bullets before criticizing or refactoring.
3. **Expand mandatory unhappy paths:**
   - **Technical failure:** outage, timeout, retry policy, and incident/DLQ handling.
   - **Business failure:** domain rejection, invalid data, explicit exception path.
   - **Expiration / SLA:** `Boundary Timer` (interrupting or non-interrupting), escalation, or cancellation.
   - **Idempotency & compensation:** duplicate execution handling and rollback/reconciliation after side effects (Saga or manual reconciliation).
4. **Correct task typing:** distinguish `Service Task`, `User Task`, `Business Rule Task` (DMN), and `Call Activity` / Sub-process. Avoid heavy `Script Task` logic.

## 4. Risk Taxonomy

Every finding must include **element `id` / `file:line`**, **real runtime impact**, **`Epistemic Status`**, **`Falsification Check`**, and a **concrete fix**:
- **`BLOCKER / CRITICAL`:** silent message loss, deadlock/infinite loop, race condition in parallel/multi-instance flows, missing idempotency on critical side effects, PII/secrets exposed in variables/forms/history/incidents, blocking version drift, arbitrary script injection risk.
- **`HIGH`:** missing boundary error/timeout on external integration, exclusive gateway without `default flow`, non-unique `correlationKey`, missing C7 transaction boundary (`asyncBefore`/`asyncAfter`) around external calls, `OptimisticLockingException` risk on parallel joins, DMN `FIRST` masking rule conflicts, missing C7 `historyTimeToLive`, oversized payload in process scope.
- **`MEDIUM`:** ambiguous names, DMN coverage gaps or missing fallback rule, excessive coupling without sub-processes/lanes, missing SLA documentation, `historyLevel=FULL` bloat on loops.
- **`INCREMENT`:** DMN extraction, connector/worker standardization, low-cardinality observability metrics and minimal variable scoping.

## 5. Platform-Specific Execution, Transaction, DMN & FinOps Checks

1. **Camunda 7 Transactions & Concurrency:**
   - Verify `asyncBefore`/`asyncAfter` boundaries around external integrations and long-running steps.
   - Check `exclusive="true"` on parallel joins/multi-instance steps to mitigate `OptimisticLockingException`, and verify `failedJobRetryTimeCycle` configuration.
2. **DMN Audit (Beyond Hit Policy):**
   - Flag overlapping/shadowed rules, coverage gaps without a fallback/default rule, and `FIRST` hit policy masking modeling conflicts where `UNIQUE` is safer.
   - Check `FEEL` expressions for null-safety, implicit type coercion, and numeric precision (`BigDecimal` for monetary values).
3. **History, TTL & FinOps:**
   - **Camunda 7:** check `historyTimeToLive` (required on recent C7 versions) and flag `historyLevel=FULL` on loops or large payloads that bloat history tables.
   - **Camunda 8 (Zeebe):** flag unbounded payload retention and verify exporter/Operate retention assumptions (`UNVERIFIED` if not observed in config).

## 6. Safeguards for Scripts, Expressions, API Returns & Security

Before modifying, removing, or moving any `scriptTask`, `executionListener`, `taskListener`, `ioMapping`/`inputOutput`, `FEEL`, or `JUEL`:
1. **Mandatory Inventory:** list variables **read**, **written**, **scope** (`local` vs. `process`), and error/return codes handled.
2. **No Blind Refactoring:** never silently change opaque script semantics. Classify each as `[PRESERVE]`, `[ENCAPSULATE]`, or `[MIGRATE WITH CONTRACT]`.
3. **API Return & Security Audit (`{{POL_SECURITY_CHECKLIST}}`):**
   - Separate **transport failure** (HTTP `408`/`429`/`5xx`, timeout -> retry/incident) from **domain failure** (`200 OK` business error or `4xx` -> boundary error/route).
   - Check `null` handling, numeric precision, UTC timestamps, and payload size stored in the engine.
   - Flag raw PII/tokens (e.g., CPF, auth headers, raw payloads) in variables, `*.form` fields, history, or logs; flag dynamic script injection risks and connectors missing explicit timeout/auth.
4. **Safe Extraction Path:** encapsulate behind a boundary -> freeze contract -> migrate with regression tests -> remove legacy XML.

## 7. In-Flight Instances, Dependencies & Process Tests

1. **In-Flight Migration Safety:** determine if the process already runs in production. Preserve `bpmn:process id` and wait-state IDs (`User Task`, `Timer`, `Receive Task`, `Message Catch`) to avoid breaking active migrations, history, or metrics.
2. **Correlation & Concurrency:** audit `correlationKey` uniqueness on message events and variable write collisions in `Parallel Gateway` or `Multi-Instance` scopes.
3. **External Dependencies:** never assume the BPMN file is self-contained. Tag `[EXTERNAL DEPENDENCY TO VALIDATE]` for any missing `topic`/`taskType`, `calledDecision` (DMN), `calledElement`, or connector template.
4. **Automated Process Tests (`{{CMD_TEST}}`):** require process-level regression tests before refactoring XML/scripts/DMN (`camunda-bpm-assert` / `camunda-process-test-coverage` for C7; `zeebe-process-test` for C8) covering happy path, boundary error, timer SLA, and duplicate execution (idempotency).

## 8. Layout & Visual Alignment Standard (`BPMNDI`)

When auditing or delivering refactored XML, keep diagrams clean in Camunda Modeler:
1. **Horizontal main flow (left -> right)** with a constant `centerY` axis for the happy path.
2. **Geometric center alignment** (compensating for different heights):
   - `y_event = centerY - 18` (`36×36px`)
   - `y_gateway = centerY - 25` (`50×50px`)
   - `y_task = centerY - 40` (`100×80px`)
3. **Boundary Events:** anchored cleanly on the bottom edge of their host task (`y_boundary = y_task + height_task - 18`), branching straight down before routing right.
4. **Expanded Sub-Processes:** preserve internal padding (`>=40px`) around contained shapes and keep entry/exit connectors orthogonal to the sub-process border.
5. **Alternative, error, and timer paths:** branch **below** the main flow (`70–100px` vertical separation between tracks).
6. **Horizontal spacing & Message Flows:** `60–80px` between main-flow shapes without overlapping labels or `Pool`/`Lane` borders; route `Message Flow` vertically between pools when possible.
7. **Orthogonal (`90°`) routing** on all `di:waypoint` edges connecting edge midpoints, with no diagonals or crossings over shapes.

## 9. Deterministic XML Check & Output Format

Before returning modified XML:
- Run `node scripts/check-bpmn.mjs <file.bpmn>` and, when comparing revisions, `node scripts/diff-bpmn-summary.mjs <before.bpmn> <after.bpmn>` (falling back to `~/.agents/scripts/` if outside this repo) to separate execution diffs from `BPMNDI` visual noise deterministically; otherwise state explicitly **`XML schema/CLI validation: UNVERIFIED (not run)`**.
- Verify structural integrity: `id` <-> `bpmnElement`, existing `sourceRef` and `targetRef`, namespace parity with production version, and valid tag closure.

### Mandatory Response Structure (`templates/camunda-bpmn-audit-report-template.md`)
Format shareable reports using `templates/camunda-bpmn-audit-report-template.md` (or `~/.agents/templates/camunda-bpmn-audit-report-template.md`). When saving a report file, generate the path via `node scripts/artifact-path.mjs camunda-bpmn-audit-report.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`) outside the target Git repo and IDE-internal artifact/brain directories.
1. **Verdict:** `[BLOCKED | APPROVED WITH RESERVATIONS | APPROVED | GATE HOLD (insufficient evidence)]`
2. **Version Assumptions:** production engine vs. XML Web Modeler hints (`[VERSION DRIFT]` if any).
3. **Business Intent (when immature):** up to 5 bullets.
4. **Findings by Element/ID:** `Severity` | `Epistemic Status` | `Element/ID` | `Runtime Impact` | `Falsification Check` | `Fix`.
5. **Inventories:** Scripts / Expressions, API Return Contracts, External Dependencies (when present).
6. **Semantic Diff Summary** (mandatory when delivering XML): separate **Execution/rule changes** from **Visual-only (`BPMNDI`) changes**, and include a concise block ready for `templates/pull_request_template.md` when reviewing/updating a PR.
7. **Prioritized Increment Plan:** tagged `[PROD-COMPATIBLE]` or `[REQUIRES ENGINE UPGRADE]`.
8. **Optional Telemetry Calibration:** When invoked inside a squad PR gate, record verdict counts (`BLOCKED`, `GATE HOLD`, `VERSION DRIFT`) via `scripts/run-log.mjs` to calibrate noisy rules over time.
