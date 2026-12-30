---
name: god-class-decomposition
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the repository
    - key: CMD_TEST
      description: Command to execute automated characterization and regression tests
  optional:
    - key: PROJECT_ARCH_PATTERN
      default: "Follow the repository's intended layering and dependency direction"
    - key: CMD_BUILD
      default: "Run compilation or type-checking command"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Preserve all existing domain invariants and public entry-point behaviors"
---

# God Class & Patchwork Service Decomposition

Safely break down 1,000–2,000+ line God Classes and patchwork services into cohesive, testable modules using incremental Strangler extraction—without big-bang rewrites or behavioral regressions.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect the target bloated class/file plus its callers (`legacy-impact-map` mechanics).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Evidence-Only Rule:** Never invent undocumented invariants or callers; cite exact `file:line` ranges for every responsibility cluster and dependency.

## Execution Steps

1. **Cluster Responsibilities & Hidden Side Effects (Read-Only):**
   - Run `node ~/.agents/scripts/scan-god-classes.mjs [dir] --summary` (preferring repo `scripts/scan-god-classes.mjs`) first to rank oversized files (>400/700/1,000 lines), class/method counts, and constructor dependency fan-in before opening multi-thousand-line files into context.
   - Map the file into concrete responsibility clusters (e.g., validation, domain calculation, DB persistence, external HTTP calls, event publishing) and shared mutable fields (`file:line` ranges).
   - Flag mixed concerns (I/O inside domain logic, silent `catch` blocks, hidden state mutations).
   - Propose an ordered extraction sequence starting with **pure/leaf logic** or **isolated I/O adapters** (lowest coupling first).
2. **Characterization Safety Net First:**
   - Before moving any code, verify existing tests or add characterization tests covering the public entry points and edge cases (`{{CTX_DOMAIN_RULES}}`).
   - Run `{{CMD_TEST}}` to establish a green baseline.
3. **Incremental Seam-by-Seam Extraction (No Big-Bang):**
   - Extract **one** cohesive collaborator at a time, keeping the original class as a thin delegating facade so existing callers remain intact.
   - Follow `{{PROJECT_ARCH_PATTERN}}` and real-world pragmatism: **never** create circular dependencies, generic `*Helper`/`*Manager` dumping grounds, or speculative single-use interfaces.
   - Run `{{CMD_BUILD}}` and `{{CMD_TEST}}` after **each** extraction step before starting the next.
4. **Stop the Bleeding (Boy-Scout Rule):**
   - When adding a new feature or bugfix to a patchwork file, extract the touched seam rather than appending more inline branches.
   - Load `references/strangler-extraction-playbook.md` for characterization nets, seam ordering, anti-patterns, and commit-per-extraction gates.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
