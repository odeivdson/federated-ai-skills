# `@dev-context-mcps/mcp-confluence-docs`

Read-only MCP server for searching and reading Confluence runbooks, ADRs, and RFCs in plain text.

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `CONFLUENCE_BASE_URL` | Yes | — | Base URL of the Confluence instance (HTTPS required outside localhost) |
| `CONFLUENCE_EMAIL` | No | — | Account email for Basic authentication |
| `CONFLUENCE_API_TOKEN` | Yes | — | API token for Confluence REST calls |
| `CONFLUENCE_TIMEOUT_MS` | No | `10000` | Request timeout in milliseconds |

## Tools

- `docs_search_pages` — Search pages via CQL and return compact matches.
- `docs_get_page` — Fetch a page by ID with HTML stripped to plain text.
