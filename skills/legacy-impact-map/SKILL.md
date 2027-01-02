---
name: legacy-impact-map
version: 1.1.7
status: stable
layer: public-core
compatible_with:
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target service/module name
    - key: PROJECT_STACK
      description: Language, framework, runtime
    - key: CTX_INSTRUCTIONS_FILE
      description: Local rules file (AGENTS.md)
  optional:
    - key: PROJECT_ARCH_PATTERN
      default: "Infer module boundaries from existing source layout"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: CTX_DOMAIN_RULES
      default: "Infer domain invariants from existing code and tests"
    - key: POL_OBSERVABILITY
      default: "Check existing logging, metrics, and correlation ID propagation"
---

# Legacy Impact Map

Map dependencies, couplings, side effects, and regression risks before modifying or refactoring existing code.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and active `federated-ai-workspace` bindings.
2. Apply `default` values for missing `optional` placeholders and list them explicitly at the start of your response.
3. Halt and ask the user **only** if a `required` placeholder (`{{PROJECT_NAME}}`, `{{PROJECT_STACK}}`, `{{CTX_INSTRUCTIONS_FILE}}`) cannot be resolved or inferred.
4. **Never** fabricate callers, topics, queues, or external dependencies not observed in the codebase, `{{CTX_CONTRACTS_DIR}}`, or `{{CTX_DOMAIN_RULES}}`.

## Execution Steps

0. **Git Freshness Pre-Flight (All Repos in Scope):**
   - Check branch, short SHA, and upstream sync (`git status -sb -uno`, `git rev-list --left-right --count HEAD...@{u}`, and read-only `git ls-remote` when online) across every repository involved. If a local branch is behind remote, **halt and ask the user to pull/update first** before analyzing stale code.
1. **Trace Entrypoints, Full Call Sites & Sibling Variants:**
   - Locate **all** callers, HTTP routes, message consumers, scheduled jobs, and sibling procedures touching the target symbol/module in `{{PROJECT_NAME}}` (never stop at the first match; report `X/Y` coverage when a WIP branch partially redirects calls).
   - Check for sibling/variant files sharing the target stem (e.g., `*_alpha`, `*_v2`, `*_bkp`) and flag parameter, status, or idempotency drift.
2. **Map Side Effects, Couplings & API/Contract Parity:**
   - Database tables, transactions, state-transition order (e.g., status flipping before async queue completion), destructive DDL, and locks (`{{PROJECT_ARCH_PATTERN}}`); when `mcp-data-readonly` is available (build via `node mcps/scripts/ensure-ready.mjs` if unbuilt), inspect live schemas via `mongo_sample_schema` or `sybase_describe_table`.
   - Outbound events/queues in `{{CTX_CONTRACTS_DIR}}` and synchronous downstream calls; when OpenAPI/Swagger specs exist in the workspace, audit **100%** of endpoints, required headers (`X-Signature`/`apiKey`/auth), `401` token refresh retry, idempotency key consistency, and reconciliation (`GET` status/history) routes.
   - Prior constraints recorded in `{{CTX_ADR_DIR}}` and telemetry hooks (`{{POL_OBSERVABILITY}}`).
3. **Apply Anti-Bias Gate & Produce Risk Matrix (`templates/legacy-impact-map-template.md`):**
   - Load `critical-evidence-gate`: tag every caller, table, `#temp` table, transaction, `OUTPUT` param, and side effect with `Epistemic Status` (`PROVEN` with `file:line`, `OBSERVED_INFERENCE`, or `UNVERIFIED (not observed)`) and a brief `Falsification Check` before finalizing blast radius or `To-Be` recommendations.
   - Format Markdown reports using `templates/legacy-impact-map-template.md` (or `~/.agents/templates/legacy-impact-map-template.md`).
   - Classify impacted components by blast radius (`HIGH` / `MEDIUM` / `LOW`).
   - Highlight missing test coverage and recommend safe incremental seams (e.g., Strangler Fig, feature flags, or additive contract changes) before editing code.
   - For legacy stored procedures/packages (Sybase ASE, SQL Server/T-SQL, PostgreSQL/PL-pgSQL, Oracle/PL-SQL), DB-to-API migrations, or rich offline HTML *As-Is*/*To-Be* reports, run `node scripts/analyze-sql-proc.mjs <file.sql> --repo <dir>... --trace --summary` (use `~/.agents/scripts/analyze-sql-proc.mjs` outside this repo; default `--max-depth 12`, detects ancestor back-edge cycles, multi-proc files, shared `#temp` tables, tables read/written, and unresolved child procs) **and** `--find-callers <p1,p2,...> --repo <dir>... [--prefix] --summary` (single-pass sweep discovering unknown direct, dynamic-SQL, cross-directory variant, and VB6/VB.NET/C# callers across sibling repos without inflating context) **before** drafting prose, then load `references/stored-proc-and-html-report.md` (+ `templates/interactive-report-template.html` for HTML output, using 3-way *As-Is* vs. *WIP Branch* vs. *Recommended* comparison when auditing a feature branch).
   - For **VB6** (`.vbp`, `.vbg`, `.frm`, `.bas`, `.cls`, `.ctl`, `.dsr`) or **VB.NET** (`.vbproj`, `.vb`) codebases coupled to stored procedures, also load `references/vb6-vbnet-legacy.md` (preserve `Windows-1252`/ANSI encoding in VB6; never blindly convert to UTF-8).
   - When writing a report file (`.md` or `.html`), resolve the output path via `node scripts/artifact-path.mjs legacy-impact-map.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs` / `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\...` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS); **never** save inside the target Git repo or IDE-internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`).
