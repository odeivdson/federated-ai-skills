# Implementation Plan: `<Feature or Task Title>`

> **Language:** Write the filled plan in the **developer's language** when presenting or sharing it for a target repository.  
> **Output Path (when saving a shareable file):** Generate via `node scripts/artifact-path.mjs <slug>-implementation-plan.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`) so ephemeral plans stay outside target Git repos and IDE-internal artifact/brain directories.

| Field | Value |
| :--- | :--- |
| **Feature / Task** | `<Short descriptive title>` |
| **Repository / Service** | `<repo-name>` |
| **Jira / Issue** | `<JIRA-KEY or N/A>` |
| **Risk Tier** | `LOW` / `MEDIUM` / `HIGH` |
| **Spec Tier** | `P` (trivial) / `M` (mini-spec) / `G` (full spec) |
| **Status** | `DRAFT — AWAITING APPROVAL` |
| **Workspace Mode** | `SINGLE_WORKSPACE_FALLBACK` / `GIT_WORKTREE_ISOLATED` / `ORCA_WORKTREE` |
| **Date (UTC)** | `<YYYY-MM-DD>` |

---

## 1. Executive Summary (BLUF) & Objective

- **Goal:** `<1–2 sentences describing the problem and expected outcome>`
- **Business Impact / Risk of Delay:** `<Customer, operational, or SLA impact in plain language for management>`
- **Now → Want:** `<Current behavior>` → `<Expected behavior after this change>`
- **Acceptance Criteria (`MUST`, concrete values):** `<Use "MUST" (not "should") with testable input -> output values so each criterion maps directly to a test>`
- **Management Alignment / External Dependencies:** `<Approvals, rollout windows, or partner teams needed, or "None">`
- **Size Target:** `<Expected diff size; keep <= ~100 lines when practical, or propose splitting>`
- **Assumed Defaults:** `<List any optional context defaults applied, or "None">`

### 1.1 Evidence & Assumptions Ledger (Anti-Bias)

| Claim / Assumption | Source (`Prompt` / `Code`) | Epistemic Status (`PROVEN` / `OBSERVED_INFERENCE` / `UNVERIFIED`) | Evidence (`file:line` or `N/A`) | Bias / Falsification Check |
| :--- | :--- | :--- | :--- | :--- |
| `<Behavior or rule relied upon by this plan>` | `Code` | `PROVEN` | `<path/to/file:line>` | `<What would disprove this?>` |
| `<Unconfirmed assumption from prompt or missing proc>` | `Prompt` | `UNVERIFIED` | `N/A` | `<Confirm before implementing>` |

## 2. Scope & Non-Goals

### In Scope (Target Files / Modules)

| File / Module | Action (`Create` / `Update` / `Delete`) | Purpose |
| :--- | :--- | :--- |
| `<path/to/file>` | `Update` | `<Specific responsibility>` |
| `<path/to/test>` | `Create` | `<Unit / edge-case coverage>` |

### Non-Goals (Explicitly Out of Scope)

- `<Item intentionally not changed in this task>`

### Agent Boundaries (Three-Tier)

- **Always:** `<Actions taken without asking, e.g., run target tests, follow the Code Style Anchor>`
- **Ask first:** `<Decisions requiring human sign-off, e.g., new dependencies, schema migrations, public API changes>`
- **Never:** `<Hard limits, e.g., commit secrets, disable failing tests, edit unrelated production configs>`

## 3. Architectural & Contract Impact

- **Contracts / Schemas (`contracts/`):** `None` / `Additive` / `Breaking` — `<Details & impacted producers/consumers>`
- **ADRs / Patterns Reused:** `<Existing helpers, modules, or ADRs reused; avoid speculative abstractions>`
- **Code Style Anchor:** `<1 real repo file:line snippet showing naming/error/test conventions — beats 3 paragraphs of prose>`
- **Hygiene / Encoding / Messages:** `<Repeated error/user-facing messages to centralize, mixed UTF-8/BOM encodings, or "Clean">`

## 4. Ordered Implementation Steps

| # | Step | Target File(s) | Verification Check |
| :--- | :--- | :--- | :--- |
| 1 | `<Contract/schema update or test harness>` | `<paths>` | `<Command or assertion>` |
| 2 | `<Core implementation>` | `<paths>` | `<Command or assertion>` |
| 3 | `<Edge-case tests & full suite>` | `<paths>` | `<CMD_TEST>` |
| 4 | `<Self-review via pr-reviewer & fix confirmed issues>` | `<diff>` | `No HIGH/CRITICAL regressions` |

## 5. Shift-Left Pre-Review Checklist

- **Failure Modes & Edge Cases:**
  - [ ] Null / empty / invalid inputs handled explicitly
  - [ ] Duplicate delivery / idempotency considered (when applicable)
  - [ ] Concurrency / race conditions guarded (when applicable)
  - [ ] Outbound timeouts & partial failures handled (when applicable)
- **Security & Observability:**
  - [ ] Authz / input validation boundaries preserved
  - [ ] Zero raw PII or secrets in logs, errors, or fixtures
  - [ ] `correlationId` / key metrics propagated (when applicable)
- **Quality & Tests:**
  - [ ] Real assertions mapped to requirements (zero theater tests)
  - [ ] Automated test suite planned (`<CMD_TEST>`)

## 6. Identified Gaps, Technical Debt & Rollback

### 6.1 Gaps & Technical Debt (Discovered in Repo)

> Default every discovered debt item to **`[ ] Follow-up`** to avoid scope creep. Pre-check **`[x] Fix Now`** *only* when directly inside the changed path or representing a concrete bug/security risk.

- [ ] **Fix Now:** `<Small, high-risk issue directly in the changed path — file:line + reason>`
- [ ] **Follow-up (out of scope):** `<Larger hotspot/dep/duplication — file:line + severity + module>` *(Only recommend Jira/GitHub Issue cards for `severity >= MEDIUM` grouped by module; keep in this file otherwise.)*

### 6.2 Rollback & Open Risks

- **Rollback Strategy:** `<How to revert safely; note schema/migration compatibility if applicable>`
- **Fragile Premises (Attack the Premise):** `<1–2 premises that, if false, would invalidate this plan + cheapest check to disprove them>`
- **Business Questions / `UNVERIFIED` Items (max 1–2):** `<Plain-language question for the developer to confirm before approving, or "None">`

## 7. Approval Gate

- [ ] **Approved to proceed with implementation** *(Reviewer / Developer sign-off)*

> **Execution Discipline:** Implement **one approved slice at a time in a fresh session** using only this plan and the target files. If requirements or behavior change mid-implementation, **update this spec first**, then adjust code and tests (prevents silent drift).
