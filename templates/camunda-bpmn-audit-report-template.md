# Camunda BPMN/DMN Audit Report: `<Process / Decision Name>`

> **Language:** Write the filled report in the **developer's language**.  
> **Output Path:** Save via `node scripts/artifact-path.mjs camunda-bpmn-audit-report.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`); **never** inside the target Git repo or IDE-internal artifact/brain directories.  
> **Verification:** Run `node scripts/check-bpmn.mjs <file.bpmn>` (and `diff-bpmn-summary.mjs` on revisions); otherwise mark `XML schema/CLI validation: UNVERIFIED (not run)`.

| Field | Value |
| :--- | :--- |
| **Repository / Service** | `<PROJECT_NAME>` |
| **Artifact(s)** | `<*.bpmn, *.dmn, *.form>` |
| **Verdict** | `BLOCKED` / `APPROVED WITH RESERVATIONS` / `APPROVED` / `GATE HOLD (insufficient evidence)` |
| **Production Engine** | `<Camunda 7.x / Camunda 8.x (Zeebe) / UNVERIFIED>` |
| **XML Web Modeler Hint** | `<executionPlatform & version, or "Not present">` |
| **Version Drift** | `None` / `[VERSION DRIFT]` |
| **CLI Validation** | `PASS` / `FAIL` / `UNVERIFIED (not run)` |
| **Date (UTC)** | `<YYYY-MM-DD>` |

---

## 1. Executive Summary (BLUF for Management) & Business Intent

- **Business / Operational Impact:** `<What business process is affected and what breaks in production if unaddressed>`
- **Recommendation / Verdict:** `<Matches Verdict above — 1-line summary for leadership>`
- **Top P0/P1 Risks:** `<Up to 3 highest-impact runtime or compliance blockers>`
- **Management Decisions / Dependencies:** `<Engine upgrade approval, external team contract check, or "None">`
- **Business Intent *(up to 5 bullets when model is happy-path / immature)*:**
  - `<Core business outcome and key steps>`

## 2. Findings by Element / ID

| Severity | Epistemic Status | Element / ID (`file:line`) | Runtime Impact | Falsification Check | Recommended Fix |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CRITICAL \| HIGH \| MEDIUM \| INCREMENT` | `PROVEN \| OBSERVED_INFERENCE \| UNVERIFIED` | `<element_id>` | `<Impact>` | `<What was checked>` | `<Concrete fix>` |

## 3. Inventories *(when present)*

- **Scripts / Expressions (`scriptTask`, listeners, `FEEL`/`JUEL`):** `<Variables read/written, scope (local vs. process), classification: [PRESERVE] | [ENCAPSULATE] | [MIGRATE WITH CONTRACT]>`
- **API Return Contracts:** `<Transport (408/429/5xx) vs. domain errors, timeouts, PII masking>`
- **External Dependencies (`[EXTERNAL DEPENDENCY TO VALIDATE]`):** `<topics/taskTypes, calledDecision, calledElement, connector templates>`

## 4. Semantic Diff Summary *(mandatory when delivering XML)*

- **Execution / Rule Changes:** `<Gateways, retries, asyncBefore/asyncAfter, listeners, DMN rules, correlationKeys>`
- **Visual-Only (`BPMNDI`) Changes:** `<Coordinates, waypoints, label alignment only>`

## 5. Prioritized Increment Plan

| Priority | Action | Compatibility Tag |
| :--- | :--- | :--- |
| `P0` | `<Action>` | `[PROD-COMPATIBLE]` / `[REQUIRES ENGINE UPGRADE]` |

## 6. Production Human-in-the-Loop Gate

- [ ] **Human approval obtained before mutating production `*.bpmn` / `*.dmn` / `*.form`**
