---
name: observability-instrumentation
version: 1.1.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the repository
    - key: POL_OBSERVABILITY
      description: Local structured logging, metrics, and distributed tracing standards
  optional:
    - key: PROJECT_NAME
      default: "Infer service name from repository root or manifest"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: POL_SECURITY_CHECKLIST
      default: "Never log PII, credentials, tokens, or full sensitive payloads"
    - key: CMD_TEST
      default: "Run the repository's existing test suite"
---

# Observability Instrumentation

Add structured logging, `correlationId` propagation, and metrics/tracing hooks to `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`) without exposing sensitive data.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect existing telemetry setup in `{{PROJECT_NAME}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{POL_OBSERVABILITY}}` cannot be resolved or safely inferred.
4. **Never** introduce unapproved external telemetry backends or log fields violating `{{POL_SECURITY_CHECKLIST}}`.

## Execution Steps

1. **Structured Logging (`{{POL_OBSERVABILITY}}`):**
   - If `mcp-observability` is available (build via `node mcps/scripts/ensure-ready.mjs` if unbuilt), check `obs_list_grafana_dashboards` and `obs_search_logs` to align with existing log fields and dashboard queries.
   - Emit structured JSON/key-value logs with `correlationId`, `errorCode`, and entity identifiers (e.g., `orderId` in `OrderProcessing` or `NotificationDispatch`).
   - Enforce `{{POL_SECURITY_CHECKLIST}}`—redact tokens, passwords, and PII.
2. **Trace & Correlation Propagation:**
   - Read/generate `X-Correlation-Id` at HTTP boundaries and forward `correlationId` inside outbox events and broker message attributes.
3. **Health & Metrics:**
   - Expose liveness/readiness probes and key operational counters/histograms (processed count, retry count, DLQ routing, latency).
4. **Verify:**
   - Run `{{CMD_TEST}}` and confirm logs/telemetry hooks do not break unit tests or introduce allocations on hot paths.
   - Load `references/metrics-traces-pii-guide.md` for RED/USE naming, cardinality rules, trace propagation, and PII redaction.
