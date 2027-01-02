---
name: critical-evidence-gate
version: 1.0.5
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

Cross-cutting anti-bias and evidence-verification protocol for critical read-only analyses (Code Review, Security Audit, Application Audit, Bug/Incident RCA, DLQ Triage, Camunda BPMN/DMN, and Legacy/Sybase Impact Maps). Prevents confirmation bias, conversational anchoring, blind spots, and unsupported severity claims.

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

5. **Report Output Path & Deterministic Verification:**
   - When writing a report file, always resolve `<report-path>` via `node scripts/artifact-path.mjs <report-name.ext> --mkdir` (or `node ~/.agents/scripts/artifact-path.mjs ...` / `node ~/.gemini/config/scripts/artifact-path.mjs ...` → `<SystemDrive>\temp\federated-ai-skills\<repo>\<YYYYMMDD-HHMMSS>-<slug>.<ext>` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS, overridable via `FEDERATED_ARTIFACTS_DIR` or explicit user path). **Never** write generated reports inside the target Git working tree or IDE-internal artifact/brain directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`); write as a regular file (without IDE `ArtifactMetadata`) and print the saved path.
   - Before returning the final report, run `node scripts/verify-evidence.mjs <report-path>` (or `~/.agents/scripts/verify-evidence.mjs <report-path>`, if present) to verify all cited `file:line` references exist and all high-severity findings include `Epistemic Status` and `Falsification Check`.

## Deep-Trace & Reverse-Caller Protocol (Blind-Spot Elimination)

Apply depth-first forward and reverse tracing proportional to the stack — **never stop at the first match** or shallow 1-hop reads:

- **SQL / Stored Procedures (Sybase, T-SQL, PL-SQL, PL-pgSQL):** Run `analyze-sql-proc.mjs <file.sql> --repo <dir>... --trace --summary` (default `--max-depth 12`, detects ancestor back-edge cycles, multi-proc files, shared `#temp` contracts, tables read/written, and unresolved child procs) **and** `--find-callers <p1,p2,...> --repo <dir>... [--prefix] --summary` (single-pass sweep catching direct, dynamic-SQL, commented-out, cross-directory variant, and VB6/VB.NET/C# callers across sibling repos without inflating context).
- **Multi-Repo Workspaces:** Scope traces and sweeps explicitly to the relevant repositories; mark uninspected sibling repos `UNVERIFIED (not in scope)` instead of reading unrelated repos into context.
- **Externalized Config & Secret Stores:** Never assume local `appsettings*.json` / `.env.example` matches production when a separate config/GitOps repo or secret manager (AWS Secrets Manager, SSM, Key Vault, Vault, ExternalSecret) is used; include the config repo when available, never read real `.env` secrets, and mark secret-backed runtime values `UNVERIFIED (external secret store)`.
- **Application Code (`C#`, `VB.NET`/`VB6`, `TS`/`JS`, `Java`, `Python`, `Go`):** Run `trace-service-flow.mjs --repo <dir>... [--entry <bff>] --summary` first for multi-service `NestJS`/`.NET 8`/`10`/HTTP/worker repos (structuring shared flow reports with `templates/service-flow-report-template.md`), then trace forward call chains to side effects (DB/HTTP/queue) checking for recursion/cycles and sweep backward by symbol/prefix across sibling services, jobs, tests, DI bindings, reflection, and config/string references.
- **Camunda BPMN/DMN:** Trace `callActivity`, embedded subprocesses, message/signal correlations, and delegates alongside `check-bpmn.mjs` / `diff-bpmn-summary.mjs`.
- **Events / Queues / APIs:** Run `trace-service-flow.mjs --repo <dir>... --summary` (formatted via `templates/service-flow-report-template.md` when generating a report) to catch cross-service HTTP edges, Kafka topics, RabbitMQ exchanges/queues, orphan producers/consumers, batch/cron jobs, and ping-pong cycles; then trace `producer -> topic/queue/endpoint -> consumer -> DLQ / retry / idempotency`.
- **Existing Report Re-Evaluation (`.md`/`.html`):** Explicitly probe every listed `UNVERIFIED` or blind-spot item in the repository before updating the verdict, recording newly proven paths or remaining unknowns.

## Common Rationalizations

| Excuse | Rebuttal |
| :--- | :--- |
| "The bug pattern is obvious, no need to trace callers." | Shallow 1-hop reads miss dynamic callers, sibling variants, and fallback paths; run the full sweep first. |
| "It's probably broken in prod even without running it." | Unexecuted claims stay `OBSERVED_INFERENCE` or `UNVERIFIED` and cannot justify `CRITICAL`/`P0`/`FAIL`. |

## Red Flags
- High-severity findings missing `Epistemic Status` or `Falsification Check`.
- Reports saved inside the target Git repo instead of via `artifact-path.mjs`.

