# Change Request / GMUD Template

## Executive Summary (Top View — Max 5 Bullets, No Fluff)

- **What changes:** `<1-sentence summary of the functional/technical change>`
- **Origin:** Jira `<PROJ-123>` | PR `<#id>`
- **Affected apps/services:** `<service-a, service-b>`
- **Components & versions:** `<component-a (1.4.0 -> 1.5.0)>`
- **Impact & rollback:** `<Zero downtime / maintenance window>` | Rollback: `<1-line revert step>`

## Components & Versions

| Component | Previous Version | New Version | Artifact / Tag |
| :--- | :--- | :--- | :--- |
| `<component-a>` | `<1.4.0>` | `<1.5.0>` | `<tag/image>` |

## Planning Fields & Change Tasks

- **Reason for Change:** `<Business/technical driver linked to Jira Story>`
- **Rollout Plan:** `<Step-by-step deploy order, feature flags, migrations>`
- **Backout / Rollback Plan:** `<Exact steps to revert safely>`
- **Change Tasks:**
  1. `Deploy <component-a> <newVersion>`
  2. `Post-deploy smoke & observability check`
  3. `Rollback verification (if triggered)`
