---
name: security-threat-model
version: 1.1.3
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and auth/runtime stack
    - key: POL_SECURITY_CHECKLIST
      description: Security, authn/authz, and data-protection rules
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_DOMAIN_RULES
      default: "Validate trust boundaries and tenant/user ownership rules"
---

# Security Threat Model

Perform lightweight, shift-left threat modeling before implementing new endpoints, integrations, auth flows, or sensitive data pipelines.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, `{{CTX_CONTRACTS_DIR}}`, and `{{POL_SECURITY_CHECKLIST}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{POL_SECURITY_CHECKLIST}}` cannot be resolved.
4. **Never** invent undocumented compliance mandates or external identity providers outside `{{CTX_DOMAIN_RULES}}` and `{{POL_SECURITY_CHECKLIST}}`.

## Execution Steps

1. **Trust Boundaries & Data Flow:**
   - Map entry points (HTTP, queues, webhooks, cron), data stores, and sensitive assets (tokens, PII, financial records).
2. **STRIDE / OWASP Check:**
   - **Spoofing & AuthZ:** Check authentication, token validation, and object-level authorization (IDOR/BOLA).
   - **Tampering & Injection:** Check schema validation, SQL/NoSQL injection, SSRF, path traversal, and deserialization.
   - **Information Disclosure:** Check error responses, logs, and overly broad API projections.
   - **Denial of Service:** Check unbounded payloads, regex backtracking, and missing rate limits.
3. **Mitigation Plan & Output (`templates/security-threat-model-template.md`):**
   - Format using `templates/security-threat-model-template.md` (or `~/.agents/templates/security-threat-model-template.md`) before code is written.
   - Load `references/stride-trust-boundary-checklist.md` for STRIDE questions and mitigations across trust boundaries.
   - When writing a threat-model report file, resolve the output path via `node scripts/artifact-path.mjs security-threat-model.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs` / `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\...` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS); **never** save inside the target Git repo or IDE-internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`).

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
