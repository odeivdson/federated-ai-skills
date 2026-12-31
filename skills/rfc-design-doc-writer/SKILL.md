---
name: rfc-design-doc-writer
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target service or initiative name
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime stack
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: POL_SECURITY_CHECKLIST
      default: "Address authn/authz, PII handling, and least privilege"
    - key: POL_OBSERVABILITY
      default: "Define correlation, metrics, and alerting signals"
---

# RFC & Technical Design Doc Writer

Author or review comprehensive, shareable RFCs / Technical Design Docs before implementation starts—aligning architecture, non-goals, cross-team impact, security, rollout, and rollback.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, `{{CTX_CONTRACTS_DIR}}`, and `{{CTX_ADR_DIR}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{PROJECT_STACK}}` cannot be resolved.
4. **Evidence-Only Rule:** Ground current-state claims in inspected code/contracts/ADRs; mark unknown external SLAs or traffic estimates as `UNVERIFIED (needs confirmation)`.

## Execution Steps

1. **Frame Problem & Non-Goals:**
   - Clearly state the problem, constraints, and explicit **Non-Goals** to prevent scope creep across squads.
2. **Design, Alternatives & Premise Attack:**
   - Describe the proposed architecture/flow (`{{PROJECT_STACK}}`), contract changes (`{{CTX_CONTRACTS_DIR}}`), and at least one rejected alternative with trade-offs.
   - **Attack the Premise:** Explicitly list the 1–2 most fragile premises or constraints that, if false, would invalidate the RFC — and the cheapest test or data check to disprove them.
3. **Operational, Security & Rollout Readiness:**
   - Cover `{{POL_SECURITY_CHECKLIST}}`, `{{POL_OBSERVABILITY}}`, FinOps cost drivers, backward-compatible rollout order, and concrete rollback strategy.
4. **Standardized Output:**
   - Format strictly using `templates/rfc-design-doc-template.md` and highlight open decisions requiring stakeholder sign-off.
   - When writing a draft RFC file (unless the user specifies a committed repo path), resolve the output path via `node scripts/artifact-path.mjs rfc-design-doc.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs` / `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\...` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS); **never** save inside IDE-internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`).
