# `@dev-context-mcps/mcp-freshservice`

Stdio MCP server connecting local AI coding agents to **Freshservice Change Management (REST API v2)** for preparing, validating, and creating Change Requests (GMUDs) and Change Tasks with zero manual copy-paste.

## Registered Tools (13)

### Read & Discovery (Always Allowed)
- `freshservice_list_change_fields`: Discover standard and `custom_fields` schemas (`requiredOnly` filter supported).
- `freshservice_search_assets`: Search CMDB assets/applications/services to obtain `display_id` values.
- `freshservice_search_changes`: List recent Changes with optional `filterQuery`.
- `freshservice_get_change`: Read full details of a Change including `planning_fields` and `custom_fields`.
- `freshservice_clone_template_from_change`: Extract reusable `groupId`, `departmentId`, `associatedAssetIds`, `customFields`, and task templates from a reference Change.
- `freshservice_list_change_tasks`: List all Change Tasks under a Change.
- `freshservice_check_window_conflicts`: Check for overlapping Changes in the proposed maintenance window by `groupId` or affected asset.
- `freshservice_validate_change_payload`: Pre-flight check against `change_form_fields` before calling `POST /api/v2/changes`.

### Write-Gated (`FRESHSERVICE_ALLOW_WRITES=true`, `dryRun` Preview When `false`)
- `freshservice_create_change`: Create a Change with a concise HTML **Executive Summary** first, component versions table, `planning_fields`, `associated_assets`, and `custom_fields`.
- `freshservice_update_change`: Update an existing Change.
- `freshservice_create_change_task`: Create a Change Task.
- `freshservice_update_change_task`: Fill or update an existing/auto-created Change Task (e.g. component versions, due date, `custom_fields`).
- `freshservice_add_change_note`: Add an implementation or validation note.

## Configuration

Set `FRESHSERVICE_BASE_URL`, `FRESHSERVICE_API_KEY`, and `FRESHSERVICE_ALLOW_WRITES=false` in `mcps/.env` (see `mcps/.env.example`), and optionally copy `examples/freshservice-defaults.example.json` to `.ai/freshservice-defaults.json` (git-ignored) for squad-specific defaults.
