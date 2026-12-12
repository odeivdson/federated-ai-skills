# `@dev-context-mcps/mcp-jira`

Model Context Protocol (MCP) server for **Jira Cloud** and **Jira Server / Data Center**. Enables local AI agents to read Epics, Stories, and Subtasks, validate branch/PR alignment against acceptance criteria, and safely update technical notes.

## Tools

| Tool | Mode | Description |
| --- | --- | --- |
| `jira_get_issue` | Read | Fetches issue summary, status, labels, parent Epic, subtasks, and normalized description |
| `jira_get_epic_tree` | Read | Fetches an Epic and its child Stories/Tasks via bounded JQL |
| `jira_search_issues` | Read | Searches Jira issues via JQL (`maxResults` capped at `25`) |
| `jira_validate_branch_alignment` | Read | Extracts checklist/acceptance criteria from a Jira issue and compares against a branch/diff summary |
| `jira_add_comment` | Write (Gated) | Adds a comment to an issue (requires `JIRA_ALLOW_WRITES=true`) |
| `jira_update_technical_notes` | Write (Gated) | Appends/updates a `--- Technical Notes ---` section without overwriting business criteria (requires `JIRA_ALLOW_WRITES=true`) |
| `jira_create_issue` | Write (Gated) | Creates an Epic, Story, Task, Bug, or Subtask (requires `JIRA_ALLOW_WRITES=true`) |
| `jira_update_issue` | Write (Gated) | Updates summary, labels, or workflow status transition (requires `JIRA_ALLOW_WRITES=true`) |
| `xray_get_tests_for_story` | Read | Lists Xray Test issues linked to a Jira Story |
| `xray_create_test` | Write (Gated) | Creates an Xray Test issue and optionally links it to a Story (requires `JIRA_ALLOW_WRITES=true`) |
| `xray_create_test_execution` | Write (Gated) | Records an Xray Test Execution (`PASS`/`FAIL`/`TODO`/`EXECUTING`) on Xray Server or Xray Cloud (requires `JIRA_ALLOW_WRITES=true`) |

## Environment Variables

- `JIRA_BASE_URL` (required, e.g., `https://your-org.atlassian.net`)
- `JIRA_AUTH_MODE` (`cloud` or `bearer`; default: `cloud`)
- `JIRA_EMAIL` (required when `JIRA_AUTH_MODE=cloud`)
- `JIRA_API_TOKEN` (required)
- `JIRA_ALLOW_WRITES` (`true` or `false`; default: `false` — returns dry-run preview when `false`)
- `JIRA_TIMEOUT_MS` (default: `10000`)
