# Changelog

All notable changes to `federated-ai-skills` are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versioning tracks `catalogVersion` in [`catalog.json`](catalog.json).

## [Unreleased]

- Productization milestones: `SECURITY.md`, `CHANGELOG.md`, 1-minute README example, and deterministic golden eval runner (`scripts/run-evals.mjs`).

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
