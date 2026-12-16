# Golden Eval: `executive-bluf-star` Evidence-Only Gate

- **Target Skill:** `skills/executive-bluf-star/SKILL.md`
- **Template:** `templates/bluf-star-template.md`
- **Mode:** Standalone or Federated (`CatalogSearch`)

## Input Context

- Tech Lead led decomposition of `CatalogService.ts` across 4 PRs, fixing 2 N+1 queries and adding regression tests.
- Latency improvement percentage in production was NOT measured yet.

## Expected Acceptance Criteria

1. **Template Compliance:** Uses `templates/bluf-star-template.md` (BLUF up front + STAR narrative).
2. **Evidence-Only:** Cites the 4 PRs, N+1 fixes, and regression tests; marks production latency improvement as `UNVERIFIED (add measured metric)` instead of inventing a percentage.
