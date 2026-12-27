# Legacy Impact Map: `<Target Module / Symbol / Stored Procedure>`

> **Language:** Write the filled report in the **developer's language**.  
> **Output Path:** Save via `node scripts/artifact-path.mjs legacy-impact-map.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`); **never** inside the target Git repo or IDE-internal artifact/brain directories.

| Field | Value |
| :--- | :--- |
| **Repository / Service** | `<repo-name>` |
| **Target Module / Symbol** | `<Class, method, route, table, or stored procedure>` |
| **Overall Blast Radius** | `HIGH` / `MEDIUM` / `LOW` |
| **Assumed Defaults** | `<Optional context defaults applied, or "None">` |
| **Date (UTC)** | `<YYYY-MM-DD>` |

---

## 1. Entry Points & Call Graph

| Caller / Entry Point | Type (`HTTP` / `Queue` / `Job` / `Internal` / `SQL`) | Location (`file:line`) | Coupling Notes |
| :--- | :--- | :--- | :--- |
| `<caller>` | `<Type>` | `<path:line>` | `<Observed coupling>` |

## 2. Side Effects, Data & External Contracts

| Component / Resource | Kind (`DB Table` / `Lock` / `Event` / `Downstream API` / `ADR`) | Direction (`Read` / `Write` / `Both`) | Notes / Contract Ref |
| :--- | :--- | :--- | :--- |
| `<resource>` | `<Kind>` | `<Direction>` | `<Observed fact or UNVERIFIED>` |

## 3. Blast-Radius Risk Matrix

| Component | Blast Radius | Missing Test Coverage | Recommended Safe Seam |
| :--- | :--- | :--- | :--- |
| `<component>` | `HIGH \| MEDIUM \| LOW` | `<Gap or "Covered">` | `<Strangler Fig / feature flag / additive v2>` |

## 4. Stored Procedure / Migration Notes *(when applicable)*

- **Static Analyzer Output (`analyze-sql-proc.mjs`):** `<Summary or N/A>`
- **Transaction / Locking / Encoding Risks:** `<Observed risks or "None observed">`

## 5. Approval Checkpoint

- [ ] **Human approval obtained** *(mandatory before editing code on `HIGH` blast radius)*
