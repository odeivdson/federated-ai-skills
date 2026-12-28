---
name: incident-root-cause
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Logical name of the affected service
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime
    - key: POL_OBSERVABILITY
      description: Local structured logging, metrics, and tracing standards
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Infer invariants from domain code and existing tests"
    - key: CMD_TEST
      default: "Run the repository's existing test suite"
---

# Incident Root Cause

Correlate live telemetry (Grafana, Dynatrace, Kibana), read-only database state (MongoDB, Sybase), and source code in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`) to isolate root causes and document remediation in Jira.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect `{{POL_OBSERVABILITY}}` conventions.
2. Apply `default` values for missing `optional` placeholders and list them at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}`, `{{PROJECT_STACK}}`, or `{{POL_OBSERVABILITY}}` cannot be resolved.
4. **Never** execute write queries against production/staging databases or fabricate metrics/logs not observed in tool output.

## Execution Steps

1. **Initialize MCPs:**
   - Run `node mcps/scripts/ensure-ready.mjs` if `obs_*`, `mongo_*`/`sybase_*`, or `jira_*` tools are unbuilt.
2. **Gather Correlated Evidence:**
   - Query `obs_get_dynatrace_problems` and `obs_get_grafana_alerts` for active anomalies.
   - Search `obs_search_logs` by `correlationId`, service name, or error code (`OrderProcessing`, `InventoryReservation`, etc.).
   - When database state verification is needed, run bounded read-only checks (`mongo_find_readonly`, `sybase_query_readonly`) respecting `{{CTX_DOMAIN_RULES}}`.
3. **Trace Code & Recommend Fix:**
   - Map the failing stack trace/log to source files, propose a regression test via `{{CMD_TEST}}`, and optionally create/update a Jira Bug (`jira_create_issue` / `jira_add_comment`) when `JIRA_ALLOW_WRITES=true`.
   - Summarize the timeline and preventive actions using `templates/postmortem-template.md` and hand off durable lessons to `context-curator`.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
