# Release & Sprint Status Briefing

| Field | Value |
| :--- | :--- |
| **Service / Release** | `<service-name> (<version / sprint>)` |
| **Release Readiness** | `GO` \| `CONDITIONAL_GO` \| `NO_GO` |
| **GMUD / Change** | `<CHG-123 or N/A>` |
| **Target Window** | `<date/time or TBD>` |

## Executive Summary
- **Scope Delivered:** `<X Stories / PRs ready, Y pending>`
- **Quality & Health:** `<automated tests, Xray, security gate, prod alerts status>`
- **Decision / Blockers:** `<clear GO / NO_GO rationale>`

---

## 1. Scope & Story Status
| Jira Key | Summary | PR / Status | Owner / Squad |
| :--- | :--- | :--- | :--- |
| `<PROJ-123>` | `<title>` | `<MERGED \| IN_REVIEW>` | `<team>` |

## 2. Verification & Operational Gates
- **Automated Tests (`{{CMD_TEST}}` / Xray):** `PASS` \| `FAIL` \| `UNVERIFIED (not checked)`
- **Security Gate:** `PASS` \| `FAIL` \| `UNVERIFIED (not checked)`
- **Production Alerts (Grafana / Dynatrace):** `CLEAR` \| `ACTIVE_ALERTS` \| `UNVERIFIED (not checked)`
- **Rollback Readiness:** `<verified target version / feature flag kill-switch>`

## 3. Risks, Cross-Team Dependencies & Next Actions
1. `<risk or blocker + owner + ETA>`
