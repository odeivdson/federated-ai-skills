# Incident Postmortem & Preventive Action Template

## Incident Summary

- **Incident / Jira Bug Key:** `<PROJ-999>`
- **Affected Service(s):** `<service-name>`
- **Correlation ID(s) / Problem ID:** `<corr-id / DT-problem>`
- **Impact Window:** `<YYYY-MM-DD HH:MM UTC>` to `<HH:MM UTC>`
- **Context Isolation:** `BLIND_SUBAGENT` \| `SINGLE_SESSION_FALLBACK`

## Competing Hypotheses & Falsification

| Hypothesis | Supporting Evidence (`file:line` / log / metric) | Disconfirming Check / Falsification Result | Status |
| :--- | :--- | :--- | :--- |
| `H1: <primary hypothesis>` | `<observed evidence>` | `<what ruled out alternatives>` | `PROVEN \| OBSERVED_INFERENCE` |
| `H2: <competing hypothesis>` | `<initial signal>` | `<evidence that disproved H2>` | `RULED_OUT` |

## Timeline & Root Cause

- **Detection:** `<Grafana alert / Dynatrace problem / user report>`
- **Root Cause (`PROVEN | OBSERVED_INFERENCE`):** `<Exact failing invariant, query, or dependency>`
- **Mitigation:** `<What restored service>`

## Preventive Actions & Memory Sync

- **Regression Test Added:** `<file:test_name>`
- **Durable Learning (`context-curator`):** `<Rule or guard to persist in service-memory.md / AGENTS.md>`
