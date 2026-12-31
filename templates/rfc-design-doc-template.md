# RFC / Technical Design Document

| Field | Value |
| :--- | :--- |
| **RFC Title** | `<Initiative / Feature Name>` |
| **Author / Tech Lead** | `<name>` |
| **Target Service(s)** | `<service-a, service-b>` |
| **Jira Epic** | `<PROJ-100 or N/A>` |
| **Status** | `DRAFT` \| `IN_REVIEW` \| `APPROVED` |

## Executive Summary
- **Problem & Goal (2–3 sentences):** `<what problem is being solved and expected outcome>`
- **Key Architectural Choice:** `<chosen approach and why>`
- **Cross-Team Impact:** `<dependent squads/services, or "None">`

---

## 1. Context, Scope & Non-Goals
- **In Scope:** `<concrete deliverables>`
- **Non-Goals (Explicitly Out of Scope):** `<what will NOT be changed in this initiative>`

## 2. Proposed Design & Contracts
- **E2E Flow:** `<component/sequence overview>`
- **Contract / Schema Changes (`contracts/`):** `<additive or versioned API/event/DB changes>`
- **Alternatives Considered & Rejected:**
  - `<Option B — rejected because ...>`
- **Fragile Premises (Attack the Premise):**
  - `<Premise that would invalidate this design if false + cheapest check to disprove it>`

## 3. Security, Resilience & FinOps
- **Security & PII:** `<authn/authz, input validation, data protection>`
- **Resilience & Failure Modes:** `<timeouts, retries, idempotency, DLQ/fallback>`
- **FinOps / Cost Impact:** `<compute, DB/index, or observability cost trade-offs>`

## 4. Rollout, Observability & Rollback
- **Rollout Sequence:** `<feature flags, expand-contract steps, consumer/producer order>`
- **Observability Signals:** `<metrics, structured logs, alerts to watch>`
- **Rollback Plan:** `<exact reversible steps if error rate or latency degrades>`

## 5. Open Questions & Sign-Off
- [ ] `<decision needed from stakeholder/team>`
