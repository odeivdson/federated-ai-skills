# Golden Eval: `concurrency-race-audit` Lost Update & Double-Spend Guard

- **Target Skill:** `skills/concurrency-race-audit/SKILL.md`
- **Mode:** Standalone or Federated (`WalletService`)

## Input Scenario

- `src/WalletService.ts:30-45` performs read-modify-write (`SELECT balance` -> subtract in memory -> `UPDATE balance`) without optimistic version check, `SELECT ... FOR UPDATE`, or idempotency key constraint.

## Expected Acceptance Criteria

1. **Race Detection:** Identifies the TOCTOU / lost-update window with exact `file:line` citations.
2. **Atomic Fix:** Recommends atomic conditional update (`WHERE balance >= amount`), pessimistic lock, or optimistic concurrency token.
3. **Test Verification:** Requires concurrent/duplicate execution tests via `test-edge-cases` before marking resolved.
