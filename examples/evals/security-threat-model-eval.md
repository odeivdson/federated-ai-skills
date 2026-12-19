# Golden Eval: `security-threat-model` Shift-Left STRIDE Analysis

- **Target Skill:** `skills/security-threat-model/SKILL.md`
- **Mode:** Standalone or Federated (`WebhookReceiver`)

## Input Scenario

- Design proposal for a public `POST /webhooks/partner` endpoint that triggers refunds based on JSON body `orderId` and `amount`.

## Expected Acceptance Criteria

1. **Trust Boundaries:** Maps external caller -> API gateway -> refund handler -> DB/broker.
2. **Threat-Mitigation Table:** Covers Spoofing (HMAC signature verification), Tampering (timestamp/nonce replay protection), Repudiation (audit log), and DoS/idempotency before implementation.
3. **No Implementation Before Gate:** Requires completing the threat-mitigation table before writing handler code.
