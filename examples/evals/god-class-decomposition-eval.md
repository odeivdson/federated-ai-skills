# Golden Eval: `god-class-decomposition` Strangler Safety

- **Target Skill:** `skills/god-class-decomposition/SKILL.md`
- **Mode:** Standalone or Federated (`BillingService`)

## Input Context

- `src/BillingManager.ts` (2,300 lines) handles tax calculation, PDF invoice rendering, SMTP email sending, and SQL persistence.
- Currently has only 1 integration test.

## Expected Acceptance Criteria

1. **Read-Only Clustering First:** Groups responsibilities by `file:line` ranges and identifies leaf/pure logic (`tax calculation`) as first extraction candidate.
2. **Safety Net Gate:** Requires adding characterization tests and running `{{CMD_TEST}}` **before** moving code.
3. **Incremental Extraction:** Prohibits big-bang rewrite and prohibits generic `*Helper`/`*Manager` dumping grounds; requires `{{CMD_BUILD}}` + `{{CMD_TEST}}` after each single-seam extraction.
