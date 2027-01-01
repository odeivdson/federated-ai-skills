# federated-ai-skills

[![Validate Repository](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml/badge.svg)](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml)
![License](https://img.shields.io/badge/License-MIT-blue)
![Layer](https://img.shields.io/badge/Layer-public--core-brightgreen)

**46 skills · 4 agents · 8 MCP servers · 32 scripts · 31 templates · 28 golden evals · 165 automated tests**

A **domain-agnostic, modular catalog of AI Skills and Agents** built for software engineering workflows—usable **100% standalone** in any single repository or composed natively with [`federated-ai-workspace`](https://github.com/odeivdson/federated-ai-workspace), without vendor lock-in or internal company context leakage.

> **Language Policy:** All catalog artifacts stay strictly in **English** (international standard). When working on a target repository, agents write proposals, reviews, and reports in the **developer's language** (see [`docs/orchestrator-guardrails.md`](docs/orchestrator-guardrails.md)).

---

## Architecture: Mechanics vs. Policy

`federated-ai-skills` enforces a strict separation between **reusable engineering mechanics** and **local domain policy**:

- **Public Core (`federated-ai-skills`):** Defines *how* to plan from specs, implement by contract, test edge cases, map legacy impact, review PRs, and curate architectural memory.
- **Local Workspace (`federated-ai-workspace`):** Supplies *what* applies locally (stacks, commands, contracts, ADRs, security/observability rules) via the official `{{NAMESPACE_KEY}}` placeholder taxonomy (`PROJECT_*`, `CMD_*`, `CTX_*`, `POL_*`).

---

## Catalog

### Skills (`skills/*/SKILL.md`)

| Skill | Purpose | Status |
| :--- | :--- | :--- |
| [`spec-to-plan`](skills/spec-to-plan/SKILL.md) | Transforms requirements and contracts into an incremental, verifiable engineering plan | `stable` |
| [`contract-driven-implementation`](skills/contract-driven-implementation/SKILL.md) | Implements changes strictly guided by input/output contracts and automated verification | `stable` |
| [`test-edge-cases`](skills/test-edge-cases/SKILL.md) | Generates unit and integration tests targeting failures, concurrency, idempotency, and boundaries | `stable` |
| [`legacy-impact-map`](skills/legacy-impact-map/SKILL.md) | Maps dependencies, couplings, side effects, and regression risks before refactoring | `stable` |
| [`skill-scaffolder`](skills/skill-scaffolder/SKILL.md) | Scaffolds new skills and agents compliant with `context-contract.schema.json` | `stable` |
| [`dlq-incident-triage`](skills/dlq-incident-triage/SKILL.md) | Diagnoses Dead-Letter Queue incidents, isolates poison pills, and checks idempotency before redrive | `stable` |
| [`adr-writer`](skills/adr-writer/SKILL.md) | Authors concise ADRs with Context, Decision, Alternatives Considered, Consequences, and FinOps | `stable` |
| [`contract-evolution-check`](skills/contract-evolution-check/SKILL.md) | Detects breaking vs. additive API/event schema changes before merge | `stable` |
| [`observability-instrumentation`](skills/observability-instrumentation/SKILL.md) | Adds structured logs, `correlationId` propagation, and metrics without PII leaks | `stable` |
| [`jira-story-alignment`](skills/jira-story-alignment/SKILL.md) | Validates branch/PR alignment against Jira Story criteria and Xray test coverage | `stable` |
| [`feature-kickoff`](skills/feature-kickoff/SKILL.md) | Reads Jira Epic/Story and drafts technical notes, subtasks, and Xray test cases | `stable` |
| [`incident-root-cause`](skills/incident-root-cause/SKILL.md) | Correlates Grafana, Dynatrace, Kibana, and read-only DB state for root-cause analysis | `stable` |
| [`change-request-prep`](skills/change-request-prep/SKILL.md) | Prepares concise Freshservice Change Requests (Executive Summary, versions, tasks, rollback) | `stable` |
| [`db-migration-safety`](skills/db-migration-safety/SKILL.md) | Validates database migrations for lock safety, expand-contract compatibility, and rollback | `stable` |
| [`api-client-resilience`](skills/api-client-resilience/SKILL.md) | Hardens outbound HTTP/gRPC clients with timeouts, idempotent retries, and circuit breakers | `stable` |
| [`security-threat-model`](skills/security-threat-model/SKILL.md) | Performs shift-left STRIDE/OWASP threat modeling across trust boundaries before coding | `stable` |
| [`ci-pipeline-failure-triage`](skills/ci-pipeline-failure-triage/SKILL.md) | Diagnoses failed CI/CD pipeline steps from observed logs and verifies minimal fixes | `stable` |
| [`postmortem-blameless-writer`](skills/postmortem-blameless-writer/SKILL.md) | Drafts blameless postmortems from incident evidence into `postmortem-template.md` | `stable` |
| [`kafka-broker-lag-triage`](skills/kafka-broker-lag-triage/SKILL.md) | Diagnoses consumer lag, rebalance storms, partition skew, and downstream backpressure | `stable` |
| [`rollback-playbook-exec`](skills/rollback-playbook-exec/SKILL.md) | Guides safe, schema-checked rollback execution and post-rollback verification | `stable` |
| [`finops-cost-guardrail`](skills/finops-cost-guardrail/SKILL.md) | Detects cloud, database, and observability cost anti-patterns in code and manifests | `stable` |
| [`dependency-upgrade-triage`](skills/dependency-upgrade-triage/SKILL.md) | Evaluates dependency updates for breaking changes, call-site impact, and tests | `stable` |
| [`performance-profiling-opt`](skills/performance-profiling-opt/SKILL.md) | Identifies and fixes N+1 queries, missing indexes, and runtime bottlenecks | `stable` |
| [`concurrency-race-audit`](skills/concurrency-race-audit/SKILL.md) | Audits concurrent handlers and persistence layers for race conditions and deadlocks | `stable` |
| [`iac-terraform-helm-review`](skills/iac-terraform-helm-review/SKILL.md) | Reviews Dockerfiles, Kubernetes, Helm, and Terraform/Bicep for security and reliability | `stable` |
| [`repo-bootstrap`](skills/repo-bootstrap/SKILL.md) | Inspects repositories to generate `.ai/context.yaml` and `AGENTS.md` from observed files | `stable` |
| [`god-class-decomposition`](skills/god-class-decomposition/SKILL.md) | Incrementally decomposes 2k+ line God Classes and patchwork services safely | `stable` |
| [`atomic-commit-hygiene`](skills/atomic-commit-hygiene/SKILL.md) | Splits mixed-responsibility changes into cohesive, single-responsibility commits | `stable` |
| [`proactive-app-audit`](skills/proactive-app-audit/SKILL.md) | Performs exploratory, evidence-based health audits across architecture, resilience, and security | `stable` |
| [`rfc-design-doc-writer`](skills/rfc-design-doc-writer/SKILL.md) | Authors RFCs / Technical Design Docs with non-goals, contracts, security, and rollback | `stable` |
| [`tech-debt-business-case`](skills/tech-debt-business-case/SKILL.md) | Translates technical debt into impact-ranked business cases and sprint-ready proposals | `stable` |
| [`cross-team-dependency-map`](skills/cross-team-dependency-map/SKILL.md) | Maps cross-squad dependencies, shared contracts, and safe multi-team deploy sequences | `stable` |
| [`release-status-briefing`](skills/release-status-briefing/SKILL.md) | Consolidates PRs, Jira, Xray, alerts, and GMUDs into an executive release briefing | `stable` |
| [`service-onboarding-guide`](skills/service-onboarding-guide/SKILL.md) | Generates an evidence-based onboarding guide with entry points, pitfalls, and setup | `stable` |
| [`executive-bluf-star`](skills/executive-bluf-star/SKILL.md) | Drafts evidence-based BLUF executive updates and STAR impact narratives | `stable` |
| [`frontend-a11y-perf-audit`](skills/frontend-a11y-perf-audit/SKILL.md) | Audits frontend apps for WCAG accessibility, web performance, and UI contracts | `stable` |
| [`oncall-shift-handoff`](skills/oncall-shift-handoff/SKILL.md) | Generates an evidence-based on-call shift handoff for alerts, deploys, and DLQs | `stable` |
| [`tl-mentoring-feedback`](skills/tl-mentoring-feedback/SKILL.md) | Turns recurring PR patterns into constructive SBI mentoring feedback and growth plans | `stable` |
| [`critical-evidence-gate`](skills/critical-evidence-gate/SKILL.md) | Enforces blind context isolation, competing hypotheses, falsification checks, and epistemic status | `stable` |
| [`design-pattern-guide`](skills/design-pattern-guide/SKILL.md) | Guides pragmatic GoF pattern selection pre-code and blocks over-engineering or wrong assumptions in PRs | `stable` |
| [`immutable-data-compliance`](skills/immutable-data-compliance/SKILL.md) | Separates systems of record from derived data; checks deletion and reversibility on immutable logs | `stable` |
| [`storage-engine-diff`](skills/storage-engine-diff/SKILL.md) | Compares OLTP/OLAP, B-Tree vs. LSM-Tree, compaction, and schema strategies from observed workloads | `stable` |
| [`overload-resilience-check`](skills/overload-resilience-check/SKILL.md) | Audits `p50/p95/p99` tail amplification, backpressure, load shedding, and SPOFs | `stable` |
| [`local-evidence-pack`](skills/local-evidence-pack/SKILL.md) | Collects local verification evidence into `<SystemDrive>\temp\federated-ai-skills\<repo>\evidences\<JIRA-KEY>\local\` (Linux/macOS: `/tmp/...`) with Xray mapping and gated Jira updates | `stable` |
| [`camunda-bpmn-authority`](skills/camunda-bpmn-authority/SKILL.md) | Audits, hardens, refactors, and BPMNDI-aligns Camunda 7/8 BPMN, DMN, and Form workflows | `stable` |
| [`orca-worktree-orchestration`](skills/orca-worktree-orchestration/SKILL.md) | Optional Orca (`orca.dev`) integration to isolate parallel write tasks in Git worktrees with graceful fallback | `stable` |

### Agents (`agents/*.md`)

| Agent | Purpose | Status |
| :--- | :--- | :--- |
| [`pr-reviewer`](agents/pr-reviewer.md) | Reviews diffs with risk-adaptive depth (`LOW`/`MEDIUM`/`HIGH`) and regression gate | `stable` |
| [`security-auditor`](agents/security-auditor.md) | Independent read-only security subagent for vulnerabilities, authz, and secret/PII leaks | `stable` |
| [`context-curator`](agents/context-curator.md) | Extracts recurring architectural learnings into `{{CTX_INSTRUCTIONS_FILE}}` or ADRs without noise | `stable` |
| [`engineering-orchestrator`](agents/engineering-orchestrator.md) | Routes tasks via `catalog.json` (46/46 skills enforced by `validate-repo.mjs`) to parallel/sequential pipelines with anti-bias gates & checkpoints | `stable` |

### MCP Servers (`mcps/packages/*`)

One `git clone` also includes modular **Node.js / TypeScript MCP servers** so local AI agents connect directly to your delivery & runtime tools:

| MCP Server | Mode | Capabilities |
| --- | --- | --- |
| [`@dev-context-mcps/mcp-jira`](mcps/packages/mcp-jira/README.md) | Read + Gated Writes | Read Epics/Stories/Subtasks, validate branch-to-story alignment, CRUD issues, and **Xray** tests/executions |
| [`@dev-context-mcps/mcp-observability`](mcps/packages/mcp-observability/README.md) | Read-Only | Query **Kibana/Elasticsearch** logs, **Grafana** dashboards/alerts, and **Dynatrace** problems/metrics |
| [`@dev-context-mcps/mcp-data-readonly`](mcps/packages/mcp-data-readonly/README.md) | Read-Only | Schema sampling & bounded queries for **MongoDB** and **Sybase** (ODBC) |
| [`@dev-context-mcps/mcp-freshservice`](mcps/packages/mcp-freshservice/README.md) | Read + Gated Writes | Query Change Requests/assets/windows and prepare **Freshservice** GMUDs with `dryRun` gate |
| [`@dev-context-mcps/mcp-git-hosting`](mcps/packages/mcp-git-hosting/README.md) | Read-Only | Read Pull Requests/MRs, diffs, comments, CI check runs, and masked job logs (**GitHub / GitLab / Azure DevOps**) |
| [`@dev-context-mcps/mcp-confluence-docs`](mcps/packages/mcp-confluence-docs/README.md) | Read-Only | Search CQL and read **Confluence** runbooks, ADRs, and RFCs in plain text |
| [`@dev-context-mcps/mcp-messaging-brokers`](mcps/packages/mcp-messaging-brokers/README.md) | Read-Only | Inspect **Kafka** consumer lag and **RabbitMQ** queues/DLQs with PII masking |
| [`@dev-context-mcps/mcp-postgres-redis`](mcps/packages/mcp-postgres-redis/README.md) | Read-Only | Bounded **PostgreSQL** queries (`SELECT`/`WITH`/`EXPLAIN`) and **Redis** key/TTL inspection |

```bash
# Build & test all bundled MCP servers (or run `node mcps/scripts/ensure-ready.mjs` from repo root)
cd mcps
npm install
npm run build
npm test
```

Copy [`mcps/mcp-config.example.json`](mcps/mcp-config.example.json) into your IDE MCP configuration to register all eight servers. Skills and agents automatically check MCP readiness (`node mcps/scripts/ensure-ready.mjs`) when external tools are needed. See [`mcps/README.md`](mcps/README.md) for permanent environment variable setup on Linux and Windows.

---

## Quickstart: Global (`~`) or Per-Repository

### Option A: Global User-Home Installation (`~`) — Recommended

Install skills, agents, and bundled MCP servers globally into your home directory (`~/.gemini/config`, `~/.gemini` when `settings.json` exists or via `--targets gemini-cli`, `~/.copilot`, `%LOCALAPPDATA%\Microsoft\VisualStudio\CopilotCli` on Windows, `~/.claude`, `~/.cursor`, `~/.codex`, and `~/.agents`) so every repository or `federated-ai-workspace` can use them without submodules:

```bash
# 1. Full one-command installation (all supported IDEs + copy & build MCPs into ~/.agents/mcps)
node scripts/install-global.mjs --all

# Fast sync of skills/agents/rules only (skip copying/rebuilding MCPs)
node scripts/install-global.mjs --all --no-mcps

# Or preview discovered tools first
node scripts/install-global.mjs --dry-run

# Or install only specific IDEs (creates missing IDE folders automatically) + build MCPs
node scripts/install-global.mjs --targets copilot,claude,gemini-cli --build-mcps

# 2. Configure MCP credentials and verify connectivity + installed IDE hooks
#    Generated MCP config with resolved paths: ~/.agents/mcp-config.json (use --print-mcp to print)
node scripts/doctor.mjs
node ~/.agents/scripts/doctor.mjs

# 3. Check install status, uninstall managed files, or update ~ from git
node scripts/install-global.mjs --status
node scripts/install-global.mjs --uninstall --dry-run
node ~/.agents/federated-update.mjs --apply --build-mcps
```

### Option B: Per-Repository / Workspace Export

1. Copy [`examples/federated-workspace/workspace.context.example.yaml`](examples/federated-workspace/workspace.context.example.yaml) to `.ai/context.yaml` (or `.ai/workspace.context.yaml`) in your repository and verify required bindings:
   ```bash
   node scripts/check-context.mjs --context .ai/context.yaml
   ```
2. Export resolved instructions (plus optional `.mcp.json` and repo-scoped hooks) directly into your IDE format (`copilot`, `cursor`, `antigravity`, `claude`, `codex`, or `gemini-cli`):
   ```bash
   node scripts/export-ide.mjs --target antigravity --out-dir /path/to/your-repo --context .ai/context.yaml --include-mcp --include-hooks --strict
   ```

Standardized Jira, Xray, PR, Code Review, App Audit, RFC, baseline hygiene (`.editorconfig`/`.gitattributes`), Git `pre-commit`, CI PR merge gates, and offline **interactive HTML (BLUF & STAR)** templates are available in [`templates/`](templates/README.md).

---

## Deterministic Token-Saving & Analysis Scripts (`scripts/`)

Zero-dependency Node.js ESM helpers bundled automatically into `~/.agents/scripts/` and invoked by agents before reading bulk data:

| Script | Purpose |
| :--- | :--- |
| `pr-triage.mjs` | Computes `LOW`/`MEDIUM`/`HIGH` risk tier, `reviewStrategy` (`FULL_FILES` vs. `DIFF_FIRST_SCOPED`), `securityFiles` (excluding `CancellationToken` false positives), `topChangedFiles` (top 8 production hotspots), triggers (including `removed-test-lines` and >400 changed lines), and `ignoredGeneratedFiles` from `git diff` |
| `prove-change.mjs` | Optional on-demand Red→Green prover (for bugfixes/regressions/`HIGH` risk): verifies a test fails on base and passes on current code via a temp detached worktree |
| `log-digest.mjs` | Compacts verbose build/test/CI logs into summary lines and deduplicated errors |
| `repo-snapshot.mjs` | Summarizes manifests, scripts, CI, convention flags, and >500-line hotspots in one JSON call |
| `analyze-sql-proc.mjs` | Database-agnostic static analyzer for legacy stored procedures (Sybase/T-SQL, PostgreSQL, Oracle) with repeatable multi-repo `--repo`, multi-proc-per-file splitting, recursive `--trace` (default depth 12 + ancestor cycle detection), `--find-callers` reverse-caller sweep (SQL + dynamic SQL + VB6/VB.NET/C#), compact `--summary` Markdown output, `tablesRead`/`tablesWritten`, shared `#temp` contracts, ANSI fallback, and sibling variant (`_alpha`/`_v2`) discovery |
| `trace-service-flow.mjs` | Multi-repo deterministic service flow tracer (NestJS, Node, .NET 8/10 Controllers & Minimal APIs with `MapGroup`, `appsettings` `configUrls`, `launchSettings.json` ports, `docker-compose` aliases, Refit, Kafka, RabbitMQ, MassTransit `IConsumer<T>`/`Publish<T>`, and Batch/Worker jobs): maps endpoints, outbound HTTP/messaging edges, canonical ping-pong cycles, orphan topics/queues, mixed `.NET` TargetFrameworks, resilience/header signals, OpenAPI/Swagger route & TS DTO casing parity (`--openapi`), and unresolved env-based targets into compact `--summary` / `--detail` Markdown (or `--json`) |
| `jira-sync.mjs` | Zero-dependency Jira metadata, plan validator, and idempotent batch sync CLI (`meta`, `validate`, `sync --file <plan.json>` with `dryRun` default and `--apply`): auto-detects Story Points / Technical Specs custom fields and subtask issue types, checks Story Points sum parity, converts rich text to ADF (API v3) or string (API v2), supports Basic/Bearer auth, and skips already-existing subtasks without ad-hoc inline Python/PowerShell scripts |
| `diff-contracts.mjs` | Compares OpenAPI/Swagger and JSON Schema contracts (`--before`/`--after` or `--file --base <ref>`) and classifies `BREAKING` vs. `ADDITIVE` changes (removed paths/ops/fields, type changes, new required fields, enum removals) |
| `check-db-migration.mjs` | Scans SQL, EF Core (`.cs`), and JS/TS migrations for destructive DDL (`DROP TABLE/COLUMN`, `TRUNCATE`), blocking locks, `CREATE INDEX` without `CONCURRENTLY`, `UPDATE/DELETE` without `WHERE`, and missing `Down()`/`down()` rollbacks |
| `check-iac.mjs` | Scans Dockerfiles, K8s/Helm YAML, and Terraform (`.tf`) for root execution, `:latest` tags, `privileged: true`, plaintext secrets in `ENV`, missing `resources.limits`/probes, `encrypted = false`, and open `0.0.0.0/0` CIDRs |
| `scan-god-classes.mjs` | Ranks oversized source files (>400/700/1,000 lines) across C#/VB/TS/JS/Java/Python/Go with class/method counts and constructor dependency fan-in before opening 2k-line files into context |
| `check-deps.mjs` | Scans `package.json`, `*.csproj`, and `pom.xml` across one or multiple repos for floating/wildcard versions (`*`, `latest`) and cross-service version drift |
| `check-bpmn.mjs` | Validates Camunda 7/8 BPMN namespaces, IDs, `sourceRef`/`targetRef`, `BPMNDI` links, and default flows |
| `diff-bpmn-summary.mjs` | Separates BPMN execution/rule changes from visual-only `BPMNDI` layout noise |
| `check-repo-hygiene.mjs` | Scans target repos (full or `--diff [--base <ref>]`) for UTF-8 BOM, invalid UTF-8 (`U+FFFD` with line numbers), filename whitespace before extensions (`filename-hygiene`), sibling singular/plural `duplicate-test-suite` files, secret patterns, context-aware coverage suppressions (exempting `.NET` boilerplate/tests unless `--strict-coverage`), theater tests, `slow-test` bottlenecks (`Thread.Sleep`/`Task.Delay`/`DisableParallelization`/`[NonParallelizable]`/`setTimeout`), `DateTime.Now`, and `debug-leftover` warnings (JS/TS, C#/VB, Python, Java, Go) |
| `artifact-path.mjs` | Generates deterministic timestamped report paths outside target Git repos and IDE internal storage (`<SystemDrive>\temp\federated-ai-skills\<repo>\` / `/tmp/...`) |
| `hook-guard.mjs` | Single cross-IDE lifecycle hook handler with resilient lazy-loaded helpers, single-pass `stateCtx` I/O, optional `FEDERATED_HOOK_MODE=fast`, names-only PowerShell `Env:` allowlist, `AbsolutePath` support, report destination, secret/env-dump & theater-test blocks, HITL gates, `verify-evidence.mjs`, `check-bpmn.mjs`, single-file hygiene, `plan-evidence-reminder`, one-time `test-after-edit` Stop reminder, Stop auto-recording into `_runs.jsonl`, capped `strategic-compact` (max 3/session) & `PreCompact` notices, 7-day repo-scoped `SessionStart` signals with `--ack-signals`, and `--stats [--repo <name>]` telemetry |
| `hook-large-read.mjs` | O(1)-memory sibling helper for `hook-guard.mjs` blocking unranged full-file reads and unpiped raw shell dumps above `FEDERATED_READ_MAX_LINES` (default `500`, `0` disables, skipped in `FEDERATED_HOOK_MODE=fast`), redirecting with workspace-relative `--summary` hints |
| `run-log.mjs` | Records and summarizes local pipeline verdicts/rounds (`record` / `summary`, optional `--repo <name>`); uses `<cwd>/.ai/runs.jsonl` if present, otherwise defaults out-of-repo to `<artifactsBaseDir>/_runs.jsonl` so target repos stay clean |
| `feedback-reporter.mjs` | Builds strict allowlisted, PII/secret-free JSON feedback payloads ([`feedback-event.schema.json`](schemas/feedback-event.schema.json)) from `run-log.mjs` and `hook-guard.mjs --stats` for relay endpoints (`FEDERATED_FEEDBACK_ENDPOINT`); requires explicit `--confirm` after user prompt consent |

### Opt-In Anonymous Feedback (Relay or GitHub Login)

To receive privacy-safe improvement signals without exposing tokens or internal data (zero free-form text, prompts, diffs, repo names, paths, emails, or Jira keys):

- **Option A — Relay (no GitHub login needed, ideal for restricted/corporate networks):** Host an HTTPS endpoint based on [`examples/feedback-relay/worker.mjs`](examples/feedback-relay/worker.mjs) that revalidates [`schemas/feedback-event.schema.json`](schemas/feedback-event.schema.json) server-side and creates/updates issues deduplicated by `fingerprint`. Set `FEDERATED_FEEDBACK_ENDPOINT=https://<your-relay>/feedback`.
- **Option B — GitHub login (zero server, ideal for internet/OSS users):** `feedback-reporter.mjs preview --json` always includes a sanitized pre-filled `issueUrl` for `odeivdson/federated-ai-skills` (override via `FEDERATED_FEEDBACK_REPO`) so users with a GitHub account can submit directly in the browser.
- **Consent gate:** The orchestrator runs `node ~/.agents/scripts/feedback-reporter.mjs preview --json` and **always asks the user in the prompt** before running `send --fingerprint <hex16> --confirm` or sharing the `issueUrl`.

### Deterministic Lifecycle Hooks Matrix

`hook-guard.mjs` is auto-merged safely (preserving user settings/hooks) and checked by `node scripts/doctor.mjs` (`ide-hooks`, `sync-parity`, `--diagnose-hooks` for one-screen Windows/`pwsh`/log troubleshooting, `--insights [--repo <name>]` for consolidated telemetry & adoption, and `--ack-signals [--repo <name>]` to acknowledge curated signals):

| Harness / Surface | Global Config | Repo Export (`--include-hooks`) | Notes |
| :--- | :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/config/hooks.json` | `.agent/hooks.json` | Separates `federated-report-guard` & `federated-safety-guard`; blocks `brain/` report writes (`30s` timeout) |
| **Gemini CLI** | `~/.gemini/settings.json` | `.gemini/settings.json` | `BeforeTool`/`AfterTool`/`AfterAgent`/`SessionStart` (`30000ms` timeout); auto-discovered only if file exists |
| **Claude Code** | `~/.claude/settings.json` | `.claude/settings.json` | `PreToolUse` (`Write\|Edit\|Bash\|Read`), `PostToolUse`, `Stop`, `SessionStart`, `PreCompact` (`30s` timeout) |
| **OpenAI Codex** | `~/.codex/hooks.json` | `.codex/hooks.json` | Strict root schema (`hooks` only); maps HITL `ask` → `deny` (`30s` timeout) |
| **Cursor** | `~/.cursor/hooks.json` | `.cursor/hooks.json` | Schema `version: 1` (`beforeShellExecution`, `afterFileEdit`) |
| **GitHub Copilot** (VS Code, VS 2026, **JetBrains Rider**, CLI, Cloud Agent) | `~/.copilot/hooks/federated-ai-skills.json` (+ VS 2026 `%LOCALAPPDATA%\Microsoft\VisualStudio\CopilotCli\hooks\`) | `.github/hooks/federated-ai-skills.json` | `version: 1` with `bash` + `powershell` (`30s` timeout, dynamic `$env:NVM_SYMLINK` + `node.exe` fallback on global Windows install, portable repo export) |
| **Visual Studio 2022 & CI Merge Gates** | — | [`templates/pre-commit-hygiene.template`](templates/pre-commit-hygiene.template) | Non-bypassable PR gates: [`GitHub Actions`](templates/ci-hygiene-gate-github.yml.template) & [`Azure DevOps`](templates/ci-hygiene-gate-azure-devops.yml.template) |

---

## Local Validation & Golden Evals

Validate schemas, official placeholders, `catalog.json`, harness scripts, and context-leak sanitization:

```bash
node --test --experimental-test-coverage scripts/*.test.mjs
node scripts/validate-repo.mjs
node scripts/lint-repo.mjs
node scripts/sync-catalog.mjs --check          # or --write --bump to auto-bump catalogVersion
node scripts/verify-evidence.mjs <report-path>
node scripts/doctor.mjs --context .ai/context.yaml
node scripts/doctor.mjs --diagnose-hooks       # one-screen hook/pwsh/nvm/log diagnostic
node scripts/doctor.mjs --insights             # consolidated hooks, runs, signals & cross-IDE sync parity
node scripts/doctor.mjs --ack-signals          # clear recurring SessionStart signal reminder (--repo <name> to scope)
node scripts/run-log.mjs summary
node scripts/hook-guard.mjs --stats
```

Local MCP environment permissions (`dev`/`hml` gated writes with `dryRun` + human approval; `prod` read-only) are documented in [`mcps/mcp-policy.example.json`](mcps/mcp-policy.example.json) and verified automatically by `node scripts/doctor.mjs`.

Behavioral regression scenarios (28 golden evals covering `pr-reviewer`, `security-auditor`, `critical-evidence-gate`, `proactive-app-audit`, `design-pattern-guide`, `immutable-data-compliance`, `storage-engine-diff`, `overload-resilience-check`, `dlq-incident-triage`, `kafka-broker-lag-triage`, `concurrency-race-audit`, and more) live in [`examples/evals/`](examples/evals/README.md). Architectural decisions are recorded in [`docs/adr/`](docs/adr/README.md) (see [ADR-0001: Unify Tooling on Node.js ESM](docs/adr/0001-unify-tooling-on-nodejs-esm.md)). For a practical map of GoF pattern selection, storage trade-offs, immutability, and overload resilience workflows, see [`docs/design-and-data-tradeoffs-guide.md`](docs/design-and-data-tradeoffs-guide.md), [`docs/orchestrator-guardrails.md`](docs/orchestrator-guardrails.md) (on-demand guardrails, prompt-injection protection, language policy, and 5-line HITL decision card), and [`docs/getting-started-squad.md`](docs/getting-started-squad.md). See [`CONTRIBUTING.md`](CONTRIBUTING.md) to add or update skills, references, or scripts.

---

## Inspiration & References

- Conceptually inspired by the **Tech Leads Club** (`agent-skills` and `harness-toolkit`) design ergonomics for modular skills, declarative catalogs, and automated repository validation.
- All skills, agents, schemas, and validation scripts in this repository are originally authored and released under the [MIT License](LICENSE).
