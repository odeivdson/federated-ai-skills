# Getting Started — Squad 5-Minute Guide

Quick-start guide for hybrid squads (developers + AI agents) using `federated-ai-skills`.

## 1. Install, Verify Hooks & Update Locally
```bash
node scripts/install-global.mjs --all --no-mcps
node scripts/doctor.mjs                       # verifies installed IDE hooks (ide-hooks) & MCP policy
# Later, check for catalog updates or inspect hook interventions:
node ~/.agents/federated-update.mjs --check-only
node ~/.agents/scripts/hook-guard.mjs --stats
```
After installation, devs don't need to memorize CLI flags — just ask `engineering-orchestrator` in plain language (e.g., *"show my latest report"*, *"check my hooks and environment health"*, or *"show hook block stats"*).

For team repositories (including **Visual Studio 2022/2026**, **JetBrains Rider**, and CI PR gates), copy `templates/pre-commit-hygiene.template` and `templates/ci-hygiene-gate-*.yml.template`, or run `export-ide.mjs --include-hooks` (see the Lifecycle Hooks Matrix in `README.md`).

## 2. Five Daily Copy-Paste Prompts

1. **Feature / Bugfix (Contract-First):**
   > Act as `engineering-orchestrator`. Plan and implement `<describe feature/fix>` anchored on `contracts/` with unit/edge-case tests (`>=90%` real coverage, zero theater tests) and summarize the diff for `pull_request_template.md`.
2. **PR Review (Evidence-Only):**
   > Act as `engineering-orchestrator` and review `<PR URL or branch>`. Run `pr-reviewer` (and `security-auditor` if auth/contracts change) with blind context isolation, reporting each subagent's isolation mode and `file:line` evidence.
3. **Local Evidence Pack + Jira/Xray:**
   > Act as `engineering-orchestrator` using `local-evidence-pack` for `<JIRA-KEY or current branch>`. Save artifacts under `<SystemDrive>\temp\federated-ai-skills\<repo>\evidences\<JIRA-KEY>\local\` (Linux/macOS: `/tmp/...`), ask before creating missing Jira cards or missing/partial Xray tests (full-Story scope), and mark remote checks `UNVERIFIED (deferred: environment evidence)`.
4. **Camunda BPMN/DMN Audit:**
   > Act as `camunda-bpmn-authority` on `<file.bpmn>`. Confirm production engine version (C7 vs. C8/Zeebe), run `node scripts/check-bpmn.mjs <file.bpmn>`, audit scripts/DMN/transactions, and separate execution changes from `BPMNDI` visual diffs.
5. **Proactive Service Health Audit:**
   > Act as `engineering-orchestrator` and run `proactive-app-audit` + `security-auditor` in read-only mode on this repository. Save the report via `artifact-path.mjs` under `<SystemDrive>\temp\federated-ai-skills\<repo>\` (Linux/macOS: `/tmp/...`) and output the 7-pillar scorecard and prioritized `P0`–`P3` roadmap grounded in observed `file:line` evidence.
