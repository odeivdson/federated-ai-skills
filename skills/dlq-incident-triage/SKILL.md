---
name: dlq-incident-triage
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Logical name of the consumer service experiencing DLQ messages
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the service
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_DOMAIN_RULES
      default: "Infer validation and state-transition invariants from consumer code and tests"
    - key: POL_OBSERVABILITY
      default: "Trace correlationId/eventId across structured logs and metrics"
    - key: CMD_TEST
      default: "Run the consumer's unit and integration test suite"
---

# DLQ Incident Triage

Systematically diagnose Dead-Letter Queue (DLQ) incidents, isolate root causes, and verify consumer idempotency before redriving messages.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and any local context file (`.ai/workspace.context.yaml` if present, or standalone repository conventions).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{PROJECT_STACK}}` cannot be resolved from the repository.
4. **Never** invent broker topologies, queue names, or regulatory rules not declared in `{{CTX_CONTRACTS_DIR}}` or `{{CTX_DOMAIN_RULES}}`.

## Execution Steps

1. **Initialize & Check Observability/Data MCPs (Optional):**
   - If `obs_*` (`mcp-observability`) or `mongo_*`/`sybase_*` (`mcp-data-readonly`) tools are needed and `dist/index.js` is missing, run `node mcps/scripts/ensure-ready.mjs` (or guide registration via `mcps/mcp-config.example.json`). If running offline, inspect provided payloads and logs directly.
2. **Classify the Failure:**
   - Inspect sample DLQ payloads against `{{CTX_CONTRACTS_DIR}}` (e.g., `OrderProcessing` or `NotificationDispatch` schema).
   - When `mcp-observability` is active, query `obs_search_logs` by `correlationId`/`messageId`, `obs_get_dynatrace_problems`, and `obs_get_grafana_alerts` per `{{POL_OBSERVABILITY}}`.
   - Separate **Poison Pills** (malformed JSON, schema mismatch, permanent domain rejection) from **Transient Outages** (downstream timeout, DB lock, `503`).
3. **Verify Idempotency Before Redrive:**
   - Audit the consumer in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`) for `message_id` / `event_id` deduplication and conditional state transitions (`WHERE status = 'PENDING'`) per `{{CTX_DOMAIN_RULES}}`.
   - When `mcp-data-readonly` is active, verify processed-message records safely via `mongo_find_readonly` or `sybase_query_readonly` before recommending redrive.
   - Block redrive until idempotency is confirmed or patched to prevent duplicate side effects.
4. **Remediate & Verify:**
   - Add a regression test reproducing the failed payload via `{{CMD_TEST}}`.
   - Document a safe, batched DLQ redrive plan with monitoring thresholds.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
