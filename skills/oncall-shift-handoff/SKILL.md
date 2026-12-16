---
name: oncall-shift-handoff
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Service or squad scope for the on-call shift
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: POL_OBSERVABILITY
      default: "Check active alerts, error-rate trends, and DLQ/lag levels without exposing PII"
---

# On-Call Shift Handoff

Generate a concise, evidence-based on-call shift handoff summarizing active incidents, open alerts, recent deploys/rollbacks, DLQ/lag status, and immediate watch items for the incoming engineer.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and query active telemetry/delivery tools (`mcp-observability`, `mcp-messaging-brokers`, `mcp-jira`, `mcp-freshservice` if active, or user-provided shift notes).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` cannot be resolved.
4. **Evidence-Only Rule:** Never guess alert states or deploy versions; mark any unqueried source as `UNVERIFIED (not checked)`.

## Execution Steps

1. **Collect Shift Signals (`{{POL_OBSERVABILITY}}`):**
   - Active/acknowledged incidents or Dynatrace/Grafana alerts.
   - Recent production deploys or GMUDs during the shift window.
   - Any DLQ spikes, consumer lag, or mitigated-but-monitored issues.
2. **Draft Structured Handoff:**
   - Output: **Shift Status (`GREEN | ELEVATED | INCIDENT_ACTIVE`)**, **Active Incidents & Alerts**, **Recent Deploys / Changes**, **Watch Items & Runbooks**, and **Explicit Next Actions** for the incoming on-call.
