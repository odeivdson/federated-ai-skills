# Pragmatic Implementation Checklist

Load this reference when implementing or modifying production code under `contract-driven-implementation`.

## 1. Error Handling & Domain Boundaries
- **Transport vs. Domain Errors:** Never conflate HTTP/gRPC/broker failures (timeout, `429`, `5xx`) with business rejections (invalid state, insufficient balance, duplicate conflict).
- **Explicit Result/Error Types:** Use named domain errors or typed results mapped centrally at API/consumer boundaries — never return raw stack traces, internal SQL messages, or magic error strings.
- **Zero Silent Failures:** Never write empty `catch {}` blocks; either handle explicitly, rethrow with context, or log structured error metadata + `correlationId` and escalate.

## 2. Boundary Portability, Dates, Encoding & Precision
- **UTC Everywhere at Boundaries:** Persist and serialize timestamps in UTC (`UtcNow` / `DateTimeOffset.UtcNow` / ISO-8601 `Z`); convert to local timezone only at presentation edges.
- **Explicit Culture & Formatting:** Always pass `InvariantCulture` / explicit locale when parsing or formatting numbers, decimals, and dates for APIs, logs, or persistence.
- **Monetary Precision:** Use exact decimal types (`decimal` / `BigDecimal` / integer minor units) — never `float`/`double` for currency or financial calculations.
- **File Encoding & Paths:** Keep files UTF-8 without BOM; use path APIs (`path.join` / `Path.Combine`) instead of hardcoded `\` separators.

## 3. Resource, Memory & Config Hygiene
- **Reuse Clients & Dispose Resources:** Use pooled HTTP clients (`IHttpClientFactory`/shared singleton with bounded timeouts); always dispose streams, DB connections, readers, and timers (`using`/`await using`/`finally`).
- **Fail-Fast Config Validation:** Validate required env vars/config sections on startup and keep `.env.example`, `appsettings*.json`, and Helm `values*.yaml` keys in sync.
- **Bounded Memory:** Never load unbounded result sets or queues into memory; enforce pagination, streaming, or hard caps.

## 4. Pragmatic Design & Clean Diffs (Anti-Over-Engineering)
- **No Speculative Abstractions:** Do not introduce single-implementation interfaces, generic `*Manager`/`*Helper` dumping grounds, or wrapper pass-throughs without an observed variation axis or real test seam.
- **Early Returns & Small Seams:** Prefer guard clauses over deep nesting; keep diffs strictly scoped to the contract (no unrelated formatting churn or big-bang refactors).
- **Message Centralization:** Extract repeated user-facing/error messages into shared constants or resource/i18n catalogs so handlers and tests share a single source of truth.
