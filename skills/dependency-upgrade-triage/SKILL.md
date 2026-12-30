---
name: dependency-upgrade-triage
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Language, package manager, and runtime version
    - key: CMD_TEST
      description: Command to verify tests after dependency update
  optional:
    - key: CMD_BUILD
      default: "Run compilation or type-checking command"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: POL_SECURITY_CHECKLIST
      default: "Check CVE/advisory severity and lockfile integrity"
---

# Dependency Upgrade Triage

Safely evaluate and apply package/runtime upgrades (e.g., Renovate/Dependabot PRs or security bumps) by checking breaking changes and running targeted verification.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect manifest/lockfile diffs (`package.json`, `*.csproj`, `pom.xml`, `requirements.txt`, `go.mod`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** invent release notes or unverified CVE details; cite only observed manifest diffs, lockfiles, and codebase usage.

## Execution Steps

1. **Impact & Security Classification (`{{POL_SECURITY_CHECKLIST}}`):**
   - Run `node ~/.agents/scripts/check-deps.mjs --repo <dir>... --summary` (preferring repo `scripts/check-deps.mjs`) first to flag floating versions (`*`, `latest`) and cross-service version drift across `package.json`, `*.csproj`, and `pom.xml`.
   - Distinguish `patch`/`minor` vs `major` upgrades and flag transitive lockfile churn.
   - Locate all import/call sites of the upgraded library in the repository.
2. **Breaking Change Adaptation:**
   - Identify deprecated/removed APIs or behavior changes affecting observed call sites and apply minimal, backward-safe updates.
3. **Verification:**
   - Run `{{CMD_BUILD}}` and `{{CMD_TEST}}` and report observed pass/fail status before approving the bump.
