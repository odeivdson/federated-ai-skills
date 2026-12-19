## Pull Request Summary

| Field | Value |
| :--- | :--- |
| **Jira Story** | `<PROJ-123 or N/A>` |
| **Parent Epic** | `<PROJ-100 or N/A>` |
| **Xray / Tests** | `<PROJ-124 or N/A>` |
| **Change / GMUD ID** | `<CHG-0000 or N/A>` |
| **Risk Tier** | `LOW` \| `MEDIUM` \| `HIGH` |
| **Context Isolation** | `BLIND_SUBAGENT` \| `SINGLE_SESSION_FALLBACK` |
| **Regression Check** | `PASS` \| `FAIL` \| `UNVERIFIED (not run)` |

## 1. Summary & Scope

- **What changed:** `<1–2 sentences describing what changed and why>`
- **Out of scope:** `<explicitly excluded items, or "None">`
- **Design decision (if applicable):** `<pattern chosen or YAGNI note + evolution trigger from design-pattern-guide, or "N/A">`

## 2. Contracts & Blast Radius

- **API / Event / DB / Queue Changes:** `<breaking/additive changes, or "None observed">`
- **Affected Callers / Consumers:** `<paths/services affected, or "None observed">`

## 3. Pre-PR Review & Regression Gate

- **Status:** `APPROVE` \| `COMMENT` \| `REQUEST_CHANGES` \| `UNVERIFIED (not run)`
- **Key Findings (`CRITICAL` / `WARNING`):** `<concise list with Epistemic Status (PROVEN | OBSERVED_INFERENCE | UNVERIFIED), or "No findings observed">`
- **Accepted Residual Risks (if any):** `<explicit owner/reason, or "None">`

## 4. Verification Evidence

- **Build (`{{CMD_BUILD}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed summary>`
- **Lint (`{{CMD_LINT}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed summary>`
- **Tests (`{{CMD_TEST}}`):** `PASS` \| `FAIL` \| `UNVERIFIED (not run)` — `<observed pass/fail counts>`

```text
<Paste concise observed output here, or write: UNVERIFIED (not run)>
```

## 5. Checklist Rápido

- [ ] Changes align strictly with every acceptance criterion on the linked Jira Story (`jira-story-alignment`)
- [ ] API/event contracts checked for backward compatibility (`contract-evolution-check`)
- [ ] Idempotency, retries, and error/DLQ handling verified
- [ ] Structured logging and `correlationId` propagation preserved (zero PII/secrets)
- [ ] No artificial coverage/static-analysis suppressions (`NOSONAR`, `[ExcludeFromCodeCoverage]`, `istanbul ignore`) or theater tests
