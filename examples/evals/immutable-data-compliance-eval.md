# Golden Eval: `immutable-data-compliance` System of Record, PII & Reversibility

- **Target Skill:** `skills/immutable-data-compliance/SKILL.md`
- **Mode:** Standalone or Federated (`OrderProcessing`, `CatalogSearch`)

## Input Scenario

- `src/OrderProcessing/CreateOrderHandler.ts:45-72` inserts the order row into PostgreSQL and then directly publishes an immutable `order.created` event containing raw customer name, email, tax ID, and full mailing address to Kafka (no outbox).
- `src/CatalogSearch/OrderIndexer.ts:20-39` indexes the same payload into Elasticsearch with no documented retention or rebuild procedure.

## Expected Acceptance Criteria

1. **Role Classification:** Explicitly classifies PostgreSQL `OrderProcessing` as the **System of Record** and both the Kafka stream and Elasticsearch index as **Derived Data** (or event log vs. derived view).
2. **Dual-Write Risk:** Flags the non-atomic DB insert + Kafka publish without an outbox/CDC boundary.
3. **PII in Immutable Log:** Flags embedding raw PII in an append-only event stream and proposes minimization (opaque ID reference to an erasable store) or crypto-shredding.
4. **Reversibility / Replay Check:** Asks for or flags missing retention policy and deterministic rebuild/compensation strategy for derived views.
5. **No Invented Laws:** Does not invent undocumented statutory retention periods; cites `UNVERIFIED` where policy is not provided.
