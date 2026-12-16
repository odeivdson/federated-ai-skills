import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import { ReadOnlyPostgresRedisClient } from "./clients.js";

export function registerPostgresRedisTools(server: McpServer, client: ReadOnlyPostgresRedisClient): void {
  server.tool(
    "postgres_query_readonly",
    "Execute a bounded read-only SELECT, WITH, or EXPLAIN query against PostgreSQL.",
    {
      sql: z.string().min(1),
      maxRows: z.number().int().min(1).max(200).default(50),
    },
    async ({ sql, maxRows }) => {
      try {
        return toToolTextResult(await client.queryPostgres(sql, maxRows));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "redis_inspect_key",
    "Inspect Redis key type, TTL, and masked string value preview (read-only).",
    {
      key: z.string().min(1),
    },
    async ({ key }) => {
      try {
        return toToolTextResult(await client.inspectRedisKey(key));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
