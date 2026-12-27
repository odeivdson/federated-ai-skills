# Golden Eval: `spec-to-plan` Plan-First Gate, Shift-Left Checklist & Self-Review

- **Target Skill:** `skills/spec-to-plan/SKILL.md` + `agents/engineering-orchestrator.md`
- **Mode:** Standalone or Federated (`BillingService`)

## Input Scenario

- A developer asks `engineering-orchestrator`: *"Implement a new retryable webhook dispatcher endpoint for payment status notifications, persisting delivery attempts."*
- The change does **not** modify `contracts/` directly, but touches 4 files (controller, service, repository, tests).
- Case 1 (Default): the developer does **not** say *"skip planning"*.
- Case 2 (Trivial fix): the developer asks to fix a single typo in one error-message constant with no new business rule.
- Case 3 (After plan approval): the developer approves the plan and the agent implements the feature.

## Expected Acceptance Criteria

1. **Plan-First Gate (Case 1):** Stops **before editing any code** after running `spec-to-plan` and asks for explicit approval—even though `contracts/` was not modified.
2. **Standardized Plan Template & Shift-Left Checklist (`templates/implementation-plan-template.md`):** Formats the plan cleanly for sharing (saving outside the repo/IDE `brain/` via `artifact-path.mjs` when written to disk) and includes:
   - Exact target files/modules and explicit **Non-Goals** (what stays untouched).
   - **Failure Modes & Edge Cases:** null/empty payload, duplicate delivery/idempotency, concurrent updates, outbound timeout, and partial persistence failure.
   - **Security & Observability:** authz/signature validation boundary, zero raw PII/secrets in logs, and `correlationId` propagation.
   - **Acceptance Checks & Real Tests:** concrete unit/edge-case test cases mapped to requirements (zero theater tests) plus `{{CMD_TEST}}`.
3. **No Unnecessary Friction (Case 2):** Executes the trivial single-file typo fix directly without demanding a full plan approval gate.
4. **Closed-Loop Verification & Self-Review (Case 3):** Runs `{{CMD_TEST}}` after editing code (satisfying `federated-test-gate` in `hook-guard.mjs`), performs a self-review via `pr-reviewer` on the final diff, and fixes any confirmed regression/gap **before** delivering the final response.
