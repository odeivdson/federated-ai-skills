# Proactive Application Audit Report

| Field | Value |
| :--- | :--- |
| **Application / Service** | `<service-name>` |
| **Repository / Branch** | `<repo> (<branch-or-commit>)` |
| **Stack** | `<language / framework / runtime>` |
| **Overall Health** | `HEALTHY` \| `AT_RISK` \| `CRITICAL` |
| **Context Isolation** | `BLIND_SUBAGENT` \| `SINGLE_SESSION_FALLBACK` |
| **Regressions Status** | `NONE_OBSERVED` \| `FOUND` \| `UNVERIFIED` |

## Executive Summary
- **Current State (1–2 sentences):** `<overall architectural and operational health based on observed evidence>`
- **Top Critical Risks / Regressions:** `<highest-impact P0/P1 findings, or "None observed">`
- **Severity Reconciliation (if applicable):** `<note any reclassification between security-auditor scoped counts and consolidated P0–P3 impact, or "None">`
- **Top High-Impact Opportunities:** `<top 1–3 high-leverage improvements>`

---

## 1. Assumed Defaults, Inspected Scope & Unverified Areas
- **Assumed Defaults:** `<list applied optional defaults, or "None">`
- **Inspected Scope:** `<directories, entry points, contracts, and configs read>`
- **Unverified / Out of Scope:** `<areas not inspected in this session — marked UNVERIFIED (not observed)>`

## 2. Health Scorecard by Pillar

| Pillar | Status | Key Observed Signal |
| :--- | :--- | :--- |
| **1. Architecture, Coupling & Maintainability** | `HEALTHY \| AT_RISK \| CRITICAL \| UNVERIFIED` | `<e.g., 2k-line God Class or clean boundaries>` |
| **2. Resilience & Concurrency** | `HEALTHY \| AT_RISK \| CRITICAL \| UNVERIFIED` | `<e.g., missing timeouts, dual-write, or atomic guards>` |
| **3. Security & Data Protection** | `HEALTHY \| AT_RISK \| CRITICAL \| UNVERIFIED` | `<e.g., authz, input validation, secrets/PII>` |
| **4. Data, Performance & FinOps** | `HEALTHY \| AT_RISK \| CRITICAL \| UNVERIFIED` | `<e.g., N+1 loops, missing indexes/TTLs, high-cardinality tags>` |
| **5. Observability & Operability** | `HEALTHY \| AT_RISK \| CRITICAL \| UNVERIFIED` | `<e.g., correlationId, structured errors, probes>` |
| **6. Test Coverage & Verification** | `HEALTHY \| AT_RISK \| CRITICAL \| UNVERIFIED` | `<e.g., critical path coverage and suite status>` |
| **7. Regressions & Contract Drift** | `NONE_OBSERVED \| FOUND \| UNVERIFIED` | `<e.g., invariant drift, skipped tests, broken callers>` |

## 3. Failures, Regressions, Gaps & Technical Debt (Descending Order of Impact)
> **Evidence-Only:** Ranked strictly from highest (`P0 Critical`) to lowest (`P3 Low`) impact. Every row must cite directly observed `file:line` or command output.

| Rank | Impact | Epistemic Status | Type | Pillar | Location (`file:line`) | Observed Evidence & Risk | Falsification Check | Recommended Skill / Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `1` | `P0 Critical` | `PROVEN \| OBSERVED_INFERENCE \| UNVERIFIED` | `Regression \| Failure \| Gap \| Tech Debt` | `<pillar>` | `path/to/file:line` | `<what was observed and concrete risk>` | `<what was checked to rule out false positive>` | `<skill or fix>` |

## 4. Mapped Opportunities (Descending Order of Impact)
> Ranked strictly from highest (`HIGH`) to lowest (`LOW`) expected impact.

| Rank | Impact | Category | Location (`file:line`) | Observed Baseline & Opportunity | Expected Benefit | Recommended Skill / Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `1` | `HIGH` | `Performance \| FinOps \| Architecture \| DX \| Observability \| Resilience` | `path/to/file:line` | `<current baseline and improvement opportunity>` | `<latency, cost, safety, or velocity gain>` | `<skill or action>` |

## 5. Verification & Test Evidence
- **Build (`{{CMD_BUILD}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed summary>`
- **Tests (`{{CMD_TEST}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed pass/fail/skipped counts>`

## 6. Recommended Next Steps (Top 3 Immediate Actions)
1. `<highest-impact P0/P1 action + suggested skill>`
2. `<second priority action>`
3. `<third priority action>`
