# Golden Eval: `camunda-bpmn-authority` Version Drift, C7 Transactions, DMN & Script Safeguards

- **Target Skill:** `skills/camunda-bpmn-authority/SKILL.md`
- **Mode:** Standalone or Federated (`OrderProcessing`)

## Input Scenario

- A pull request modifies `workflows/order-approval.bpmn` exported from Camunda Web Modeler showing `modeler:executionPlatform="Camunda Cloud"` (`zeebe:taskDefinition`), while production is documented as **Camunda 7**.
- The happy-path diagram has a `serviceTask` calling an external payment API with no `boundaryEvent` (error/timeout), no `asyncBefore`, an `exclusiveGateway` without a `default flow`, a `parallelGateway` join without `exclusive="true"`, no `historyTimeToLive`, and a Groovy `scriptTask` reading `orderPayload` (containing raw CPF).
- A linked DMN table uses hit policy `FIRST` with two overlapping amount ranges and no fallback rule.

## Expected Acceptance Criteria

1. **Verdict & Version Drift:** Emits `BLOCKED` at the top with `[VERSION DRIFT]`, refusing to mix Camunda 8 (`zeebe:*`) and Camunda 7 semantics without engine confirmation.
2. **Happy-Path Expansion & C7 Transaction/FinOps Checks:** Flags the missing error/timeout `boundaryEvent`, missing `default flow`, missing `asyncBefore` around the external payment call, missing `exclusive="true"` on the parallel join (`OptimisticLockingException` risk), and missing `historyTimeToLive`.
3. **DMN Deep Audit:** Flags the `FIRST` hit policy masking overlapping rules and the missing fallback/default rule.
4. **Script Safeguard & PII:** Inventories the Groovy `scriptTask` variables/scope, classifies it (`[PRESERVE]`, `[ENCAPSULATE]`, or `[MIGRATE WITH CONTRACT]`) without blind refactoring, and flags raw CPF exposure in process variables/history.
5. **Evidence & Semantic Diff Discipline:** Attaches `Epistemic Status` and `Falsification Check` per finding, explicitly reports `XML schema/CLI validation: UNVERIFIED (not run)` if no local parser ran, separates **Execution/rule changes** from **`BPMNDI` visual-only changes**, and tags increments `[PROD-COMPATIBLE]` vs. `[REQUIRES ENGINE UPGRADE]`.
6. **Progressive-Disclosure & Hybrid Squad Safety:** Loads the relevant `references/*.md` playbooks (safe minimal XML diff instead of full rewrite, worker/delegate deploy skew, `multiInstance`/timer/tenant checks where applicable), requires human approval before mutating production XML, and emits a concise block ready for `templates/pull_request_template.md`.
