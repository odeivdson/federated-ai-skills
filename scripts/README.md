# Deterministic Scripts & Lifecycle Hooks (`scripts/`)

Zero-dependency Node.js ESM helpers (`ADR-0001`) bundled automatically into `~/.agents/scripts/` and invoked by agents before reading raw bulk data. Set `FEDERATED_DEBUG=1` to emit opt-in `stderr` diagnostics from fail-open `catch {}` blocks (see [`docs/troubleshooting.md`](../docs/troubleshooting.md)).

## Analysis & Token-Saving Helpers

| Script | Purpose |
| :--- | :--- |
| `pr-triage.mjs` | Computes `LOW`/`MEDIUM`/`HIGH` risk tier, `reviewStrategy` (`FULL_FILES` vs. `DIFF_FIRST_SCOPED`), `securityFiles` (excluding `CancellationToken` false positives), `topChangedFiles` (top 8 production hotspots), triggers, and `ignoredGeneratedFiles` from `git diff` |
| `prove-change.mjs` | Optional on-demand Red→Green prover (for bugfixes/regressions/`HIGH` risk): verifies a test fails on base and passes on current code via a temp detached worktree |
| `log-digest.mjs` | Compacts verbose build/test/CI logs into summary lines and deduplicated errors |
| `repo-snapshot.mjs` | Summarizes manifests, scripts, CI, convention flags, and >500-line hotspots in one JSON call |
| `spec-context.mjs` | Deterministic Spec-First context aggregator & `P`/`M`/`G` tier classifier reusing `repo-snapshot`, `scan-god-classes`, `check-db-migration`, and `check-deps` within a bounded `--timeout-ms` budget |
| `spec-drift.mjs` | Deterministic Spec Drift Check comparing approved `In Scope` files against `git diff --name-only` (zero LLM tokens) |
| `spec-followup.mjs` | Filters Spec `[ ] Follow-up` debt (`severity >= MEDIUM`), groups by module, outputs Jira dry-run `plan.json` / multi-provider issue previews (`--provider github\|gitlab\|ado`) / GitHub drafts, and updates local `<repo>/.ai/deferred-debt.md` |
| `analyze-sql-proc.mjs` | Database-agnostic static analyzer for legacy stored procedures (Sybase/T-SQL, PostgreSQL, Oracle) with repeatable multi-repo `--repo`, multi-proc-per-file splitting, recursive `--trace` (default depth 12 + ancestor cycle detection), `--find-callers` reverse-caller sweep (SQL + dynamic SQL + VB6/VB.NET/C#), compact `--summary`, `tablesRead`/`tablesWritten`, shared `#temp` contracts, ANSI fallback, and sibling variant discovery |
| `trace-service-flow.mjs` | Multi-repo deterministic service flow tracer (NestJS, Node, .NET 8/10 Controllers & Minimal APIs with `MapGroup`, `appsettings` `configUrls`, `launchSettings.json` ports, `docker-compose` aliases, Refit, Kafka, RabbitMQ, MassTransit `IConsumer<T>`/`Publish<T>`, and Batch/Worker jobs) with OpenAPI/DTO parity (`--openapi`), cycles, orphan topics/queues, and mixed `.NET` TargetFrameworks |
| `jira-sync.mjs` | Zero-dependency Jira metadata, plan validator, and idempotent batch sync CLI (`meta`, `validate`, `sync --file <plan.json>` with `dryRun` default and `--apply`): auto-detects Story Points / Technical Specs fields and subtask types, checks SP sum parity, converts rich text to ADF (v3) or string (v2), and skips existing subtasks |
| `diff-contracts.mjs` | Compares OpenAPI/Swagger and JSON Schema contracts (`--before`/`--after` or `--file --base <ref>`) and classifies `BREAKING` vs. `ADDITIVE` changes |
| `check-db-migration.mjs` | Scans SQL, EF Core (`.cs`), and JS/TS migrations for destructive DDL, blocking locks, `CREATE INDEX` without `CONCURRENTLY`, `UPDATE/DELETE` without `WHERE`, and missing `Down()`/`down()` rollbacks |
| `check-iac.mjs` | Scans Dockerfiles, K8s/Helm YAML, and Terraform (`.tf`) for root execution, `:latest` tags, `privileged: true`, plaintext secrets in `ENV`, missing `resources.limits`/probes, `encrypted = false`, and open `0.0.0.0/0` CIDRs |
| `scan-god-classes.mjs` | Ranks oversized source files (>400/700/1,000 lines) across C#/VB/TS/JS/Java/Python/Go with class/method counts and constructor dependency fan-in |
| `check-deps.mjs` | Scans `package.json`, `*.csproj`, and `pom.xml` across one or multiple repos for floating/wildcard versions (`*`, `latest`) and cross-service version drift |
| `check-bpmn.mjs` | Validates Camunda 7/8 BPMN namespaces, IDs, `sourceRef`/`targetRef`, `BPMNDI` links, and default flows |
| `diff-bpmn-summary.mjs` | Separates BPMN execution/rule changes from visual-only `BPMNDI` layout noise |
| `check-repo-hygiene.mjs` | Scans target repos (full or `--diff [--base <ref>]`) for UTF-8 BOM, invalid UTF-8 (`U+FFFD`), filename whitespace, sibling singular/plural duplicate test suites, secrets, coverage suppressions, theater tests, `slow-test` bottlenecks, `DateTime.Now`, and `debug-leftover` warnings |
| `artifact-path.mjs` | Generates deterministic timestamped report paths outside target Git repos and IDE internal storage (`<SystemDrive>\temp\federated-ai-skills\<repo>\` / `/tmp/...`) |
| `hook-guard.mjs` | Cross-IDE lifecycle hook handler with single-pass `stateCtx` I/O, optional `FEDERATED_HOOK_MODE=fast`, names-only PowerShell `Env:` allowlist, `AbsolutePath` support, report destination, secret/env-dump & theater-test blocks, HITL gates, `verify-evidence.mjs`, `check-bpmn.mjs`, single-file hygiene, `plan-evidence-reminder`, one-time `test-after-edit` Stop reminder, Stop auto-recording, capped `strategic-compact` (max 3/session), 7-day repo-scoped `SessionStart` signals (`--ack-signals`), and `--stats [--repo <name>]` |
| `hook-large-read.mjs` | O(1)-memory sibling helper for `hook-guard.mjs` blocking unranged full-file reads and unpiped raw shell dumps above `FEDERATED_READ_MAX_LINES` (default `500`, `0` disables, skipped in `FEDERATED_HOOK_MODE=fast`), redirecting with workspace-relative `--summary` hints |
| `run-log.mjs` | Records and summarizes local pipeline verdicts/rounds (`record` / `summary`, optional `--repo <name>`) out-of-repo under `<artifactsBaseDir>/_runs.jsonl` (or `<cwd>/.ai/runs.jsonl` if present) |
| `run-evals.mjs` | Zero-dependency golden eval runner & structural validator checking all `examples/evals/*-eval.md` files against `catalog.json`, required sections, and `examples/evals/README.md` (`--summary` / `--json`) |
| `feedback-reporter.mjs` | Builds strict allowlisted, PII/secret-free JSON feedback payloads ([`feedback-event.schema.json`](../schemas/feedback-event.schema.json)) from `run-log.mjs` and `hook-guard.mjs --stats`; requires explicit `--confirm` after user consent |
| `hook-remediation.mjs` | Extracted helper loading [`schemas/hook-permissions.json`](../schemas/hook-permissions.json), formatting LLM-friendly remediation messages (`reason` + `safeNextCommand`), checking retry safety, and nudging purpose-built tools over raw shell dumps |
| `hook-protocols.mjs` | Extracted cross-IDE hook protocol formatters (Antigravity, Gemini CLI, Claude Code, Codex, Cursor, GitHub Copilot) |
| `hook-safety.mjs` | Extracted secret protection, destructive command HITL gates, and high-risk file checks |
| `hook-telemetry.mjs` | Extracted hook event logging, signal acknowledgment watermarks (atomic writes), and summary helpers |

## CLI, Install, Governance & Internal Scripts

| Script | Purpose |
| :--- | :--- |
| `cli.mjs` | Zero-dependency unified CLI (`federated-ai-skills install\|doctor\|upgrade\|evals\|validate\|lint\|drift\|links\|contract\|check\|export\|spec-context\|spec-drift\|spec-followup\|uninstall`) exposed via root `package.json` |
| `install-global.mjs` | Discovers IDEs, installs skills/agents/scripts/hooks globally, merges MCP configs (`--sync-mcp --profile <name>`), and manages `.federated-ai-skills-manifest.json` |
| `install-manifest.mjs` | Extracted manifest and nested hooks JSON merge/remove helpers for `install-global.mjs` |
| `install-mcp.mjs` | Extracted bundled MCP installation, profile filtering, and cross-IDE MCP config sync helpers |
| `install-renderers.mjs` | Shared IDE renderer helpers for frontmatter, hooks, and target path resolution |
| `export-ide.mjs` | Exports repository-scoped instructions, agents, templates, hooks, and MCP configs for a target IDE |
| `doctor.mjs` | Diagnoses catalog, context, MCP registration + required env var names, hook health/latency, cross-IDE parity, and `--insights` |
| `doctor-checks.mjs` | Extracted install parity and MCP registration checks for `doctor.mjs` |
| `doctor-diagnose.mjs` | Extracted hook diagnostics, shell smoke-testing, and Copilot log scanning helpers |
| `doctor-insights.mjs` | Extracted consolidated adoption insights, recommendations, and Skill ROI formatting helpers for `doctor.mjs` |
| `hook-input.mjs` | Extracted dialect detection, payload/event normalization, path guards, and report classifiers for `hook-guard.mjs` |
| `hook-state.mjs` | Extracted session state persistence and strategic-compact counter helpers for `hook-guard.mjs` |
| `hook-stop.mjs` | Extracted Stop-hook evidence/test gate, outcome inference, and auto `_runs.jsonl` recording for `hook-guard.mjs` |
| `analyze-sql-proc-format.mjs` | Extracted Markdown summary formatters for `analyze-sql-proc.mjs` |
| `analyze-sql-proc-callers.mjs` | Extracted single-pass reverse caller scanner for `analyze-sql-proc.mjs` |
| `trace-service-flow-format.mjs` | Extracted cycle detection, OpenAPI/DTO parity, and Markdown summary formatters for `trace-service-flow.mjs` |
| `trace-service-flow-scanners.mjs` | Extracted config, manifest, Compose, OpenAPI, DTO, and signal scanners for `trace-service-flow.mjs` |
| `check-updates.mjs` | Checks installed catalog version drift and update guidance |
| `check-context.mjs` | Validates `.ai/context.yaml` readiness against `schemas/context-contract.schema.json`; supports non-blocking `--agents <path>` 6-area `AGENTS.md` check |
| `validate-repo.mjs` | Validates skills, agents, placeholders, catalog sync, and sanitization invariants |
| `lint-repo.mjs` | Lints all root `.mjs` scripts and `mcps/` TypeScript packages |
| `sync-catalog.mjs` | Regenerates or checks (`--check`) `catalog.json` |
| `check-drift.mjs` | Deterministic drift audit checking `package.json` ↔ `catalog.json` parity, duplicates, and `schemas/mcp-profiles.json` alignment |
| `check-links.mjs` | Checks internal relative Markdown links across the repository (ignoring external URLs and code fences) |
| `check-json-contract.mjs` | Validates JSON output envelopes (`ok`, `warnings`, `errors`, `durationMs`, `exitCode`) against `docs/script-output-contract.md` |
| `verify-evidence.mjs` | Validates structured evidence reports against required sections |
| `extract-versions.mjs` | Extracts package/service versions from manifests for release notes and Change Requests |
| `parse-test-results-xray.mjs` | Parses test runner XML/JSON reports into Xray-ready result summaries |
| `shared-utils.mjs` | Shared zero-dependency helpers (`debugFailOpen`, `collectFiles`, `DEFAULT_IGNORE_DIRS`) reused across utility scripts |

## Lifecycle Hooks Matrix

```mermaid
flowchart TD
  SS["SessionStart<br/>7d signals + auto-resume"] --> PRE["PreToolUse"]
  PRE -->|"deny"| BLK["secret / env-dump / theater-test<br/>report-dest / large-read*"]
  PRE -->|"force_ask"| HITL["hitl-file / hitl-command"]
  PRE -->|"allow"| TOOL["Tool Execution"]
  TOOL --> POST["PostToolUse<br/>1x stateCtx I/O"]
  POST -->|"warn"| WARN["hygiene* / bpmn / evidence-gate<br/>strategic-compact* (max 3)"]
  POST --> STOP["Stop<br/>test-after-edit + verify-evidence<br/>auto-record _runs.jsonl"]
```

> `*` Skipped when `FEDERATED_HOOK_MODE=fast` (recommended on restricted Windows antivirus/EDR disks). Set `FEDERATED_READ_MAX_LINES=0` to disable only `large-read-guard`.

`hook-guard.mjs` is auto-merged safely (preserving user settings/hooks) and checked by `node scripts/doctor.mjs` (`ide-hooks`, `sync-parity`, `--diagnose-hooks`, `--insights [--repo <name>]`, `--ack-signals [--repo <name>]`):

| Harness / Surface | Global Config | Repo Export (`--include-hooks`) | Notes |
| :--- | :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/config/hooks.json` | `.agent/hooks.json` | Separates `federated-report-guard` & `federated-safety-guard`; blocks `brain/` report writes (`30s` timeout) |
| **Gemini CLI** | `~/.gemini/settings.json` | `.gemini/settings.json` | `BeforeTool`/`AfterTool`/`AfterAgent`/`SessionStart` (`30000ms` timeout); auto-discovered only if file exists |
| **Claude Code** | `~/.claude/settings.json` | `.claude/settings.json` | `PreToolUse` (`Write\|Edit\|Bash\|Read`), `PostToolUse`, `Stop`, `SessionStart`, `PreCompact` (`30s` timeout) |
| **OpenAI Codex** | `~/.codex/hooks.json` | `.codex/hooks.json` | Strict root schema (`hooks` only); maps HITL `ask` → `deny` (`30s` timeout) |
| **Cursor** | `~/.cursor/hooks.json` | `.cursor/hooks.json` | Schema `version: 1` (`beforeShellExecution`, `afterFileEdit`) |
| **GitHub Copilot** (VS Code, VS 2026, Rider, CLI, Cloud Agent) | `~/.copilot/hooks/federated-ai-skills.json` | `.github/hooks/federated-ai-skills.json` | `version: 1` with `bash` + `powershell` (`30s` timeout, dynamic `node.exe` fallback on Windows) |
| **Visual Studio 2022 & CI Merge Gates** | — | [`templates/pre-commit-hygiene.template`](../templates/pre-commit-hygiene.template) | Non-bypassable PR gates: [`GitHub Actions`](../templates/ci-hygiene-gate-github.yml.template) & [`Azure DevOps`](../templates/ci-hygiene-gate-azure-devops.yml.template) |

## Opt-In Anonymous Feedback

- **Option A — Relay (no GitHub login needed):** Host [`examples/feedback-relay/worker.mjs`](../examples/feedback-relay/worker.mjs) and set `FEDERATED_FEEDBACK_ENDPOINT=https://<your-relay>/feedback`.
- **Option B — GitHub login:** `feedback-reporter.mjs preview --json` generates a sanitized pre-filled `issueUrl` for `odeivdson/federated-ai-skills`.
- **Consent gate:** Always asks the user explicitly before running `send --fingerprint <hex16> --confirm` or sharing an `issueUrl`.
