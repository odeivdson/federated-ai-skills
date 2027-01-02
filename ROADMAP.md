# Product Roadmap — `federated-ai-skills`

Tracks productization milestones across the **36 identified gaps + Verification Pattern bonus**, executed in 7 semantic phases.

## Completed (Phases 1–7)

- [x] **Phase 1 — Governance & Verification Pattern** (`#11–#15`, bonus)
  - `CODE_OF_CONDUCT.md`, `.github/dependabot.yml`, `.github/CODEOWNERS`
  - `.github/ISSUE_TEMPLATE/*`, `.github/PULL_REQUEST_TEMPLATE.md`
  - `templates/verification-report-template.md`
- [x] **Phase 2 — Multi-OS CI, Evals Gate & Release Pipeline** (`#2, #3, #5–#10`)
  - `run-evals.mjs` gate + cross-OS/Node 20 matrix in `.github/workflows/ci-validate.yml`
  - Tag-triggered `.github/workflows/release.yml` packaging `mcps/packages/*/dist`
- [x] **Phase 3 — Root `package.json` & Unified CLI** (`#1, #4, #20`)
  - Zero-dependency `package.json` + `scripts/cli.mjs` (`install`, `doctor`, `upgrade`, `evals`, `validate`, `lint`, `export`, `uninstall`)
- [x] **Phase 4 — Progressive Tool Disclosure & Cross-IDE MCP** (`#16–#19, #31`)
  - `schemas/mcp-profiles.json` (`core`, `jira`, `backend`, `data`, `ops`, `full`) + `--profile <name>`
  - `--sync-mcp` targets for `antigravity`, `gemini`, `codex`, and `.vscode/mcp.json` (`servers` key)
  - Required MCP env var name checks (names only) in `doctor.mjs`
  - Read-only `jira-sync.mjs get --issue <KEY>` fallback
- [x] **Phase 5 — Declarative Harness Policies & Scoping** (`#21, #32–#34, #36`)
  - `schemas/hook-permissions.json` (`allow`/`ask`/`deny`, `retryPolicy`, `purposeBuiltToolHints`)
  - Extracted `scripts/hook-remediation.mjs` helper + `docs/instruction-scoping.md`
- [x] **Phase 6 — Automated Quality & Drift Audits** (`#22–#26, #35`)
  - `scripts/check-links.mjs` (151 markdown files checked, caught real broken PR template link)
  - `scripts/check-drift.mjs` (deterministic `autoDream` parity audit)
  - `scripts/run-evals.mjs --fixtures <dir>` offline scoring + `docs/script-output-contract.md`
- [x] **Phase 7 — Product Documentation & Matrices** (`#27–#30`)
  - Complete `scripts/README.md` index + `skills/README.md` Skill → Script matrix
  - `docs/benchmarks.md`, `docs/troubleshooting.md`, and this `ROADMAP.md`
- [x] **v1.6.0 — Spec-First MVP & Phase 2, Latency Auto-Tuning, Fast Review & MCP Hardening**
  - Published GitHub Release [`v1.6.0`](https://github.com/odeivdson/federated-ai-skills/releases/tag/v1.6.0)
- [x] **v1.7.0 — Offline Eval Fixtures & CI Gate (29/29)**
  - Published GitHub Release [`v1.7.0`](https://github.com/odeivdson/federated-ai-skills/releases/tag/v1.7.0); `29/29` scored offline regression fixtures under `examples/evals/fixtures/` (including `jira-story-alignment-eval.md`), enforced automatically via `run-evals.mjs --fixtures examples/evals/fixtures` in `ci-validate.yml` and `package.json`
- [x] **v2.0.0 — Full Harness & Core Script Modularization**
  - Published GitHub Release [`v2.0.0`](https://github.com/odeivdson/federated-ai-skills/releases/tag/v2.0.0); extracted `hook-input.mjs`, `hook-state.mjs`, `hook-stop.mjs` (`hook-guard.mjs`: 1,182 → 691 lines), centralized `HOOK_GUARD_HELPERS` (13 helpers), extracted `trace-service-flow-scanners.mjs`, `doctor-checks.mjs`, `analyze-sql-proc-callers.mjs`, and split `hook-guard.test.mjs` into focused core + lifecycle suites.
- [x] **v2.1.0 — Multi-Provider Issue Previews & JSON Contract Gate**
  - Published GitHub Release [`v2.1.0`](https://github.com/odeivdson/federated-ai-skills/releases/tag/v2.1.0); added read-only `spec-followup.mjs issue-preview --provider github|gitlab|ado` and CI-enforced `scripts/check-json-contract.mjs --strict-json`.
- [x] **v2.2.0 — Expanded Contract Probes, CI Tarball Hygiene & Hook Stability**
  - Published GitHub Release [`v2.2.0`](https://github.com/odeivdson/federated-ai-skills/releases/tag/v2.2.0); expanded `scripts/check-json-contract.mjs` from 5 → **12 probes** (10 scripts: `spec-context`, `spec-drift`, `spec-followup`, `check-drift`, `pr-triage`, `repo-snapshot`, `doctor`, `analyze-sql-proc`, `trace-service-flow`, `jira-sync validate`), added automated `npm pack --dry-run` tarball hygiene gate to `.github/workflows/ci-validate.yml`, and stabilized `.githooks/pre-commit` with `--test-concurrency=4`.

- [x] **v2.3.0 — Release Hardening, 22 Contract Probes, Debug Logging & Spec Refinements**
  - Published GitHub Release [`v2.3.0`](https://github.com/odeivdson/federated-ai-skills/releases/tag/v2.3.0); added `SHA256SUMS.txt`, MCP `typecheck`/`test`/`audit` in `release.yml`, checksum-verified `actionlint v1.7.12`, `22` JSON contract probes, `FEDERATED_DEBUG=1` across 36 fail-open `catch {}` blocks, `install-manifest.mjs` extraction (`install-global.mjs`: 851 → 764 lines), 6-area `AGENTS.md` check, three-tier boundaries, and `MUST` criteria.
- [x] **v2.4.0 — Performance, Supply-Chain Compliance, Token Budgets & Zero-Warning Baseline**
  - **70** milestone issues delivered across 18 focused PRs (`#74`–`#100`); `3.4×` faster `lint-repo` & `check-json-contract`, CycloneDX SBOM + SLSA provenance + CodeQL, `31/31` JSON contract probes, `--help/-h` on all 26 CLIs, `engineering-orchestrator.md` `-51.4%`, frontmatter `-562` tok, `shared-utils.mjs` + `doctor-insights.mjs`, `compatibility` tags across 50 catalog entries, parallel flake eliminated, `0` bare catches in production scripts, `226/226` tests, **`0` warnings**.

## Next Milestones

> Day-to-day execution and checklists live in **GitHub Milestones & Issues**; this file stays macro and release-focused.

- **External Follow-Ups (`v2.3.0`):** Registry publishing via OIDC (`#8`) and real-world squad adoption review (`#9`).
