---
name: release-status-briefing
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Service or release train name
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CMD_TEST
      default: "Verify automated test suite pass/fail status"
    - key: POL_PR_CHECKLIST
      default: "Tests pass, security gate green, and zero blocking prod alerts"
---

# Release & Sprint Status Briefing

Consolidate PRs, Jira Stories, Xray test status, active production health, and Freshservice GMUD readiness into a crisp executive briefing for PO, QA, management, and dependent squads.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and gather available delivery/runtime context (`mcp-jira`, `mcp-git-hosting`, `mcp-observability`, `mcp-freshservice` if active, or user-provided release inputs).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` cannot be resolved.
4. **Evidence-Only Rule:** Never fabricate test counts, Jira statuses, or alert states; mark any unqueried system as `UNVERIFIED (not checked)`.

## Execution Steps

1. **Aggregate Release Signals:**
   - Scope delivered (Stories/PRs merged vs. pending), verification evidence (`{{CMD_TEST}}` / Xray), active alerts, and GMUD/change window status (`{{POL_PR_CHECKLIST}}`).
2. **Surface Risks & Decisions Needed:**
   - Highlight blockers, rollback readiness, and cross-team dependencies requiring immediate attention.
3. **Standardized Output:**
   - Format strictly using `templates/release-briefing-template.md` (`GO | CONDITIONAL_GO | NO_GO`).
   - When writing a briefing file, resolve the output path via `node scripts/artifact-path.mjs release-briefing.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs` / `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\...` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS); **never** save inside the target Git repo or IDE-internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`).
