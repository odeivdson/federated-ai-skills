---
name: immutable-data-compliance
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, storage engines, event logs, and runtime
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Preserve auditability, privacy minimization, and reversibility"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: POL_SECURITY_CHECKLIST
      default: "Zero raw PII in logs, explicit retention, and least-privilege access"
---

# Immutable Data & Compliance Guard

Review data pipelines, event logs, caches, and audit stores to separate **systems of record** from **derived data**, enforce privacy/deletion feasibility on immutable logs, and preserve reversibility.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and storage/messaging definitions in `{{PROJECT_STACK}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved.
4. **Never** invent legal or regulatory retention rules outside `{{CTX_DOMAIN_RULES}}`, `{{POL_SECURITY_CHECKLIST}}`, or documented ADRs in `{{CTX_ADR_DIR}}`.

## Inputs, Outputs, Non-Goals & Handoff

- **Inputs:** Data flow design, schema/event definitions, retention policy, or persistence code in `{{PROJECT_STACK}}`.
- **Outputs:** Classification table (system of record vs. derived), deletion/reversibility gaps with `file:line` citations, and minimal remediation plan.
- **Non-Goals:** Legal counsel or full STRIDE threat modeling (handoff to `security-threat-model`).
- **Handoff:** Document architectural retention/encryption trade-offs via `adr-writer` under `{{CTX_ADR_DIR}}`; verify schema changes with `contract-evolution-check`.

## Execution Steps

1. **Classify System of Record vs. Derived Data:**
   - Identify the single authoritative source of truth (e.g., `OrderProcessing` ledger) vs. derived copies (search index in `CatalogSearch`, materialized views, caches, analytics replicas, logs).
   - Flag **dual-writes** updating two systems without an atomic boundary (e.g., DB write + event publish without outbox/CDC) or undocumented ownership.
2. **Audit Immutability vs. Deletion Requirements:**
   - Check how deletion, anonymization, or retention expiration works for PII stored in append-only logs, event streams, backups, and snapshots.
   - Prefer **data minimization**, **reference by opaque ID** (keeping PII only in an erasable store), or **crypto-shredding** when immutable history must be kept.
   - Verify compliance with `{{POL_SECURITY_CHECKLIST}}` and `{{CTX_DOMAIN_RULES}}` (no raw PII in application/audit logs or DLQs).
3. **Check Reversibility & Replay Safety:**
   - Verify whether derived views can be rebuilt deterministically from the system of record without data loss or duplicate side effects.
   - Check how bad writes/corrupt events are reversed (compensating events, tombstones, or point-in-time recovery) without destructive history edits.

## Required Output Format

| Dataset / Stream | Role (`Record` / `Derived`) | PII Risk & Deletion Strategy | Reversibility / Replay Plan | Evidence (`file:line` or `UNVERIFIED`) |
| :--- | :--- | :--- | :--- | :--- |
