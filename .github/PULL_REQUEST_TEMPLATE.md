## Summary

<!-- Briefly describe what changed and why. Keep it concise and factual. -->

## Type of Change

- [ ] `feat` (new skill, script, template, or capability)
- [ ] `fix` (bug fix or hook false-positive fix)
- [ ] `perf` / `refactor` (no behavior change, reduced latency/tokens/size)
- [ ] `docs` / `chore` / `ci`

## Pre-Merge Verification Checklist

- [ ] `node scripts/validate-repo.mjs` passes
- [ ] `node scripts/lint-repo.mjs` passes (0 errors)
- [ ] `node scripts/sync-catalog.mjs --check` passes
- [ ] `node scripts/run-evals.mjs` passes
- [ ] `node --test scripts/*.test.mjs` passes
- [ ] Zero external dependencies added to root `scripts/*.mjs` (`ADR-0001`)
- [ ] No secrets, tokens, emails, or internal/company identifiers introduced
- [ ] Documentation updated in English (`README.md`, `skills/README.md`, `scripts/README.md`, or `CHANGELOG.md` as applicable)

## Verification Pattern Evidence

> Optional for docs-only PRs; recommended for behavior changes. Copy from [`templates/verification-report-template.md`](../templates/verification-report-template.md) or attach `verifications/<pr-number>.md`.

- **Verified:**
  - <!-- e.g. unit tests, CLI smoke test, real-path check -->
- **Not Verified (and why):**
  - <!-- Explicitly list anything that could not be tested locally, e.g. Windows PowerShell or live Jira API -->
