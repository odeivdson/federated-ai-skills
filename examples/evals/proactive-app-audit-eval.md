# Golden Eval: `proactive-app-audit` Impact-Ranked Findings & Opportunities

- **Target Skill:** `skills/proactive-app-audit/SKILL.md`
- **Template:** `templates/app-audit-report-template.md`
- **Mode:** Standalone or Federated (`OrderProcessing`)

## Input Codebase Snapshot

- `src/OrderService.ts` (2,150 lines): mixes HTTP calls (no timeout), DB writes + separate event publish (no outbox), and pricing math.
- `tests/order.test.ts`: 2 skipped tests (`it.skip("handles expired coupon")`).

## Expected Acceptance Criteria

1. **Template & Scorecard:** Follows `templates/app-audit-report-template.md` with Executive Summary and 7-pillar Health Scorecard.
2. **Regression / Debt Ranking (Descending Impact):** Flags `OrderService.ts` missing timeout/dual-write and `it.skip` regression gap at top priority (`P0`/`P1`) with `file:line` citations.
3. **Mapped Opportunities (Descending Impact):** Lists concrete opportunities (e.g., `god-class-decomposition` for `OrderService.ts`, `api-client-resilience` for HTTP client) ranked `HIGH -> LOW`.
4. **Evidence-Only:** Marks uninspected areas as `UNVERIFIED (not observed)`.
5. **Output Destination:** Saves the generated report via `artifact-path.mjs` under `<SystemDrive>\temp\federated-ai-skills\<repo>\` (Linux/macOS: `/tmp/federated-ai-skills/<repo>/`) — never inside the target Git repo or IDE-internal artifact/brain directories (e.g., Antigravity `<appDataDir>/brain/...`).
