# Changelog

All notable changes to `federated-ai-skills` are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versioning tracks `catalogVersion` in [`catalog.json`](catalog.json).

## [Unreleased]

## [2.4.1] - 2027-01-02

### Added
- **Synthetic-Repo E2E Smoke Test (`#112`):** Added `scripts/e2e-smoke.test.mjs` exercising `repo-snapshot -> check-context -> verify-evidence`, helper direct-execution guards, and `checkOrphanSkills()` on a temporary early-stage repository (`231/231` tests passing across `58` suites).
- **Orphan Skill Detection (`#111`):** Added `checkOrphanSkills()` in `scripts/doctor-checks.mjs` and wired an advisory `orphan-skills` check into `runDoctor()` (`scripts/doctor.mjs`) to flag stale directories in `~/.agents/skills/` outside `catalog.json`.
- **Git `defaultBranch` Detection (`#106`):** `scripts/repo-snapshot.mjs` now safely detects `defaultBranch` via `git symbolic-ref --short refs/remotes/origin/HEAD` (fallback `null`).

### Changed
- **Official `.ai/context.yaml` Contract Guidance (`#102`, `#105`):** Updated `skills/repo-bootstrap/SKILL.md` to explicitly enumerate all 13 official keys from `schemas/context-contract.schema.json`, separate official contract keys from custom project metadata, and note Windows-friendly `check-context.mjs --agents AGENTS.md` usage.
- **Global Script Fallback Guidance (`#108`):** Added `~/.agents/scripts/` fallback paths across `jira-story-alignment`, `local-evidence-pack`, `change-request-prep`, `spec-to-plan`, `repo-bootstrap`, `legacy-impact-map`, and `camunda-bpmn-authority`.
- **Audit Severity Reconciliation (`#110`):** Updated `skills/proactive-app-audit/SKILL.md` and `templates/app-audit-report-template.md` to require a brief reconciliation note whenever consolidated severities differ from `security-auditor`'s scoped counts.

### Fixed
- **Direct-Execution Guards for Internal Helpers (`#103`, `#109`):** Added minimal direct-execution guards to all 20 internal helper modules (`doctor-*.mjs`, `install-*.mjs`, `analyze-sql-proc-*.mjs`, `trace-service-flow-*.mjs`, `hook-*.mjs`, `shared-utils.mjs`) so accidental invocation prints guidance on `stderr` and exits `1`.
- **Context Validator Warnings & Regex (`#104`, `#107`):** Broadened `CORE_AGENT_AREAS.commands` in `scripts/check-context.mjs` (`## Commands`, `pwsh`, `powershell`, `docker compose`, `bash <script>.sh`, `node <script>.mjs`) and added non-blocking `[WARN]` alerts for pending `TODO` values and common non-official key aliases (`BUILD_COMMAND -> CMD_BUILD`, `CONTRACTS_DIR -> CTX_CONTRACTS_DIR`, etc.).

## [2.4.0] - 2027-01-02

### Added
- **Supply-Chain Compliance & Security:** Added `persist-credentials: false` across workflows, CycloneDX SBOM + SHA-pinned `actions/attest-build-provenance@v4.2.2` in `release.yml`, CodeQL workflow (`.github/workflows/codeql.yml`), `docs/data-flow-and-privacy.md`, `SECURITY.md` solo-maintainer trade-offs, and `docs/orchestrator-guardrails.md` §18 (*Instruction Surface Security*).
- **Expanded JSON Contracts & CLI Ergonomics:** Expanded `scripts/check-json-contract.mjs` from `22` → **`31` probes**, added `--json` standard envelopes to 5 core CI gates (`validate-repo`, `lint-repo`, `sync-catalog`, `verify-evidence`, `check-context`), uniform `--help` / `-h` across all 26 remaining CLI scripts (`scripts/cli-help.test.mjs`), `npm run check`, and `cli.mjs check`.
- **Sanitized Metrics, ROI & Offline Update Nudge:** Added `run-log.mjs export --format jsonl|csv [--out <path>]`, `computeSkillRoiReport()`, and offline/CI-safe `checkWeeklyUpdateNudge()` wired into `doctor.mjs` CLI output; added `--scan-file <path>` sanitization in `scripts/validate-repo.mjs`.
- **Cross-CLI Compatibility & Documentation:** Populated optional `compatibility` runtime tags across all 50 `catalog.json` entries (with `schemas/catalog.schema.json` parity), added `docs/architecture.md`, `docs/skill-anatomy.md`, `templates/llm-failure-mode-checklist.md`, Quick Card + PR Visual Walkthrough guide, §17 *Doubt-Driven Review*, proposal rejection ledger, vendor overlay guidance, and transcript-review eval step.
- **Dedicated Test Suites:** Added `scripts/export-ide.test.mjs`, `scripts/cli-help.test.mjs`, `scripts/shared-utils.test.mjs`, and `scripts/extract-versions.test.mjs` (`226/226` tests passing).

### Changed
- **Performance & Modularization:** Parallelized `lint-repo.mjs` (`2,758 ms` → `822 ms`, `3.4×`) and `check-json-contract.mjs` (`858 ms` → `254 ms`, `3.4×`); extracted `scripts/shared-utils.mjs` and `scripts/doctor-insights.mjs` (`doctor.mjs`: `785` → `617` lines); slimmed `trace-service-flow.mjs` (`783` → `728`) and `analyze-sql-proc.mjs` (`794` → `766`); returned integer exit codes from `main()` in 5 multi-exit CLI scripts.
- **Token Budget Optimization:** Slimmed `agents/engineering-orchestrator.md` from `24,174 B` → **`11,744 B` (`-51.4%`, `~3,108` tok saved)** by extracting conditional protocols to `docs/orchestrator-guardrails.md` §19, and trimmed skill frontmatter baseline from `~7,101` → **`~6,539` tokens (`-562` tok)** across 46 skills.
- **Zero-Warning Quality Baseline:** Indexed `shared-utils.mjs` and `doctor-insights.mjs`, removed unused `PROJECT_NAME` placeholder in `engineering-orchestrator.md`, and trimmed the last 2 frontmatter warnings (`0` errors, `0` warnings across `validate`, `lint`, and `drift`).
- **Lean Root Docs:** Removed redundant `ROADMAP.md` (planning lives in GitHub Milestones & Issues; release history stays in `CHANGELOG.md`).

### Fixed
- **Root-Cause Parallel Test Flake:** Isolated `FEDERATED_HOOK_STATE_DIR` per test suite in `hook-guard.test.mjs` and `hook-guard-lifecycle.test.mjs` (eliminating shared `<tmpdir>` state accumulation; `10/10` stress test green).
- **Process-Tree Timeout Kill:** Added `killProcessTree(pid)` (`taskkill /T /F /PID` on Windows, negative PID group `SIGKILL` on POSIX) in `scripts/prove-change.mjs`.
- **Full `FEDERATED_DEBUG=1` Coverage:** Instrumented all remaining bare `catch {}` blocks across production `scripts/*.mjs` (`0` silent bare catches remaining).
- **Node `<22` MCP Guard:** Added `checkMcpNodeVersionWarning()` in `scripts/install-mcp.mjs` and documented Node `>=20` (core) vs `>=22` (`mcps/`).

## [2.3.0] - 2027-01-02

### Added
- **6-Area `AGENTS.md` Check & Spec Refinements (#21):** Added advisory `--agents <path>` check in `scripts/check-context.mjs`, plus `MUST` concrete acceptance criteria, three-tier agent boundaries (`Always` / `Ask first` / `Never`), `Code Style Anchor`, fresh-session slice execution, and *Vibe Coding vs. AI-Assisted Engineering* guidance.
- **Expanded JSON Contract Probes (12 → 22 probes) (#38):** Covered `check-links`, `check-bpmn`, `check-db-migration`, `check-deps`, `check-iac`, `check-repo-hygiene`, `diff-contracts`, `run-evals`, `run-log summary`, and `scan-god-classes` in `scripts/check-json-contract.mjs`.
- **Optional Fail-Open Debug Logging (#39):** Added zero-overhead `FEDERATED_DEBUG=1` `stderr` diagnostics across all 36 silent fail-open `catch {}` blocks in 6 scripts.
- **Release & CI Supply-Chain Hardening (#20, #37):** Aligned `release.yml` quality gates with CI, excluded `*.test.mjs` and `hook-guard-fixtures.mjs` from release tarballs, added MCP `typecheck`/`test`/`audit`, published `SHA256SUMS.txt`, and added checksum-verified `actionlint v1.7.12` to `ci-validate.yml`.

### Changed
- **Modularized Installer (#38):** Extracted manifest and nested hooks JSON helpers into `scripts/install-manifest.mjs` (`install-global.mjs`: `851` → `764` lines).
- **Synced Documentation Counts:** Updated `README.md` (`55 scripts · 207 automated tests`), `docs/benchmarks.md` (`152` markdown files, `100` `.mjs` files), and `release.yml` example tag (`v2.2.0`).

### Fixed
- **Windows Timeout Cleanup & Trust Boundary (#38):** Documented `shell: true` trust boundary in `scripts/prove-change.mjs`, added a timeout regression test (`exitCode: 124`), and added retry/best-effort `rmSync` cleanup to handle Windows `EBUSY`.

## [2.2.0] - 2027-01-01

### Added
- **Expanded JSON Contract Probes (5 → 12 probes across 10 scripts):** Added strict envelope probe for `check-drift.mjs --json` plus non-breaking domain JSON probes for `pr-triage.mjs`, `repo-snapshot.mjs`, `doctor.mjs --json`, `analyze-sql-proc.mjs`, `trace-service-flow.mjs`, and `jira-sync.mjs validate` in `scripts/check-json-contract.mjs`.
- **CI Tarball Hygiene Gate:** Added automated `npm pack --dry-run` check in `.github/workflows/ci-validate.yml` ensuring no `*.test.mjs` or `hook-guard-fixtures.mjs` leaks into the published npm tarball.

### Fixed
- **Pre-Commit Test Stability:** Added `--test-concurrency=4` to `.githooks/pre-commit` to prevent rare parallel I/O contention flakes on slower laptops.

## [2.1.0] - 2027-01-01

### Added
- **Multi-Provider Follow-Up Issue Previews:** Added read-only `spec-followup.mjs issue-preview --provider github|gitlab|ado` (dry-run CLI command previews for `gh`, `glab`, and `az boards`) and documented it in `skills/spec-to-plan/SKILL.md`.
- **JSON Output Contract Gate:** Added `scripts/check-json-contract.mjs --strict-json` (+ `npm run contract:check` and CI integration in `ci-validate.yml`) validating `{ ok, warnings, errors, durationMs, exitCode }` against `docs/script-output-contract.md` across 5 live probes.
- **Unified CLI:** Exposed `contract` command in `scripts/cli.mjs` (with help text and tests).

### Fixed
- Ensured `warnings: []` is included on error JSON responses in `scripts/spec-followup.mjs`.

### Changed
- Synced root `README.md` (`54 scripts · 204 automated tests`), `scripts/README.md`, and `ROADMAP.md` (`v2.2.0` next milestone).

## [2.0.0] - 2027-01-01

### Changed
- **Hook Harness Modularization (`hook-guard.mjs`: 1,182 → 691 lines):** Extracted `scripts/hook-input.mjs` (dialect detection, payload normalization, path guards, report classifiers), `scripts/hook-state.mjs` (session state persistence & strategic-compact counter), and `scripts/hook-stop.mjs` (Stop-hook evidence/test gate, outcome inference, and auto `_runs.jsonl` recording).
- **Single Source of Truth for Hook Helpers:** Centralized `HOOK_GUARD_HELPERS` (13 sibling modules) in `scripts/doctor-diagnose.mjs`, eliminating drift between `doctor.mjs` and `doctor-diagnose.mjs`.
- **Core Script Modularization (zero behavior change):**
  - `scripts/trace-service-flow.mjs` (1,006 → 765 lines): extracted `scripts/trace-service-flow-scanners.mjs`.
  - `scripts/doctor.mjs` (925 → 780 lines): extracted `scripts/doctor-checks.mjs` (`checkInstallParity`, `checkMcpRegistration`).
  - `scripts/analyze-sql-proc.mjs` (903 → 789 lines): extracted `scripts/analyze-sql-proc-callers.mjs`.
- **Test Suite Split:** Split `scripts/hook-guard.test.mjs` (1,646 lines) into core (`hook-guard.test.mjs`) and lifecycle (`hook-guard-lifecycle.test.mjs`) suites sharing `scripts/hook-guard-fixtures.mjs` (excluded from published npm tarball).
- **Documentation Sync:** Updated root `README.md` (`53 scripts`), `scripts/README.md` (53/53 production scripts indexed), and `ROADMAP.md`.

### Verified
- Clean-install smoke test into empty temp `HOME` (`install-global.mjs --all --no-mcps` → `~/.agents/scripts/doctor.mjs --diagnose-hooks`): zero `MISSING_HELPERS`, zero missing transitive imports across all 42 `UTILITY_SCRIPTS`.

## [1.7.0] - 2027-01-01

### Added
- **29/29 Offline Eval Fixtures:** Completed full offline regression fixture coverage across all 29 golden evals in `examples/evals/fixtures/`, including `examples/evals/jira-story-alignment-eval.md` (eliminating the previous orphan fixture).
- **CI Fixtures Gate:** Enforced `run-evals.mjs --fixtures examples/evals/fixtures` across all OSes/Node versions in `.github/workflows/ci-validate.yml` and as the default `npm run evals` script.
- **Unified CLI Expansion:** Exposed `drift`, `links`, `spec-context`, `spec-drift`, and `spec-followup` commands in `scripts/cli.mjs` with updated help output and tests.

### Changed
- Synced `README.md`, `scripts/README.md`, `examples/evals/README.md`, `ROADMAP.md`, and `docs/benchmarks.md` to `29 golden evals / 117 acceptance criteria / 29 offline fixtures`.

## [1.6.0] - 2027-01-01

### Added
- **Spec-First MVP & Phase 2:**
  - `scripts/spec-context.mjs`: deterministic `P`/`M`/`G` tier classifier and repo context/gap/tech-debt aggregator reusing `repo-snapshot`, `scan-god-classes`, `check-db-migration`, and `check-deps` with a bounded `--timeout-ms` fail-open budget.
  - `scripts/spec-drift.mjs`: deterministic Spec Drift Check comparing approved `In Scope` files against `git diff --name-only` plus untracked non-ignored files, with `--base` flag guard and optional `--strict` exit code.
  - `scripts/spec-followup.mjs`: filters Spec `[ ] Follow-up` debt (`severity >= MEDIUM`), groups by module, outputs dry-run `jira-sync.mjs` plans (`fields.labels`) and GitHub Issue drafts, and appends idempotently to local `<repo>/.ai/deferred-debt.md`.
  - `scripts/run-log.mjs`: optional `--spec-outcome approved_first_try|adjusted|expanded` tracking in `_runs.jsonl` and `summary`.
- **Runtime Latency Auto-Tuning & Fast Review:**
  - `~/.federated-runtime.json` (overridable via `FEDERATED_RUNTIME_MODE_PATH`) with strict validation, 7-day TTL, and safe defaults (`normal`/`auto`), automatically persisted by `diagnoseHooks` and invoked non-fatally during `install-global.mjs`.
  - `docs/orchestrator-guardrails.md` §14 & `agents/pr-reviewer.md`: default single-pass review on multi-repo (≥3 repos), `FEDERATED_HOOK_MODE=fast`, or `FEDERATED_REVIEW_MODE=single`.
- **Polyglot & Platform Hardening:**
  - Expanded polyglot support (Rust, Kotlin, Scala, Ruby, PHP, Swift, Dart, C/C++ + manifests) across `repo-snapshot`, `scan-god-classes`, `hook-large-read`, and `hook-guard`.
  - `mcps/` upgraded to `TypeScript 7.1.2`, `mongodb 8.0.0`, `@modelcontextprotocol/sdk 1.32.3`, `@types/node 26.6.12`, with `noUncheckedIndexedAccess: true`, `connectTimeoutMS`, and `"engines": { "node": ">=22.0.0" }`.
  - Fixed Windows `cmd.exe`/PowerShell missing test command detection in `scripts/prove-change.mjs`.
- **Governance & Verification Pattern (Phase 1):** `CODE_OF_CONDUCT.md`, `.github/dependabot.yml`, `.github/CODEOWNERS`, structured issue templates, `.github/PULL_REQUEST_TEMPLATE.md`, and `templates/verification-report-template.md`.
- **CI & Releases (Phase 2 & 8):** Multi-OS/Node 20 matrix plus `check-drift.mjs`, `check-links.mjs`, `check-deps.mjs --repo mcps`, and `run-evals.mjs` gates in `ci-validate.yml`, and tag-triggered `.github/workflows/release.yml` packaging `mcps/packages/*/dist`.
- **CLI (Phase 3):** Zero-dependency root `package.json` and `scripts/cli.mjs` (`install`, `doctor`, `upgrade`, `evals`, `validate`, `lint`, `export`, safe manifest-based `uninstall`).
- **MCP Profiles & Jira CLI Fallback (Phase 4 & 8):** `schemas/mcp-profiles.json`, `--profile <name>`, cross-IDE `--sync-mcp` (`antigravity`, `gemini`, `codex`, `vscode`), required env var name warnings surfaced in `doctor.mjs`, and read-only `jira-sync.mjs get --issue <KEY>`.
- **Declarative Harness Policies (Phase 5 & 8):** `schemas/hook-permissions.json` and `scripts/hook-remediation.mjs` bundled by `install-global.mjs` and wired into `hook-guard.mjs`, plus `docs/instruction-scoping.md`.
- **Quality Audits & Fixtures (Phase 6 & 8):** `scripts/check-links.mjs`, `scripts/check-drift.mjs`, `docs/script-output-contract.md`, `run-evals.mjs --fixtures <dir>`, and offline regression fixtures under `examples/evals/fixtures/` (including `spec-to-plan-first-eval.fixture.json`).
- **Product Docs (Phase 7 & 8):** Complete `scripts/README.md` index (47 scripts), `skills/README.md` Skill → Script matrix, `docs/benchmarks.md`, `docs/troubleshooting.md`, `ROADMAP.md`, and updated root `README.md` (201 automated tests).

## [1.5.34] - 2027-01-01

### Added
- `doctor.mjs`: read-only `mcp-registration` check across Copilot, Cursor, Claude, `.mcp.json`, and `.vscode/mcp.json` (`a989f9a`).
- `install-global.mjs`: opt-in `--sync-mcp` flag with `--dry-run` for non-destructive MCP server merging (`a989f9a`).
- `scripts/hook-large-read.mjs`: O(1)-memory `large-read-guard` blocking unranged >500-line reads and raw shell dumps with workspace-relative `--summary` hints (`90b6019`).
- `doctor.mjs --diagnose-hooks`: displays active `mode` (`FEDERATED_HOOK_MODE`) and `readMaxLines` (`8840662`).
- `skills/README.md`, `scripts/README.md`, and Mermaid flowcharts across `README.md`, `scripts/README.md`, `skills/README.md`, and grouped `templates/README.md` (`004a780`, `2bab655`).

### Changed
- Streamlined root `README.md` by ~80% into a scannable portfolio landing page (`004a780`).
- Slimmed `camunda-bpmn-authority/SKILL.md` (−47.6%) and `pr-reviewer.md` (−50.8%) by moving detailed rules into lazy-loaded references (`6d4399a`).

### Fixed
- `hook-guard.mjs`: `getTargetFile()` now recognizes `AbsolutePath`/`absolutePath` used by `view_file` (`90b6019`).
- `hook-guard.mjs`: allows strictly names-only PowerShell `Env:` listings (`Select-Object -ExpandProperty Name`) while keeping value/chain blocks intact (`27d7c30`).

## [1.5.33] - 2026-12-31

### Added
- Premise attack (*steelman check*) in `spec-to-plan`, `rfc-design-doc-writer`, and their templates; regression-test gate in `ci-pipeline-failure-triage`; real-path smoke check in `contract-driven-implementation`, `local-evidence-pack`, and `code-review-checklist.md` (`c7bc7c7`).
- `scripts/jira-sync.mjs` + `templates/jira-sync-plan.template.json` for idempotent batch Story/subtask sync with `dryRun` default and Story Points sum parity (`d051e18`).
- `templates/service-flow-report-template.md`, `.json` template copying, and timestamped logs in `install-global.mjs` (`d051e18`).
- Five zero-dependency analysis helpers: `diff-contracts.mjs`, `check-db-migration.mjs`, `check-iac.mjs`, `scan-god-classes.mjs`, and `check-deps.mjs` (`2301a37`).
- `REPEATED_HOOK_WARNING` signal split in `feedback-event.schema.json`, `feedback-reporter.mjs`, and `examples/feedback-relay/worker.mjs` (`b9b093d`).

### Changed
- Slimmed `engineering-orchestrator.md` by ~25% by extracting §13–§16 to `docs/orchestrator-guardrails.md` (`61fda79`).
- Deduplicated `PostToolUse` state I/O via `stateCtx` and added `FEDERATED_HOOK_MODE=fast` (`bc13c95`).
- Capped `strategic-compact` at 3 warnings per session (interval 50), lowered `pwshTest` slow warning to 1500ms, added 7-day timeout filter in `--insights`, and marked global `repo-copilot` as `N/A (global install)` (`b9b093d`).

## [1.5.32] - 2026-12-29

### Added
- `trace-service-flow.mjs` multi-repo tracer with OpenAPI/DTO parity, `launchSettings.json` ports, `docker-compose` aliases, and external config/secret-store detection (`144fa02`).
- Deterministic slow-test warnings in `check-repo-hygiene.mjs` and Two-Stage Test Execution rules (`c7e51c5`, `9d57582`).
- `DIFF_FIRST_SCOPED` review strategy, `topChangedFiles` hotspots, incremental `--base <sha>` re-reviews, Batched Read Protocol, and session-aware isolation (`393a324`, `0604db5`, `74fa958`, `14aca55`).
- Single-pass O(1)-memory batch `--find-callers` in `analyze-sql-proc.mjs` (`6b9cbe2`).
- Actionable retrospective recommendations in `doctor.mjs --insights` (`b95d525`).
- Downgraded missing `pwsh` to `WARN` when Windows PowerShell 5.1 or Git Bash is available (`e05e5c0`).
