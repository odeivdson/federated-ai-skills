---
name: atomic-commit-hygiene
version: 1.0.0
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
      description: Command to verify tests pass for the staged commit scope
  optional:
    - key: CMD_BUILD
      default: "Run compilation or type-checking command"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: POL_PR_CHECKLIST
      default: "Zero hardcoded secrets, single responsibility per commit, and passing tests"
---

# Atomic Commit Hygiene

Split mixed-responsibility working trees into small, cohesive, single-responsibility Conventional Commits so `git bisect`, `git revert`, and `pr-reviewer` remain fast and safe.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect `git status -s` and `git diff --stat`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** stage untracked `.env`, credential files, or unrelated pre-existing changes without explicit confirmation.

## Execution Steps

1. **Detect Mixed Responsibilities:**
   - Group modified/new files by **single responsibility** (e.g., `refactor` extraction, `feat` behavior, `fix` bugfix, `chore/build` dependency/migration, `test` coverage, `docs` updates).
   - Flag any single commit candidate that mixes unrelated concerns (e.g., schema migration + feature + mass formatting).
2. **Propose Cohesive Commit Plan:**
   - Order commits so the repository stays **buildable and green at every commit** (e.g., `refactor:` -> `feat:` -> `test:` -> `docs:`).
   - Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `refactor(scope): ...`, `test(scope): ...`, `docs(scope): ...`, `chore(scope): ...`).
3. **Stage & Verify Per Commit:**
   - Stage only the files/hunks belonging to the current commit (`git add <paths>` or `git add -p`), checking for secrets/PII (`{{POL_PR_CHECKLIST}}`).
   - Run `{{CMD_BUILD}}` and `{{CMD_TEST}}` (or targeted suite) before finalizing high-risk commits; never commit broken or `WIP` code to shared branches.
