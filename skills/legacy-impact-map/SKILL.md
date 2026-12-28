---
name: legacy-impact-map
version: 1.1.4
status: stable
layer: public-core
compatible_with:
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Logical name of the target service or module
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the repository
    - key: CTX_INSTRUCTIONS_FILE
      description: Root local rules file (e.g., AGENTS.md)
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

1. **Trace Entrypoints & Call Graph:**
   - Locate all callers, HTTP routes, message consumers, and scheduled jobs touching the target symbol/module in `{{PROJECT_NAME}}`.
2. **Map Side Effects & Couplings:**
   - Database tables, transactions, and locks (`{{PROJECT_ARCH_PATTERN}}`); when `mcp-data-readonly` is available (build via `node mcps/scripts/ensure-ready.mjs` if unbuilt), inspect live schemas via `mongo_sample_schema` or `sybase_describe_table`.
   - Outbound events/queues in `{{CTX_CONTRACTS_DIR}}` and synchronous downstream calls (e.g., `CatalogSearch`, `OrderProcessing`).
   - Prior constraints recorded in `{{CTX_ADR_DIR}}` and telemetry hooks (`{{POL_OBSERVABILITY}}`).
3. **Apply Anti-Bias Gate & Produce Risk Matrix (`templates/legacy-impact-map-template.md`):**
   - Load `critical-evidence-gate`: tag every caller, table, `#temp` table, transaction, `OUTPUT` param, and side effect with `Epistemic Status` (`PROVEN` with `file:line`, `OBSERVED_INFERENCE`, or `UNVERIFIED (not observed)`) and a brief `Falsification Check` before finalizing blast radius or `To-Be` recommendations.
   - Format Markdown reports using `templates/legacy-impact-map-template.md` (or `~/.agents/templates/legacy-impact-map-template.md`).
   - Classify impacted components by blast radius (`HIGH` / `MEDIUM` / `LOW`).
   - Highlight missing test coverage and recommend safe incremental seams (e.g., Strangler Fig, feature flags, or additive contract changes) before editing code.
   - For legacy stored procedures/packages (Sybase ASE, SQL Server/T-SQL, PostgreSQL/PL-pgSQL, Oracle/PL-SQL), DB-to-API migrations, or rich offline HTML *As-Is*/*To-Be* reports, run `node scripts/analyze-sql-proc.mjs <file.sql>` (or `~/.agents/scripts/analyze-sql-proc.mjs`) recursively on every discovered `calledProcs` **before** drafting prose, and load `references/stored-proc-and-html-report.md` (+ `templates/interactive-report-template.html` for HTML output).
   - For **VB6** (`.vbp`, `.vbg`, `.frm`, `.bas`, `.cls`, `.ctl`, `.dsr`) or **VB.NET** (`.vbproj`, `.vb`) codebases coupled to stored procedures, also load `references/vb6-vbnet-legacy.md` (preserve `Windows-1252`/ANSI encoding in VB6; never blindly convert to UTF-8).
   - When writing a report file (`.md` or `.html`), resolve the output path via `node scripts/artifact-path.mjs legacy-impact-map.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs` / `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\...` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS); **never** save inside the target Git repo or IDE-internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`).
