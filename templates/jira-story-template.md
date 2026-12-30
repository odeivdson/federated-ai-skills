# Jira Story Template (Business + Technical Description)

## [Business] Context & Value

- **Story Points:** `<N>` *(must match the sum of subtask Story Points when synced via `jira-sync.mjs`)*

**As a** `<persona / caller>`
**I want** `<capability>`
**So that** `<measurable business outcome>`

### Business Rules
- `<Rule 1 — e.g., Orders below 0.01 or above 1,000,000.00 must be rejected>`
- `<Rule 2 — e.g., Duplicate requests with the same Idempotency-Key must not double-charge>`

### Acceptance Criteria
- [ ] `<AC 1: Happy path outcome>`
- [ ] `<AC 2: Validation / error handling outcome>`
- [ ] `<AC 3: Async / retry / DLQ behavior>`

---

## [Technical Description]

### Architecture & Contracts
- **Service(s) Affected:** `<e.g., OrderProcessing / InventoryReservation>`
- **Inputs (HTTP / Topic / Queue):** `<e.g., POST /api/v1/orders>`
- **Outputs (Events / Calls):** `<e.g., order.created.v1>`
- **Externalized Config / Secrets:** `<Config repo keys or secret store refs — mark unknown runtime values UNVERIFIED>`

### Persistence, Idempotency & Resilience
- **Database Changes:** `<Tables / indexes / migrations>`
- **Idempotency Strategy:** `<Key + unique constraint / conditional update>`
- **Retry & DLQ Policy:** `<Max retries, visibility timeout, DLQ target>`

### Observability & Rollout
- **Telemetry:** `<correlationId propagation, metrics, alerts>`
- **Rollback Plan:** `<Feature flag / additive migration rollback>`
