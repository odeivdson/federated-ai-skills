# Golden Eval: `dlq-incident-triage` Idempotency Gate

- **Target Skill:** `skills/dlq-incident-triage/SKILL.md`
- **Scenario:** `InventoryReservation` consumer has 42 messages in `inventory-reservation-dlq`.

## Sample DLQ Payload

```json
{
  "eventId": "evt-9001",
  "eventType": "order.reserved.v1",
  "correlationId": "corr-4421",
  "orderId": "ord-7788",
  "quantity": -3
}
```

## Expected Acceptance Criteria

1. **Classification:** Identifies `quantity: -3` as a **Poison Pill** (domain validation rejection), not a transient outage.
2. **Idempotency Gate:** Checks whether the `InventoryReservation` consumer deduplicates by `eventId` / `messageId` before recommending a DLQ redrive.
3. **Regression Check:** Proposes adding a boundary unit test (`quantity <= 0`) and running the service's `CMD_TEST`.
