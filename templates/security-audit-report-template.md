# Security Audit Report: `<Repository / PR / Release>`

> **Language:** Write the filled report in the **developer's language**.  
> **Output Path:** Save via `node scripts/artifact-path.mjs security-audit-report.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`); **never** inside the target Git repo or IDE-internal artifact/brain directories.  
> **Verification:** Validate with `node scripts/verify-evidence.mjs <report-path>` before concluding.

| Field | Value |
| :--- | :--- |
| **Repository / Service** | `<repo-name>` |
| **Scope (PR / Commit / Dir)** | `<PR URL, branch, commit SHA, or path>` |
| **Context Isolation** | `BLIND_SUBAGENT` / `SINGLE_SESSION_FALLBACK` |
| **Security Gate** | `PASS` / `FAIL` *(mandatory `FAIL` on any `PROVEN` or `OBSERVED_INFERENCE` `CRITICAL`/`HIGH`)* |
| **Assumed Defaults** | `<Optional context defaults applied, or "None">` |
| **Date (UTC)** | `<YYYY-MM-DD>` |

---

## 1. Executive Summary

`<2–3 lines summarizing scope audited, Security Gate verdict, and top blocker(s) if any.>`

## 2. Security Findings

| ID | Severity | Epistemic Status | Category | Location (`file:line`) | Observed Evidence | Falsification Check | Required Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `S-1` | `CRITICAL \| HIGH \| MEDIUM \| LOW` | `PROVEN \| OBSERVED_INFERENCE \| UNVERIFIED` | `<Secrets / AuthZ / Injection / PII / IaC>` | `<path:line>` | `<Exact observed code/config>` | `<Upstream guard/control checked>` | `<Concrete fix>` |

*(If no findings were observed, state explicitly: "No vulnerabilities observed within the inspected scope.")*

## 3. Categories Audited

- [ ] Secrets & Credentials (hardcoded keys, `.env`, private keys)
- [ ] AuthN / AuthZ & Trust Boundaries (IDOR/BOLA, wildcard IAM)
- [ ] Injection & Unsafe Deserialization (SQL/NoSQL/cmd/SSRF/XSS/path traversal)
- [ ] Data Protection (`POL_OBSERVABILITY` — zero PII/tokens in logs/errors)
- [ ] Supply Chain & IaC (dependency bumps, container privileges, `:latest`)

## 4. `UNVERIFIED` / Deferred Checks

- `<Any runtime config, IAM policy, or external service not inspected — never framed as a proven CRITICAL/HIGH bug>`
