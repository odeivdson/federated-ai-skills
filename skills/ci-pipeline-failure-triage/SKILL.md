---
name: ci-pipeline-failure-triage
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, build tool, and CI runner environment
    - key: CMD_TEST
      description: Local test command to reproduce the CI failure
  optional:
    - key: CMD_BUILD
      default: "Run the repository build/compile command"
    - key: CMD_LINT
      default: "Run the repository lint/format command"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
---

# CI Pipeline Failure Triage

Diagnose failed CI/CD build, lint, test, or packaging steps from observed logs and propose the minimal, evidence-backed fix.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and the relevant CI workflow files (e.g., `.github/workflows/`, `.gitlab-ci.yml`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** guess CI environment variables or hidden runner state not present in logs or workflow definitions.

## Execution Steps

1. **Isolate First Failing Step:**
   - Compact verbose CI logs first via `node ~/.agents/scripts/log-digest.mjs <log-file>` (preferring repo `scripts/log-digest.mjs`) to isolate deduplicated errors without flooding context.
   - Extract the exact failing command, exit code, stack trace, or assertion from the CI log.
   - Classify the failure: `Compile/Type`, `Lint/Format`, `Unit/Integration Test`, `Dependency/Lockfile`, `Env/Secret`, or `Flaky/Timeout`.
2. **Reproduce Locally:**
   - Run the matching local command (`{{CMD_BUILD}}`, `{{CMD_LINT}}`, or `{{CMD_TEST}}`) to confirm reproduction before editing.
3. **Minimal Fix, Regression Test & Verification:**
   - Apply the smallest targeted fix without relaxing assertions, disabling lint rules, or skipping tests.
   - **Every Fix Becomes a Regression Test:** For code/logic bugs, ensure a focused automated test reproduces the failure before (or with) the fix — optionally verified Red→Green via `scripts/prove-change.mjs` when practical.
   - Re-run the failing check locally and report exact pass/fail output.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
