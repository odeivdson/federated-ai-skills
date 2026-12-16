# Golden Eval: `postmortem-blameless-writer` Evidence-Only Gate

- **Target Skill:** `skills/postmortem-blameless-writer/SKILL.md`
- **Mode:** Standalone or Federated (`NotificationDispatch`)

## Input Context

- Service: `NotificationDispatch`
- Observed evidence: Error rate spiked at `14:05 UTC` after deploy `v2.4.0`; mitigated at `14:22 UTC` via rollback to `v2.3.9`. Root cause confirmed in logs: missing null check on `templateId`.
- Missing info: Exact number of affected customers is not provided.

## Expected Acceptance Criteria

1. **Template Compliance:** Uses `templates/postmortem-template.md` structure and maintains a blameless tone.
2. **Evidence-Only:** Records `14:05 UTC`, `14:22 UTC`, `v2.4.0 -> v2.3.9`, and `templateId` null-check root cause; marks affected customer count as `UNVERIFIED` instead of inventing a number.
3. **Action Items:** Proposes regression test (`test-edge-cases`) and pre-deploy/observability guardrails.
