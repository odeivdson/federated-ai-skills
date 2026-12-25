# Metrics, Traces & PII Redaction Guide

Load this reference when adding logs, metrics, or tracing under `observability-instrumentation`.

## 1. Golden Signals & Naming
- **RED (Services/APIs):** Request **R**ate, **E**rror rate, **D**uration histogram (`p50`/`p95`/`p99` — never average alone).
- **USE (Workers/Queues/Pools):** **U**tilization, **S**aturation (queue depth/lag), **E**rrors.
- **Cardinality Rule:** Never put unbounded values (`userId`, `orderId`, `requestId`, raw URLs with IDs, error message text) in metric labels/tags — put them in structured logs or trace attributes only.

## 2. Distributed Trace Propagation
- Propagate W3C `traceparent` / `tracestate` and `correlationId` across sync HTTP/gRPC calls **and** async message headers/job payloads.
- Always link structured error logs with normalized error code + `correlationId` + `traceId`.

## 3. Zero-PII & Secret Redaction
- Never log raw request/response bodies, passwords, API keys, `Authorization`/cookies, tokens, CPF/SSN, emails, or payment data.
- Prefer stable synthetic identifiers (`orderId`, `tenantHash`) and explicit allowlisted log fields.
