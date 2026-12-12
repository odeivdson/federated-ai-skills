# `@dev-context-mcps/mcp-data-readonly`

Strictly **read-only** Model Context Protocol (MCP) server for **MongoDB** and **Sybase** (via ODBC), designed for safe schema inspection and bounded debugging queries.

## Security Guardrails

- **Sybase SQL Allowlist:** Only single-statement `SELECT` or `WITH ... SELECT` queries are permitted (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `EXEC`, `INTO`, and `;` statement chaining are rejected before execution).
- **MongoDB Filter Guard:** Rejects server-side JS execution operators (`$where`, `$function`, `$accumulator`), enforces `maxTimeMS = 5000`, and caps returned documents at `25`.
- **Optional Sybase ODBC Driver:** `odbc` is declared in `optionalDependencies` so environments without C++ build tools can still build and run MongoDB tools cleanly.

## Tools

| Tool | Engine | Description |
| --- | --- | --- |
| `mongo_list_collections` | MongoDB | Lists collection names in the configured database |
| `mongo_sample_schema` | MongoDB | Samples up to 10 documents and infers field types |
| `mongo_find_readonly` | MongoDB | Runs a bounded `find()` query (`limit <= 25`) |
| `sybase_list_tables` | Sybase | Lists user tables (`sysobjects where type = 'U'`) |
| `sybase_describe_table` | Sybase | Returns column names and types for a validated table name |
| `sybase_query_readonly` | Sybase | Executes a validated single-statement `SELECT` (`maxRows <= 50`) |

## Environment Variables

- **MongoDB:** `MONGODB_URI`, `MONGODB_DB`
- **Sybase (ODBC):** `SYBASE_CONNECTION_STRING` (e.g., `Driver={Adaptive Server Enterprise};Server=host;Port=5000;Database=mydb;Uid=readonly;Pwd=***;`)
- **Shared:** `DATA_TIMEOUT_MS` (default: `5000`)
