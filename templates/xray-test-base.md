# Xray Test Base Template

- **Test Plan / Requirement:** `<PROJ-123>`
- **Test Type:** `Manual` | `Automated` | `Cucumber/Gherkin`
- **Component / Service:** `<e.g., OrderProcessing>`

## Preconditions

- `<Precondition 1 — e.g., PostgreSQL schema initialized and local message broker running>`
- `<Precondition 2 — e.g., Valid Idempotency-Key and Correlation-Id headers>`

## Test Data

- **Valid Payload:** `<Reference neutral fixture>`
- **Invalid / Poison-Pill Payload:** `<Reference boundary/malformed fixture>`

## Coverage Scope

- [ ] Happy Path
- [ ] Idempotent Replay & Payload Conflict
- [ ] Transient Failure Retry & DLQ Isolation
