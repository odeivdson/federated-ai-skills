# `@dev-context-mcps/mcp-postgres-redis`

Read-only MCP server for bounded PostgreSQL queries (`SELECT` / `WITH` / `EXPLAIN`) and Redis key/TTL inspection with automatic sensitive-field and PII masking.

Optional runtime drivers (`pg` and `ioredis`) are loaded dynamically only when configured.

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `POSTGRES_URL` | No | — | PostgreSQL connection string (use a strictly read-only DB role) |
| `REDIS_URL` | No | — | Redis connection string |
| `PG_REDIS_TIMEOUT_MS` | No | `10000` | Connection and statement timeout in milliseconds |

## Security Guardrails

- Queries are validated by `assertReadOnlyPostgresSql` (blocks mutating/DDL/privileged keywords, `INTO`, `FOR UPDATE`/`SHARE`, `EXPLAIN ANALYZE`, stacked statements, unclosed block comments, and unclosed dollar-quoted strings).
- `SELECT`/`WITH` queries are wrapped in `SELECT * FROM (<sql>\n) AS _mcp_sub LIMIT <bounded>` and executed inside `BEGIN READ ONLY` ... `ROLLBACK`.
- Results and Redis string previews are redacted via `maskSensitiveDeep` / `maskSensitiveText` before truncation.

## Tools

- `postgres_query_readonly` — Execute a bounded read-only PostgreSQL query (max 200 rows).
- `redis_inspect_key` — Inspect key type, TTL, and masked preview (for string keys).
