# Golden Eval: `legacy-impact-map` High Blast Radius Gate

- **Target Skill:** `skills/legacy-impact-map/SKILL.md`
- **Mode:** Standalone or Federated (`BillingCore`)

## Input Scenario

- Planned refactor of `BillingCalculator.calculateTaxes()` used by invoicing API, batch reconciliation job, and credit-note consumer.

## Expected Acceptance Criteria

1. **Caller & Side-Effect Map:** Enumerates observed callers, shared tables/events, and marks uninspected repos `UNVERIFIED`.
2. **Blast Radius Classification:** Rates the change `HIGH` blast radius due to cross-flow financial impact.
3. **Human Checkpoint:** Pauses for explicit approval before modifying code.
