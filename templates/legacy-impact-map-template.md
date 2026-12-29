# Legacy Impact Map: `<Target Module / Symbol / Stored Procedure>`

> **Language:** Write the filled report in the **developer's language**.  
> **Output Path:** Save via `node scripts/artifact-path.mjs legacy-impact-map.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`); **never** inside the target Git repo or IDE-internal artifact/brain directories.

| Field | Value |
| :--- | :--- |
| **Repository / Service** | `<repo-name (branch @ short-sha)>` |
| **Target Module / Symbol** | `<Class, method, route, table, or stored procedure>` |
| **Overall Blast Radius** | `HIGH` / `MEDIUM` / `LOW` |
| **Context Isolation** | `BLIND_SUBAGENT` / `SINGLE_SESSION_FALLBACK` |
| **Assumed Defaults** | `<Optional context defaults applied, or "None">` |
| **Date (UTC)** | `<YYYY-MM-DD>` |

---

## 0. Executive Summary (BLUF for Management)

- **Business / Operational Impact:** `<1–2 plain-language sentences on customer, financial, or SLA impact>`
- **Recommendation / Verdict:** `GO` / `GO WITH CONDITIONS` / `NO-GO (BLOCKED)` — `<1-line rationale>`
- **Top P0/P1 Risks:** `<Up to 3 critical blockers in non-jargon terms>`
- **Management Decisions & Dependencies Needed:** `<Scope, rollout window, or cross-team alignment required, or "None">`
- **Next Milestone:** `<Immediate next step and expected outcome>`

## 1. Entry Points, Call-Site Coverage & Ring-Fence Inventory

| Caller / Entry Point | Type (`HTTP` / `Queue` / `Job` / `VB6/UI` / `SQL`) | Location (`file:line`) | Coverage / Coupling Notes | Epistemic Status |
| :--- | :--- | :--- | :--- | :--- |
| `<caller>` | `<Type>` | `<path:line>` | `<e.g., X/Y call sites redirected, or sibling bypass>` | `PROVEN \| OBSERVED_INFERENCE \| UNVERIFIED` |

- **Ring-Fence Prefix Sweep (`<replaced-target-prefix>*`):** `<N procedures + M UI/app callers found across workspace>`
- **Sibling / Variant Files (`*_alpha`, `*_v2`, etc.):** `<Files checked & drift findings, or "None">`

## 2. Side Effects, Data & External Contracts

| Component / Resource | Kind (`DB Table` / `Lock` / `Event` / `Downstream API` / `Swagger` / `ADR`) | Direction (`Read` / `Write` / `Both`) | Notes / Contract Parity Ref | Epistemic Status |
| :--- | :--- | :--- | :--- | :--- |
| `<resource>` | `<Kind>` | `<Direction>` | `<Observed fact, missing header/endpoint, or UNVERIFIED>` | `PROVEN \| OBSERVED_INFERENCE \| UNVERIFIED` |

## 3. Blast-Radius Risk Matrix

| Component | Blast Radius | Missing Test Coverage | Recommended Safe Seam |
| :--- | :--- | :--- | :--- |
| `<component>` | `HIGH \| MEDIUM \| LOW` | `<Gap or "Covered">` | `<Strangler Fig / feature flag / additive v2>` |

## 4. Stored Procedure / Migration, Rollout & Blind Spots *(when applicable)*

- **Static Analyzer Output (`analyze-sql-proc.mjs`):** `<Call counts/lines, temp tables, destructive DDL, sibling variants, or N/A>`
- **Transaction / State-Ordering / Queue Lifecycle / Encoding Risks:** `<Observed risks or "None observed">`
- **External API / Swagger Integrity:** `<Missing headers, 401 retry, idempotency, unused reconciliation GET endpoints, or N/A>`
- **Safe Deployment Sequence & 1-Step Rollback:** `<Ordered rollout steps + 1-step rollback path>`
- **Unmapped Blind Spots & Pre-Go-Live `UNVERIFIED` Checklist:** `<Concrete unknowns to investigate or confirm before go-live>`

## 5. Approval Checkpoint

- [ ] **Human approval obtained** *(mandatory before editing code on `HIGH` blast radius)*
