---
name: local-evidence-pack
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target service/repo name
    - key: CMD_TEST
      description: Command to execute automated unit and integration tests
  optional:
    - key: PROJECT_STACK
      default: "Infer stack from repository manifests"
    - key: CMD_BUILD
      default: "Run the repository's build or type-check command if configured"
    - key: CMD_LINT
      default: "Run the repository's lint or static-analysis command if configured"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
---

# Local Evidence Pack

Collect reproducible, strictly local verification evidence for a Jira Story or PR in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`), map coverage against linked Xray test scenarios, and optionally attach the verified summary back to the Jira card under human approval.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` (if present) and inspect `{{CTX_CONTRACTS_DIR}}` when contracts are touched.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults in the final summary.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Evidence-Only Rule (`critical-evidence-gate`):** Never invent test counts, hashes, logs, Xray IDs, or `PASS`/`FAIL` statuses. Mark any check requiring live API, staging auth, observability, database, or UI cross-testing as `UNVERIFIED (deferred: environment evidence)`.

## Evidence Directory Convention

- **Default Output Path:** `<SystemDrive>\temp\federated-ai-skills\<repo>\evidences\<JIRA-KEY>\local\` on Windows (`/tmp/federated-ai-skills/<repo>/evidences/<JIRA-KEY>/local/` on Linux/macOS), keeping all evidence centralized with other generated reports outside the Git working tree. Override via `FEDERATED_ARTIFACTS_DIR` or prompt.
- **Custom Override:** If the user specifies a different base directory (e.g., via prompt or local workspace instruction), write to `<CUSTOM_DIR>/evidences/<JIRA-KEY>/local/` and record the exact resolved path in `summary.md`.
- **No Jira Key Yet:** Temporarily use `<branch-slug>` until the user confirms creating or linking a Jira card.

## Execution Rules

1. **Local Execution Boundary (No External Runtime Queries):**
   - Collect only what is verifiable locally on this machine/repository (`git status`, `git diff --stat`, `{{CMD_BUILD}}`, `{{CMD_LINT}}`, `{{CMD_TEST}}`, real coverage reports, and local contract/static checks).
   - Do **not** query observability, messaging brokers, databases, or staging APIs during this step.
   - Jira/Xray access is limited to reading story criteria/tests (`.ai/active-story.md` first, then `mcp-jira` read-only) and, after explicit human approval, updating the card with verified local evidence.
2. **Anti-Theater & Regression Guard:**
   - Flag any coverage/static-analysis suppressions (`[ExcludeFromCodeCoverage]`, `istanbul ignore`, `c8 ignore`, `pragma: no cover`, `NOSONAR`, `@SuppressWarnings`) or theater tests in touched files.
   - Run `pr-reviewer` (and `security-auditor` if auth, contracts, or parameterization changed) in blind read-only mode when available, explicitly recording `BLIND_SUBAGENT` or `SINGLE_SESSION_FALLBACK`.

## Execution Steps

1. **Load Jira Story & Xray Context (Local-First):**
   - Check `.ai/active-story.md` first; otherwise extract the Jira key from the branch name or user prompt and read via `mcp-jira` (`jira_get_issue`, `jira_get_epic_tree`, `xray_get_tests_for_story`).
   - **Missing Card Gate:** If no Jira card exists or no key can be resolved, **stop and inform the user**, asking whether to:
     - create a new Story/Task card (`jira_create_issue` following `templates/jira-story-template.md` or `templates/jira-task-technical.md`; for Story + subtasks in batch, use `templates/jira-sync-plan.template.json` with `scripts/jira-sync.mjs` dry-run preview before `--apply`), or
     - continue with `<branch-slug>` without updating Jira.
   - **Missing / Partial Xray Tests Gate:** If the Jira card exists but `xray_get_tests_for_story` returns no linked tests — or returns tests that do **not** cover every acceptance criterion / edge case — **stop and ask the user** whether to create the missing Xray tests before collecting evidence.
     - When confirmed, draft and create **only the missing tests needed to cover the full Story** (avoiding duplicates of existing Xray tests) — covering local unit/integration **and** environment-dependent scenarios such as API/contract, `correlationId`, authenticated staging flows, negative/edge cases, and UI/cross-tests, **never only the locally executable tests** — structured with `templates/xray-test-base.md` and `templates/xray-test-cases.md` via `xray_create_test` (presenting the proposed test list for confirmation before writing).
     - Immediately after creating the Xray tests, proceed to Step 2 to collect local evidence (marking non-local Xray scenarios as `UNVERIFIED (deferred: environment evidence)`).
2. **Locate Relevant Tests & Execute Local Verification:**
   - Map modified files and acceptance criteria to existing unit/integration tests and Xray test cases (`templates/xray-test-cases.md`).
   - Run `{{CMD_BUILD}}`, `{{CMD_LINT}}`, `{{CMD_TEST}}`, and local coverage/contract checks as applicable. Use `test-edge-cases` if critical regression paths lack tests.
   - **Real-Path Smoke Check:** When runnable locally without live staging dependencies, exercise the modified endpoint/CLI/handler once with one valid and one invalid input (recording observed output); otherwise explicitly tag it `UNVERIFIED (deferred: environment evidence)`.
   - When JUnit XML or `.trx` test reports are generated, parse them deterministically via `node scripts/parse-test-results-xray.mjs --input <report>` (or `~/.agents/scripts/parse-test-results-xray.mjs` outside this repo) instead of counting manually.
   - Keep raw logs concise by compacting verbose build/test/CI output via `node scripts/log-digest.mjs <log-file>` (falling back to `~/.agents/scripts/log-digest.mjs`), and **mask secrets, tokens, cookies, passwords, and raw PII** before writing any file under the evidence directory or pasting summaries into PRs/Jira.
3. **Generate Local Evidence Artifacts:**
   - Write `<evidence-dir>/summary.md` containing:
     - Metadata: `Jira Story`, `Branch/Commit`, `Risk Tier`, `Context Isolation` (`BLIND_SUBAGENT | SINGLE_SESSION_FALLBACK`), `Local Evidence Status` (`PASS | FAIL | PARTIAL`), and `Evidence Path`.
     - Table of executed local commands (`{{CMD_BUILD}}`, `{{CMD_LINT}}`, `{{CMD_TEST}}`, coverage) with observed summaries.
     - Quick mapping to Xray scenarios (`PROVEN locally` vs. `UNVERIFIED (deferred: environment evidence)`).
     - Explicit list of pending environment checks (live API/integration, `correlationId`, authenticated staging actor, UI/cross-test).
   - Save concise raw logs/tails alongside `summary.md` (only failures or compact summaries).
   - Include a ready-to-paste block aligned to `templates/pull_request_template.md` respecting the PR risk tier.
   - Update `.ai/pipeline-state.md` (via `templates/pipeline-state-template.md`) when run inside a 3+ step pipeline.
4. **Optional Jira Card Evidence Update (Human-Gated):**
   - Before calling `jira_update_technical_notes` (or any Jira update), fetch and compare the remote card (`jira_get_issue`) against the corresponding local template (`templates/jira-story-template.md`, `templates/jira-task-business.md`, `templates/jira-task-technical.md`, `templates/xray-test-base.md`, or `templates/xray-test-cases.md`).
   - If the remote card does **not** follow the local template, **stop and ask the user** whether to adapt it to the local template or use the remote card's own structure as the model.
   - Present a concise preview of the evidence update (observed status, command table summary, local evidence path, and `UNVERIFIED (deferred: environment evidence)` list) and **wait for explicit human confirmation** before writing to Jira/Xray (`jira_update_technical_notes`, `xray_create_test_execution`).
5. **Final Output:**
   - Return only the executive summary, the resolved path to the generated local evidence artifacts, the isolation mode used per subagent, and the pending environment items (`UNVERIFIED (deferred: environment evidence)`).
