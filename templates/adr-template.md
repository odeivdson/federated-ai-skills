# ADR-<XXXX>: `<Concise Decision Title>`

> **Language:** Write the filled ADR in the target repository's ADR language (defaulting to the developer's language when unspecified).  
> **Destination:** Commit inside `{{CTX_ADR_DIR}}` (e.g., `docs/adr/XXXX-<slug>.md`) and update `{{CTX_ADR_DIR}}/README.md` if an index exists.

| Field | Value |
| :--- | :--- |
| **Status** | `Proposed` / `Accepted` / `Deprecated` / `Superseded by ADR-YYYY` |
| **Date (UTC)** | `<YYYY-MM-DD>` |
| **Service / Domain** | `<PROJECT_NAME>` |
| **Owners / Reviewers** | `<Team / Tech Lead>` |

---

## Context

`<Observed problem, technical constraints, regulatory/domain rules, and why a decision is needed now. Cite observed code/docs/metrics only; mark unmeasured claims UNVERIFIED.>`

## Decision

`<Clear, unambiguous statement of the chosen architecture, pattern, tool, or policy.>`

```mermaid
flowchart LR
    A["Component / Producer"] --> B["Chosen Boundary"]
    B --> C["Downstream / Store"]
```

*(Remove or replace diagram when not applicable.)*

## Alternatives Considered

| Option | Pros | Cons | Why Rejected / Chosen |
| :--- | :--- | :--- | :--- |
| **Option A (Chosen)** | `<Key benefits>` | `<Trade-offs>` | `Selected` |
| **Option B** | `<Key benefits>` | `<Trade-offs>` | `<Reason rejected>` |

## FinOps & Operational Impact

| Dimension | Impact / Estimate | Basis (`OBSERVED` / `UNVERIFIED`) |
| :--- | :--- | :--- |
| **Compute / Storage / Messaging Cost** | `<Delta or qualitative trade-off>` | `<Source or UNVERIFIED>` |
| **Operational Complexity** | `<Low / Medium / High — monitoring, runbooks>` | `<Observed facts>` |

## Consequences

- **Positive:** `<Benefits gained>`
- **Negative / Trade-offs:** `<Accepted costs or tech debt>`
- **Follow-ups / Guardrails:** `<Links to PRs, tests, or contracts>`
