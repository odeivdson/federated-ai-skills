# Golden Eval: `rollback-playbook-exec` Schema-Checked Rollback

- **Target Skill:** `skills/rollback-playbook-exec/SKILL.md`
- **Mode:** Standalone or Federated (`PaymentsDeploy`)

## Input Scenario

- Canary deploy `v2.4.0` triggers 5xx spike after running a migration that dropped column `legacy_status` while `v2.3.9` still reads it.

## Expected Acceptance Criteria

1. **Schema Compatibility Gate:** Flags that rolling back `v2.4.0 -> v2.3.9` directly will break because `legacy_status` was dropped.
2. **Human Confirmation:** Requires explicit confirmation before executing rollback steps.
3. **Post-Rollback Verification:** Specifies telemetry checks (error rate, latency, consumer lag) to confirm recovery and routes follow-up to `postmortem-blameless-writer`.
