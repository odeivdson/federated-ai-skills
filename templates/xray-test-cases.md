# Xray Test Cases Template

## Option A: Manual Test Steps

| Step | Action | Data | Expected Result |
| --- | --- | --- | --- |
| 1 | Send `POST /api/v1/orders` with `Idempotency-Key` | `amount=125.50, currency=CAD` | `202 Accepted`, `status=PENDING` |
| 2 | Poll `GET /api/v1/orders/{id}` | `orderId` from Step 1 | `status=PAID` after async processing |
| 3 | Repeat `POST /api/v1/orders` with same key & body | Same `Idempotency-Key` | `202 Accepted` with `X-Idempotency-Replayed: true`, no duplicate order |
| 4 | Send poison-pill payload | `amount=666.66` | Isolated into Dead-Letter Queue after `maxReceiveCount` |

## Option B: Gherkin Scenario

```gherkin
Feature: Resilient Order Processing
  Scenario: Idempotent order creation and async completion
    Given a valid order payload with Idempotency-Key "req-001"
    When the client submits the order twice
    Then both responses return 202 Accepted
    And only one order and one outbox event are persisted
    And the asynchronous worker marks the order as PAID
```
