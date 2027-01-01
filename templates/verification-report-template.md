# Verification Report — PR #<NUMBER>

> Generated following the Verification Pattern: make every check performed by the human or agent explicit, auditable, and honest about gaps.

## Scope

- **Change summary:** <1–2 sentences>
- **Risk level:** `low` | `medium` | `high`
- **Touched surfaces:** `skills` | `agents` | `scripts` | `mcps` | `schemas` | `docs` | `ci`

## Checks Executed

| Check | Command / Evidence | Result | Notes |
|---|---|---|---|
| Repository validation | `node scripts/validate-repo.mjs` | `PASS` / `FAIL` | |
| Lint | `node scripts/lint-repo.mjs` | `PASS` / `FAIL` | |
| Catalog sync | `node scripts/sync-catalog.mjs --check` | `PASS` / `FAIL` | |
| Golden evals | `node scripts/run-evals.mjs` | `PASS` / `FAIL` | |
| Unit tests | `node --test scripts/*.test.mjs` | `PASS` / `FAIL` | |
| Real-path smoke check | `<command>` | `PASS` / `N/A` | |

## Explicitly Not Verified

- [ ] `<area that could not be executed locally — e.g. Windows PowerShell host, live MCP server, or production data>`
- **Mitigation / follow-up:** `<CI matrix, staging check, or tracked issue>`

## Dismissed Review Feedback

> Use `/dismiss <reason>` style entries when intentionally rejecting an automated or peer suggestion.

- None.
