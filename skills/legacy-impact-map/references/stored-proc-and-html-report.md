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

## 4. Offline-Ready Rich HTML Report Standard
When the user asks for a **rich HTML report** modeling *As-Is* vs. *To-Be*:
- Deliver a **single self-contained `.html` file** with **inline CSS and inline SVG diagrams** (zero external CDN requests so it opens reliably on restricted corporate/banking networks).
- Include:
  1. **Executive Summary & Verdict** (blast radius, key risks, `UNVERIFIED` items).
  2. **As-Is Call Graph (inline SVG):** parent proc → child procs → `#temp`/shared state → external API.
  3. **To-Be Proposed Architecture (inline SVG):** minimal-impact seam moving HTTP outside the transaction and preserving child-proc contracts.
  4. **Dependency & Risk Matrix:** Element/Proc | Type | Reads/Writes | Risk (`P0`–`P3`) | `Epistemic Status` | Mitigation.
  5. **Phased Rollout & Rollback Plan:** concrete steps with validation criteria per phase.
- Write all report text in the **developer's language** (per `§9 Language & Artifact Locale Policy`).
