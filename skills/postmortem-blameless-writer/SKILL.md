---
name: postmortem-blameless-writer
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Affected service or system name
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: POL_OBSERVABILITY
      default: "Mask any PII or tokens when quoting incident logs"
---

# Postmortem Blameless Writer

Synthesize incident timelines, root-cause findings, and telemetry evidence into `templates/postmortem-template.md` with concrete, trackable preventive action items.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, `templates/postmortem-template.md`, and any `incident-root-cause` findings or Jira incident tickets.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or the incident evidence is missing.
4. **Never** invent timestamps, metrics, or root causes not present in observed telemetry, logs, or user-provided notes. Mark missing timeline entries as `UNVERIFIED`.

## Execution Steps

1. **Correlate Evidence:**
   - Gather detection time, mitigation time, customer/SLO impact, and confirmed root cause (using `mcp-observability` / `mcp-jira` if active, or user-provided artifacts).
   - Ensure `{{POL_OBSERVABILITY}}` compliance (zero raw PII/secrets in quoted logs).
2. **Draft Blameless Postmortem:**
   - Fill every section of `templates/postmortem-template.md` for `{{PROJECT_NAME}}` focusing on systemic/process gaps rather than individual blame.
3. **Preventive Action Items & Output:**
   - Propose concrete Jira/engineering action items (tests, alerts, circuit breakers, or ADRs in `{{CTX_ADR_DIR}}`) and flag learnings for `context-curator`.
   - When writing a postmortem file (unless the user requests a specific committed path), resolve the output path via `node scripts/artifact-path.mjs postmortem.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs` / `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\...` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS); **never** save inside IDE-internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`).
