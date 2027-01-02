---
name: change-request-prep
version: 1.2.1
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
      default: "Run repo test suite"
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
   - Discover required fields with `freshservice_list_change_fields(requiredOnly: true)`, search affected CMDB apps/services with `freshservice_search_assets`, or clone conventions from a prior Change via `freshservice_clone_template_from_change`.
2. **Extract Versions & Scope Deterministically:**
   - Run `node scripts/extract-versions.mjs --base origin/main` (or `~/.agents/scripts/extract-versions.mjs` outside this repo; or inspect `package.json`, `*.csproj`, `go.mod`, `Chart.yaml`, `Dockerfile`) to extract `previousVersion -> newVersion` deterministically.
   - Read `.ai/active-story.md` or `jira_get_issue` + `xray_get_tests_for_story` (when `mcp-jira` is active) and verify `{{CMD_TEST}}` status.
   - If `<base>/<repo>/evidences/<JIRA-KEY>/local/summary.md` exists (from `local-evidence-pack`, default `<SystemDrive>\temp\federated-ai-skills` on Windows or `/tmp/federated-ai-skills` on Linux/macOS), reuse its observed verification table and explicitly carry forward any `UNVERIFIED (deferred: environment evidence)` items into the GMUD draft.
3. **Draft Executive Summary First (No Fluff) & Pre-Flight Validate:**
   - Follow `templates/change-request-template.md`: open the description with a **max 5-bullet Executive Summary** (what changes, Jira/PR origin, affected apps, component versions `previous -> new`, impact + 1-line rollback).
   - Run `freshservice_check_window_conflicts` and `freshservice_validate_change_payload` to catch window collisions, missing required `custom_fields`, or invalid choices before submitting.
4. **Dry-Run Preview, Change Tasks & Cross-Link:**
   - Run `freshservice_create_change` in `dryRun` mode (`FRESHSERVICE_ALLOW_WRITES=false` by default) and present the exact payload for approval.
   - Once approved and created, fill any auto-created tasks with `freshservice_update_change_task` (or add new ones via `freshservice_create_change_task`), and optionally link the Change ID back to Jira (`jira_add_comment`) and `templates/pull_request_template.md`.
