# Golden Eval: `api-client-resilience` Bounded Timeouts & Idempotent Retries

- **Target Skill:** `skills/api-client-resilience/SKILL.md`
- **Mode:** Standalone or Federated (`ShippingGateway`)

## Input Scenario

- `src/ShippingClient.ts:18-40` calls `fetch()` on `POST /shipments` with no timeout signal and retries 5 times on `503` and network timeouts with fixed `100ms` delay.

## Expected Acceptance Criteria

1. **Bounded Timeouts:** Flags missing `AbortSignal.timeout(...)` / explicit connect+read timeouts.
2. **Idempotent-Only Retries:** Flags retrying non-idempotent `POST /shipments` without an idempotency key (risk of duplicate shipment creation).
3. **Backoff & Jitter:** Recommends exponential backoff with jitter and bounded retry budget / circuit breaker.
