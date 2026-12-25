---
name: service-onboarding-guide
version: 1.1.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Service or repository name
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime stack
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: CMD_BUILD
      default: "Build command from repository manifests"
    - key: CMD_TEST
      default: "Test command from repository manifests"
---

# Service Onboarding Guide

Generate a practical, accurate onboarding guide for new developers joining `{{PROJECT_NAME}}`—mapping real entry points, core flows, architectural conventions, known gotchas, and local setup commands.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, repository manifests, `{{CTX_CONTRACTS_DIR}}`, and `{{CTX_ADR_DIR}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{PROJECT_STACK}}` cannot be resolved.
4. **Evidence-Only Rule:** Every file path, command (`{{CMD_BUILD}}`, `{{CMD_TEST}}`), endpoint, and gotcha must come directly from inspected repository files; never guess local env setup or external URLs.

## Execution Steps

1. **System Map:**
   - Run `node scripts/repo-snapshot.mjs` (or `~/.agents/scripts/repo-snapshot.mjs` outside this repo) first to map manifests, CI, conventions, and hotspots with minimal token usage.
   - Summarize what `{{PROJECT_NAME}}` does, its primary entry points (controllers, consumers, jobs), and external dependencies observed in code.
2. **Conventions & Known Pitfalls:**
   - Document layering rules, error-handling patterns, key ADRs (`{{CTX_ADR_DIR}}`), and any legacy/patchwork hotspots to handle carefully.
3. **Local Day-1 Runbook:**
   - Provide exact build/test commands, required env var names (without values), and recommended first starter tasks.
