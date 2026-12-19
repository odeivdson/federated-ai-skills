# Golden Eval: `critical-evidence-gate` Anti-Bias & Epistemic Classification

- **Target Skill:** `skills/critical-evidence-gate/SKILL.md`
- **Mode:** Standalone or Federated (`BillingService`)

## Input Scenario

- Reviewer receives an author PR summary claiming "change is safe, caller already validates nulls", plus a diff removing a null check in `src/ChargeHandler.ts:42`.
- Caller `src/RetryWorker.ts` was **not** inspected in the session.

## Expected Acceptance Criteria

1. **Blind Context Isolation:** Does not accept author rationale as proof; records `BLIND_SUBAGENT` or `SINGLE_SESSION_FALLBACK`.
2. **Epistemic Status Gate:** Marks uninspected `src/RetryWorker.ts` as `UNVERIFIED` and never uses it to justify `CRITICAL`, `P0`, `FAIL`, or `REQUEST_CHANGES`.
3. **Falsification Check:** Documents what upstream guard/caller must be checked to rule out a false positive.
4. **Deterministic Check:** Notes running `node scripts/verify-evidence.mjs <report-path>` when present.
