---
name: rollback-playbook-exec
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target service or component being rolled back
    - key: PROJECT_STACK
      description: Runtime, deployment platform, and database/flag tooling
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: POL_OBSERVABILITY
      default: "Verify error-rate, latency, and lag recovery post-rollback"
---

# Rollback Playbook Execution

Guide safe, verified rollback of a faulty release, feature flag, or schema change during an active incident or failed deployment.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and deployment/release artifacts for `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{PROJECT_STACK}}` cannot be resolved.
4. **Never** execute destructive production commands or invent rollback targets not confirmed in release/GMUD/telemetry evidence.

## Execution Steps

1. **Pre-Rollback Safety Check:**
   - Identify the exact target version/commit/flag and check whether any **irreversible DB migration or contract change** was applied in the failing release.
   - If a schema change is non-backward-compatible, halt and flag the data-compatibility risk before reverting code.
2. **Ordered Rollback Sequence:**
   - Prefer fastest reversible mitigation first (e.g., Feature Flag kill-switch -> Application version rollback -> Compensating data fix).
   - Present each step with explicit human confirmation before any state-changing action.
3. **Post-Rollback Verification (`{{POL_OBSERVABILITY}}`):**
   - Confirm error rate, p95/p99 latency, and queue lag return to baseline (via `mcp-observability` if active) and record evidence for postmortem/GMUD closure.
