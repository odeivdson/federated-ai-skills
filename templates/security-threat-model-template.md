# Security Threat Model: `<Feature / Endpoint / Integration>`

> **Language:** Write the filled report in the **developer's language**.  
> **Output Path (when saving a shareable file):** Generate via `node scripts/artifact-path.mjs security-threat-model.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`) so ephemeral reports stay outside target Git repos and IDE-internal artifact/brain directories.

| Field | Value |
| :--- | :--- |
| **Repository / Service** | `<repo-name>` |
| **Scope / Feature** | `<Endpoint, queue, webhook, auth flow, or pipeline>` |
| **Jira / RFC** | `<JIRA-KEY / RFC link or N/A>` |
| **Assumed Defaults** | `<Optional context defaults applied, or "None">` |
| **Date (UTC)** | `<YYYY-MM-DD>` |

---

## 0. Executive Summary (BLUF for Management)

- **Security Posture / Verdict:** `READY WITH CONTROLS` / `BLOCKED (HIGH/CRITICAL CONTROLS MISSING)` / `NEEDS APPSEC REVIEW`
- **Business & Compliance Impact:** `<Sensitive data, regulatory exposure, or blast radius in plain language>`
- **Top Mandatory Pre-Code Controls:** `<Up to 3 critical controls required before go-live>`
- **Accepted Risks / Leadership Sign-Off Needed:** `<Any residual risk requiring Tech Lead / AppSec / Management sign-off, or "None">`

## 1. Entry Points, Trust Boundaries & Sensitive Assets

| Asset / Entry Point | Exposure (`Public` / `Internal` / `Private`) | AuthN / AuthZ Boundary | Sensitive Data (PII / Secrets / Financial) |
| :--- | :--- | :--- | :--- |
| `<HTTP route / topic / webhook / job>` | `<Exposure>` | `<Boundary>` | `<Classification>` |

## 2. STRIDE / OWASP Threat & Mitigation Table

| ID | STRIDE Category | Threat | Entry Point | Severity | Required Control (Pre-Code) | Status (`PLANNED` / `VERIFIED` / `UNVERIFIED`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `T-1` | `Spoofing` | `<Description>` | `<Entry point>` | `HIGH` | `<Specific control>` | `PLANNED` |
| `T-2` | `Tampering` | `<Description>` | `<Entry point>` | `MEDIUM` | `<Specific control>` | `PLANNED` |
| `T-3` | `Information Disclosure` | `<Description>` | `<Entry point>` | `HIGH` | `<Masking / projection>` | `PLANNED` |
| `T-4` | `Denial of Service` | `<Description>` | `<Entry point>` | `MEDIUM` | `<Rate limit / payload cap>` | `PLANNED` |

## 3. Out-of-Scope / Accepted Risks

- `<Risk accepted explicitly by Tech Lead / AppSec, or "None">`

## 4. Verification Before Merge

- [ ] Required controls implemented and covered by negative/edge-case tests
- [ ] Zero raw PII, tokens, or secrets in logs, errors, or test fixtures
- [ ] Re-checked by `security-auditor` on the final diff (when auth/contracts/sensitive data change)
