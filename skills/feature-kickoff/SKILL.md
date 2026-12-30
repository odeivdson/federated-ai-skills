---
name: feature-kickoff
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Logical name of the target service or repository
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime
    - key: CTX_INSTRUCTIONS_FILE
      description: Root local rules file (e.g., AGENTS.md)
  optional:
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: CMD_TEST
      default: "Run the repository's existing test suite"
---

# Feature Kickoff

Automate sprint/story kickoff by reading a Jira Epic & Story, mapping codebase impact, drafting technical notes, and proposing Business/Technical subtasks plus Xray test cases before coding starts.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect `{{CTX_CONTRACTS_DIR}}` and `{{CTX_ADR_DIR}}` in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`).
2. Apply `default` values for missing `optional` placeholders and state them at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}`, `{{PROJECT_STACK}}`, or `{{CTX_INSTRUCTIONS_FILE}}` cannot be resolved.
4. **Never** invent Jira keys, acceptance criteria, or external integrations not retrieved from Jira or `{{CTX_CONTRACTS_DIR}}`.

## Execution Steps

1. **Initialize & Load Jira Context (`mcp-jira`):**
   - Ensure `mcp-jira` is built (`node mcps/scripts/ensure-ready.mjs` if missing).
   - Fetch the Story (`jira_get_issue`), parent Epic (`jira_get_epic_tree`), and existing Xray tests (`xray_get_tests_for_story`).
2. **Draft Technical Plan & Subtasks:**
   - Structure technical notes following `templates/jira-story-template.md`.
   - Propose Business (`templates/jira-task-business.md`) and Technical (`templates/jira-task-technical.md`) subtasks, plus Xray base/test cases (`templates/xray-test-base.md`, `templates/xray-test-cases.md`).
   - Persist a concise session handoff to `.ai/active-story.md` (Story key, acceptance criteria, and approved scope) so downstream skills (`test-edge-cases`, `jira-story-alignment`, `pr-reviewer`) reuse context without re-querying Jira.
3. **Checkpoint & Optional Sync:**
   - Before updating an existing Jira card (`jira_update_technical_notes` or issue update), evaluate the remote card fetched via `jira_get_issue` against the corresponding local template (`templates/jira-story-template.md`, `templates/jira-task-business.md`, `templates/jira-task-technical.md`, `templates/xray-test-base.md`, or `templates/xray-test-cases.md`). If it is not adherent to the local template, **stop and ask the user** whether to adapt the card to the local template or use the remote card's structure as the model.
   - For batch Story + subtask updates, **never** write ad-hoc inline Python/PowerShell scripts: use `node ~/.agents/scripts/jira-sync.mjs` (preferring repo `scripts/jira-sync.mjs`) with `templates/jira-sync-plan.template.json` (`meta --project <KEY> --json` → `sync --file <plan.json>` dry-run preview checking Story Points sum parity and idempotent `CREATE`/`SKIP` → `--apply` only after human approval).
   - Present the plan and `{{CMD_TEST}}` verification strategy for approval before creating subtasks/tests (`jira-sync.mjs --apply`, `jira_create_issue`, `xray_create_test`, `jira_update_technical_notes`) or editing code.
