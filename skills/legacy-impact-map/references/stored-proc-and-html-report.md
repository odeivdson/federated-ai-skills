# Database-Agnostic Stored Procedure Analysis & Rich HTML Report Standard

Load this reference when analyzing **legacy stored procedures, packages, or SQL scripts** (Sybase ASE, SQL Server/T-SQL, PostgreSQL/PL-pgSQL, Oracle/PL-SQL), **replacing DB-to-API calls with modernized services**, or delivering a **rich HTML As-Is vs. To-Be report**.

## 0. Git Freshness Pre-Flight (All Target Repositories)
- **Before** reading procedures or drafting any report, verify the exact branch, short commit SHA, and remote sync state of **every** repository in scope (legacy DB/VB6 repo + consumer/worker/API repos) via `git status -sb -uno` (skips slow untracked file scans on large legacy Windows repos) and `git rev-list --left-right --count HEAD...@{u}` (plus a read-only `git ls-remote origin HEAD <branch>` when online).
- If any local branch is **behind** its remote upstream (or stale vs. `origin/main` / `origin/master`), **halt immediately and ask the user whether to pull/update first** instead of burning tokens on an outdated branch. Record exact repo names, branches, and short SHAs in the report header (or mark `UNVERIFIED (remote sync not checked)` when offline).

## 1. Automated First Pass, Deep Child Trace, Cycles & Reverse-Caller Discovery
- Run `node scripts/analyze-sql-proc.mjs <file.sql> --repo <dir>... --trace --summary` (or `~/.agents/scripts/analyze-sql-proc.mjs`) **before** reading a 1k–5k+ line procedure end-to-end.
- `--trace` (default `--max-depth 12`) walks the entire `parent -> child -> grandchild -> ...` tree deterministically, splitting multi-proc files and flagging **ancestor cycles / reverse calls** (`cycles`), shared `#temp` contracts (`sharedTempTables`), aggregated `allTablesRead` / `allTablesWritten`, depth truncation (`truncatedByDepth`), and missing child procs (`unresolvedProcs` → mark `UNVERIFIED (source not inspected)`).
- **100% Call-Site Completeness (Never Stop at the First Match):**
  - Inspect **every** occurrence listed in `calledProcs[].lines` (`count` calls) across all conditional branches inside the procedure. When a feature branch redirects or replaces a legacy child procedure, report an explicit coverage ratio (e.g., `2/9 call sites redirected, 7/9 still hitting legacy`) with exact line numbers.
  - **Prefix/Family Ring-Fence & Unknown Caller Sweep (Bypass Prevention):** Run `node scripts/analyze-sql-proc.mjs --find-callers <p1,p2,...> --repo <dir>... [--prefix] --summary` (use `~/.agents/scripts/analyze-sql-proc.mjs` outside this repo; repeatable or comma-separated to index all repos **once** in a single pass) across **both SQL procedures AND UI/app callers** (VB6 `.frm`/`.bas`/`.cls`, VB.NET, C#, jobs) to catch direct `EXEC`, dynamic SQL references, commented-out legacy callers, and cross-directory sibling variants, reporting an explicit Ring-Fence Inventory count (e.g., `16 procedures + 2 VB6 screens`) so no alternate path silently bypasses the modernized flow.
- **Sibling / Variant / Clone Procedure Audit:**
  - Always inspect `siblingVariants` and `matchingVariants` (and grep for `<proc-stem>*`, e.g., `*_alpha`, `*_v2`, `*_bkp`, `*_new`) and compare parameters, status transitions, and idempotency keys (`idempotencyKey`, correlation IDs) for silent drift.

## 2. Database-Specific Pitfalls to Audit
| Engine / Dialect | Critical Pitfalls to Check |
| :--- | :--- |
| **Sybase ASE / SQL Server (T-SQL)** | `#temp` tables created in parent and read/mutated by child procs; `@@trancount` nested `BEGIN TRAN`/`COMMIT`/`ROLLBACK` traps; `@@error`/`@@rowcount` clobbering; multiple result sets vs. `OUTPUT` params; `HOLDLOCK`/lock escalation; cursors; `sp_OA*`/`xp_*` HTTP calls inside open transactions; destructive non-temp `DROP TABLE` / `TRUNCATE TABLE`. |
| **PostgreSQL (PL/pgSQL)** | Subtransaction savepoint overhead (`BEGIN ... EXCEPTION`); `TEMP TABLE` `ON COMMIT` behavior; `SECURITY DEFINER` privilege escalation; `dblink`/HTTP extensions inside transactions; advisory lock leaks. |
| **Oracle (PL/SQL)** | `PRAGMA AUTONOMOUS_TRANSACTION` consistency breaks; `UTL_HTTP`/`DBMS_*` calls inside open transactions; package-level mutable session state; `OUT` params / `SYS_REFCURSOR` contract drift. |
| **All Engines** | Dynamic SQL (`EXEC(@sql)`, `EXECUTE IMMEDIATE`, `EXECUTE format`) hiding callers/tables or introducing SQL injection; implicit timezone/locale assumptions; non-idempotent retries after timeout. |

## 3. Low-Impact API Modernization, Contract Parity & Queue Lifecycle
- **Never run synchronous HTTP/REST calls inside an open DB transaction** — move I/O outside the transaction or decouple via Outbox/queue/async worker whenever possible.
- **Preserve child-procedure contracts:** map every `OUTPUT` param, return code, status column, null semantics, and side effect expected by downstream procedures before swapping the call.
- **State-Transition Ordering & Outbox/Queue Lifecycle:**
  - Check *when* the main operation status flips (e.g., `status = 'APPROVED'`) relative to enqueuing/API completion — flag premature terminal status updates before async confirmation.
  - Audit the full queue/outbox status machine: stuck "in-progress" recovery (*reaper* / stale lock timeout), bounded retry/backoff, dead-letter/audit table recording, and non-destructive table DDL (flag any `DROP TABLE` on persistent queue tables).
- **External API / Swagger Contract Parity (Mandatory when OpenAPI/Swagger exists):**
  - Cross-check **100%** of endpoints, HTTP methods, required headers (e.g., `Authorization`, `apiKey`, `X-Signature`/HMAC), payload fields, and error codes in the API spec against the consumer/worker implementation.
  - Explicitly check: `401` token refresh & retry, idempotency key format consistency across all producers/variants, and whether unused reconciliation/status/history endpoints (`GET`) in the Swagger should be wired for timeout recovery or shadow verification.
- **Prefer Strangler Fig / Adapter seam:** wrap the new API behind a compatibility layer matching the exact legacy contract, gate rollout with a feature flag / shadow comparison, enforce bounded timeouts + idempotency, and document a 1-step rollback to the legacy path.

## 4. Offline-Ready Interactive Rich HTML Report Standard
When the user asks for a **rich interactive HTML report** modeling *As-Is* vs. *To-Be*:
- Deliver a **single self-contained `.html` file** starting from `templates/interactive-report-template.html` (or `~/.agents/templates/interactive-report-template.html` outside this repo) with **inline CSS, inline SVG diagrams, and inline vanilla JS** (zero external CDN requests so it opens reliably on restricted corporate/banking networks).
- **3-Way Comparison When Auditing a WIP Feature Branch:** When comparing a feature branch against `origin/main` or `origin/master`, show **(a) *As-Is* (base commit)**, **(b) *To-Be Current Branch* (what the WIP branch actually changed + its open P0/P1 gaps)**, and **(c) *To-Be Recommended***, stamping exact repo names, branches, short SHAs, and Context Isolation mode in the header.
- Include these interactive & executive features:
  1. **Tabbed Navigation:** *Executive Summary*, *As-Is*, *To-Be (Current vs. Recommended)*, *Call Graph*, *Dependencies, Gaps & Risks*, and *Rollout & Rollback*.
  2. **Clickable SVG Call Graph:** clicking any procedure/table/API node opens a detail drawer/card showing `reads/writes`, call-site coverage (`X/Y`), `#temp`/shared state, transactions, `OUTPUT` params, `file:line`, and warnings.
  3. **Searchable & Filterable Dependency/Risk Matrix:** instant text search plus filter chips by severity (`P0`–`P3`), object type (`proc`, `temp`, `table`, `api`), and `Epistemic Status` (`PROVEN`, `OBSERVED_INFERENCE`, `UNVERIFIED`).
  4. **As-Is vs. To-Be Architecture Comparison:** inline SVGs showing parent proc → child procs → shared state → queue/worker → external API, contrasting current transaction/I/O coupling vs. the minimal-impact seam.
  5. **Structured Rollout & Rollback Tab (6 Standard Collapsible Blocks):**
     - *External API / Swagger Integrity* (unused reconciliation/status/history endpoints & missing headers/auth);
     - *Complete Ring-Fence Caller Inventory* (all SQL procedures + VB6/VB.NET/app screens matching the replaced target prefix/family);
     - *Unmapped Blind Spots & Next Investigations* (explicit list of `UNVERIFIED` operational/downstream areas to probe next);
     - *Safe Deployment Sequence* (ordered DB/proc/worker/flag steps);
     - *1-Step Rollback Plan*;
     - *Pre-Go-Live `UNVERIFIED` Sign-Off Checklist* (items requiring human confirmation before go-live).
  6. **UX & Export Readiness:** collapsible detail sections, light/dark theme toggle, accessible keyboard focus states, and clean `@media print` CSS for PDF export directly from the browser.
- Write all report text in the **developer's language** (per `§9 Language & Artifact Locale Policy`).
- Save the generated HTML outside the target Git repo **and** outside IDE/agent internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`) using `node scripts/artifact-path.mjs <report-name>.html --mkdir` (falling back to `~/.agents/scripts/artifact-path.mjs` or `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\<YYYYMMDD-HHMMSS>-<slug>.html` on Windows, `/tmp/federated-ai-skills/...` on Linux/macOS), writing as a regular file (without IDE `ArtifactMetadata`) unless the user explicitly specifies another directory.
