---
name: critical-evidence-gate
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime stack
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CMD_TEST
      default: "Run the repository's existing automated test suite"
---

# Critical Evidence Gate

Cross-cutting anti-bias and evidence-verification protocol for critical read-only analyses (Code Review, Security Audit, Application Audit, Bug/Incident RCA, and DLQ Triage). Prevents confirmation bias, conversational anchoring, and unsupported severity claims.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and `{{CTX_CONTRACTS_DIR}}` if relevant to the inspected artifacts.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved or safely inferred.
4. **Evidence-Only Rule:** Never cite uninspected files, fabricated callers, or unexecuted test results.

## Anti-Bias Execution Protocol

1. **Blind Context Isolation (Zero Anchoring):**
   - When dispatched to an independent subagent, provide **only** raw artifacts (`git diff`, full inspected files, `{{CTX_CONTRACTS_DIR}}`, logs/telemetry, and `{{CMD_TEST}}` output). Omit author rationale, PR summaries, or prior hypotheses.
   - If the runtime does not support subagent isolation, explicitly record `Context Isolation: SINGLE_SESSION_FALLBACK` in the report.

2. **Evidence Ledger (Facts Before Conclusions):**
   - Collect raw observations (`file:line`, command exit codes, log lines, read-only DB results) before stating any verdict or root cause.

3. **Competing Hypotheses & Falsification Check:**
   - **Bugs / Incidents / RCA:** Formulate at least **2 competing hypotheses** and document the disconfirming check that ruled out each rejected hypothesis.
   - **Code Reviews / Audits:** For every candidate finding, document a **Falsification Check** (e.g., upstream validation, caller guard, middleware, DB constraint, or existing test inspected to rule out a false positive).

4. **3-Tier Epistemic Classification:**
   - `PROVEN`: Directly reproduced via `{{CMD_TEST}}`/command output or deterministic trace of the full call path.
   - `OBSERVED_INFERENCE`: Pattern directly observed in code or logs, without runtime execution or full caller verification.
   - `UNVERIFIED`: Not inspected or not executed.
   - **Hard Gate:** `UNVERIFIED` items **must never** justify `CRITICAL`, `P0`, `FAIL`, `REQUEST_CHANGES`, or a confirmed `Root Cause`.

5. **Deterministic Report Verification:**
   - Before returning the final report, run `node scripts/verify-evidence.mjs <report-path>` (if present) to verify all cited `file:line` references exist and all high-severity findings include `Epistemic Status` and `Falsification Check`.
