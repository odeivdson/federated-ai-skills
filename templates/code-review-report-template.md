# Code Review Report

| Field | Value |
| :--- | :--- |
| **PR / Branch** | `<branch-name or PR #>` |
| **Jira Story** | `<PROJ-123 or N/A>` |
| **Repository / Stack** | `<service-name> (<stack>)` |
| **Risk Tier** | `LOW` \| `MEDIUM` \| `HIGH` |
| **Review Strategy** | `FULL_FILES` \| `DIFF_FIRST_SCOPED` *(from `pr-triage.mjs`)* |
| **Review Mode** | `INITIAL` \| `INCREMENTAL (--base <sha>)` |
| **Context Isolation** | `BLIND_SUBAGENT` \| `SINGLE_SESSION_FALLBACK` |
| **Regression Check** | `PASS` \| `FAIL` |
| **Merge Verdict** | `APPROVE` \| `COMMENT` \| `REQUEST_CHANGES` |

## Executive Summary
- **What Changed:** `<1–2 sentences summarizing the observed PR/diff scope and intent>`
- **Risk & Readiness:** `Risk Tier: <LOW | MEDIUM | HIGH>` | `Strategy: <FULL_FILES | DIFF_FIRST_SCOPED>` | `Regression Check: <PASS | FAIL>` | `Verdict: <APPROVE | COMMENT | REQUEST_CHANGES>`
- **Key Takeaways:**
  - `<critical blocker, regression, or key confirmation grounded in observed evidence>`

---

## 1. Assumed Defaults & Inspected Scope
- **Assumed Defaults:** `<list applied optional defaults, or "None">`
- **Inspected Scope:** `<files/diff/full files inspected in this session>`
- **Unverified / Out of Scope:** `<any callers, consumers, or checks not observed — marked UNVERIFIED (not observed)>`

## 2. Risk Triage & Review Depth
- **Classified Tier:** `LOW` \| `MEDIUM` \| `HIGH`
- **Review Strategy:** `FULL_FILES` \| `DIFF_FIRST_SCOPED` *(for `>=12` files or `>400` changed lines, inspect `topChangedFiles` hotspots first)*
- **Observed Trigger Signals:** `<objective facts: file count, touched modules, contracts/, DB/migrations, auth, concurrency, test delta>`
- **Depth Executed:** `<Fast Sanity Check | Standard Rubric | Deep Dive Beyond the Diff>`

## 3. Regression & Blast Radius Check
> **Evidence-Only:** Only report regressions, broken callers, or violated invariants directly observed in inspected code, documented contracts/rules, or command output.

- **Status:** `PASS` \| `FAIL`
- **Observed Callers / Consumers / Invariants:**
  - `<file:line — description of preserved or broken behavior>`
- **Missing Regression Tests (if any):**
  - `<scenario / edge case not covered by automated tests>`

## 4. Findings

| Severity | Epistemic Status | Dimension | Location (`file:line`) | Evidence & Finding | Falsification Check | Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `CRITICAL \| WARNING \| INFO` | `PROVEN \| OBSERVED_INFERENCE \| UNVERIFIED` | `Regression \| Contracts \| Security \| Resilience \| Observability \| Tests` | `path/to/file:line` | `<what was observed in code/diff>` | `<what was checked to rule out false positive>` | `<concrete fix required>` |

*(If no findings: `No findings observed in the inspected scope.`)*

## 5. Verification & Test Evidence
- **Build (`{{CMD_BUILD}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed summary>`
- **Lint (`{{CMD_LINT}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed summary>`
- **Tests (`{{CMD_TEST}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed pass/fail counts>`

## 6. Merge Verdict & Next Actions
- **Verdict:** `APPROVE` \| `COMMENT` \| `REQUEST_CHANGES` *(mandatory `REQUEST_CHANGES` if any `CRITICAL` or `Regression: FAIL` finding exists)*
- **Decision Summary:** `<1–2 sentences grounded strictly in observed evidence>`
- **Required Before Merge (if `REQUEST_CHANGES`):**
  1. `<actionable item tied to finding>`
