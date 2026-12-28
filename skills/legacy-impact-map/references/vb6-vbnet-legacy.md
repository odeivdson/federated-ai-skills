# Legacy VB6 & VB.NET + Sybase ASE Analysis Checklist

Load this reference alongside `references/stored-proc-and-html-report.md` when analyzing or modernizing **VB6** (`.vbp`, `.vbg`, `.frm`, `.bas`, `.cls`, `.ctl`, `.dsr`) or **VB.NET** (`.vbproj`, `.vb`) applications coupled to **Sybase ASE** / SQL stored procedures.

## 1. Encoding Safety (Non-Negotiable)

- **VB6 sources are almost always `Windows-1252` / `ANSI`**, never UTF-8.
- **Never** blindly re-save or convert `.vbp`, `.frm`, `.bas`, `.cls`, `.ctl`, or `.dsr` files to UTF-8 — it corrupts accented strings and can break the VB6 IDE/compiler.
- Read carefully, inspect exact line numbers, and preserve the original file encoding and CRLF line endings when proposing minimal diffs.

## 2. VB6 Audit Checklist (Cite `file:line` + `Epistemic Status`)

- **COM / ActiveX Boundaries:** `CreateObject(...)`, `GetObject(...)`, `Implements ...`, `Declare Function ... Lib "..."`, and `Binary Compatibility` GUIDs in `.vbp` (changing public method signatures breaks downstream COM callers).
- **Database Calls (`ADODB` / `RDO` / `ODBC`):**
  - `ADODB.Command` with `CommandType = adCmdStoredProc`: verify **exact parameter order**, types, sizes, `adParamInputOutput` / `adParamOutput`, and `adParamReturnValue`.
  - Multiple result sets (`NextRecordset`) and empty/EOF recordset handling.
  - Connection/transaction scope (`BeginTrans` / `CommitTrans` / `RollbackTrans`) across parent/child calls.
- **Implicit State & Side Effects:** `Public` variables inside `.bas` modules, `Form` control state mutated during DB/business calls, and static/singleton COM objects.
- **Silent Failure Traps:** `On Error Resume Next` / `On Error GoTo` swallowing DB, COM, or HTTP errors and continuing with partial state.
- **UI-Thread Blocking:** Synchronous HTTP (`MSXML2.XMLHTTP`, `WinHttp.WinHttpRequest`) or long DB queries running directly on the VB6 STA UI thread.
- **Characterization Testing:** VB6 has no native CLI unit test runner — document golden input/output snapshots, a VB.NET wrapper harness, or controlled DB/API regression checks before modifying behavior.

## 3. VB.NET Audit Checklist (Cite `file:line` + `Epistemic Status`)

- **COM Interop:** `<ComVisible(True)>`, `<Guid(...)>`, `<InterfaceType(...)>`, `RegAsm`, `Interop.*.dll`, and `tlb` contracts when bridging VB6 ↔ VB.NET.
- **Database Calls (`Odbc` / `AseClient` / `OleDb` / `SqlClient`):**
  - Positional `?` parameter ordering in `OdbcCommand` (silent binding swap if reordered).
  - `TransactionScope` / `BeginTransaction` scope — **never** run synchronous HTTP/REST calls inside an open DB transaction.
  - Missing `Using` / `Dispose()` on connections, commands, and readers (pool exhaustion under load).
- **Language & Culture Traps:**
  - `Option Strict Off` (late binding hiding runtime type mismatches).
  - `On Error Resume Next` legacy carryovers masking exceptions.
  - `DBNull.Value` vs. `Nothing` vs. `""` conversions.
  - Culture-dependent decimal/date formatting (`,` vs. `.`, `dd/MM/yyyy` vs. `MM/dd/yyyy`) and `DateTime.Now` without clock abstraction.

## 4. Modernization & Meeting-Ready Output Standard

1. **Trace End-to-End Call Chain:** `VB6 Form/Module/COM` → `VB.NET (if any)` → `Parent Stored Proc` → `Child Stored Procs` → `#temp` / tables / external APIs.
2. **Evidence Tagging (Anti-Bias):** Tag every claim as `PROVEN` (`file:line`), `OBSERVED_INFERENCE`, or `UNVERIFIED` (e.g., missing COM source, external caller, or uninspected child proc). Never base a *To-Be* cutover on `UNVERIFIED` behavior without flagging it as a blocker.
3. **Minimal-Impact Seam:** Prefer a Strangler Fig adapter preserving the exact legacy contract (params, `OUTPUT`, return codes, `NextRecordset`, null semantics), gated by a feature flag / shadow comparison, bounded HTTP timeout + idempotency, and a 1-step rollback.
4. **Deliverables Ready for Implementation:**
   - Offline interactive HTML *As-Is vs. To-Be* report (`templates/interactive-report-template.html` via `artifact-path.mjs`).
   - Approved `spec-to-plan` Implementation Plan (`templates/implementation-plan-template.md`) with its **§1.1 Evidence & Assumptions Ledger**, exact target files, test/characterization strategy, and rollback plan.
