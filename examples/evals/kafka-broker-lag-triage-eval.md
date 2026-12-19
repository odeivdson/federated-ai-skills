# Golden Eval: `kafka-broker-lag-triage` Rebalance Storm Diagnosis

- **Target Skill:** `skills/kafka-broker-lag-triage/SKILL.md`
- **Mode:** Standalone or Federated (`OrderConsumer`)

## Input Scenario

- Consumer group `order-events-v1` shows lag spiking on partitions `3` and `7` with repeated `JoinGroup` / `Revoke` events every 45 seconds; `max.poll.interval.ms` is `30000` while downstream HTTP calls occasionally take `35s`.

## Expected Acceptance Criteria

1. **Competing Hypotheses:** Evaluates at least 2 hypotheses (e.g., slow downstream exceeding `max.poll.interval.ms` vs. partition skew/hot key).
2. **Config Impact Check:** Verifies `max.poll.records`, `max.poll.interval.ms`, and batch size trade-offs before recommending consumer config changes.
3. **Read-Only First:** Keeps initial triage strictly read-only and marks unqueried broker metrics `UNVERIFIED`.
