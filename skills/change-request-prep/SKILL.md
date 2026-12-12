---
name: change-request-prep
version: "1.0.0"
status: stable
layer: public-core
compatible_with:
  - antigravity
  - copilot
  - cursor
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target repository or workspace name
    - key: PROJECT_STACK
      description: Primary language and runtime stack
    - key: CTX_INSTRUCTIONS_FILE
      description: Local instructions or architectural memory file
  optional:
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CMD_TEST
      default: "Run the repository's existing test suite"
---

# Change Request (GMUD) Preparation

Prepare a concise, audit-ready Freshservice Change Request and its Change Tasks by combining local codebase diffs, component versions, Jira Story/Xray evidence, and Freshservice CMDB schema discovery.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect `{{CTX_CONTRACTS_DIR}}` in `{{PROJECT_NAME}}` (`{{PROJECT_STACK}}`).
2. Apply `default` values for missing `optional` placeholders and state them at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}`, `{{PROJECT_STACK}}`, or `{{CTX_INSTRUCTIONS_FILE}}` cannot be resolved.
4. **Never** invent component versions, CMDB asset IDs, Jira keys, or production change windows not observed in repository manifests, Jira, or Freshservice.

## Execution Steps

1. **Initialize MCPs (`mcp-freshservice` & optional `mcp-jira`):**
   - Check if `freshservice_*` tools are active; if `mcps/packages/mcp-freshservice/dist/index.js` is missing, run `node mcps/scripts/ensure-ready.mjs`.
   - Discover required fields and dropdown values with `freshservice_list_change_fields`, search affected CMDB apps/services with `freshservice_search_assets`, and optionally inspect a recent Change (`freshservice_search_changes` / `freshservice_get_change`) for `group_id` and `custom_fields` conventions.
2. **Extract Versions & Scope from Code + Jira:**
   - Extract changed component versions from repository manifests (`package.json`, `*.csproj`, `go.mod`, `Chart.yaml`, `Dockerfile`, or Git tags/`git diff`).
   - Read `.ai/active-story.md` or `jira_get_issue` + `xray_get_tests_for_story` (when `mcp-jira` is active) and verify `{{CMD_TEST}}` status.
3. **Draft Executive Summary First (No Fluff):**
   - Follow `templates/change-request-template.md`: open the description with a **max 5-bullet Executive Summary** (what changes, Jira/PR origin, affected apps, component versions `previous -> new`, impact + 1-line rollback).
   - Map detailed rollout/backout steps into `planning_fields` and component deployment/validation steps into Change Tasks (`freshservice_create_change_task`).
4. **Dry-Run Preview & Human Approval Gate:**
   - Run `freshservice_create_change` in `dryRun` mode (`FRESHSERVICE_ALLOW_WRITES=false` by default) and present the exact payload + tasks for user confirmation before any write is executed.
