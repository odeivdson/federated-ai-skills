---
name: jira-story-alignment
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
    - key: CMD_TEST
      description: Command to run automated unit/integration tests
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: POL_PR_CHECKLIST
      default: "Branch must satisfy all Story acceptance criteria and link/verify Xray tests"
---

# Jira Story & Xray Alignment

Validate that a feature branch or Pull Request in `{{PROJECT_NAME}}` strictly satisfies its linked Jira Epic/Story acceptance criteria and Xray test coverage—and reject or criticize the PR when scope drift or missing criteria are detected.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect `{{CTX_CONTRACTS_DIR}}` if contracts are modified.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** invent acceptance criteria, issue keys, or Xray test results not retrieved from Jira/Xray tools or observed in `{{CMD_TEST}}` output.

## Execution Steps

1. **Initialize & Verify `mcp-jira`:**
   - Check if `jira_*` and `xray_*` MCP tools are available in the session.
   - If `mcps/packages/mcp-jira/dist/index.js` is not built, run `node mcps/scripts/ensure-ready.mjs`. If the MCP server is not yet registered in the IDE, point the user to `mcps/mcp-config.example.json` (or fall back to user-provided story text if offline).
2. **Load Story & Xray Context:**
   - Extract the issue key from the branch name or user prompt and read the issue (`jira_get_issue`), its parent Epic (`jira_get_epic_tree`), and linked Xray tests (`xray_get_tests_for_story`).
3. **Validate Alignment (`jira_validate_branch_alignment`):**
   - Compare every extracted acceptance criterion against the `git diff` (e.g., `OrderProcessing` or `InventoryReservation` changes).
   - Flag **CRITICAL** gaps if any criterion is unimplemented, tests are missing, or unrelated changes introduce scope drift—and output `REQUEST_CHANGES` per `{{POL_PR_CHECKLIST}}`.
4. **Sync Technical Notes & Xray (Only When Aligned & Approved):**
   - Run `{{CMD_TEST}}` and report observed results.
   - Use gated write tools (`jira_update_technical_notes`, `xray_create_test`, `xray_create_test_execution`) only when writes are enabled and aligned with the story.
