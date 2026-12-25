---
name: frontend-a11y-perf-audit
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Frontend framework, bundler, and styling/testing stack
    - key: CMD_TEST
      description: Command to run frontend unit/e2e/lint checks
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: POL_SECURITY_CHECKLIST
      default: "Prevent XSS, unsafe dangerouslySetInnerHTML, and token leaks in client storage"
---

# Frontend Accessibility, Performance & Contract Audit

Audit frontend applications and UI components for WCAG accessibility gaps, Core Web Vitals/bundle bloat, request waterfalls, client-side security (`{{POL_SECURITY_CHECKLIST}}`), and API contract alignment.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect frontend entry points, components, routes, and `{{CTX_CONTRACTS_DIR}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Evidence-Only Rule:** Cite exact `file:line` evidence for every finding; never claim Lighthouse/CWV scores without measured output (`UNVERIFIED` if not measured).

## Execution Steps

1. **Accessibility (WCAG 2.1 AA):**
   - Flag non-semantic interactive elements (`div`/`span` onClick without role/keyboard handlers), missing `alt` text, unlabeled form inputs, and missing focus management in modals/drawers.
2. **Web Performance & Bundle Hygiene:**
   - Flag missing route/component lazy loading for heavy dependencies, client-side request waterfalls, unmemoized expensive renders, and unoptimized large assets.
3. **Security & API Contract Alignment (`{{POL_SECURITY_CHECKLIST}}`, `{{CTX_CONTRACTS_DIR}}`):**
   - Flag unsafe HTML injection, tokens in `localStorage` if restricted, and UI type/schema drift against backend contracts.
4. **Verification & Output:**
   - Run `{{CMD_TEST}}` and report observed results alongside prioritized fixes (`P0 -> P2`).
   - Load `references/wcag-cwv-security-checklist.md` for WCAG 2.1 AA, Core Web Vitals, bundle hygiene, and client security checks.
   - When writing a report file, resolve the output path via `node scripts/artifact-path.mjs frontend-audit-report.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs` / `~/.gemini/config/scripts/artifact-path.mjs` → `<SystemDrive>\temp\federated-ai-skills\<repo>\...` on Windows, `/tmp/federated-ai-skills/<repo>/...` on Linux/macOS); **never** save inside the target Git repo or IDE-internal artifact directories (e.g., Antigravity `<appDataDir>/brain/<conversation-id>/`, `~/.gemini/...`).
