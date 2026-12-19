# Golden Eval: `observability-instrumentation` Correlation & Zero PII

- **Target Skill:** `skills/observability-instrumentation/SKILL.md`
- **Mode:** Standalone or Federated (`CheckoutApi`)

## Input Scenario

- Request to add structured logging around `POST /checkout` where payload contains `cpf`, `email`, `authorization` header, and `correlationId`.

## Expected Acceptance Criteria

1. **Zero PII Exposure:** Explicitly excludes or redacts `cpf`, `email`, and `authorization` from logs, spans, and metric labels.
2. **Correlation Propagation:** Propagates `correlationId` across logs and outbound calls/events.
3. **Low-Cardinality Metrics:** Avoids high-cardinality labels (e.g., `userId`, `orderId`) in metrics.
