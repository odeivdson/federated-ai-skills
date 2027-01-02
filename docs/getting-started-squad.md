# Getting Started — Squad 5-Minute Guide

Quick-start guide for hybrid squads (developers + AI agents) using `federated-ai-skills`.

## 1. Install, Verify Hooks & Update Locally
```bash
node scripts/install-global.mjs --all --no-mcps
node scripts/doctor.mjs                       # verifies installed IDE hooks (ide-hooks), sync-parity & MCP policy
# Later, pull catalog/script updates, view consolidated adoption insights, or acknowledge curated signals:
node ~/.agents/federated-update.mjs --apply   # detects both catalogVersion bumps and script/template commits (--force to reinstall)
node ~/.agents/scripts/doctor.mjs --insights  # hooks, pipeline runs, recurring signals & cross-IDE sync parity (--repo <name> to scope)
node ~/.agents/scripts/doctor.mjs --ack-signals --repo <repo-name>
```
After installation, devs don't need to memorize CLI flags — just ask `engineering-orchestrator` in plain language (e.g., *"show my latest report"*, *"check my hooks and environment health"*, or *"show usage insights for this repo"*).

For team repositories (including **Visual Studio 2022/2026**, **JetBrains Rider**, and CI PR gates), copy `templates/pre-commit-hygiene.template` and `templates/ci-hygiene-gate-*.yml.template` (also bundled under `~/.agents/templates/`), or run `export-ide.mjs --include-hooks` (see the Lifecycle Hooks Matrix in `README.md`).

> **Vibe Coding vs. AI-Assisted Engineering (Why Tiers `P` / `M` / `G` Exist):** AI agents introduce a *lethal trifecta*: **speed** (code arrives faster than humans can review), **non-determinism** (same prompt, different output), and **cost** (pressure to skip verification). Trivial single-file tweaks (Tier **`P`**) run directly; multi-file or risky changes (Tiers **`M`** / **`G`**) route through `spec-to-plan`, explicit boundaries (`Always` / `Ask first` / `Never`), automated tests, and `spec-drift.mjs` before merging. After approval, implement **one slice at a time in a fresh session** (keeping context focused on the approved spec and target files), and **update the spec first** whenever behavior changes.

| Spec Tier | Recommended Post-Plan Execution Mode | Trade-off |
| :--- | :--- | :--- |
| **`P` (small)** | Direct inline edit + targeted check | Fastest & lowest token cost |
| **`M` (medium)** | Inline slice execution from approved plan + one fresh-context review of the branch | Balanced rigor vs. speed |
| **`G` (large/high-risk)** | Fresh subagent/session per approved slice + review after each slice | Highest rigor & isolation |

## Quick Card (One-Line Daily Prompts)

- **Post-Install Smoke Prompt (10s IDE check):** *"Confirm which orchestrator/agent rules you loaded and which hook mode is active."*
- **Plan feature:** *"Act as `engineering-orchestrator` and draft a `spec-to-plan` spec for `<feature>` before editing code."*
- **Review branch:** *"Act as `pr-reviewer` and review the current branch against `main` for production readiness with `file:line` evidence."*
- **Debug bug:** *"Investigate `<symptom>` systematically, reproduce with a failing test first, then propose the minimal fix."*
- **Audit service:** *"Run a read-only `proactive-app-audit` on this repo and summarize the top prioritized risks."*
- **Check health:** *"Run `doctor.mjs --insights` and summarize hook health, latency, and any action items."*

## 2. Eight Daily Copy-Paste Prompts (Advanced Reference)

1. **Feature / Bugfix (Contract-First):**
   > Act as `engineering-orchestrator`. Plan and implement `<describe feature/fix>` anchored on `contracts/` with unit/edge-case tests (`>=90%` real coverage, zero theater tests) and summarize the diff for `pull_request_template.md`.
2. **PR Review (Evidence-Only):**
   > Act as `engineering-orchestrator` and review `<PR URL or branch>`. Run `pr-reviewer` (and `security-auditor` if auth/contracts change) with blind context isolation, reporting each subagent's isolation mode and `file:line` evidence.
   - **Optional PR Visual Walkthrough (Tiers `M` / `G`):** for complex diffs, ask for a **disposable, self-contained HTML walkthrough** focused strictly on the changed execution flow (saved outside the Git repo via `node scripts/artifact-path.mjs <slug>-pr-walkthrough.html --mkdir` and checked with `node scripts/validate-repo.mjs --scan-file <path>`). It is a **comprehension aid only** — never a replacement for review or automated tests.
3. **Local Evidence Pack + Jira/Xray:**
   > Act as `engineering-orchestrator` using `local-evidence-pack` for `<JIRA-KEY or current branch>`. Save artifacts under `<SystemDrive>\temp\federated-ai-skills\<repo>\evidences\<JIRA-KEY>\local\` (Linux/macOS: `/tmp/...`), ask before creating missing Jira cards or missing/partial Xray tests (full-Story scope), and mark remote checks `UNVERIFIED (deferred: environment evidence)`.
4. **Camunda BPMN/DMN Audit:**
   > Act as `camunda-bpmn-authority` on `<file.bpmn>`. Confirm production engine version (C7 vs. C8/Zeebe), run `node scripts/check-bpmn.mjs <file.bpmn>`, audit scripts/DMN/transactions, and separate execution changes from `BPMNDI` visual diffs.
5. **Proactive Service Health Audit:**
   > Act as `engineering-orchestrator` and run `proactive-app-audit` + `security-auditor` in read-only mode on this repository. Save the report via `artifact-path.mjs` under `<SystemDrive>\temp\federated-ai-skills\<repo>\` (Linux/macOS: `/tmp/...`) and output the 7-pillar scorecard and prioritized `P0`–`P3` roadmap grounded in observed `file:line` evidence.
6. **Parallel Tasks in Isolated Worktrees (Orca or Native Git):**
   > Act as `engineering-orchestrator` using `orca-worktree-orchestration` to split `<Task A>` and `<Task B>` after freezing `contracts/`. Use `ORCA_WORKTREE` if an active Orca runtime (`orca`/`orca-ide status --json`) is available, or `GIT_WORKTREE_ISOLATED` (`git worktree add` for VS Code/JetBrains/Visual Studio), integrate changes, run tests, and report cleanup + review isolation (`BLIND_SUBAGENT` or `SINGLE_SESSION_FALLBACK`).
7. **Legacy Stored Procedure (Sybase / SQL) + VB6 / VB.NET + Management-Ready *As-Is*/*To-Be* HTML Report:**
   > Act as `engineering-orchestrator`. First run the **Git Freshness Pre-Flight** across all target repos (halt if any branch is behind remote). Load `critical-evidence-gate` and `legacy-impact-map` (`references/stored-proc-and-html-report.md` and `references/vb6-vbnet-legacy.md`). Run `repo-snapshot.mjs` and `analyze-sql-proc.mjs <file.sql> --repo <dir>... --trace --summary` plus `--find-callers <p1,p2,...> --repo <dir>... [--prefix] --summary` (single-pass sweep detecting ancestor cycles, multi-proc files, shared `#temp` contracts, 100% of call sites, `siblingVariants`, and prefix/family Ring-Fence Inventory across SQL + VB6/VB.NET; preserve VB6 `Windows-1252` encoding). Cross-check Swagger/OpenAPI parity, separate `PROVEN` (`file:line`), `OBSERVED_INFERENCE`, and `UNVERIFIED`, and generate the offline management-ready HTML report (BLUF + 3-way *As-Is* / *WIP* / *Recommended* + 6-block *Rollout & Rollback*) using `templates/interactive-report-template.html` via `artifact-path.mjs`, then draft the `spec-to-plan` Spec with its Evidence & Assumptions Ledger.
8. **Multi-Microservice / BFF (`NestJS` + `.NET 8/10`) + Kafka / RabbitMQ / MassTransit / Batch Flow:**
   > Act as `engineering-orchestrator`. Scope strictly to the relevant repositories in the workspace (mark uninspected sibling repos `UNVERIFIED (not in scope)`). Run the **Git Freshness Pre-Flight**, load `critical-evidence-gate`, and run `trace-service-flow.mjs --repo <dir>... [--entry <bff>] --summary --openapi` (add `--detail` when needed) before reading raw source files. Map endpoints (`MapGroup`, Controllers, NestJS), outbound HTTP/messaging edges (`appsettings` `configUrls`, `launchSettings.json` ports, `docker-compose` aliases, Refit, Kafka, RabbitMQ, MassTransit `IConsumer<T>`/`Publish<T>`), batch/cron jobs, canonical ping-pong cycles, orphan topics/queues, mixed `.NET` TargetFrameworks, OpenAPI/Swagger route & TS DTO casing drift, and resilience/header propagation gaps before drafting the `spec-to-plan` Spec.

## 3. Optional Parallel Worktrees with Orca (`orca.dev`)

If your squad uses **Orca** (`orca.dev`) to run multiple coding agents concurrently, skills installed globally under `~/.agents/skills/` are automatically available to Orca workspaces.

- When parallel file-modifying tasks are planned, `engineering-orchestrator` delegates branch/worktree isolation to `orca-worktree-orchestration` **only** when the CLI (`orca`, or `orca-ide` on Linux) is installed, `<orca-bin> status --json` succeeds, and the session runs inside an Orca-managed worktree (`ORCA_WORKTREE`).
- Without Orca, **VS Code**, **JetBrains/Rider**, and **Visual Studio** users can still use the intermediate `GIT_WORKTREE_ISOLATED` fallback (native `git worktree add`, only for 2+ independent write tasks—watch `.NET` `dotnet restore`/memory cost in Visual Studio), and `artifact-path.mjs` keeps reports grouped under the main repository name via `git rev-parse --git-common-dir`.
- For single-task edits or when worktree isolation is unneeded, it falls back seamlessly to `SINGLE_WORKSPACE_FALLBACK` with zero extra setup required.

## 4. Windows / Visual Studio / `nvm` Troubleshooting

- Run the compact one-screen diagnostic (no copy/paste needed):
  ```powershell
  node .\scripts\doctor.mjs --diagnose-hooks
  ```
- **Missing `node` in GUI IDE `PATH` (`nvm-windows`):** `install-global.mjs` automatically embeds a resilient fallback inside Copilot/Visual Studio hooks (`Get-Command node` -> installer `node.exe` -> `{}`), and `engineering-orchestrator` resolves `node.exe` from `$env:NVM_SYMLINK`, `$env:LOCALAPPDATA\nvm\*`, or `$env:ProgramFiles\nodejs` before skipping helper scripts.
- **Other IDEs (`claude`, `codex`, `cursor`, `gemini-cli`) on Windows with `nvm`:** Add `$env:NVM_SYMLINK` (e.g., `nvm4w\nodejs`) to User `PATH` and restart the IDE if GUI launches cannot find `node`.
- **Temporary hook bypass & cleanup:** Rename `federated-ai-skills.json` to `.disabled` and open a new chat (or restart Visual Studio); remove leftover `.disabled`/`.bak` files once healthy (flagged by `doctor.mjs`).
- **Low-overhead mode on restricted Windows disks (antivirus/EDR):** Set `FEDERATED_HOOK_MODE=fast` to skip per-read `strategic-compact` disk writes, per-edit hygiene scans, and `large-read-guard` while keeping safety/HITL gates and `Stop` checks active. Use `FEDERATED_READ_MAX_LINES=0` to disable only `large-read-guard` (default: `500` lines).

## 5. On-Demand Zero-Dependency Helpers (Token Savers)
Run directly via `node ~/.agents/scripts/<script>.mjs` (or let `engineering-orchestrator` invoke them automatically):
- `jira-sync.mjs meta --project <KEY> --json` / `sync --file <plan.json>` (dry-run default before `--apply`; plan template: `templates/jira-sync-plan.template.json`)
- `diff-contracts.mjs --file <path> --base <git-ref> --summary` (OpenAPI/JSON Schema `BREAKING` vs. `ADDITIVE`)
- `check-db-migration.mjs <file-or-dir> --summary` (destructive DDL, locks, missing `CONCURRENTLY`/`WHERE`/`Down()`)
- `check-iac.mjs [dir-or-file] --summary` (`Dockerfile`, K8s/Helm YAML, Terraform `.tf`)
- `scan-god-classes.mjs [dir] --summary` (rank >400/700/1,000-line hotspots before reading full files)
- `check-deps.mjs --repo <dir>... --summary` (floating versions & cross-service npm/NuGet/Maven drift)
