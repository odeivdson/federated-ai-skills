# Database-Agnostic Stored Procedure Analysis & Rich HTML Report Standard

Load this reference when analyzing **legacy stored procedures, packages, or SQL scripts** (Sybase ASE, SQL Server/T-SQL, PostgreSQL/PL-pgSQL, Oracle/PL-SQL), **replacing DB-to-API calls with modernized services**, or delivering a **rich HTML As-Is vs. To-Be report**.

## 1. Automated First Pass (Token-Saving)
- Run `node scripts/analyze-sql-proc.mjs <file.sql>` (or `~/.agents/scripts/analyze-sql-proc.mjs` outside this repo) **before** reading a 1k–3k+ line procedure end-to-end.
- Run it recursively on every discovered child procedure (`calledProcs`) until the dependency tree is mapped (mark missing/inaccessible child procs as `UNVERIFIED (source not inspected)`).

## 2. Database-Specific Pitfalls to Audit
| Engine / Dialect | Critical Pitfalls to Check |
| :--- | :--- |
| **Sybase ASE / SQL Server (T-SQL)** | `#temp` tables created in parent and read/mutated by child procs; `@@trancount` nested `BEGIN TRAN`/`COMMIT`/`ROLLBACK` traps; `@@error`/`@@rowcount` clobbering; multiple result sets vs. `OUTPUT` params; `HOLDLOCK`/lock escalation; cursors; `sp_OA*`/`xp_*` HTTP calls inside open transactions. |
| **PostgreSQL (PL/pgSQL)** | Subtransaction savepoint overhead (`BEGIN ... EXCEPTION`); `TEMP TABLE` `ON COMMIT` behavior; `SECURITY DEFINER` privilege escalation; `dblink`/HTTP extensions inside transactions; advisory lock leaks. |
| **Oracle (PL/SQL)** | `PRAGMA AUTONOMOUS_TRANSACTION` consistency breaks; `UTL_HTTP`/`DBMS_*` calls inside open transactions; package-level mutable session state; `OUT` params / `SYS_REFCURSOR` contract drift. |
| **All Engines** | Dynamic SQL (`EXEC(@sql)`, `EXECUTE IMMEDIATE`, `EXECUTE format`) hiding callers/tables or introducing SQL injection; implicit timezone/locale assumptions; non-idempotent retries after timeout. |

## 3. Low-Impact API Modernization Strategy
- **Never run synchronous HTTP/REST calls inside an open DB transaction** — move I/O outside the transaction or decouple via Outbox/queue/async worker whenever possible.
- **Preserve child-procedure contracts:** map every `OUTPUT` param, return code, status column, null semantics, and side effect expected by downstream procedures before swapping the call.
- **Prefer Strangler Fig / Adapter seam:** wrap the new API behind a compatibility layer matching the exact legacy contract, gate rollout with a feature flag / shadow comparison, enforce bounded timeouts + idempotency, and document a 1-step rollback to the legacy path.

## 4. Offline-Ready Interactive Rich HTML Report Standard
When the user asks for a **rich interactive HTML report** modeling *As-Is* vs. *To-Be*:
- Deliver a **single self-contained `.html` file** starting from `templates/interactive-report-template.html` (or `~/.agents/templates/interactive-report-template.html` outside this repo) with **inline CSS, inline SVG diagrams, and inline vanilla JS** (zero external CDN requests so it opens reliably on restricted corporate/banking networks).
- Include these interactive & executive features:
  1. **Tabbed Navigation:** *Executive Summary*, *As-Is*, *To-Be*, *Dependencies & Risks*, and *Rollout & Rollback*.
  2. **Clickable SVG Call Graph:** clicking any procedure/table/API node opens a detail drawer/card showing `reads/writes`, `#temp`/shared state, transactions, `OUTPUT` params, `file:line`, and warnings.
  3. **Searchable & Filterable Dependency/Risk Matrix:** instant text search plus filter chips by severity (`P0`–`P3`), object type (`proc`, `temp`, `table`, `api`), and `Epistemic Status` (`PROVEN`, `OBSERVED_INFERENCE`, `UNVERIFIED`).
  4. **As-Is vs. To-Be Architecture Comparison:** inline SVGs showing parent proc → child procs → shared state → external API, contrasting current transaction/I/O coupling vs. the minimal-impact seam.
  5. **UX & Export Readiness:** collapsible detail sections, light/dark theme toggle, accessible keyboard focus states, and clean `@media print` CSS for PDF export directly from the browser.
- Write all report text in the **developer's language** (per `§9 Language & Artifact Locale Policy`).
- Save the generated HTML outside the target Git repo **and** outside IDE/agent internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`) using `node scripts/artifact-path.mjs <report-name>.html --mkdir` (falling back to `~/.agents/scripts/artifact-path.mjs` or `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\<YYYYMMDD-HHMMSS>-<slug>.html` on Windows, `/tmp/federated-ai-skills/...` on Linux/macOS), writing as a regular file (without IDE `ArtifactMetadata`) unless the user explicitly specifies another directory.
