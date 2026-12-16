#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalInt, registerGracefulShutdown } from "@dev-context-mcps/shared";
import { ReadOnlyPostgresRedisClient } from "./clients.js";
import { registerPostgresRedisTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const client = new ReadOnlyPostgresRedisClient({
    postgresUrl: process.env.POSTGRES_URL?.trim(),
    redisUrl: process.env.REDIS_URL?.trim(),
    timeoutMs: optionalInt("PG_REDIS_TIMEOUT_MS", 10000),
  });

  const server = new McpServer({
    name: "mcp-postgres-redis",
    version: "0.1.0",
  });

  registerPostgresRedisTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-postgres-redis", () => server.close());
  logInfo("mcp-postgres-redis", "Postgres/Redis Read-Only MCP server connected over stdio", {
    hasPostgres: Boolean(process.env.POSTGRES_URL),
    hasRedis: Boolean(process.env.REDIS_URL),
  });
}

main().catch((err) => {
  logError("mcp-postgres-redis", "Fatal startup error", err);
  process.exit(1);
});
